import { Body, Controller, Get, Headers, Inject, Param, Post, Query } from "@nestjs/common"
import {
  availabilityQuery,
  bookingAction,
  createBlockInput,
  createBookingInput,
  listBookingsQuery,
  transitionInput,
} from "@pms/contracts"
import { AvailabilityService } from "./availability.service"
import { BookingService } from "./booking.service"

@Controller("api")
export class BookingsController {
  constructor(
    @Inject(BookingService) private readonly bookings: BookingService,
    @Inject(AvailabilityService) private readonly availability: AvailabilityService,
  ) {}

  /**
   * Seeded defect D2 (TASKS.md, hidden test #9):
   * the body is parsed for *shape* only. checkOut <= checkIn, past dates,
   * zero-night stays and the booking horizon are all accepted here and only
   * fail later inside Postgres — as a 500.
   */
  @Post("bookings")
  async create(@Body() body: unknown, @Headers("idempotency-key") idempotencyKey?: string) {
    const input = createBookingInput.parse(body)
    return this.bookings.createBooking(input, idempotencyKey)
  }

  @Post("bookings/:id/:action")
  async action(
    @Param("id") id: string,
    @Param("action") action: string,
    @Body() body: unknown,
  ) {
    const parsedAction = bookingAction.parse(action)
    const input = transitionInput.parse(body ?? {})
    return this.bookings.transition(id, parsedAction, input.reason)
  }

  @Post("room-blocks")
  async createBlock(@Body() body: unknown) {
    const input = createBlockInput.parse(body)
    return this.bookings.createRoomBlock(input)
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
