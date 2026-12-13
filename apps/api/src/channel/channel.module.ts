import { Module } from "@nestjs/common"
import { ChannelController } from "./channel.controller"
import { BookingsModule } from "../bookings/bookings.module"

@Module({ imports: [BookingsModule], controllers: [ChannelController] })
export class ChannelModule {}
