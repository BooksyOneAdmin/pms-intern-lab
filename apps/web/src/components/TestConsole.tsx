import { RotateCcw, Send, UserRound, CalendarClock } from "lucide-react"
import type { LogEntry } from "../types"

function statusColor(status: number | "error") {
  if (status === "error") return "bg-rose-100 text-rose-700"
  if (status >= 500) return "bg-rose-100 text-rose-700"
  if (status >= 400) return "bg-amber-100 text-amber-800"
  if (status >= 200) return "bg-emerald-100 text-emerald-700"
  return "bg-slate-100 text-slate-600"
}

export function TestConsole({
  scenarios,
  log,
  busy,
  onScenario,
  onReset,
  onNew,
}: {
  scenarios: string[]
  log: LogEntry[]
  busy: boolean
  onScenario: (name: string) => void
  onReset: () => void
  onNew: (mode: "walkin" | "reservation") => void
}) {
  return (
    <aside className="flex w-[360px] shrink-0 flex-col border-l border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-800">Test console</h2>
        <p className="text-xs text-slate-500">Fire the three inbound paths and watch the API answer.</p>
      </div>

      <div className="space-y-3 border-b border-slate-200 px-4 py-4">
        <div className="flex gap-2">
          <button
            onClick={() => onNew("walkin")}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            <UserRound size={14} /> Walk-in
          </button>
          <button
            onClick={() => onNew("reservation")}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <CalendarClock size={14} /> Reservation
          </button>
        </div>

        <div>
          <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
            Mock channel manager
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {scenarios.map((name) => (
              <button
                key={name}
                disabled={busy}
                onClick={() => onScenario(name)}
                className="truncate rounded-md border border-slate-200 px-2 py-1.5 text-left text-[11px] text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 disabled:opacity-40"
                title={name}
              >
                {name}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={onReset}
          disabled={busy}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-medium text-slate-500 hover:bg-slate-50 disabled:opacity-40"
        >
          <RotateCcw size={13} /> Reset demo data
        </button>
      </div>

      <div className="flex items-center justify-between px-4 py-2 text-[11px] uppercase tracking-wide text-slate-400">
        <span>Request log</span>
        <span>{log.length}</span>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto px-3 pb-4">
        {log.length === 0 && (
          <p className="px-1 py-6 text-center text-xs text-slate-400">
            Nothing yet. Send a booking or run a scenario.
          </p>
        )}
        {log.map((entry) => (
          <details key={entry.id} className="group rounded-lg border border-slate-200 bg-slate-50/60">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 text-[11px]">
              <span
                className={`rounded px-1.5 py-0.5 font-mono font-semibold ${statusColor(entry.status)}`}
              >
                {entry.status}
              </span>
              <span className="truncate font-medium text-slate-700">{entry.label}</span>
              <span className="ml-auto shrink-0 text-slate-400">{entry.at}</span>
            </summary>
            <pre className="max-h-48 overflow-auto border-t border-slate-200 px-2.5 py-2 text-[10px] leading-relaxed text-slate-600">
              {JSON.stringify(entry.body, null, 2)}
            </pre>
          </details>
        ))}
      </div>

      <div className="border-t border-slate-200 px-4 py-2 text-[10px] text-slate-400">
        <Send size={10} className="mr-1 inline" />
        channel → mock :4100 → webhook :4000
      </div>
    </aside>
  )
}
