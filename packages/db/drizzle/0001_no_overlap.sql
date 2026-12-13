-- Range constraints: the database is the last line of defence.
--
-- A stay is the half-open interval [check_in, check_out). Two stays on the
-- same room may touch at the boundary (checkout day == checkin day) but must
-- never intersect. This constraint makes a double booking impossible even if
-- the application logic is wrong.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_no_overlap"
EXCLUDE USING gist (
  "room_id" WITH =,
  daterange("check_in", "check_out", '[)') WITH &&
) WHERE ("status" IN ('hold', 'confirmed', 'checked_in'));

ALTER TABLE "room_blocks" ADD CONSTRAINT "room_blocks_no_overlap"
EXCLUDE USING gist (
  "room_id" WITH =,
  daterange("starts_on", "ends_on", '[)') WITH &&
);
