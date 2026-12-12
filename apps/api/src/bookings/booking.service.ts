import { Inject, Injectable, Logger } from "@nestjs/common"
import { and, desc, eq, inArray, sql } from "drizzle-orm"
import type { CreateBookingInput, BookingStatus } from "@pms/contracts"
import type { Database } from "@pms/db"
import {
  bookingEvents,
  bookings,
  channels,
  guests,
  properties,
  roomBlocks,
  roomTypes,
  rooms,
} from "@pms/db"
import { addDays, nightsBetween, overlaps } from "@pms/domain"
import { occupyingStatuses } from "@pms/domain"
import { DomainError } from "../common/domain-error"
import { DRIZZLE } from "../db.module"

@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name)

  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * ---------------------------------------------------------------------
   * Seeded defect D3 (TASKS.md, hidden tests #1/#2/#3):
   * availability is checked, then the row is inserted. Two requests can both
   * pass the check and race to the insert; there is no transaction, no lock,
   * and a constraint violation surfaces as HTTP 500 instead of 409.
   * ---------------------------------------------------------------------
   */
 
async createBooking(input: CreateBookingInput) {
  const property = await this.property()

  const channelCode = input.source === "walkin" ? "walkin" : "direct"
  const channel = await this.channel(channelCode)

  if (!channel) {
    throw new DomainError("channel_unknown", "Channel not configured", 500)
  }

  try {
    const bookingId = await this.db.transaction(async (tx) => {
      // Lock all suitable rooms in a consistent order.
      const candidates = await tx
        .select()
        .from(rooms)
        .where(
          and(
            eq(rooms.propertyId, property.id),
            eq(rooms.roomTypeId, input.roomTypeId),
            eq(rooms.status, "in_service"),
          ),
        )
        .orderBy(rooms.id)
        .for("update")

      if (candidates.length === 0) {
        throw new DomainError(
          "sold_out",
          "No room of that category is free for those dates",
          409,
        )
      }

      const ids = candidates.map((room) => room.id)

      const [stays, blocks] = await Promise.all([
        tx
          .select({
            roomId: bookings.roomId,
            checkIn: bookings.checkIn,
            checkOut: bookings.checkOut,
          })
          .from(bookings)
          .where(
            and(
              inArray(bookings.roomId, ids),
              inArray(bookings.status, occupyingStatuses),
            ),
          ),

        tx
          .select({
            roomId: roomBlocks.roomId,
            startsOn: roomBlocks.startsOn,
            endsOn: roomBlocks.endsOn,
          })
          .from(roomBlocks)
          .where(inArray(roomBlocks.roomId, ids)),
      ])

      const wanted = { from: input.checkIn, to: input.checkOut }

      const room = candidates.find((candidate) => {
        const hasStayConflict = stays.some(
          (stay) =>
            stay.roomId === candidate.id &&
            overlaps(wanted, {
              from: stay.checkIn,
              to: stay.checkOut,
            }),
        )

        const hasBlockConflict = blocks.some(
          (block) =>
            block.roomId === candidate.id &&
            overlaps(wanted, {
              from: block.startsOn,
              to: block.endsOn,
            }),
        )

        return !hasStayConflict && !hasBlockConflict
      })

      if (!room) {
        throw new DomainError(
          "sold_out",
          "No room of that category is free for those dates",
          409,
        )
      }

      const [guest] = await tx
        .insert(guests)
        .values({
          name: input.guest.name,
          email: input.guest.email ?? null,
          phone: input.guest.phone ?? null,
        })
        .returning()

      const type = await tx.query.roomTypes.findFirst({
        where: eq(roomTypes.id, input.roomTypeId),
      })

      const holdExpiresAt = input.hold
        ? new Date(
            Date.now() +
              Number(process.env.HOLD_TTL_MINUTES ?? 30) * 60_000,
          )
        : null

      const [booking] = await tx
        .insert(bookings)
        .values({
          propertyId: property.id,
          roomId: room.id,
          roomTypeId: input.roomTypeId,
          guestId: guest!.id,
          channelId: channel.id,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          status: input.hold ? "hold" : "confirmed",
          adults: input.adults,
          children: input.children,
          rateCents:
            (type?.baseRateCents ?? 0) *
            nightsBetween(input.checkIn, input.checkOut),
          currency: property.currency,
          holdExpiresAt,
          notes: input.notes ?? null,
        })
        .returning()

      await tx.insert(bookingEvents).values({
        bookingId: booking!.id,
        propertyId: property.id,
        type: "created",
        actor: input.source === "walkin" ? "front-desk" : "channel",
        payload: { status: booking!.status, roomId: room.id },
      })

      return booking!.id
    })

    return this.getById(bookingId)
  } catch (error) {
    // PostgreSQL exclusion constraint violation.
    const dbError = error as { code?: string }

    if (dbError.code === "23P01") {
      throw new DomainError(
        "sold_out",
        "No room of that category is free for those dates",
        409,
      )
    }

    throw error
  }


  }
  async list(filters: { from?: string; to?: string; status?: string }) {
    const where = []
    if (filters.status) where.push(eq(bookings.status, filters.status))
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

    if (!row) throw new DomainError("not_found", "Booking not found", 404)

    return {
      ...row.booking,
      guestName: row.guestName,
      roomNumber: row.roomNumber,
      roomTypeCode: row.roomTypeCode,
      channelCode: row.channelCode,
    }
  }


  /** Naive: fetch candidates, filter in memory with the (buggy) domain overlaps(). */
  private async findFreeRoom(
    propertyId: number,
    roomTypeId: number,
    checkIn: string,
    checkOut: string,
  ) {
    const candidates = await this.db
      .select()
      .from(rooms)
      .where(
        and(
          eq(rooms.propertyId, propertyId),
          eq(rooms.roomTypeId, roomTypeId),
          eq(rooms.status, "in_service"),
        ),
      )
    if (candidates.length === 0) return null

    const ids = candidates.map((c) => c.id)
    const [stays, blocks] = await Promise.all([
      this.db
        .select({ roomId: bookings.roomId, checkIn: bookings.checkIn, checkOut: bookings.checkOut })
        .from(bookings)
        .where(and(inArray(bookings.roomId, ids), inArray(bookings.status, occupyingStatuses))),
      this.db
        .select({ roomId: roomBlocks.roomId, startsOn: roomBlocks.startsOn, endsOn: roomBlocks.endsOn })
        .from(roomBlocks)
        .where(inArray(roomBlocks.roomId, ids)),
    ])

    const wanted = { from: checkIn, to: checkOut }
    return (
      candidates.find((room) => {
        const clash =
          stays.some((s) => s.roomId === room.id && overlaps(wanted, { from: s.checkIn, to: s.checkOut })) ||
          blocks.some((b) => b.roomId === room.id && overlaps(wanted, { from: b.startsOn, to: b.endsOn }))
        return !clash
      }) ?? null
    )
  }

  private async property() {
    const [row] = await this.db.select().from(properties).limit(1)
    if (!row) throw new DomainError("property_missing", "No property configured", 500)
    return row
  }

  private async channel(code: string) {
    const [row] = await this.db.select().from(channels).where(eq(channels.code, code))
    return row ?? null
  }

  /** Exposed for the future state-machine work; unused by the base UI for now. */
  async eventsFor(bookingId: string) {
    return this.db
      .select()
      .from(bookingEvents)
      .where(eq(bookingEvents.bookingId, bookingId))
      .orderBy(bookingEvents.createdAt)
  }
}
