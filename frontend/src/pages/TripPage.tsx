import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CheckCircle2, Circle, CircleAlert, XCircle } from 'lucide-react'
import { useTrip } from '../lib/hooks'
import type { PlanView } from '../lib/types'
import { clean, cn, fmtDate, pkr, titleCase } from '../lib/utils'
import ActivityTimeline from '../components/ActivityTimeline'
import ActionPanel from '../components/ActionPanel'
import BudgetPanel from '../components/BudgetPanel'
import Itinerary from '../components/Itinerary'
import { Badge, ErrorState, Spinner, StatusBadge } from '../components/ui'

type Tab = 'days' | 'costs' | 'how'
const TRANSPORT: Record<string, string> = { own_car: 'Own car', hired_car: 'Hired car', bus: 'Coach', flight: 'Flying' }

function Facts({ view }: { view: PlanView }) {
  const c = view.itinerary?.constraints ?? view.constraints
  if (!c) return null
  const stops = view.itinerary?.map_points.map((p) => p.name) ?? [c.origin, ...c.destinations].filter(Boolean)
  const facts = [
    c.days && `${c.days} days`,
    c.start_date && `from ${fmtDate(c.start_date)}`,
    `${c.travellers} ${c.travellers > 1 ? 'people' : 'person'}`,
    c.transport_mode && (TRANSPORT[c.transport_mode] ?? c.transport_mode),
    c.stay_tier && `${titleCase(c.stay_tier)} hotels`,
  ].filter(Boolean)
  return (
    <div className="mt-2 space-y-1 text-slate-600">
      <div className="font-medium text-slate-800">{stops.join(' to ')}</div>
      <div className="text-sm">{facts.join(' · ')}</div>
    </div>
  )
}

function Price({ view }: { view: PlanView }) {
  const it = view.itinerary
  if (!it) return null
  const budget = it.constraints.budget_pkr
  const pct = budget ? Math.min(100, (it.total_est_cost_pkr / budget) * 100) : 0
  const over = budget != null && it.total_est_cost_pkr > budget
  return (
    <div className="min-w-56 sm:text-right">
      <div className="text-xs uppercase tracking-wide text-slate-500">Estimated total</div>
      <div className="text-3xl font-semibold tracking-tight">{pkr(it.total_est_cost_pkr)}</div>
      {budget != null && (
        <>
          <div className="mt-2 h-1.5 rounded-full bg-slate-200">
            <div className={cn('h-full rounded-full', over ? 'bg-red-500' : 'bg-accent-600')} style={{ width: `${pct}%` }} />
          </div>
          <div className={cn('mt-1 text-sm', over ? 'text-red-600' : 'text-slate-500')}>
            {over ? `${pkr(it.total_est_cost_pkr - budget)} over your ${pkr(budget)} budget` : `${pkr(budget - it.total_est_cost_pkr)} left of ${pkr(budget)}`}
          </div>
        </>
      )}
    </div>
  )
}

function HowPlanned({ view, trace, live }: { view: PlanView | null; trace: Parameters<typeof ActivityTimeline>[0]['trace']; live: boolean }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
      <div><ActivityTimeline trace={trace} live={live} /></div>
      <aside className="space-y-6 text-sm lg:sticky lg:top-4 lg:self-start">
        {view?.sub_goals && view.sub_goals.length > 0 && (
          <section>
            <h3 className="font-semibold">Tasks <span className="font-normal text-slate-500">{view.sub_goals.filter((g) => g.status === 'done').length} of {view.sub_goals.length} done</span></h3>
            <ul className="mt-2 space-y-1.5">
              {view.sub_goals.map((g) => (
                <li key={g.id} className="flex gap-2">
                  {g.status === 'done' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                    : g.status === 'failed' ? <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
                    : <Circle className="mt-0.5 size-4 shrink-0 text-slate-300" />}
                  <span className="text-slate-700">{clean(g.description)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {view && view.replan_history.length > 0 && (
          <section>
            <h3 className="font-semibold">Changes made</h3>
            <ol className="mt-2 space-y-3">
              {view.replan_history.map((r, i) => (
                <li key={i}>
                  <Badge tone={r.trigger === 'user' ? 'violet' : 'amber'}>{r.trigger === 'user' ? 'You asked' : 'Musafir'}</Badge>
                  <p className="mt-1 text-slate-600">{clean(String(r.reason ?? ''))}</p>
                </li>
              ))}
            </ol>
          </section>
        )}
        {view?.stats && (
          <section className="text-slate-500">
            {view.stats.steps} steps, {view.stats.llm_calls} AI calls, {view.stats.replans} replans
          </section>
        )}
      </aside>
    </div>
  )
}

export default function TripPage() {
  const { id = '' } = useParams()
  const { view, trace, error, streaming, refresh, resumed } = useTrip(id)
  // ?tab=days|costs|how opens a tab directly (handy for links in the docs)
  const [params] = useSearchParams()
  const asked = params.get('tab') as Tab | null
  const pinned = asked === 'days' || asked === 'costs' || asked === 'how'
  const [tab, setTab] = useState<Tab>(pinned ? asked : 'how')
  const running = !view || view.status === 'running' || streaming
  const hasPlan = !!view?.itinerary

  useEffect(() => { localStorage.setItem('musafir.lastTrip', id) }, [id])
  useEffect(() => {
    if (pinned) return
    if (!running && hasPlan) setTab((t) => (t === 'how' ? 'days' : t))
    if (running) setTab('how')
  }, [running, hasPlan, pinned])

  if (error && !view) return <div className="mx-auto max-w-6xl px-5 py-8"><ErrorState message={error} onRetry={refresh} /></div>

  const issues = view?.validation?.issues ?? []
  const done = view?.sub_goals?.filter((g) => g.status === 'done').length ?? 0
  const total = view?.sub_goals?.length ?? 0
  const tabs: { k: Tab; label: string; show: boolean }[] = [
    { k: 'days', label: 'Day by day', show: hasPlan },
    { k: 'costs', label: 'Costs', show: hasPlan },
    { k: 'how', label: 'Agent activity', show: true },
  ]

  return (
    <>
      <section>
        <div className="mx-auto max-w-6xl px-5 pt-4">
          <Link to="/trips" className="print:hidden inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900"><ArrowLeft className="size-4" />My trips</Link>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-3xl font-semibold tracking-tight">{running && !hasPlan ? 'Planning your trip' : clean(view?.itinerary?.title) || 'Your trip'}</h1>
                {view && <StatusBadge status={streaming ? 'running' : view.status} />}
              </div>
              {view && <Facts view={view} />}
            </div>
            {view && <Price view={view} />}
          </div>

          {running && (
            <div className="mt-4 rounded-xl border border-slate-200 p-4">
              <div className="flex items-center gap-3">
                <Spinner className="size-5 text-accent-600" />
                <div className="flex-1">
                  <div className="font-medium">Making your plan. This takes about 30 seconds.</div>
                  <div className="text-sm text-slate-500">You don't need to do anything yet.</div>
                </div>
                {total > 0 && <span className="text-sm text-slate-500">{done} of {total}</span>}
              </div>
              {total > 0 && (
                <ul className="mt-3 grid gap-1.5 text-sm sm:grid-cols-2">
                  {view?.sub_goals?.map((g) => (
                    <li key={g.id} className="flex gap-2">
                      {g.status === 'done' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                        : g.status === 'failed' ? <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" />
                        : <Circle className="mt-0.5 size-4 shrink-0 text-slate-300" />}
                      <span className="text-slate-700">{clean(g.description)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {view && !running && <div className="mt-4 print:hidden"><ActionPanel key={`${view.status}-${view.version}-${view.stats.replans}`} view={view} onResumed={resumed} /></div>}

          {!running && issues.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {issues.map((i, n) => (
                <li key={n} className={cn('flex items-center gap-1.5 rounded-full px-3 py-1 text-sm',
                  i.severity === 'error' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>
                  <CircleAlert className="size-3.5" />{clean(i.message)}
                </li>
              ))}
            </ul>
          )}

          <nav className="mt-4 flex gap-6 border-b border-slate-100 print:hidden">
            {tabs.filter((t) => t.show).map(({ k, label }) => (
              <button key={k} onClick={() => setTab(k)}
                className={cn('-mb-px border-b-2 pb-3 text-sm font-medium transition-colors',
                  tab === k ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900')}>
                {label}
              </button>
            ))}
          </nav>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 py-5">
        {tab === 'days' && hasPlan && <Itinerary it={view!.itinerary!} />}
        {tab === 'costs' && hasPlan && <BudgetPanel it={view!.itinerary!} />}
        {tab === 'how' && <HowPlanned view={view} trace={trace} live={running} />}
      </div>
    </>
  )
}
