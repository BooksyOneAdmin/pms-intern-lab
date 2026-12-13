import { sql } from "drizzle-orm"
import { addDays, todayIn } from "@pms/domain"
import { createDatabase } from "./client"
import {
  bookingEvents,
  bookings,
  channels,
  guests,
  properties,
  roomBlocks,
  roomTypes,
  rooms,
} from "./schema"

const url = process.env.DATABASE_URL ?? "postgres://pms:pms@localhost:5433/pms"
const tz = process.env.PROPERTY_TZ ?? "Asia/Kolkata"

const GUESTS = [
  ["Asha Menon", "asha.menon@example.com", "+91 98450 10001"],
  ["Ravi Iyer", "ravi.iyer@example.com", "+91 98450 10002"],
  ["Lena Fischer", "lena.fischer@example.com", "+49 151 2000003"],
  ["Marcus Cole", "marcus.cole@example.com", "+44 7700 900004"],
  ["Priya Nair", "priya.nair@example.com", "+91 98450 10005"],
  ["Tomás Duarte", "tomas.duarte@example.com", "+351 912 000006"],
  ["Hana Sato", "hana.sato@example.com", "+81 90 0000 0007"],
  ["Ben Okafor", "ben.okafor@example.com", "+234 802 000 0008"],
  ["Sofia Rossi", "sofia.rossi@example.com", "+39 333 000 0009"],
  ["Daniel Kim", "daniel.kim@example.com", "+82 10 0000 0010"],
  ["Aarav Sharma", "aarav.sharma@example.com", "+91 98450 10011"],
  ["Meera Krishnan", "meera.k@example.com", "+91 98450 10012"],
] as const

export async function seed(url = process.env.DATABASE_URL ?? "postgres://pms:pms@localhost:5433/pms") {
  const { db, client } = createDatabase(url, { max: 1 })
  const today = todayIn(tz)
  const d = (n: number) => addDays(today, n)

  try {
    await db.transaction(async (tx) => {
      // Idempotent: wipe demo data and restart ids, so roomTypeId=1|2|3 is
      // stable across reseeds (the UI and the demo script depend on it).
      await tx.execute(sql`
        TRUNCATE TABLE booking_events, room_blocks, bookings, rooms, room_types,
                       guests, channels, properties, channel_events, sync_log, idempotency_keys
        RESTART IDENTITY CASCADE
      `)

      const [property] = await tx
        .insert(properties)
        .values({ code: "HARBOUR", name: "Harbour House", timezone: tz, currency: "INR" })
        .returning()

      const types = await tx
        .insert(roomTypes)
        .values([
          { propertyId: property.id, code: "STANDARD", name: "Standard", capacity: 2, baseRateCents: 450000 },
          { propertyId: property.id, code: "DELUXE", name: "Deluxe", capacity: 3, baseRateCents: 720000 },
          { propertyId: property.id, code: "SUITE", name: "Suite", capacity: 4, baseRateCents: 1200000 },
        ])
        .returning()

      const typeByCode = Object.fromEntries(types.map((t) => [t.code, t]))

      const roomRows = [
        ...Array.from({ length: 10 }, (_, i) => ({
          propertyId: property.id,
          roomTypeId: typeByCode["STANDARD"]!.id,
          number: String(101 + i),
          floor: 1,
          status: "in_service",
        })),
        ...Array.from({ length: 6 }, (_, i) => ({
          propertyId: property.id,
          roomTypeId: typeByCode["DELUXE"]!.id,
          number: String(201 + i),
          floor: 2,
          status: "in_service",
        })),
        ...Array.from({ length: 4 }, (_, i) => ({
          propertyId: property.id,
          roomTypeId: typeByCode["SUITE"]!.id,
          number: String(301 + i),
          floor: 3,
          status: "in_service",
        })),
      ]
      roomRows[9]!.status = "out_of_order" // 110

      const roomInserts = await tx.insert(rooms).values(roomRows).returning()
      const roomByNumber = Object.fromEntries(roomInserts.map((r) => [r.number, r]))

      const channelRows = await tx
        .insert(channels)
        .values([
          { code: "direct", name: "Direct / front desk" },
          { code: "walkin", name: "Walk-in" },
          { code: "booking_com", name: "Booking.com (mock)" },
        ])
        .returning()
      const channelByCode = Object.fromEntries(channelRows.map((c) => [c.code, c]))

      const guestRows = await tx
        .insert(guests)
        .values(GUESTS.map(([name, email, phone]) => ({ name, email, phone })))
        .returning()

      const stay = (
        roomNumber: string,
        nights: [number, number],
        status: string,
        channelCode: string,
        guestIndex: number,
        extra: Record<string, unknown> = {},
      ) => ({
        propertyId: property.id,
        roomId: roomByNumber[roomNumber]!.id,
        roomTypeId: roomByNumber[roomNumber]!.roomTypeId,
        guestId: guestRows[guestIndex]!.id,
        channelId: channelByCode[channelCode]!.id,
        checkIn: d(nights[0]),
        checkOut: d(nights[1]),
        status,
        rateCents: 450000,
        ...extra,
      })

      const bookingRows = await tx
        .insert(bookings)
        .values([
          stay("101", [-2, 1], "checked_in", "walkin", 0),
          stay("102", [-1, 2], "confirmed", "booking_com", 1, { externalRef: "BC-1001" }),
          stay("103", [2, 4], "confirmed", "direct", 2),
          stay("104", [-5, -3], "checked_out", "walkin", 3),
          stay("105", [5, 7], "cancelled", "booking_com", 4, { externalRef: "BC-1002" }),
          stay("106", [8, 10], "confirmed", "direct", 5),
          // same-day turnaround pair: checkout on d+10, check-in on d+10 — legal
          stay("106", [10, 12], "confirmed", "booking_com", 6, { externalRef: "BC-1003" }),
          stay("107", [-6, -4], "no_show", "booking_com", 7, { externalRef: "BC-1004" }),
          stay("201", [0, 3], "confirmed", "booking_com", 8, { externalRef: "BC-1005" }),
          stay("202", [3, 6], "confirmed", "direct", 9),
          stay("203", [9, 11], "confirmed", "walkin", 10),
          stay("301", [1, 4], "confirmed", "direct", 11),
          stay("302", [6, 10], "hold", "booking_com", 2, {
            externalRef: "BC-1006",
            holdExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
          }),
        ])
        .returning()

      await tx.insert(bookingEvents).values(
        bookingRows.map((b) => ({
          bookingId: b.id,
          propertyId: property.id,
          type: "created",
          actor: "seed",
          payload: { status: b.status },
        })),
      )

      await tx.insert(roomBlocks).values([
        {
          roomId: roomByNumber["303"]!.id,
          startsOn: d(2),
          endsOn: d(5),
          reason: "Deep clean",
          createdBy: "housekeeping",
        },
        {
          roomId: roomByNumber["304"]!.id,
          startsOn: d(12),
          endsOn: d(14),
          reason: "Maintenance",
          createdBy: "maintenance",
        },
      ])

      console.log(
        `[db] seeded: 1 property, ${types.length} categories, ${roomInserts.length} rooms, ` +
          `${bookingRows.length} bookings, 2 blocks (today ${today} ${tz})`,
      )
    })
  } finally {
    await client.end()
  }
}
