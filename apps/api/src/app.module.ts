import "./load-env"
import { Module } from "@nestjs/common"
import { AdminModule } from "./admin/admin.module"
import { BookingsModule } from "./bookings/bookings.module"
import { ChannelModule } from "./channel/channel.module"
import { DbModule } from "./db.module"
import { HealthModule } from "./health/health.module"
import { RoomsModule } from "./rooms/rooms.module"

@Module({
  imports: [DbModule, HealthModule, BookingsModule, ChannelModule, RoomsModule, AdminModule],
})
export class AppModule {}
