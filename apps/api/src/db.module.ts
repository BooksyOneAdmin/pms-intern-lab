import { Global, Inject, Module, OnApplicationShutdown } from "@nestjs/common"
import { createDatabase, type Database } from "@pms/db"

export const DRIZZLE = "PMS_DRIZZLE"
export const PG_CLIENT = "PMS_PG_CLIENT"

type Bundle = ReturnType<typeof createDatabase>

class DbShutdown implements OnApplicationShutdown {
  constructor(@Inject(PG_CLIENT) private readonly bundle: Bundle) {}
  async onApplicationShutdown() {
    await this.bundle.client.end({ timeout: 5 })
  }
}

@Global()
@Module({
  providers: [
    {
      provide: PG_CLIENT,
      useFactory: (): Bundle =>
        createDatabase(process.env.DATABASE_URL ?? "postgres://pms:pms@localhost:5433/pms"),
    },
    {
      provide: DRIZZLE,
      inject: [PG_CLIENT],
      useFactory: (bundle: Bundle): Database => bundle.db,
    },
    DbShutdown,
  ],
  exports: [DRIZZLE, PG_CLIENT],
})
export class DbModule {}
