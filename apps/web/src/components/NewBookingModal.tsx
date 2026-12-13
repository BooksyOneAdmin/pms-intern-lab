import { X } from "lucide-react"
import { useState } from "react"
import { addDays, todayISO } from "../lib/dates"
import type { Meta } from "../types"

export interface BookingDraft {
  roomTypeId: number
  checkIn: string
  checkOut: string
  source: "walkin" | "reservation"
  hold: boolean
  notes?: string
  guest: { name: string; email?: string }
}

export function NewBookingModal({
  meta,
  mode,
  onClose,
  onSubmit,
}: {
  meta: Meta
  mode: "walkin" | "reservation"
  onClose: () => void
  onSubmit: (draft: BookingDraft) => Promise<void>
}) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [roomTypeId, setRoomTypeId] = useState(meta.roomTypes[0]?.id ?? 0)
  const [checkIn, setCheckIn] = useState(mode === "walkin" ? todayISO() : addDays(todayISO(), 7))
  const [checkOut, setCheckOut] = useState(mode === "walkin" ? addDays(todayISO(), 2) : addDays(todayISO(), 9))
  const [hold, setHold] = useState(mode === "reservation")
  const [notes, setNotes] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await onSubmit({
        roomTypeId,
        checkIn,
        checkOut,
        source: mode,
        hold,
        notes: notes || undefined,
        guest: { name, email: email || undefined },
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl"
      >
        <div className="mb-5 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-semibold">
              {mode === "walkin" ? "New walk-in" : "New reservation"}
            </h2>
            <p className="text-sm text-slate-500">
              {mode === "walkin"
                ? "Front desk, guest is standing here."
                : "Future stay, optionally held without confirming."}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100">
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <label className="col-span-2 text-sm">
            <span className="mb-1 block text-slate-600">Guest name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
              placeholder="Asha Menon"
            />
          </label>

          <label className="col-span-2 text-sm">
            <span className="mb-1 block text-slate-600">Email (optional)</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
              placeholder="asha@example.com"
            />
          </label>

          <label className="text-sm">
            <span className="mb-1 block text-slate-600">Category</span>
            <select
              value={roomTypeId}
              onChange={(e) => setRoomTypeId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
            >
              {meta.roomTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm">
            <span className="mb-1 block text-slate-600">Notes</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
              placeholder="Late arrival"
            />
          </label>

          <label className="text-sm">
            <span className="mb-1 block text-slate-600">Check-in</span>
            <input
              type="date"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
            />
          </label>

          <label className="text-sm">
            <span className="mb-1 block text-slate-600">Check-out</span>
            <input
              type="date"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-indigo-500"
            />
          </label>

          {mode === "reservation" && (
            <label className="col-span-2 flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={hold}
                onChange={(e) => setHold(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Hold the room without confirming (expires automatically)
            </label>
          )}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {busy ? "Saving…" : "Create booking"}
          </button>
        </div>
      </form>
    </div>
  )
}
