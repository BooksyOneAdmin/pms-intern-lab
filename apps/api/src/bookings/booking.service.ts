import { Inject, Injectable, Logger } from "@nestjs/common"
import { and, desc, eq, sql } from "drizzle-orm"
import type { BookingAction, CreateBookingInput } from "@pms/contracts"
import type { Database } from "@pms/db"
import {
  bookingEvents,
  bookings,
  channels,
  guests,
  properties,
  roomTypes,
  rooms,
} from "@pms/db"
import { nightsBetween } from "@pms/domain"
import { DomainError } from "../common/domain-error"
import { DRIZZLE } from "../db.module"

/**
 * PostgreSQL exclusion_violation.
 * Drizzle may wrap the driver error inside cause.
 */
function isExclusionViolation(e: unknown): boolean {
  const err = e as {
    code?: string
    cause?: { code?: string }
  }

  return err?.code === "23P01" || err?.cause?.code === "23P01"
}

@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name)

  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async createBooking(input: CreateBookingInput) {
    const property = await this.property()

    const channelCode = input.source === "walkin" ? "walkin" : "direct"
    const channel = await this.channel(channelCode)

    if (!channel) {
      throw new DomainError("channel_unknown", "Channel not configured", 500)
    }

    const type = await this.db.query.roomTypes.findFirst({
      where: and(
        eq(roomTypes.id, input.roomTypeId),
        eq(roomTypes.propertyId, property.id),
      ),
    })

    if (!type) {
      throw new DomainError("not_found", "Room type not found", 404)
    }

    const candidates = await this.db
      .select()
      .from(rooms)
      .where(
        and(
          eq(rooms.propertyId, property.id),
          eq(rooms.roomTypeId, input.roomTypeId),
          eq(rooms.status, "in_service"),
        ),
      )

    if (candidates.length === 0) {
      throw new DomainError("sold_out", "No room of that category is available", 409)
    }

    const holdExpiresAt = input.hold
      ? new Date(Date.now() + 30 * 60_000)
      : null

    for (const room of candidates) {
      try {
        const bookingId = await this.db.transaction(async (tx) => {
          const [guest] = await tx
            .insert(guests)
            .values({
              name: input.guest.name,
              email: input.guest.email ?? null,
              phone: input.guest.phone ?? null,
            })
            .returning()

          if (!guest) throw new Error("Guest creation failed")

          const [booking] = await tx
            .insert(bookings)
            .values({
              propertyId: property.id,
              roomId: room.id,
              roomTypeId: input.roomTypeId,
              guestId: guest.id,
              channelId: channel.id,
              checkIn: input.checkIn,
              checkOut: input.checkOut,
              status: input.hold ? "hold" : "confirmed",
              adults: input.adults,
              children: input.children,
              rateCents:
                type.baseRateCents *
                nightsBetween(input.checkIn, input.checkOut),
              currency: property.currency,
              holdExpiresAt,
              notes: input.notes ?? null,
            })
            .returning()

          if (!booking) throw new Error("Booking creation failed")

          await tx.insert(bookingEvents).values({
            bookingId: booking.id,
            propertyId: property.id,
            type: "created",
            actor: input.source === "walkin" ? "front-desk" : "channel",
            payload: {
              status: booking.status,
              roomId: room.id,
            },
          })

          return booking.id
        })

        return this.getById(bookingId)
      } catch (error) {
        if (isExclusionViolation(error)) {
          this.logger.warn(`Room ${room.id} is unavailable. Trying another room.`)
          continue
        }

        throw error
      }
    }

    throw new DomainError(
      "room_unavailable",
      "No room is available for those dates",
      409,
    )
  }

  /**
   * Perform a front-desk booking state transition.
   * The booking row is locked and the state change plus audit event
   * are committed in one transaction.
   */
  async transition(
    id: string,
    action: BookingAction,
    reason?: string,
  ) {
    const result = await this.db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(bookings)
        .where(eq(bookings.id, id))
        .for("update")

      if (!booking) {
        throw new DomainError("not_found", "Booking not found", 404)
      }

      const transitions: Record<string, string[]> = {
        confirm: ["hold"],
        cancel: ["hold", "confirmed"],
        "check-in": ["confirmed"],
        "check-out": ["checked_in"],
        "no-show": ["confirmed"],
      }

      const targets: Record<string, string> = {
        confirm: "confirmed",
        cancel: "cancelled",
        "check-in": "checked_in",
        "check-out": "checked_out",
        "no-show": "no_show",
      }

      const target = targets[action]
      const allowed = transitions[action]

      if (!target || !allowed) {
        throw new DomainError("invalid_action", "Unknown booking action", 422)
      }

      // Repeated identical actions are safe and do not create duplicate events.
      if (booking.status === target) {
        return { expired: false, bookingId: booking.id }
      }

      // An expired hold must be released before confirmation.
      if (
        action === "confirm" &&
        booking.status === "hold" &&
        booking.holdExpiresAt &&
        booking.holdExpiresAt.getTime() <= Date.now()
      ) {
        await tx
          .update(bookings)
          .set({
            status: "cancelled",
            holdExpiresAt: null,
            version: sql`${bookings.version} + 1`,
          })
          .where(eq(bookings.id, id))

        await tx.insert(bookingEvents).values({
          bookingId: booking.id,
          propertyId: booking.propertyId,
          type: "cancelled",
          actor: "system",
          payload: {
            reason: "hold_expired",
            previousStatus: "hold",
          },
        })

        return { expired: true, bookingId: booking.id }
      }

      if (!allowed.includes(booking.status)) {
        throw new DomainError(
          "invalid_transition",
          `Cannot ${action} a booking with status '${booking.status}'`,
          409,
          {
            currentStatus: booking.status,
            action,
            allowedTransitions: allowed,
          },
        )
      }

      await tx
        .update(bookings)
        .set({
          status: target,
          holdExpiresAt: null,
          version: sql`${bookings.version} + 1`,
        })
        .where(eq(bookings.id, id))

      const eventType: Record<string, string> = {
        confirm: "confirmed",
        cancel: "cancelled",
        "check-in": "checked_in",
        "check-out": "checked_out",
        "no-show": "no_show",
      }

      await tx.insert(bookingEvents).values({
        bookingId: booking.id,
        propertyId: booking.propertyId,
        type: eventType[action],
        actor: "front-desk",
        payload: {
          previousStatus: booking.status,
          newStatus: target,
          reason: reason ?? null,
        },
      })

      return { expired: false, bookingId: booking.id }
    })

    if (result.expired) {
      throw new DomainError(
        "hold_expired",
        "This booking hold has expired and cannot be confirmed",
        409,
      )
    }

    return this.getById(result.bookingId)
  }

  async list(filters: {
    from?: string
    to?: string
    status?: string
  }) {
    const where = []

    if (filters.status) {
      where.push(eq(bookings.status, filters.status))
    }

    if (filters.from && filters.to) {
      where.push(
        sql`daterange(${bookings.checkIn}, ${bookings.checkOut}, '[)')
            && daterange(${filters.from}, ${filters.to}, '[)')`,
      )
    }

    const rows = await this.db
      .select({
        booking: bookings,
        guestName: guests.name,
        roomNumber: rooms.number,
        roomTypeCode: roomTypes.code,
        channelCode: channels.code,
      })
      .from(bookings)
      .innerJoin(guests, eq(guests.id, bookings.guestId))
      .leftJoin(rooms, eq(rooms.id, bookings.roomId))
      .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
      .innerJoin(channels, eq(channels.id, bookings.channelId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(bookings.checkIn))
      .limit(500)

    return rows.map((r) => ({
      ...r.booking,
      guestName: r.guestName,
      roomNumber: r.roomNumber,
      roomTypeCode: r.roomTypeCode,
      channelCode: r.channelCode,
    }))
  }

  async getById(id: string) {
    const [row] = await this.db
      .select({
        booking: bookings,
        guestName: guests.name,
        roomNumber: rooms.number,
        roomTypeCode: roomTypes.code,
        channelCode: channels.code,
      })
      .from(bookings)
      .innerJoin(guests, eq(guests.id, bookings.guestId))
      .leftJoin(rooms, eq(rooms.id, bookings.roomId))
      .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
      .innerJoin(channels, eq(channels.id, bookings.channelId))
      .where(eq(bookings.id, id))

    if (!row) {
      throw new DomainError("not_found", "Booking not found", 404)
    }

    return {
      ...row.booking,
      guestName: row.guestName,
      roomNumber: row.roomNumber,
      roomTypeCode: row.roomTypeCode,
      channelCode: row.channelCode,
    }
  }

  private async property() {
    const [row] = await this.db.select().from(properties).limit(1)

    if (!row) {
      throw new DomainError("property_missing", "No property configured", 500)
    }

    return row
  }

  private async channel(code: string) {
    const [row] = await this.db
      .select()
      .from(channels)
      .where(eq(channels.code, code))

    return row ?? null
  }

  async eventsFor(bookingId: string) {
    return this.db
      .select()
      .from(bookingEvents)
      .where(eq(bookingEvents.bookingId, bookingId))
      .orderBy(bookingEvents.createdAt)
  }
}
