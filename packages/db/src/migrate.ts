import "./load-env"
import path from "node:path"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import { createDatabase } from "./client"

const url = process.env.DATABASE_URL ?? "postgres://pms:pms@localhost:5433/pms"

async function main() {
  const { db, client } = createDatabase(url, { max: 1 })
  try {
    console.log(`[db] migrating ${url.replace(/:\/\/.*@/, "://***@")}`)
    await migrate(db, { migrationsFolder: path.join(__dirname, "..", "drizzle") })
    console.log("[db] migrations complete")
  } finally {
    await client.end()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error("[db] migration failed", error)
    process.exitCode = 1
  })
}
