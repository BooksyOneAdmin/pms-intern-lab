&#x20;1. Why is SELECT FOR UPDATE not enough when choosing a free room?



If we lock only the booking rows, there can be a problem when a room has no booking yet. In that case, there is no existing booking row to lock. So two requests can check at the same time and both think that the room is available.



To avoid this, I lock the room rows from the rooms table using SELECT FOR UPDATE. I also order them by room ID so that requests lock them in the same order. When one request is booking a room, another request has to wait until the first transaction finishes. After that, it checks the bookings again and sees the new booking.



This works only if all booking requests follow the same locking method. If another part of the application skips this lock, the same problem can happen again.



&#x20;2. What happens if the process crashes between inserting the bookings row and the booking\_events row?



Both operations are done inside one database transaction. So if the application crashes before the transaction is completed, the database rolls back the changes. This means we won't end up with a booking saved without its creation event.



If the transaction completes successfully, both records are saved.



If we move the booking insert and event insert outside the same transaction, this guarantee will no longer hold.



&#x20;3. How does a stale hold get released if no cron job runs?



The availability service checks the holdExpiresAt value. If the hold expiry time has already passed, it does not count that hold when calculating available rooms. So the availability result can ignore expired holds without needing a cron job.



But I noticed one limitation in my current implementation. The booking creation query still considers expired holds because it checks the booking status without checking the expiry time. The database constraint also includes bookings with hold status.



So an expired hold may not appear as occupied in the availability result, but it can still block a new booking. This part needs to be improved to fully release expired holds.



&#x20;4. If the service already checks availability, why is the exclusion constraint still necessary?



The service checks whether a room is available before creating a booking. But this check alone is not enough because multiple requests can happen at the same time. Also, another part of the application might not follow the same checking process.



The exclusion constraint in PostgreSQL acts as a final protection. It prevents two overlapping bookings from being created for the same room.



In my implementation, if PostgreSQL raises an exclusion constraint error (23P01), I catch it and return HTTP 409 instead of allowing it to become a server error (500).



So even if the application-level check misses a conflict, the database still protects the booking data. Removing this constraint would make the system less safe.



&#x20;Other points



\- I changed the overlap function to use half-open date ranges. This allows one guest to check out on the same day another guest checks in.

\- The controller checks the booking dates and rejects invalid dates, past check-in dates, stays longer than 30 nights and check-in dates beyond 365 days.

\- The guest, booking and booking event are created inside the same transaction so that they are saved together.



&#x20;Testing



\- pnpm test - Passed

\- pnpm typecheck - Passed

\- pnpm build - Passed

\- Same-day checkout and check-in test - Passed

\- Invalid date and zero-night booking tests - Returned HTTP 422

\- Concurrent booking test - 3 requests returned HTTP 201, 5 returned HTTP 409 and none returned HTTP 500.



The expired-hold booking issue mentioned above is still a limitation in the current code.

