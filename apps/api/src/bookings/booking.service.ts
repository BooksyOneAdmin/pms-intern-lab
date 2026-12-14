import { Inject, Injectable, Logger } from "@nestjs/common"
import { and, desc, eq, inArray, or, sql } from "drizzle-orm"
import type { CreateBookingInput } from "@pms/contracts"
import type { Database } from "@pms/db"
import {
  bookingEvents,
  bookings,
  channels,
  guests,
  properties,
  roomBlocks,
  roomTypes,
  rooms,
} from "@pms/db"
import { nightsBetween, overlaps } from "@pms/domain"
import { occupyingStatuses } from "@pms/domain"
import { DomainError } from "../common/domain-error"
import { DRIZZLE } from "../db.module"

/** Postgres exclusion_violation. Drizzle may wrap the driver error in `cause`. */
function isExclusionViolation(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } }
  return err?.code === "23P01" || err?.cause?.code === "23P01"
}

@Injectable()
export class BookingService {
  private readonly logger = new Logger(BookingService.name)

  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  /**
   * D3 fix: no "check, then insert" decision. We pick candidate rooms, then try
   * to INSERT inside a transaction. The bookings_no_overlap constraint is the
   * single authority: if two requests race for the same room, one insert wins
   * and the other raises 23P01, which we turn into the next candidate room or,
   * if none is left, a 409. The booking row and its audit event are written in
   * the same transaction, so they commit or roll back together.
   */
  async createBooking(input: CreateBookingInput) {
    const property = await this.property()

    const channelCode = input.source === "walkin"
  ? "WALK_IN"
  : input.source
