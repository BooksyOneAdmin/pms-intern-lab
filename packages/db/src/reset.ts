import "./load-env"
import path from "node:path"
import { migrate } from "drizzle-orm/postgres-js/migrator"
import { createDatabase } from "./client"
import { seed } from "./seed-data"

const url = process.env.DATABASE_URL ?? "postgres://pms:pms@localhost:5433/pms"

async function main() {
  const { db, client } = createDatabase(url, { max: 1 })
  try {
    console.log("[db] dropping schema public")
    await client.unsafe("drop schema if exists public cascade; create schema public;")
    await migrate(db, { migrationsFolder: path.join(__dirname, "..", "drizzle") })
    console.log("[db] migrations complete")
  } finally {
    await client.end()
  }
  await seed()
  console.log("[db] reset complete")
}

main().catch((error) => {
  console.error("[db] reset failed", error)
  process.exitCode = 1
})
