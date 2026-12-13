# Implementation notes

## Concurrency guarantees

### 1. Why `SELECT ... FOR UPDATE` on bookings is not enough

A query that locks only existing booking rows cannot lock an empty gap. If two
transactions both search for overlapping bookings and find none, there is no
booking row for either transaction to lock; both can then try to insert.

The booking service instead locks the candidate inventory rows in `rooms`,
ordered by room ID, with `FOR UPDATE` inside the booking transaction. This
provides a stable row to serialize competing booking attempts for the same
physical room. Maintenance-block creation follows the same room-row locking
protocol. The lock is held until the transaction commits or rolls back.

This application-level protocol reduces avoidable races, but it is not the
only protection: the PostgreSQL exclusion constraints remain enabled as the
final authority.

### 2. What if the process crashes between inserting a booking and its event?

The booking row and its `booking_events` row are inserted in the same database
transaction. PostgreSQL commits both or rolls both back. If the process or
connection fails before commit, neither insert is committed; if commit
succeeds, both are durable. This prevents a booking from being committed
without its corresponding creation audit event.

State transitions also update the booking and append the matching event inside
one transaction.

### 3. How does a stale hold get released without a cron job?

Hold expiry is checked lazily during operations that need inventory or act on
the hold. Booking creation and maintenance-block creation find expired holds
for the relevant rooms, change their status to `cancelled`, clear
`holdExpiresAt`, increment the version, and append a system audit event in the
same transaction. Confirming an expired hold performs the same release and
then returns a 409 response.

The availability calculation independently excludes holds whose expiry time
has passed, so it does not advertise an expired hold as occupying a room even
before a write operation persists the status change. No scheduled job is
required for correctness.

### 4. Why keep the exclusion constraint if the service checks availability?

An availability check is a read followed by a later write. Another transaction
can change inventory between those two operations, and not every future writer
is guaranteed to follow this service's locking protocol. PostgreSQL's
`bookings_no_overlap` exclusion constraint atomically rejects overlapping
active stays on the same room. The `room_blocks_no_overlap` constraint protects
maintenance blocks from overlapping one another.

The service translates PostgreSQL exclusion violations (`23P01`) into an HTTP
409 conflict rather than exposing them as an unexpected 500. Neither
constraint is dropped, disabled, or bypassed.

## Other implementation details

- Stays use the half-open interval `[check_in, check_out)`, so same-day
  checkout/check-in turnaround is permitted.
- Booking dates are calendar dates. Validation uses the property's configured
  timezone and the shared `MAX_STAY_NIGHTS`, `MAX_BOOKING_HORIZON_DAYS`, and
  `HOLD_TTL_MINUTES` constants.
- Booking creation, its creation audit event, and API idempotency-key response
  are handled transactionally. Reusing a key with a different request hash
  returns a conflict.
- Guest identity is reused by matching normalized email or phone; advisory
  transaction locks serialize concurrent identity checks.
- Webhook event IDs are unique per channel. Signature verification uses the
  timestamp and exact raw request body. Events for not-yet-created external
  references are parked and replayed synchronously after the create event.
- The webhook event is marked processed only after its booking-side operation
  completes. Stale modifications against terminal bookings are explicitly
  ignored.
