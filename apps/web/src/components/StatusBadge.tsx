import type { BookingStatus } from "../types"

const styles: Record<BookingStatus, string> = {
  hold: "bg-amber-100 text-amber-800 ring-amber-200",
  confirmed: "bg-indigo-100 text-indigo-700 ring-indigo-200",
  checked_in: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  checked_out: "bg-slate-100 text-slate-600 ring-slate-200",
  cancelled: "bg-rose-50 text-rose-600 ring-rose-200",
  no_show: "bg-orange-100 text-orange-700 ring-orange-200",
}

const label: Record<BookingStatus, string> = {
  hold: "Hold",
  confirmed: "Confirmed",
  checked_in: "In house",
  checked_out: "Checked out",
  cancelled: "Cancelled",
  no_show: "No-show",
}

export function StatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${styles[status]}`}
    >
      {label[status]}
    </span>
  )
}
