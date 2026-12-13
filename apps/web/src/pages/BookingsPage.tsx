import { ChevronLeft, ChevronRight, Plus, RefreshCw } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { BookingDrawer } from "../components/BookingDrawer"
import { NewBookingModal, type BookingDraft } from "../components/NewBookingModal"
import { RoomGrid } from "../components/RoomGrid"
import { TestConsole } from "../components/TestConsole"
import { api, ApiError } from "../lib/api"
import { addDays, shortDay, todayISO } from "../lib/dates"
import type { Booking, LogEntry, Meta } from "../types"

const DAYS = 14

const FALLBACK_SCENARIOS = [
  "new",
  "duplicate",
  "retry-storm",
  "cancel-before-create",
  "modify-stale",
  "burst-last-room",
  "same-day",
  "invalid-dates",
  "bad-signature",
  "unknown-category",
]

function collectStatuses(value: unknown, out: number[] = []): number[] {
  if (Array.isArray(value)) value.forEach((v) => collectStatuses(v, out))
  else if (value && typeof value === "object") {
    const record = value as Record<string, unknown>
    if (typeof record.status === "number") out.push(record.status)
    Object.values(record).forEach((v) => collectStatuses(v, out))
  }
  return out
}

export function BookingsPage() {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [bookings, setBookings] = useState<Booking[]>([])
  const [start, setStart] = useState(todayISO())
  const [selected, setSelected] = useState<Booking | null>(null)
  const [modal, setModal] = useState<null | "walkin" | "reservation">(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [offline, setOffline] = useState(false)
  const [scenarios, setScenarios] = useState<string[]>(FALLBACK_SCENARIOS)

  const end = useMemo(() => addDays(start, DAYS), [start])

  const push = useCallback((label: string, status: number | "error", body: unknown) => {
    setLog((entries) =>
      [
        {
          id: crypto.randomUUID(),
          at: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          label,
          status,
          body,
        },
        ...entries,
      ].slice(0, 40),
    )
  }, [])

  const refresh = useCallback(async () => {
    try {
      const [inventory, stays] = await Promise.all([
        api.get<Meta>("/api/rooms"),
        api.get<Booking[]>(`/api/bookings?from=${start}&to=${end}`),
      ])
      setMeta(inventory)
      setBookings(stays)
      setSelected((current) => (current ? stays.find((b) => b.id === current.id) ?? null : null))
      setOffline(false)
    } catch {
      setOffline(true)
    }
  }, [start, end])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    api
      .get<string[]>("/mock/scenarios")
      .then(setScenarios)
      .catch(() => setScenarios(FALLBACK_SCENARIOS))
  }, [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(timer)
  }, [toast])

  function fail(error: unknown, label: string) {
    if (error instanceof ApiError) {
      push(label, error.status, error.body)
      const detail = Array.isArray(error.body?.details)
        ? ` (${error.body.details.map((d: any) => d.message ?? d).join(", ")})`
        : ""
      setToast({ kind: "error", text: `${error.status} ${error.message}${detail}` })
    } else {
      push(label, "error", String(error))
      setToast({ kind: "error", text: String(error) })
    }
  }

  async function runScenario(name: string) {
    setBusy(true)
    try {
      const res = await api.post<unknown>("/mock/simulate", { scenario: name })
      const statuses = collectStatuses(res)
      push(`channel: ${name}`, statuses.length ? Math.max(...statuses) : 200, res)
      await refresh()
    } catch (error) {
      fail(error, `channel: ${name}`)
    } finally {
      setBusy(false)
    }
  }

  async function reset() {
    setBusy(true)
    try {
      await api.post("/api/admin/reset")
      push("reset demo data", 200, { ok: true })
      setSelected(null)
      await refresh()
      setToast({ kind: "ok", text: "Demo data reset" })
    } catch (error) {
      fail(error, "reset")
    } finally {
      setBusy(false)
    }
  }

  async function createBooking(draft: BookingDraft) {
    try {
      const booking = await api.post<Booking>("/api/bookings", draft)
      push(`create ${draft.source}`, 201, booking)
      setModal(null)
      await refresh()
      setToast({ kind: "ok", text: `Booked ${booking.guestName}` })
    } catch (error) {
      fail(error, `create ${draft.source}`)
      throw error
    }
  }

  async function act(action: string) {
    if (!selected) return
    setBusy(true)
    try {
      const updated = await api.post<Booking>(`/api/bookings/${selected.id}/${action}`)
      push(`action: ${action}`, 200, updated)
      setSelected(updated)
      await refresh()
    } catch (error) {
      fail(error, `action: ${action}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-screen flex-col">
      <header className="flex shrink-0 items-center gap-4 border-b border-slate-200 bg-white px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            HH
          </span>
          <div>
            <h1 className="text-sm font-semibold leading-tight">
              {meta?.property?.name ?? "Harbour House"}
            </h1>
            <p className="text-[11px] text-slate-500">Front desk · bookings</p>
          </div>
        </div>

        <div className="ml-4 flex items-center gap-1 rounded-lg border border-slate-200 p-0.5">
          <button
            onClick={() => setStart(addDays(start, -7))}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Previous week"
          >
            <ChevronLeft size={15} />
          </button>
          <button
            onClick={() => setStart(todayISO())}
            className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
          >
            Today
          </button>
          <button
            onClick={() => setStart(addDays(start, 7))}
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Next week"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <span className="text-[11px] text-slate-400">
          {shortDay(start)} → {shortDay(addDays(end, -1))}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => void refresh()}
            className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"
            aria-label="Refresh"
          >
            <RefreshCw size={14} />
          </button>
          <button
            onClick={() => setModal("reservation")}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:flex"
          >
            <Plus size={13} /> Reservation
          </button>
          <button
            onClick={() => setModal("walkin")}
            className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            <Plus size={13} /> Walk-in
          </button>
        </div>
      </header>

      {offline && (
        <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-800">
          API is not answering. Start it with <code className="font-mono">pnpm api:dev</code> and refresh.
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-auto p-4">
          {meta && meta.rooms.length > 0 ? (
            <RoomGrid
              rooms={meta.rooms}
              bookings={bookings}
              start={start}
              days={DAYS}
              onSelect={setSelected}
            />
          ) : (
            <div className="grid h-full place-items-center text-sm text-slate-400">
              {offline ? "Waiting for the API…" : "Loading inventory…"}
            </div>
          )}
        </main>

        <div className="hidden lg:flex">
          <TestConsole
            scenarios={scenarios}
            log={log}
            busy={busy}
            onScenario={(name) => void runScenario(name)}
            onReset={() => void reset()}
            onNew={setModal}
          />
        </div>
      </div>

      {selected && (
        <BookingDrawer
          booking={selected}
          busy={busy}
          onClose={() => setSelected(null)}
          onAction={(action) => void act(action)}
        />
      )}

      {modal && meta && (
        <NewBookingModal
          meta={meta}
          mode={modal}
          onClose={() => setModal(null)}
          onSubmit={createBooking}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-lg px-4 py-2 text-sm shadow-lg ${
            toast.kind === "error" ? "bg-rose-600 text-white" : "bg-slate-900 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  )
}
