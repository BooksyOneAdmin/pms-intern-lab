# Booking tasks

Every item below is one hidden acceptance test. The three marked **seeded** are
already wrong in the base — reproduce them with `pnpm demo` before changing
anything.

## Fixed constants

These are the numbers the acceptance tests use. Import them from
`@pms/contracts`; do not invent your own.

| Constant | Value | Meaning |
|---|---|---|
| `MAX_STAY_NIGHTS` | 30 | longer stays are rejected with 422 |
| `MAX_BOOKING_HORIZON_DAYS` | 365 | check-in further out than this is 422 |
| `HOLD_TTL_MINUTES` | 30 | a hold expires this long after creation |

## HTTP contract

Routes you are expected to implement or complete:

| Route | Purpose |
|---|---|
| `POST /api/bookings` | create walk-in / reservation; honours `Idempotency-Key` |
| `POST /api/bookings/:id/:action` | `confirm`, `cancel`, `check-in`, `check-out`, `no-show` |
| `POST /api/room-blocks` | maintenance block; 409 if it overlaps a stay |
| `POST /webhooks/channel/:channel` | signed OTA event |
| `GET /api/availability` | per-night availability (already wired) |

Channel webhook responses — the mock OTA and the tests rely on exactly these:

| Situation | Status | Body |
|---|---|---|
| event applied | 200 | `{ "status": "applied" }` |
| duplicate `event_id` | 200 | `{ "status": "duplicate" }` |
| event for a booking that does not exist yet | 202 | `{ "status": "parked" }` |
| event ignored (stale modification) | 200 | `{ "status": "ignored" }` |
| sold out / room unavailable | 409 | `{ "error": "sold_out" }` |
| missing or bad signature | 401 | `{ "error": "invalid_signature" }` |

A parked event is replayed **synchronously**: by the time the
`reservation.created` request returns, earlier parked events for that
`external_ref` have been applied (or explicitly ignored).

Webhook headers: `x-channel-timestamp` (unix seconds) and
`x-channel-signature: sha256=<hmac>` over `` `${timestamp}.${rawBody}` `` with
`CHANNEL_WEBHOOK_SECRET`.

## Seeded defects (find these first)

| Id | File | Symptom today |
|---|---|---|
| D1 | `packages/domain/src/stay.ts` | `overlaps()` is inclusive at both ends, so a checkout day still counts as occupied. `pnpm test` is red because of it. |
| D2 | `apps/api/src/bookings/bookings.controller.ts` | body is validated for shape only: inverted dates reach Postgres (500) and a zero-night stay is accepted (201). |
| D3 | `apps/api/src/bookings/booking.service.ts` | availability is checked, then inserted, with no transaction and no lock. Concurrent requests collide on the exclusion constraint and surface as 500 instead of 409. |

## Rules that are not negotiable

- The `bookings_no_overlap` and `room_blocks_no_overlap` constraints stay.
  Do not drop them, disable them, or write around them.
- A stay is `[check_in, check_out)`. Checkout day is free for the next guest.
- Dates are calendar days in the property timezone, never UTC instants.
- 409 for a conflict, 422 for bad input. A guest action must never produce 500.
- Every state change appends a `booking_events` row.

## The list

| # | Issue | Required behaviour |
|---|---|---|
| 1 | Overlapping stay on one room | 409 `room_unavailable`, never 500 |
| 2 | Two concurrent requests, same room | exactly one confirmed |
| 3 | Channel burst for the last room | one wins, the rest get 409 `sold_out` |
| 4 | Duplicate channel delivery (same `event_id`) | one row, 200 `{status:"duplicate"}` |
| 5 | Retry storm ×5 | no side effects |
| 6 | `cancel` arrives before `create` | parked (202) and replayed synchronously; final state cancelled |
| 7 | Stale modification on a cancelled booking | 200 `{status:"ignored"}`, not resurrected |
| 8 | Same-day turnaround | **allowed** |
| 9 | Inverted / zero-night / past dates | 422 with field errors |
| 10 | Stay longer than `MAX_STAY_NIGHTS` or beyond `MAX_BOOKING_HORIZON_DAYS` | 422 |
| 11 | Confirming an expired hold via `POST /api/bookings/:id/confirm` | 409, room released |
| 12 | Double cancel / double check-in | idempotent or 409, never corrupt |
| 13 | Illegal state transitions | 409 listing allowed transitions |
| 14 | Duplicate guest from a channel | dedupe on email/phone |
| 15 | Booking vs maintenance block | refused in both directions |
| 16 | Unknown or foreign `roomTypeId` (property is implicit: one property) | 404, no leak |
| 17 | "Today" across timezones | property-local, not UTC |
| 18 | Repeated `Idempotency-Key` on `POST /api/bookings` | same booking back (API-level; UI wiring is not graded) |
| 19 | Availability endpoint vs booking engine | never advertises a phantom room |
| 20 | Audit trail | every transition writes `booking_events` |

## NOTES.md

Answer these four questions explicitly, in your own words, with reference to
your diff:

1. Why is `SELECT ... FOR UPDATE` not enough when you are choosing a free room?
2. What happens if the process crashes between inserting the `bookings` row and
   the `booking_events` row?
3. How does a stale hold get released if no cron job runs?
4. If your service already checks availability, why is the exclusion constraint
   still necessary?
