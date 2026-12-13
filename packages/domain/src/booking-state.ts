import type { BookingStatus } from "@pms/contracts"

/** Allowed transitions. Anything else must be a 409 with this list in details. */
export const allowedTransitions: Record<BookingStatus, BookingStatus[]> = {
  hold: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["checked_out"],
  checked_out: [],
  cancelled: [],
  no_show: [],
}

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return allowedTransitions[from].includes(to)
}

/** Statuses that hold a room. Everything else frees it. */
export const occupyingStatuses: BookingStatus[] = ["hold", "confirmed", "checked_in"]
