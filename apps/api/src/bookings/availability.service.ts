import { Inject, Injectable } from "@nestjs/common"
import { and, eq, inArray } from "drizzle-orm"
import { addDays, eachNight, overlaps } from "@pms/domain"
import type { Database } from "@pms/db"
import { bookings, properties, roomBlocks, rooms, roomTypes } from "@pms/db"
import { occupyingStatuses } from "@pms/domain"
import { DRIZZLE } from "../db.module"
import { DomainError } from "../common/domain-error"

export interface DayAvailability {
  date: string
  total: number
  available: number
}

@Injectable()
export class AvailabilityService {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  async forRange(roomTypeId: number, from: string, to: string): Promise<DayAvailability[]> {
    return this.db.transaction(async (tx) => {
      const [property] = await tx.select({ id: properties.id }).from(properties).limit(1)
      if (!property) return []
      const [type] = await tx.select({ id: roomTypes.id }).from(roomTypes).where(and(
        eq(roomTypes.id, roomTypeId), eq(roomTypes.propertyId, property.id),
      ))
      if (!type) {
        throw new DomainError("room_type_not_found", "Room category not found", 404)
      }

      // Share-lock inventory rows so availability waits for in-flight booking or
      // maintenance transactions that hold update locks, then reads their commit.
      const candidates = await tx.select({ id: rooms.id }).from(rooms).where(and(
        eq(rooms.propertyId, property.id), eq(rooms.roomTypeId, roomTypeId), eq(rooms.status, "in_service"),
      )).orderBy(rooms.id).for("share")
      const ids = candidates.map((candidate) => candidate.id)
      if (!ids.length) return []

      const [stays, blocks] = await Promise.all([
        tx.select({
          roomId: bookings.roomId, checkIn: bookings.checkIn, checkOut: bookings.checkOut,
          status: bookings.status, holdExpiresAt: bookings.holdExpiresAt,
        }).from(bookings).where(and(inArray(bookings.roomId, ids), inArray(bookings.status, occupyingStatuses))),
        tx.select({ roomId: roomBlocks.roomId, startsOn: roomBlocks.startsOn, endsOn: roomBlocks.endsOn })
          .from(roomBlocks).where(inArray(roomBlocks.roomId, ids)),
      ])

      const now = new Date()
      return eachNight(from, to).map((night) => {
        const day = { from: night, to: addDays(night, 1) }
        const busy = new Set<number>()
        for (const stay of stays) {
          if (stay.roomId === null) continue
          if (stay.status === "hold" && stay.holdExpiresAt && stay.holdExpiresAt <= now) continue
          if (overlaps(day, { from: stay.checkIn, to: stay.checkOut })) busy.add(stay.roomId)
        }
        for (const block of blocks) {
          if (overlaps(day, { from: block.startsOn, to: block.endsOn })) busy.add(block.roomId)
        }
        return { date: night, total: ids.length, available: Math.max(0, ids.length - busy.size) }
      })
    })
  }
}
