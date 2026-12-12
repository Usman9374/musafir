import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { BarChart3, Brain, History, Info, MapPinned, Mountain, Plus, UserRound } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync, useUser } from '../lib/hooks'
import { cn } from '../lib/utils'

const nav = [
  { to: '/', label: 'New trip', icon: Plus, end: true },
  { to: '/trips', label: 'Trip history', icon: History },
  { to: '/memory', label: 'Preferences', icon: Brain },
  { to: '/evaluation', label: 'Evaluation', icon: BarChart3 },
]

export default function Layout() {
  const { userId, setUserId } = useUser()
  const [editing, setEditing] = useState(false)
  const health = useAsync(() => api.health(), [])
  const loc = useLocation()
  const lastTrip = localStorage.getItem('musafir.lastTrip')

  return (
    <div className="flex h-full">
      <aside className="flex w-60 shrink-0 flex-col border-r border-slate-200 bg-slate-50/60">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-accent-700 text-white">
            <Mountain className="size-4.5" />
          </div>
          <div>
            <div className="text-sm font-semibold leading-tight">Musafir</div>
            <div className="text-[11px] text-slate-500">Pakistan trip planner</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5 px-3">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn('flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200' : 'text-slate-600 hover:bg-white/70 hover:text-slate-900')
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
          {lastTrip && (
            <NavLink
              to={`/trip/${lastTrip}`}
              className={() =>
                cn('mt-3 flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  loc.pathname.startsWith('/trip/') ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200' : 'text-slate-600 hover:bg-white/70')
              }
            >
              <MapPinned className="size-4" />
              Current trip
            </NavLink>
          )}
        </nav>

        <div className="mt-auto space-y-3 px-4 pb-5">
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-slate-400">
              <UserRound className="size-3.5" /> User
            </div>
            {editing ? (
              <input
                autoFocus
                defaultValue={userId}
                onBlur={(e) => { setUserId(e.target.value.trim() || 'demo'); setEditing(false) }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-sm"
              />
            ) : (
              <button onClick={() => setEditing(true)} className="mt-1 text-sm font-medium text-slate-900 hover:underline" title="Switch user">
                {userId}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 px-1 text-xs text-slate-500">
            <span className={cn('size-2 rounded-full', health.error ? 'bg-red-500' : health.data?.llm.mode === 'llm' ? 'bg-emerald-500' : 'bg-amber-500')} />
            {health.error ? 'Backend offline' : health.data ? (
              health.data.llm.mode === 'llm'
                ? `LLM: ${[health.data.llm.gemini && 'Gemini', health.data.llm.groq && 'Groq'].filter(Boolean).join(' → ')}`
                : 'Rule-based mode (no keys)'
            ) : 'Connecting…'}
          </div>
          {health.data && <div className="px-1 text-[11px] text-slate-400">prompt {health.data.prompt_version} · {health.data.prompt_sha}</div>}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-amber-200/70 bg-amber-50 px-6 py-2 text-xs text-amber-900">
          <Info className="size-3.5 shrink-0" />
          All costs are estimates. Musafir does not make bookings or payments.
        </div>
        {health.error && (
          <div className="border-b border-red-200 bg-red-50 px-6 py-2 text-xs text-red-800">
            The backend is not reachable. Start it with <code className="rounded bg-red-100 px-1">uvicorn app.main:app --reload</code> in <code className="rounded bg-red-100 px-1">backend/</code>.
          </div>
        )}
        <main className="scroll-thin flex-1 overflow-y-auto">
          <div className="mx-auto max-w-7xl px-6 py-8 lg:px-10">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
