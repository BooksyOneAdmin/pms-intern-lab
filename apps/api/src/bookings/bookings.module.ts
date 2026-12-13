import { Module } from "@nestjs/common"
import { AvailabilityService } from "./availability.service"
import { BookingService } from "./booking.service"
import { BookingsController } from "./bookings.controller"

@Module({
  controllers: [BookingsController],
  providers: [BookingService, AvailabilityService],
  exports: [BookingService],
})
export class BookingsModule {}
