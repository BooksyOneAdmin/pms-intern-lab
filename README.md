# PMS intern lab

A small hotel PMS: rooms, categories, bookings, availability, a mocked channel
manager. PostgreSQL does the hard part — an exclusion constraint on
`daterange(check_in, check_out, '[)')` makes a double booking impossible.

Your job is everything the database cannot see.

## Run it

```bash
pnpm bootstrap      # postgres + install + migrate + seed
pnpm dev            # api :4000, bookings UI :5174, mock channel :4100
pnpm demo           # reproduce the three seeded defects
```

Open <http://localhost:5174>. Requires Node 22+ (24 recommended — see
`.nvmrc`), pnpm 12, Docker.

| Service | Port | What |
|---|---|---|
| API | 4000 | NestJS + Fastify |
| Web | 5174 | bookings board + test console |
| Mock channel | 4100 | fake OTA that signs and pushes webhooks |
| Postgres | 5433 | `pms` |

## What is where

| Path | What |
|---|---|
| `packages/domain` | stay/date math, booking state machine — **contains a seeded bug (D1)** |
| `packages/contracts` | zod schemas shared by API and web |
| `packages/db` | Drizzle schema, migrations, seed |
| `apps/api` | NestJS on Fastify. Bookings, availability, the channel webhook and room blocks are the exercise |
| `apps/web` | React bookings board + test console |
| `apps/mock-channel` | fake OTA: 10 scenarios, HMAC-signed webhooks |
| `scripts/demo.sh` | proves D1, D2, D3 are live |

## The three seeded defects

| Id | Where | Symptom |
|---|---|---|
| D1 | `packages/domain/src/stay.ts` | checkout day counts as occupied → same-day turnaround impossible |
| D2 | `apps/api/src/bookings/bookings.controller.ts` | inverted and zero-night stays accepted |
| D3 | `apps/api/src/bookings/booking.service.ts` | check-then-insert race → 500 instead of 409 |

`pnpm test` is **red on purpose**: two unit tests in `packages/domain` fail
until D1 is fixed. `TASKS.md` has the full list, the fixed constants, and the
webhook status matrix.

Two example API tests live in `apps/api/test/`. They boot the app in-process
and skip themselves if Postgres is not reachable; run them after
`pnpm bootstrap`.

## The test console

The right-hand panel drives the three inbound paths:

- **Walk-in / Reservation** — posts `/api/bookings` directly.
- **Mock channel manager** — each button asks the fake OTA on :4100 to sign and
  push a webhook; scenarios include duplicate delivery, retry storm,
  out-of-order cancel, stale modify and a burst for the last room.
- **Reset demo data** — reseeds the property.

Every call lands in the request log with its status code and response body.

## House rules

- The exclusion constraint stays. Do not drop it, disable it, or bypass it.
- Property dates are calendar days in `Asia/Kolkata`, never UTC timestamps.
- 409 for conflicts, 422 for bad input, never 500 for something a guest did.
