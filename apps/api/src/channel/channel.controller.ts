import { Body, Controller, Headers, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common"
import { and, asc, eq, sql } from "drizzle-orm"
import { channelEvent, type ChannelEvent } from "@pms/contracts"
import type { Database } from "@pms/db"
import { bookings, channelEvents, channels, properties, roomTypes } from "@pms/db"
import type { FastifyReply, FastifyRequest } from "fastify"
import { DomainError } from "../common/domain-error"
import { verifySignature } from "../common/signature"
import { DRIZZLE } from "../db.module"
import { BookingService } from "../bookings/booking.service"

type RequestWithRawBody = FastifyRequest & { rawBody?: Buffer }

@Controller("webhooks")
export class ChannelController {
  constructor(
    @Inject(DRIZZLE) private readonly db: Database,
    @Inject(BookingService) private readonly bookingsService: BookingService,
  ) {}

  @Post("channel/:code")
  @HttpCode(200)
  async inbound(
    @Param("code") code: string,
    @Body() body: unknown,
    @Headers("x-channel-timestamp") timestamp: string,
    @Headers("x-channel-signature") signature: string,
    @Req() request: RequestWithRawBody,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const rawBody = request.rawBody?.toString("utf8")
    const secret = process.env.CHANNEL_WEBHOOK_SECRET ?? "dev-shared-secret"
    if (!timestamp || !rawBody || !verifySignature(secret, timestamp, rawBody, signature)) {
      throw new DomainError("invalid_signature", "Webhook signature is missing or invalid", 401)
    }

    const event = channelEvent.parse(body)
    const [channel] = await this.db.select().from(channels).where(eq(channels.code, code))
    if (!channel) throw new DomainError("channel_unknown", "Channel is not configured", 404)

    const [inserted] = await this.db.insert(channelEvents).values({
      channelId: channel.id,
      eventId: event.event_id,
      eventType: event.event_type,
      payload: event,
      status: "pending",
    }).onConflictDoNothing().returning({ id: channelEvents.id })
    if (!inserted) return { status: "duplicate" }

    const applied = await this.applyEvent(channel.id, code, inserted.id, event)
    if (applied === "parked") {
      reply.status(202)
      return { status: "parked" }
    }

    // An earlier cancel/modify may have arrived before reservation.created.
    // Replay it before acknowledging the create, so the caller sees final state.
    if (event.event_type === "reservation.created") {
      const parked = await this.db.select({ id: channelEvents.id, eventId: channelEvents.eventId, payload: channelEvents.payload })
        .from(channelEvents)
        .where(and(
          eq(channelEvents.channelId, channel.id),
          eq(channelEvents.status, "pending"),
          sql`${channelEvents.payload}->'payload'->>'external_ref' = ${event.payload.external_ref}`,
        ))
        .orderBy(asc(channelEvents.receivedAt))
      for (const pending of parked) {
        const pendingEvent = channelEvent.parse(pending.payload)
        const outcome = await this.applyEvent(channel.id, code, pending.id, pendingEvent)
        if (outcome === "parked") continue
      }
    }
    return { status: applied === "ignored" ? "ignored" : "applied" }
  }

  private async applyEvent(channelId: number, channelCode: string, storedEventId: number, event: ChannelEvent): Promise<"applied" | "ignored" | "parked"> {
    const ref = event.payload.external_ref
    const [existing] = await this.db.select().from(bookings).where(and(
      eq(bookings.channelId, channelId), eq(bookings.externalRef, ref),
    ))

    if (!existing && event.event_type !== "reservation.created") return "parked"

    let outcome: "applied" | "ignored" = "applied"
    if (event.event_type === "reservation.created") {
      if (!existing) {
        const [property] = await this.db.select().from(properties).limit(1)
        if (!property) throw new DomainError("property_missing", "No property configured", 500)
        const [roomType] = await this.db.select().from(roomTypes).where(and(
          eq(roomTypes.propertyId, property.id), eq(roomTypes.code, event.payload.room_type_code),
        ))
        if (!roomType) throw new DomainError("room_type_not_found", "Room category not found", 404)
        await this.bookingsService.createBooking({
          roomTypeId: roomType.id,
          checkIn: event.payload.check_in,
          checkOut: event.payload.check_out,
          source: "channel",
          hold: event.payload.hold ?? false,
          adults: event.payload.adults ?? 1,
          children: event.payload.children ?? 0,
          guest: event.payload.guest,
        }, undefined, channelCode, ref)
      }
    } else if (!existing) {
      return "parked"
    } else if (event.event_type === "reservation.cancelled") {
      if (existing.status === "cancelled" || existing.status === "checked_out" || existing.status === "no_show") {
        outcome = "ignored"
      } else {
        await this.bookingsService.transition(existing.id, "cancel", "channel cancellation")
      }
    } else {
      const changed = await this.bookingsService.modifyChannelBooking(existing.id, event.payload.check_in, event.payload.check_out)
      if (!changed) outcome = "ignored"
    }

    await this.db.update(channelEvents).set({
      status: "processed",
      error: outcome === "ignored" ? "ignored_stale_event" : null,
      processedAt: new Date(),
    }).where(eq(channelEvents.id, storedEventId))
    return outcome
  }
}
