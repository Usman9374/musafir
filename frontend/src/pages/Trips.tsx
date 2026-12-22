import { Link, useNavigate } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync, useUser } from '../lib/hooks'
import { clean, fmtDateTime, pkr } from '../lib/utils'
import { Page } from '../components/Layout'
import { Button, EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../components/ui'

export default function Trips() {
  const { userId } = useUser()
  const nav = useNavigate()
  const trips = useAsync(() => api.trips(userId), [userId])

  async function remove(id: string) {
    if (!confirm('Delete this trip? You can\'t undo this.')) return
    try {
      await api.deleteTrip(id, userId)
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e))
      return
    }
    if (localStorage.getItem('musafir.lastTrip') === id) localStorage.removeItem('musafir.lastTrip')
    trips.reload()
  }

  return (
    <Page>
      <PageHeader title="My trips"
        action={<Button onClick={() => nav('/')}><Plus className="size-4" />New trip</Button>} />
      {trips.loading && <Spinner />}
      {trips.error && <ErrorState message={trips.error} onRetry={trips.reload} />}
      {trips.data?.length === 0 && (
        <EmptyState title="No trips yet" action={<Button onClick={() => nav('/')}>Plan a trip</Button>}>
          Your plans will show up here.
        </EmptyState>
      )}
      {trips.data && trips.data.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {trips.data.map((t) => (
            <div key={t.id} className="group relative rounded-xl border border-slate-200 p-4 transition-colors hover:border-accent-500 hover:bg-accent-50/40">
              <Link to={`/trip/${t.id}`} className="absolute inset-0" aria-label={t.title} />
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold text-slate-900">{clean(t.title) || 'Trip'}</span>
                <StatusBadge status={t.status} />
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-slate-500">{t.goal}</p>
              <div className="mt-3 flex items-center justify-between text-sm">
                <span className="font-medium">{pkr(t.total_est_cost_pkr)}</span>
                <span className="text-xs text-slate-400">{t.versions} version{t.versions === 1 ? '' : 's'} · {fmtDateTime(t.updated_at)}</span>
              </div>
              <button onClick={() => remove(t.id)} title="Delete trip"
                className="relative mt-2 hidden items-center gap-1 text-xs text-slate-400 hover:text-red-600 group-hover:inline-flex">
                <Trash2 className="size-3.5" />Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </Page>
  )
}
