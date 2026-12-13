import "./load-env"
import { seed } from "./seed-data"

seed().catch((error) => {
  console.error("[db] seed failed", error)
  process.exitCode = 1
})
