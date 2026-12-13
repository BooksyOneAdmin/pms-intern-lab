import { X } from "lucide-react"
import { money } from "../lib/dates"
import type { Booking } from "../types"
import { StatusBadge } from "./StatusBadge"

const actionsFor = (b: Booking) => {
  if (b.status === "confirmed") return ["check-in", "no-show", "cancel"] as const
  if (b.status === "hold") return ["cancel"] as const
  if (b.status === "checked_in") return ["check-out"] as const
  return [] as const
}

const label: Record<string, string> = {
  "check-in": "Check in",
  "check-out": "Check out",
  "no-show": "Mark no-show",
  cancel: "Cancel booking",
}

export function BookingDrawer({
  booking,
  onClose,
  onAction,
  busy,
}: {
  booking: Booking
  onClose: () => void
  onAction: (action: string) => void
  busy: boolean
}) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/20" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <div className="text-xs uppercase tracking-wide text-slate-400">Booking</div>
            <h2 className="text-lg font-semibold text-slate-900">{booking.guestName}</h2>
            <div className="mt-1">
              <StatusBadge status={booking.status} />
            </div>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100">
            <X size={18} />
          </button>
        </header>

        <dl className="grid grid-cols-2 gap-4 px-5 py-5 text-sm">
          <div>
            <dt className="text-xs text-slate-400">Room</dt>
            <dd className="font-medium">
              {booking.roomNumber ?? "—"} · {booking.roomTypeCode}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Channel</dt>
            <dd className="font-medium">{booking.channelCode}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Check-in</dt>
            <dd className="font-medium">{booking.checkIn}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Check-out</dt>
            <dd className="font-medium">{booking.checkOut}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Guests</dt>
            <dd className="font-medium">
              {booking.adults} adults{booking.children ? `, ${booking.children} children` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Rate</dt>
            <dd className="font-medium">{money(booking.rateCents, booking.currency)}</dd>
          </div>
          {booking.externalRef && (
            <div className="col-span-2">
              <dt className="text-xs text-slate-400">Channel reference</dt>
              <dd className="font-mono text-xs">{booking.externalRef}</dd>
            </div>
          )}
          {booking.notes && (
            <div className="col-span-2">
              <dt className="text-xs text-slate-400">Notes</dt>
              <dd className="text-slate-700">{booking.notes}</dd>
            </div>
          )}
        </dl>

        <div className="mt-auto border-t border-slate-200 px-5 py-4">
          <div className="mb-2 text-xs uppercase tracking-wide text-slate-400">Front desk</div>
          <div className="flex flex-wrap gap-2">
            {actionsFor(booking).map((action) => (
              <button
                key={action}
                disabled={busy}
                onClick={() => onAction(action)}
                className={`rounded-lg px-3 py-2 text-sm font-medium disabled:opacity-50 ${
                  action === "cancel"
                    ? "bg-rose-50 text-rose-700 hover:bg-rose-100"
                    : "bg-slate-900 text-white hover:bg-slate-800"
                }`}
              >
                {label[action]}
              </button>
            ))}
            {actionsFor(booking).length === 0 && (
              <p className="text-sm text-slate-400">No actions available in this state.</p>
            )}
          </div>
        </div>
      </aside>
    </div>
  )
}
