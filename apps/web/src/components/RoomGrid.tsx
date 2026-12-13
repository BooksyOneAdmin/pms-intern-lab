import { eachDay, diffDays, shortDay, todayISO, weekday } from "../lib/dates"
import type { Booking, Room } from "../types"

const bar: Record<string, string> = {
  confirmed: "bg-indigo-500 text-white hover:bg-indigo-600",
  checked_in: "bg-emerald-500 text-white hover:bg-emerald-600",
  hold: "bg-amber-300 text-amber-950 hover:bg-amber-400 border border-dashed border-amber-500",
  checked_out: "bg-slate-400 text-white",
  no_show: "bg-orange-300 text-orange-950",
  cancelled: "bg-slate-200 text-slate-500 line-through",
}

export function RoomGrid({
  rooms,
  bookings,
  start,
  days,
  onSelect,
}: {
  rooms: Room[]
  bookings: Booking[]
  start: string
  days: number
  onSelect: (booking: Booking) => void
}) {
  const dates = eachDay(start, days)
  const today = todayISO()
  const byRoom = new Map<number, Booking[]>()
  for (const b of bookings) {
    if (b.roomId == null) continue
    const list = byRoom.get(b.roomId) ?? []
    list.push(b)
    byRoom.set(b.roomId, list)
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex border-b border-slate-200 bg-slate-50/80 text-[11px] font-medium uppercase tracking-wide text-slate-500">
        <div className="w-40 shrink-0 px-3 py-2">Room</div>
        <div className="grid flex-1" style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}>
          {dates.map((date) => (
            <div
              key={date}
              className={`border-l border-slate-200 px-1 py-2 text-center ${
                date === today ? "bg-indigo-50 text-indigo-700" : ""
              }`}
            >
              <div>{weekday(date)}</div>
              <div className="text-[10px] font-normal normal-case text-slate-400">{shortDay(date)}</div>
            </div>
          ))}
        </div>
      </div>

      {rooms.map((room) => {
        const stays = byRoom.get(room.id) ?? []
        const ooo = room.status !== "in_service"
        return (
          <div key={room.id} className="flex border-b border-slate-100 last:border-b-0">
            <div className={`w-40 shrink-0 px-3 py-2 ${ooo ? "opacity-40" : ""}`}>
              <div className="text-sm font-semibold text-slate-800">{room.number}</div>
              <div className="text-[11px] text-slate-500">
                {room.roomTypeName}
                {ooo ? " · OOO" : ""}
              </div>
            </div>

            <div
              className="relative grid flex-1"
              style={{ gridTemplateColumns: `repeat(${days}, minmax(0, 1fr))` }}
            >
              {dates.map((date) => (
                <div
                  key={date}
                  className={`h-12 border-l border-slate-100 ${
                    date === today ? "bg-indigo-50/60" : ""
                  } ${ooo ? "bg-[repeating-linear-gradient(45deg,#f1f5f9_0,#f1f5f9_4px,#e2e8f0_4px,#e2e8f0_8px)]" : ""}`}
                />
              ))}

              {stays.map((b) => {
                const from = diffDays(start, b.checkIn)
                const to = diffDays(start, b.checkOut)
                const left = Math.max(0, from)
                const right = Math.min(days, to)
                if (right <= 0 || left >= days) return null
                const width = Math.max(1, right - left)
                return (
                  <button
                    key={b.id}
                    onClick={() => onSelect(b)}
                    title={`${b.guestName} · ${b.checkIn} → ${b.checkOut} · ${b.status}`}
                    className={`absolute top-1.5 z-10 flex h-9 items-center overflow-hidden rounded-md px-2 text-left text-[11px] font-medium shadow-sm transition ${bar[b.status] ?? bar.confirmed}`}
                    style={{
                      left: `calc(${(left / days) * 100}% + 2px)`,
                      width: `calc(${(width / days) * 100}% - 4px)`,
                    }}
                  >
                    <span className="truncate">{b.guestName}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}

      <div className="flex flex-wrap gap-3 border-t border-slate-200 bg-slate-50/60 px-3 py-2 text-[11px] text-slate-500">
        {[
          ["Confirmed", "bg-indigo-500"],
          ["In house", "bg-emerald-500"],
          ["Hold", "bg-amber-300"],
          ["Cancelled", "bg-slate-300"],
          ["Out of order", "bg-slate-200"],
        ].map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 rounded-sm ${color}`} />
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}
