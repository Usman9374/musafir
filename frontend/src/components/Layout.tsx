import { Link, NavLink, Outlet } from 'react-router-dom'
import { Mountain } from 'lucide-react'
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
      </header>

      {health.error && (
        <div className="mx-5 mt-3 rounded-xl bg-red-50 px-4 py-2 text-center text-sm text-red-800">
          Can't reach the server. Make sure the backend is running.
        </div>
      )}

      <main className="flex-1 pb-8">
        <Outlet />
      </main>
    </div>
  )
}

/** Standard page width and padding for inner pages. */
export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('mx-auto max-w-6xl px-5 py-5', className)}>{children}</div>
}
