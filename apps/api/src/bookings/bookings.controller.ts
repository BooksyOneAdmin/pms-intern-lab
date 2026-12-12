
import { Body, Controller, Get, Inject, Param, Post, Query } from "@nestjs/common"
import {
  availabilityQuery,
  createBookingInput,
  listBookingsQuery,
  MAX_STAY_NIGHTS,
  MAX_BOOKING_HORIZON_DAYS,
} from "@pms/contracts"
import { addDays, nightsBetween, todayIn } from "@pms/domain"
import { DomainError } from "../common/domain-error"
import { AvailabilityService } from "./availability.service"
import { BookingService } from "./booking.service"

@Controller("api")
export class BookingsController {
  constructor(
    @Inject(BookingService) private readonly bookings: BookingService,
    @Inject(AvailabilityService) private readonly availability: AvailabilityService,
  ) {}

  @Post("bookings")
  async create(@Body() body: unknown) {
    const input = createBookingInput.parse(body)

    const timeZone = process.env.PROPERTY_TZ ?? "Asia/Kolkata"
    const today = todayIn(timeZone)
    const maxDate = addDays(today, MAX_BOOKING_HORIZON_DAYS)

    if (input.checkOut <= input.checkIn) {
      throw new DomainError(
        "validation_error",
        "Check-out must be after check-in",
        422,
      )
    }

    if (input.checkIn < today) {
      throw new DomainError(
        "validation_error",
        "Check-in cannot be in the past",
        422,
      )
    }

    if (nightsBetween(input.checkIn, input.checkOut) > MAX_STAY_NIGHTS) {
      throw new DomainError(
        "validation_error",
        `Stay cannot exceed ${MAX_STAY_NIGHTS} nights`,
        422,
      )
    }

    if (input.checkIn > maxDate) {
      throw new DomainError(
        "validation_error",
        `Check-in cannot be more than ${MAX_BOOKING_HORIZON_DAYS} days ahead`,
        422,
      )
    }

    return this.bookings.createBooking(input)
  }

  @Post("bookings/:id/:action")
  async action(@Param("id") _id: string, @Param("action") action: string) {
    throw new DomainError("not_implemented", `Booking action '${action}' is not implemented yet`, 501)
  }

  @Post("room-blocks")
  async createBlock(@Body() _body: unknown) {
    throw new DomainError("not_implemented", "Room blocks are not implemented yet", 501)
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
