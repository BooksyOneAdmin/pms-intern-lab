import { Controller, Get, Inject } from "@nestjs/common"
import { asc, eq } from "drizzle-orm"
import type { Database } from "@pms/db"
import { properties, roomTypes, rooms } from "@pms/db"
import { DRIZZLE } from "../db.module"

@Controller("api")
export class RoomsController {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /** Read-only inventory for the bookings board. */
  @Get("rooms")
  async list() {
    const [property] = await this.db.select().from(properties).limit(1)
    const types = await this.db.select().from(roomTypes).orderBy(asc(roomTypes.id))
    const inventory = await this.db
      .select({
        id: rooms.id,
        number: rooms.number,
        floor: rooms.floor,
        status: rooms.status,
        roomTypeId: rooms.roomTypeId,
        roomTypeCode: roomTypes.code,
        roomTypeName: roomTypes.name,
        capacity: roomTypes.capacity,
      })
      .from(rooms)
      .innerJoin(roomTypes, eq(rooms.roomTypeId, roomTypes.id))
      .orderBy(asc(rooms.number))

    return { property, roomTypes: types, rooms: inventory }
  }
}
