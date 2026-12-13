import { Controller, Get, Inject } from "@nestjs/common"
import { sql } from "drizzle-orm"
import type { Database } from "@pms/db"
import { todayIn } from "@pms/domain"
import { DRIZZLE } from "../db.module"

@Controller()
export class HealthController {
  constructor(@Inject(DRIZZLE) private readonly db: Database) {}

  @Get("health")
  async health() {
    const started = Date.now()
    const [row] = await this.db.execute<{ ok: number }>(sql`select 1 as ok`)
    return {
      status: "ok",
      db: row?.ok === 1 ? "up" : "unknown",
      dbLatencyMs: Date.now() - started,
      propertyToday: todayIn(process.env.PROPERTY_TZ ?? "Asia/Kolkata"),
      at: new Date().toISOString(),
    }
  }
}
