import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { Mountain, UserRound } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync, useUser } from '../lib/hooks'
import { cn } from '../lib/utils'

const nav = [
  { to: '/', label: 'Plan a trip', end: true },
  { to: '/trips', label: 'My trips' },
  { to: '/memory', label: 'Preferences' },
  { to: '/evaluation', label: 'Evaluation' },
]

export default function Layout() {
  const { userId, setUserId } = useUser()
  const [editing, setEditing] = useState(false)
  const health = useAsync(() => api.health(), [])

  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-[1000] border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-5">
          <Link to="/" className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-accent-700 text-white"><Mountain className="size-4" /></span>
            <span className="font-semibold tracking-tight">Musafir</span>
          </Link>
          <nav className="flex items-center gap-1 overflow-x-auto">
            {nav.map(({ to, label, end }) => (
              <NavLink key={to} to={to} end={end}
                className={({ isActive }) => cn('whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
                  isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span title={health.error ? 'Backend offline' : health.data?.llm.mode === 'llm' ? 'AI connected' : 'Running without AI keys'}
              className={cn('size-2 rounded-full', health.error ? 'bg-red-500' : health.data?.llm.mode === 'llm' ? 'bg-emerald-500' : 'bg-amber-500')} />
            {editing ? (
              <input autoFocus defaultValue={userId}
                onBlur={(e) => { setUserId(e.target.value.trim() || 'demo'); setEditing(false) }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="h-8 w-28 rounded-full border border-slate-200 px-3 text-sm" />
            ) : (
              <button onClick={() => setEditing(true)} title="Switch user"
                className="flex h-8 items-center gap-1.5 rounded-full border border-slate-200 px-3 text-sm text-slate-700 hover:bg-slate-50">
                <UserRound className="size-3.5" />{userId}
              </button>
            )}
          </div>
        </div>
      </header>

      {health.error && (
        <div className="bg-red-50 px-5 py-2 text-center text-sm text-red-800">
          Can't reach the server. Start it with <code className="rounded bg-red-100 px-1">uvicorn app.main:app</code> in the backend folder.
        </div>
      )}

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-slate-50">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-slate-500">
          <span>Prices are estimates. Musafir doesn't book or pay for anything.</span>
          <span>
            {health.data ? `AI: ${health.data.llm.mode === 'llm' ? [health.data.llm.gemini && 'Gemini', health.data.llm.groq && 'Groq'].filter(Boolean).join(' then ') : 'off'} · prompt ${health.data.prompt_version}` : ''}
          </span>
        </div>
      </footer>
    </div>
  )
}

/** Standard page width and padding for inner pages. */
export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mx-auto max-w-6xl px-5 py-8', className)}>{children}</div>
}
