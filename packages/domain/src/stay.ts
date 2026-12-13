import type { StayRange } from "@pms/contracts"

/**
 * A stay is the half-open interval [from, to): the guest sleeps on every night
 * from `from` up to but NOT including `to`.
 *
 * So a guest checking out on the 12th frees the room on the 12th, and another
 * guest may check in that same day.
 *
 * The strict comparisons are intentional: touching at either boundary is
 * not an overlap for half-open calendar-date intervals.
 */
export function overlaps(a: StayRange, b: StayRange): boolean {
  return a.from < b.to && b.from < a.to
}

export function isValidStay(a: StayRange): boolean {
  return a.from < a.to
}
