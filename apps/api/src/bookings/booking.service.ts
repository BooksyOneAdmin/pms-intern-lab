import { createHash } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { and, desc, eq, inArray, or, sql } from "drizzle-orm"
import {
  HOLD_TTL_MINUTES,
  MAX_BOOKING_HORIZON_DAYS,
  MAX_STAY_NIGHTS,
  type BookingAction,
  type BookingStatus,
  type CreateBlockInput,
  type CreateBookingInput,
} from "@pms/contracts"
import type { Database } from "@pms/db"
import {
  bookingEvents,
  bookings,
  channels,
  guests,
  idempotencyKeys,
  properties,
  roomBlocks,
  roomTypes,
  rooms,
} from "@pms/db"
import { nightsBetween, overlaps, todayIn } from "@pms/domain"
import { allowedTransitions, occupyingStatuses } from "@pms/domain"
import { DomainError } from "../common/domain-error"
import { DRIZZLE } from "../db.module"

@Injectable()
export class BookingService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async createBooking(input: CreateBookingInput, idempotencyKey?: string, channelCodeOverride?: string, externalRef?: string) {
    const property = await this.property()
    const today = todayIn(property.timezone)
    const nights = nightsBetween(input.checkIn, input.checkOut)
    const horizon = nightsBetween(today, input.checkIn)

    if (nights <= 0) {
      throw new DomainError("invalid_dates", "Check-out must be after check-in", 422, [
        { path: "checkOut", message: "Must be after check-in" },
      ])
    }
    if (input.checkIn < today) {
      throw new DomainError("invalid_dates", "Check-in cannot be in the past", 422, [
        { path: "checkIn", message: "Cannot be in the past" },
      ])
    }
    if (nights > MAX_STAY_NIGHTS) {
      throw new DomainError("invalid_dates", `Stay cannot exceed ${MAX_STAY_NIGHTS} nights`, 422, [
        { path: "checkOut", message: `Maximum stay is ${MAX_STAY_NIGHTS} nights` },
      ])
    }
    if (horizon > MAX_BOOKING_HORIZON_DAYS) {
      throw new DomainError("invalid_dates", `Check-in cannot be more than ${MAX_BOOKING_HORIZON_DAYS} days ahead`, 422, [
        { path: "checkIn", message: `Maximum booking horizon is ${MAX_BOOKING_HORIZON_DAYS} days` },
      ])
    }

    const channelCode = channelCodeOverride ?? (input.source === "walkin" ? "walkin" : "direct")
    const channel = await this.channel(channelCode)
    if (!channel) throw new DomainError("channel_unknown", "Channel not configured", 500)
    const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex")

    try {
      const bookingId = await this.db.transaction(async (tx) => {
        // Claim the idempotency key before doing any work. A concurrent insert of
        // the same key waits for the first transaction and then observes its result.
        if (idempotencyKey) {
          const [claimed] = await tx
            .insert(idempotencyKeys)
            .values({ key: idempotencyKey, scope: "POST /api/bookings", requestHash, responseStatus: 201 })
            .onConflictDoNothing({ target: idempotencyKeys.key })
            .returning({ key: idempotencyKeys.key })
          if (!claimed) {
            const [prior] = await tx.select().from(idempotencyKeys)
              .where(eq(idempotencyKeys.key, idempotencyKey)).for("update")
            if (!prior || prior.scope !== "POST /api/bookings" || prior.requestHash !== requestHash) {
              throw new DomainError("idempotency_conflict", "Idempotency-Key was already used for a different request", 409)
            }
            const priorId = (prior.responseBody as { bookingId?: string } | null)?.bookingId
            if (!priorId) throw new DomainError("idempotency_in_progress", "The original request has not completed", 409)
            return priorId
          }
        }

        const type = await tx.query.roomTypes.findFirst({
          where: and(eq(roomTypes.id, input.roomTypeId), eq(roomTypes.propertyId, property.id)),
        })
        if (!type) throw new DomainError("room_type_not_found", "Room category not found", 404)

        // Lock candidate room rows in a deterministic order. Every booking and
        // maintenance-block writer follows this lock protocol. The exclusion
        // constraint remains the final guard against writers that do not.
        const candidates = await tx.select().from(rooms).where(and(
          eq(rooms.propertyId, property.id),
          eq(rooms.roomTypeId, input.roomTypeId),
          eq(rooms.status, "in_service"),
        )).orderBy(rooms.id).for("update")
        if (!candidates.length) throw new DomainError("sold_out", "No room of that category is free for those dates", 409)

        const roomIds = candidates.map((room) => room.id)
        const now = new Date()
        // Lazy expiry: release stale holds inside the same transaction before
        // checking availability, so the exclusion constraint no longer sees them.
        const expired = await tx.select().from(bookings).where(and(
          inArray(bookings.roomId, roomIds),
          eq(bookings.status, "hold"),
          sql`${bookings.holdExpiresAt} <= ${now}`,
        ))
        for (const stale of expired) {
          await tx.update(bookings).set({ status: "cancelled", holdExpiresAt: null, updatedAt: now, version: stale.version + 1 }).where(eq(bookings.id, stale.id))
          await tx.insert(bookingEvents).values({ bookingId: stale.id, propertyId: stale.propertyId, type: "cancelled", actor: "system", payload: { reason: "hold_expired" } })
        }
        const stays = await tx.select({
          roomId: bookings.roomId,
          checkIn: bookings.checkIn,
          checkOut: bookings.checkOut,
          status: bookings.status,
          holdExpiresAt: bookings.holdExpiresAt,
        }).from(bookings).where(and(
          inArray(bookings.roomId, roomIds),
          inArray(bookings.status, occupyingStatuses),
        ))
        const blocks = await tx.select({
          roomId: roomBlocks.roomId,
          startsOn: roomBlocks.startsOn,
          endsOn: roomBlocks.endsOn,
        }).from(roomBlocks).where(inArray(roomBlocks.roomId, roomIds))

        const wanted = { from: input.checkIn, to: input.checkOut }
        const room = candidates.find((candidate) => {
          const stayClash = stays.some((stay) => stay.roomId === candidate.id &&
            !(stay.status === "hold" && stay.holdExpiresAt && stay.holdExpiresAt <= now) &&
            overlaps(wanted, { from: stay.checkIn, to: stay.checkOut }))
          const blockClash = blocks.some((block) => block.roomId === candidate.id &&
            overlaps(wanted, { from: block.startsOn, to: block.endsOn }))
          return !stayClash && !blockClash
        })
        if (!room) throw new DomainError("sold_out", "No room of that category is free for those dates", 409)

        // Serialize guest identity checks for matching email/phone to avoid
        // duplicate guest rows under concurrent channel deliveries.
        const identities = [
          input.guest.email ? `guest-email:${input.guest.email.toLowerCase()}` : null,
          input.guest.phone ? `guest-phone:${input.guest.phone}` : null,
        ].filter((value): value is string => Boolean(value)).sort()
        for (const identity of identities) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${identity}))`)
        }
        const guestConditions = []
        if (input.guest.email) guestConditions.push(eq(guests.email, input.guest.email.toLowerCase()))
        if (input.guest.phone) guestConditions.push(eq(guests.phone, input.guest.phone))
        let guest = guestConditions.length
          ? await tx.query.guests.findFirst({ where: or(...guestConditions) })
          : undefined
        if (!guest) {
          const [createdGuest] = await tx.insert(guests).values({
            name: input.guest.name,
            email: input.guest.email?.toLowerCase() ?? null,
            phone: input.guest.phone ?? null,
          }).returning()
          guest = createdGuest
        }

        const holdExpiresAt = input.hold ? new Date(Date.now() + HOLD_TTL_MINUTES * 60_000) : null
        const [booking] = await tx.insert(bookings).values({
          propertyId: property.id,
          roomId: room.id,
          roomTypeId: input.roomTypeId,
          guestId: guest!.id,
          channelId: channel.id,
          externalRef: externalRef ?? null,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          status: input.hold ? "hold" : "confirmed",
          adults: input.adults,
          children: input.children,
          rateCents: type.baseRateCents * nights,
          currency: property.currency,
          holdExpiresAt,
          notes: input.notes ?? null,
        }).returning()

        await tx.insert(bookingEvents).values({
          bookingId: booking!.id,
          propertyId: property.id,
          type: "created",
          actor: input.source === "walkin" ? "front-desk" : "channel",
          payload: { status: booking!.status, roomId: room.id },
        })
        if (idempotencyKey) {
          await tx.update(idempotencyKeys)
            .set({ responseBody: { bookingId: booking!.id } })
            .where(eq(idempotencyKeys.key, idempotencyKey))
        }
        return booking!.id
      })
      return this.getById(bookingId)
    } catch (error) {
      const pg = error as { code?: string }
      if (pg.code === "23P01") throw new DomainError("room_unavailable", "The room is no longer available for those dates", 409)
      throw error
    }
  }

  async transition(id: string, action: BookingAction, reason?: string) {
    const target: Record<BookingAction, BookingStatus> = {
      confirm: "confirmed", cancel: "cancelled", "check-in": "checked_in",
      "check-out": "checked_out", "no-show": "no_show",
    }
    const result = await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update")
      if (!row) throw new DomainError("not_found", "Booking not found", 404)
      if (row.status === "hold" && row.holdExpiresAt && row.holdExpiresAt <= new Date()) {
        await tx.update(bookings).set({ status: "cancelled", holdExpiresAt: null, updatedAt: new Date(), version: row.version + 1 }).where(eq(bookings.id, id))
        await tx.insert(bookingEvents).values({ bookingId: id, propertyId: row.propertyId, type: "cancelled", actor: "system", payload: { reason: "hold_expired" } })
        return { expired: true as const }
      }
      const next = target[action]
      const allowed = allowedTransitions[row.status as BookingStatus] ?? []
      if (!allowed.includes(next)) {
        throw new DomainError("invalid_transition", `Cannot ${action} a ${row.status} booking`, 409, { allowedTransitions: allowed })
      }
      await tx.update(bookings).set({ status: next, holdExpiresAt: null, updatedAt: new Date(), version: row.version + 1 }).where(eq(bookings.id, id))
      await tx.insert(bookingEvents).values({
        bookingId: id,
        propertyId: row.propertyId,
        type: next === "checked_in" ? "checked_in" : next === "checked_out" ? "checked_out" : next === "no_show" ? "no_show" : next === "cancelled" ? "cancelled" : "confirmed",
        actor: "front-desk",
        payload: { from: row.status, to: next, reason: reason ?? null },
      })
      return { expired: false as const }
    })
    if (result.expired) throw new DomainError("hold_expired", "The booking hold has expired and the room has been released", 409)
    return this.getById(id)
  }

  async modifyChannelBooking(id: string, checkIn: string, checkOut: string) {
    const property = await this.property()
    const today = todayIn(property.timezone)
    const nights = nightsBetween(checkIn, checkOut)
    const horizon = nightsBetween(today, checkIn)
    if (nights <= 0 || checkIn < today || nights > MAX_STAY_NIGHTS || horizon > MAX_BOOKING_HORIZON_DAYS) {
      throw new DomainError("invalid_dates", "Channel modification contains invalid stay dates", 422)
    }
    try {
      const changed = await this.db.transaction(async (tx) => {
        const [booking] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update")
        if (!booking) throw new DomainError("not_found", "Booking not found", 404)
        if (booking.status === "cancelled" || booking.status === "checked_out" || booking.status === "no_show") return false
        const [room] = await tx.select().from(rooms).where(eq(rooms.id, booking.roomId!)).for("update")
        if (!room) throw new DomainError("not_found", "Room not found", 404)
        const [clash] = await tx.select({ id: bookings.id }).from(bookings).where(and(
          eq(bookings.roomId, room.id), inArray(bookings.status, occupyingStatuses),
          sql`${bookings.id} <> ${id}`,
          sql`daterange(${bookings.checkIn}, ${bookings.checkOut}, '[)') && daterange(${checkIn}, ${checkOut}, '[)')`,
        )).limit(1)
        const [block] = await tx.select({ id: roomBlocks.id }).from(roomBlocks).where(and(
          eq(roomBlocks.roomId, room.id),
          sql`daterange(${roomBlocks.startsOn}, ${roomBlocks.endsOn}, '[)') && daterange(${checkIn}, ${checkOut}, '[)')`,
        )).limit(1)
        if (clash || block) throw new DomainError("room_unavailable", "Modified stay conflicts with room inventory", 409)
        await tx.update(bookings).set({ checkIn, checkOut, updatedAt: new Date(), version: booking.version + 1 }).where(eq(bookings.id, id))
        await tx.insert(bookingEvents).values({ bookingId: id, propertyId: booking.propertyId, type: "modified", actor: "channel", payload: { checkIn, checkOut } })
        return true
      })
      return changed
    } catch (error) {
      const pg = error as { code?: string }
      if (pg.code === "23P01") throw new DomainError("room_unavailable", "Modified stay conflicts with room inventory", 409)
      throw error
    }
  }

  async createRoomBlock(input: CreateBlockInput) {
    if (input.startsOn >= input.endsOn) throw new DomainError("invalid_dates", "Block end must be after start", 422)
    try {
      return await this.db.transaction(async (tx) => {
        const [room] = await tx.select().from(rooms).where(eq(rooms.id, input.roomId)).for("update")
        if (!room) throw new DomainError("not_found", "Room not found", 404)
        const now = new Date()
        const expired = await tx.select().from(bookings).where(and(
          eq(bookings.roomId, input.roomId), eq(bookings.status, "hold"),
          sql`${bookings.holdExpiresAt} <= ${now}`,
        ))
        for (const stale of expired) {
          await tx.update(bookings).set({ status: "cancelled", holdExpiresAt: null, updatedAt: now, version: stale.version + 1 }).where(eq(bookings.id, stale.id))
          await tx.insert(bookingEvents).values({ bookingId: stale.id, propertyId: stale.propertyId, type: "cancelled", actor: "system", payload: { reason: "hold_expired" } })
        }
        const [stay] = await tx.select({ id: bookings.id }).from(bookings).where(and(
          eq(bookings.roomId, input.roomId),
          inArray(bookings.status, occupyingStatuses),
          sql`daterange(${bookings.checkIn}, ${bookings.checkOut}, '[)') && daterange(${input.startsOn}, ${input.endsOn}, '[)')`,
        )).limit(1)
        if (stay) throw new DomainError("room_unavailable", "A booking overlaps this maintenance block", 409)
        const [block] = await tx.insert(roomBlocks).values({
          roomId: input.roomId, startsOn: input.startsOn, endsOn: input.endsOn, reason: input.reason,
        }).returning()
        return block
      })
    } catch (error) {
      const pg = error as { code?: string }
      if (pg.code === "23P01") throw new DomainError("room_unavailable", "The room is already blocked for those dates", 409)
      throw error
    }
  }

  async list(filters: { from?: string; to?: string; status?: string }) {
    const where = []
    if (filters.status) where.push(eq(bookings.status, filters.status))
    if (filters.from && filters.to) where.push(sql`daterange(${bookings.checkIn}, ${bookings.checkOut}, '[)') && daterange(${filters.from}, ${filters.to}, '[)')`)
    const rows = await this.db.select({
      booking: bookings, guestName: guests.name, roomNumber: rooms.number,
      roomTypeCode: roomTypes.code, channelCode: channels.code,
    }).from(bookings)
      .innerJoin(guests, eq(guests.id, bookings.guestId))
      .leftJoin(rooms, eq(rooms.id, bookings.roomId))
      .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
      .innerJoin(channels, eq(channels.id, bookings.channelId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(bookings.checkIn)).limit(500)
    return rows.map((r) => ({ ...r.booking, guestName: r.guestName, roomNumber: r.roomNumber, roomTypeCode: r.roomTypeCode, channelCode: r.channelCode }))
  }

  async getById(id: string) {
    const [row] = await this.db.select({
      booking: bookings, guestName: guests.name, roomNumber: rooms.number,
      roomTypeCode: roomTypes.code, channelCode: channels.code,
    }).from(bookings)
      .innerJoin(guests, eq(guests.id, bookings.guestId))
      .leftJoin(rooms, eq(rooms.id, bookings.roomId))
      .innerJoin(roomTypes, eq(roomTypes.id, bookings.roomTypeId))
      .innerJoin(channels, eq(channels.id, bookings.channelId))
      .where(eq(bookings.id, id))
    if (!row) throw new DomainError("not_found", "Booking not found", 404)
    return { ...row.booking, guestName: row.guestName, roomNumber: row.roomNumber, roomTypeCode: row.roomTypeCode, channelCode: row.channelCode }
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

  async eventsFor(bookingId: string) {
    return this.db.select().from(bookingEvents).where(eq(bookingEvents.bookingId, bookingId)).orderBy(bookingEvents.createdAt)
  }
}
