import { createHmac, randomUUID } from "node:crypto"
import cors from "@fastify/cors"
import Fastify from "fastify"
import { addDays, todayIn } from "@pms/domain"

const PORT = Number(process.env.MOCK_CHANNEL_PORT ?? 4100)
const API_URL = process.env.API_URL ?? "http://localhost:4000"
const SECRET = process.env.CHANNEL_WEBHOOK_SECRET ?? "dev-shared-secret"
const TZ = process.env.PROPERTY_TZ ?? "Asia/Kolkata"

interface Push {
  at: string
  scenario: string
  eventId: string
  status: number
  body: unknown
}

const outbox: Push[] = []

const d = (n: number) => addDays(todayIn(TZ), n)

function event(
  type: "reservation.created" | "reservation.modified" | "reservation.cancelled",
  ref: string,
  opts: { from?: string; to?: string; roomType?: string; eventId?: string } = {},
) {
  return {
    event_id: opts.eventId ?? `evt-${randomUUID().slice(0, 8)}`,
    event_type: type,
    occurred_at: new Date().toISOString(),
    payload: {
      external_ref: ref,
      room_type_code: opts.roomType ?? "STANDARD",
      check_in: opts.from ?? d(7),
      check_out: opts.to ?? d(9),
      guest: { name: "OTA Guest", email: `ota-${ref.toLowerCase()}@example.com` },
    },
  }
}

async function push(scenario: string, payload: unknown, opts: { badSignature?: boolean } = {}) {
  const raw = JSON.stringify(payload)
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = opts.badSignature
    ? "sha256=deadbeef"
    : `sha256=${createHmac("sha256", SECRET).update(`${timestamp}.${raw}`).digest("hex")}`

  const res = await fetch(`${API_URL}/webhooks/channel/booking_com`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-channel-timestamp": timestamp,
      "x-channel-signature": signature,
    },
    body: raw,
  })

  const body = await res.json().catch(() => null)
  const eventId = (payload as { event_id?: string }).event_id ?? "?"
  outbox.unshift({ at: new Date().toISOString(), scenario, eventId, status: res.status, body })
  outbox.splice(50)
  return { eventId, status: res.status, body }
}

const scenarios: Record<string, () => Promise<unknown>> = {
  new: async () => push("new", event("reservation.created", "BC-NEW-1")),

  duplicate: async () => {
    const evt = event("reservation.created", "BC-DUP-1")
    const first = await push("duplicate", evt)
    const second = await push("duplicate", evt)
    return { first, second }
  },

  "retry-storm": async () => {
    const evt = event("reservation.created", "BC-STORM-1")
    return Promise.all(Array.from({ length: 5 }, () => push("retry-storm", evt)))
  },

  "cancel-before-create": async () => {
    const ref = "BC-OOO-1"
    const cancelled = await push("cancel-before-create", event("reservation.cancelled", ref, { eventId: "e-cancel" }))
    const created = await push("cancel-before-create", event("reservation.created", ref, { eventId: "e-create" }))
    return { cancelled, created }
  },

  "modify-stale": async () => {
    const ref = "BC-STALE-1"
    const created = await push("modify-stale", event("reservation.created", ref, { eventId: "s1" }))
    const cancelled = await push("modify-stale", event("reservation.cancelled", ref, { eventId: "s2" }))
    const modified = await push(
      "modify-stale",
      event("reservation.modified", ref, { from: d(10), to: d(12), eventId: "s3" }),
    )
    return { created, cancelled, modified }
  },

  "burst-last-room": async () => ({
    results: await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        push("burst-last-room", event("reservation.created", `BC-BURST-${i + 1}`, { roomType: "SUITE" })),
      ),
    ),
  }),

  "same-day": async () => {
    const first = await push("same-day", event("reservation.created", "BC-TURN-1", { from: d(5), to: d(7) }))
    const second = await push("same-day", event("reservation.created", "BC-TURN-2", { from: d(7), to: d(9) }))
    return { first, second }
  },

  "invalid-dates": async () =>
    push("invalid-dates", event("reservation.created", "BC-BAD-1", { from: d(9), to: d(7) })),

  "bad-signature": async () =>
    push("bad-signature", event("reservation.created", "BC-SIG-1"), { badSignature: true }),

  "unknown-category": async () =>
    push("unknown-category", event("reservation.created", "BC-CAT-1", { roomType: "PENTHOUSE" })),
}

async function main() {
  const app = Fastify({ logger: { level: "warn" } })
  await app.register(cors, { origin: true, credentials: true })

  await app.get("/health", async () => ({ status: "ok", api: API_URL, scenarios: Object.keys(scenarios) }))

  await app.get("/scenarios", async () => Object.keys(scenarios))

  await app.get("/outbox", async () => outbox.slice(0, 20))

  await app.post("/simulate", async (request, reply) => {
    const body = (request.body ?? {}) as { scenario?: string }
    const scenario = body.scenario
    const run = scenario ? scenarios[scenario] : undefined
    if (!run) {
      return reply.status(400).send({ error: "unknown_scenario", available: Object.keys(scenarios) })
    }
    try {
      return await run()
    } catch (error) {
      return reply.status(502).send({ error: "channel_push_failed", message: String(error) })
    }
  })

  await app.listen({ port: PORT, host: "0.0.0.0" })
  console.log(`[mock-channel] http://localhost:${PORT} -> ${API_URL}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
