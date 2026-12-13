import { sql } from "drizzle-orm"
import {
  date,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core"

const auditColumns = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}

export const properties = pgTable(
  "properties",
  {
    id: serial("id").primaryKey(),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    timezone: varchar("timezone", { length: 64 }).notNull().default("Asia/Kolkata"),
    currency: varchar("currency", { length: 3 }).notNull().default("INR"),
    ...auditColumns,
  },
  (t) => [uniqueIndex("properties_code_uq").on(t.code)],
)

export const roomTypes = pgTable(
  "room_types",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    capacity: integer("capacity").notNull().default(2),
    baseRateCents: integer("base_rate_cents").notNull().default(0),
    ...auditColumns,
  },
  (t) => [uniqueIndex("room_types_code_uq").on(t.propertyId, t.code)],
)

export const rooms = pgTable(
  "rooms",
  {
    id: serial("id").primaryKey(),
    propertyId: integer("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    roomTypeId: integer("room_type_id")
      .notNull()
      .references(() => roomTypes.id, { onDelete: "restrict" }),
    number: varchar("number", { length: 16 }).notNull(),
    floor: integer("floor").notNull().default(1),
    /** in_service | out_of_order */
    status: varchar("status", { length: 24 }).notNull().default("in_service"),
    ...auditColumns,
  },
  (t) => [
    uniqueIndex("rooms_number_uq").on(t.propertyId, t.number),
    index("rooms_type_idx").on(t.roomTypeId),
  ],
)

export const guests = pgTable(
  "guests",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 160 }).notNull(),
    email: varchar("email", { length: 254 }),
    phone: varchar("phone", { length: 40 }),
    ...auditColumns,
  },
  (t) => [index("guests_email_idx").on(t.email)],
)

export const channels = pgTable(
  "channels",
  {
    id: serial("id").primaryKey(),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    ...auditColumns,
  },
  (t) => [uniqueIndex("channels_code_uq").on(t.code)],
)

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    propertyId: integer("property_id")
      .notNull()
      .references(() => properties.id, { onDelete: "cascade" }),
    roomId: integer("room_id").references(() => rooms.id, { onDelete: "restrict" }),
    roomTypeId: integer("room_type_id")
      .notNull()
      .references(() => roomTypes.id, { onDelete: "restrict" }),
    guestId: integer("guest_id")
      .notNull()
      .references(() => guests.id, { onDelete: "restrict" }),
    channelId: integer("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "restrict" }),
    /** OTA confirmation number. Unique per channel when present. */
    externalRef: varchar("external_ref", { length: 128 }),
    checkIn: date("check_in", { mode: "string" }).notNull(),
    checkOut: date("check_out", { mode: "string" }).notNull(),
    status: varchar("status", { length: 24 }).notNull().default("confirmed"),
    adults: integer("adults").notNull().default(1),
    children: integer("children").notNull().default(0),
    rateCents: integer("rate_cents").notNull().default(0),
    currency: varchar("currency", { length: 3 }).notNull().default("INR"),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    notes: text("notes"),
    version: integer("version").notNull().default(1),
    ...auditColumns,
  },
  (t) => [
    index("bookings_room_idx").on(t.roomId),
    index("bookings_dates_idx").on(t.checkIn, t.checkOut),
    uniqueIndex("bookings_channel_ref_uq")
      .on(t.channelId, t.externalRef)
      .where(sql`${t.externalRef} is not null`),
  ],
)

export const roomBlocks = pgTable(
  "room_blocks",
  {
    id: serial("id").primaryKey(),
    roomId: integer("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    endsOn: date("ends_on", { mode: "string" }).notNull(),
    reason: varchar("reason", { length: 160 }).notNull(),
    createdBy: varchar("created_by", { length: 80 }).notNull().default("system"),
    ...auditColumns,
  },
  (t) => [index("room_blocks_room_idx").on(t.roomId, t.startsOn)],
)

export const bookingEvents = pgTable(
  "booking_events",
  {
    id: serial("id").primaryKey(),
    bookingId: uuid("booking_id"),
    propertyId: integer("property_id").notNull(),
    type: varchar("type", { length: 32 }).notNull(),
    actor: varchar("actor", { length: 80 }).notNull().default("front-desk"),
    payload: jsonb("payload"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("booking_events_booking_idx").on(t.bookingId)],
)

export const channelEvents = pgTable(
  "channel_events",
  {
    id: serial("id").primaryKey(),
    channelId: integer("channel_id")
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    eventId: varchar("event_id", { length: 128 }).notNull(),
    eventType: varchar("event_type", { length: 64 }).notNull(),
    payload: jsonb("payload").notNull(),
    /** pending | processed | duplicate | rejected | failed */
    status: varchar("status", { length: 24 }).notNull().default("pending"),
    error: text("error"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("channel_events_unique").on(t.channelId, t.eventId)],
)

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    key: varchar("key", { length: 200 }).primaryKey(),
    scope: varchar("scope", { length: 80 }).notNull(),
    requestHash: varchar("request_hash", { length: 128 }).notNull(),
    responseStatus: integer("response_status").notNull(),
    responseBody: jsonb("response_body"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
)

export const syncLog = pgTable("sync_log", {
  id: serial("id").primaryKey(),
  propertyId: integer("property_id").notNull(),
  kind: varchar("kind", { length: 40 }).notNull(),
  detail: jsonb("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})
