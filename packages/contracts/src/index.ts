import { z } from "zod"

/** ISO calendar date, property-local. Never a timestamp: PMS dates are days. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, "expected a real calendar date")

export const bookingStatuses = [
  "hold",
  "confirmed",
  "checked_in",
  "checked_out",
  "cancelled",
  "no_show",
] as const
export const bookingStatus = z.enum(bookingStatuses)
export type BookingStatus = z.infer<typeof bookingStatus>

export const bookingSources = ["walkin", "reservation", "channel"] as const
export const bookingSource = z.enum(bookingSources)
export type BookingSource = z.infer<typeof bookingSource>

export const stayRange = z.object({ from: isoDate, to: isoDate })
export type StayRange = z.infer<typeof stayRange>

const guestInput = z.object({
  name: z.string().trim().min(1).max(160),
  email: z.string().trim().email().max(254).optional(),
  phone: z.string().trim().min(3).max(40).optional(),
})

/**
 * NOTE (task D2): this schema checks types only.
 * It does not enforce checkOut > checkIn, the booking horizon, or the max stay.
 * Add those rules — and return 422, not 500 — before the service touches the DB.
 */
export const createBookingInput = z.object({
  roomTypeId: z.number().int().positive(),
  checkIn: isoDate,
  checkOut: isoDate,
  source: bookingSource,
  hold: z.boolean().default(false),
  adults: z.number().int().min(1).max(10).default(1),
  children: z.number().int().min(0).max(10).default(0),
  notes: z.string().trim().max(2000).optional(),
  guest: guestInput,
})
export type CreateBookingInput = z.infer<typeof createBookingInput>

export const listBookingsQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  status: bookingStatus.optional(),
})

export const availabilityQuery = z.object({
  roomTypeId: z.coerce.number().int().positive(),
  from: isoDate,
  to: isoDate,
})

export const bookingEventTypes = [
  "created",
  "confirmed",
  "modified",
  "cancelled",
  "checked_in",
  "checked_out",
  "no_show",
  "rejected",
] as const
export type BookingEventType = (typeof bookingEventTypes)[number]

export interface ApiProblem {
  error: string
  message: string
  details?: unknown
}

/* ------------------------------------------------------------------ */
/* Channel manager (mock OTA)                                          */
/* ------------------------------------------------------------------ */

export const channelEventTypes = [
  "reservation.created",
  "reservation.modified",
  "reservation.cancelled",
] as const
export type ChannelEventType = (typeof channelEventTypes)[number]

/** The OTA payload. `external_ref` is the OTA's confirmation number. */
export const channelReservation = z.object({
  external_ref: z.string().min(1).max(128),
  room_type_code: z.string().min(1).max(32),
  check_in: isoDate,
  check_out: isoDate,
  guest: guestInput,
  adults: z.number().int().min(1).max(10).optional(),
  children: z.number().int().min(0).max(10).optional(),
  hold: z.boolean().optional(),
})
export type ChannelReservation = z.infer<typeof channelReservation>

export const channelEvent = z.object({
  event_id: z.string().min(1).max(128),
  event_type: z.enum(channelEventTypes),
  /** ISO-8601 instant the OTA says the event happened. Not a booking date. */
  occurred_at: z.string().min(1),
  payload: channelReservation,
})
export type ChannelEvent = z.infer<typeof channelEvent>

/* ------------------------------------------------------------------ */
/* Front-desk actions                                                  */
/* ------------------------------------------------------------------ */

/** Fixed business constants. Do not invent different numbers. */
export const MAX_STAY_NIGHTS = 30
export const MAX_BOOKING_HORIZON_DAYS = 365
export const HOLD_TTL_MINUTES = 30

export const bookingActions = ["confirm", "cancel", "check-in", "check-out", "no-show"] as const
export const bookingAction = z.enum(bookingActions)
export type BookingAction = z.infer<typeof bookingAction>

export const transitionInput = z.object({
  reason: z.string().trim().max(500).optional(),
})

export const createBlockInput = z.object({
  roomId: z.number().int().positive(),
  startsOn: isoDate,
  endsOn: isoDate,
  reason: z.string().trim().min(1).max(160),
})
export type CreateBlockInput = z.infer<typeof createBlockInput>
