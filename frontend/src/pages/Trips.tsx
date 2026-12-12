import { Link, useNavigate } from 'react-router-dom'
import { History, Plus, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync, useUser } from '../lib/hooks'
import { fmtDateTime, pkr } from '../lib/utils'
import { Button, Card, EmptyState, ErrorState, PageHeader, Spinner, StatusBadge } from '../components/ui'

export default function Trips() {
  const { userId } = useUser()
  const nav = useNavigate()
  const trips = useAsync(() => api.trips(userId), [userId])

  async function remove(id: string) {
    if (!confirm('Delete this trip from your history? This cannot be undone.')) return
    await api.deleteTrip(id, userId)
    if (localStorage.getItem('musafir.lastTrip') === id) localStorage.removeItem('musafir.lastTrip')
    trips.reload()
  }

  return (
    <div>
      <PageHeader title="Trip history" subtitle={`Trips saved for ${userId}. Each replan adds a version.`}
        action={<Button onClick={() => nav('/')}><Plus className="size-4" />New trip</Button>} />
      {trips.loading && <Spinner />}
      {trips.error && <ErrorState message={trips.error} onRetry={trips.reload} />}
      {trips.data && trips.data.length === 0 && (
        <EmptyState icon={<History className="size-5" />} title="No trips yet" action={<Button onClick={() => nav('/')}>Plan your first trip</Button>}>
          Trips appear here once Musafir drafts a plan.
        </EmptyState>
      )}
      {trips.data && trips.data.length > 0 && (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs text-slate-500">
                <th className="px-5 py-2.5 font-medium">Trip</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5 text-right font-medium">Estimate</th>
                <th className="px-5 py-2.5 text-right font-medium">Versions</th>
                <th className="px-5 py-2.5 font-medium">Updated</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trips.data.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3">
                    <Link to={`/trip/${t.id}`} className="font-medium text-slate-900 hover:text-accent-700">{t.title || 'Untitled trip'}</Link>
                    <div className="max-w-md truncate text-xs text-slate-500">{t.goal}</div>
                  </td>
                  <td className="px-5 py-3"><StatusBadge status={t.status} /></td>
                  <td className="px-5 py-3 text-right tabular-nums">{pkr(t.total_est_cost_pkr)}</td>
                  <td className="px-5 py-3 text-right tabular-nums text-slate-500">{t.versions}</td>
                  <td className="px-5 py-3 text-xs text-slate-500">{fmtDateTime(t.updated_at)}</td>
                  <td className="px-3">
                    <button onClick={() => remove(t.id)} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title="Delete trip">
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
