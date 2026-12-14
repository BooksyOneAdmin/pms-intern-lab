import { Body, Controller, Get, Inject, Param, Post, Query } from "@nestjs/common"
import {
  availabilityQuery,
  createBookingInput,
  listBookingsQuery,
  MAX_BOOKING_HORIZON_DAYS,
  MAX_STAY_NIGHTS,
} from "@pms/contracts"
import { DomainError } from "../common/domain-error"
import { AvailabilityService } from "./availability.service"
import { BookingService } from "./booking.service"

const dayNumber = (d: string) =>
  Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86_400_000

const todayInProperty = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: process.env.PROPERTY_TZ ?? "Asia/Kolkata",
  }).format(new Date())

@Controller("api")
export class BookingsController {
  constructor(
    @Inject(BookingService) private readonly bookings: BookingService,
    @Inject(AvailabilityService) private readonly availability: AvailabilityService,
  ) {}

  @Post("bookings")
  async create(@Body() body: unknown) {
    const parsed = createBookingInput.safeParse(body)

    if (!parsed.success) {
      throw new DomainError("validation_failed", "Invalid booking request", 422, {
        fields: parsed.error.issues.map((i) => ({
          field: i.path.join("."),
          message: i.message,
        })),
      })
    }

    const input = parsed.data
    const nights = dayNumber(input.checkOut) - dayNumber(input.checkIn)
    const daysAhead = dayNumber(input.checkIn) - dayNumber(todayInProperty())

    const fields: { field: string; message: string }[] = []

    if (nights <= 0) {
      fields.push({ field: "checkOut", message: "checkOut must be after checkIn" })
    }

    if (nights > MAX_STAY_NIGHTS) {
      fields.push({
        field: "checkOut",
        message: `stay cannot exceed ${MAX_STAY_NIGHTS} nights`,
      })
    }

    if (daysAhead < 0) {
      fields.push({ field: "checkIn", message: "checkIn cannot be in the past" })
    }

    if (daysAhead > MAX_BOOKING_HORIZON_DAYS) {
      fields.push({
        field: "checkIn",
        message: `checkIn cannot be more than ${MAX_BOOKING_HORIZON_DAYS} days ahead`,
      })
    }

    if (fields.length > 0) {
      throw new DomainError("validation_failed", "Invalid booking dates", 422, {
        fields,
      })
    }

    return this.bookings.createBooking(input)
  }

  @Post("bookings/:id/:action")
  async action(
    @Param("id") id: string,
    @Param("action") action: string,
    @Body() body: { reason?: string } = {},
  ) {
    const validActions = [
      "confirm",
      "cancel",
      "check-in",
      "check-out",
      "no-show",
    ] as const

    if (!validActions.includes(action as (typeof validActions)[number])) {
      throw new DomainError("invalid_action", "Unknown booking action", 422)
    }

    return this.bookings.transition(
      id,
      action as (typeof validActions)[number],
      body?.reason,
    )
  }

  @Post("room-blocks")
  async createBlock(@Body() _body: unknown) {
    throw new DomainError(
      "not_implemented",
      "Room blocks are not implemented yet",
      501,
    )
  }

  @Get("bookings")
  async list(@Query() query: unknown) {
    return this.bookings.list(listBookingsQuery.parse(query))
  }

  @Get("availability")
  async availabilityFor(@Query() query: unknown) {
    const q = availabilityQuery.parse(query)
    return this.availability.forRange(q.roomTypeId, q.from, q.to)
  }
}
