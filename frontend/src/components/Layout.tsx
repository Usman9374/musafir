import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { LogOut, Mountain } from 'lucide-react'
import { useAuth } from '../lib/auth'
import ChatWidget from './ChatWidget'
import { api } from '../lib/api'
import { useAsync } from '../lib/hooks'
import { cn } from '../lib/utils'

const nav = [
  { to: '/', label: 'Plan a trip', end: true },
  { to: '/trips', label: 'My trips' },
  { to: '/memory', label: 'Preferences' },
  { to: '/evaluation', label: 'Evaluation' },
]

const bubble = 'whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors'

export default function Layout() {
  const health = useAsync(() => api.health(), [])

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex flex-wrap items-center gap-2 px-5 pt-4 print:hidden">
        <Link to="/" className={cn(bubble, 'flex items-center gap-2 border-slate-200 bg-transparent font-semibold')}>
          <Mountain className="size-4 text-accent-700" />Musafir
        </Link>
        <nav className="flex min-w-0 items-center gap-2 overflow-x-auto">
          {nav.map(({ to, label, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cn(bubble,
                isActive ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-transparent text-slate-600 hover:border-slate-900 hover:text-slate-900')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <UserMenu />
      </header>

      {health.error && (
        <div className="mx-5 mt-3 rounded-xl bg-red-50 px-4 py-2 text-center text-sm text-red-800">
          Can't reach the server. It may be waking up, so wait a minute and reload.
        </div>
      )}

      <main className="flex-1 pb-8">
        <Outlet />
      </main>
      <ChatWidget />
    </div>
  )
}

function UserMenu() {
  const { user, logout } = useAuth()
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])
  if (!user) return null
  const initials = user.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()
  return (
    <div ref={ref} className="relative ml-auto">
      <button onClick={() => setOpen((o) => !o)} aria-label="Account menu" aria-expanded={open}
        className="flex size-9 items-center justify-center rounded-full bg-black text-xs font-semibold text-white">
        {initials}
      </button>
      {open && (
        <div className="absolute right-0 z-[1100] mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <button onClick={async () => { await logout(); nav('/signin', { replace: true }) }}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-100">
            <LogOut className="size-4" />Sign out
          </button>
        </div>
      )}
    </div>
  )
}

/** Standard page width and padding for inner pages. */
export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mx-auto max-w-6xl px-5 py-5', className)}>{children}</div>
}
