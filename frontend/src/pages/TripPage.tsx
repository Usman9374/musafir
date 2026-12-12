import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Activity, ArrowLeft, CheckCircle2, Circle, CircleAlert, GitBranch, ListChecks, Map as MapIcon, Wallet, XCircle } from 'lucide-react'
import { useTrip } from '../lib/hooks'
import { cn, pkr } from '../lib/utils'
import ActivityTimeline from '../components/ActivityTimeline'
import ActionPanel from '../components/ActionPanel'
import BudgetPanel from '../components/BudgetPanel'
import Itinerary from '../components/Itinerary'
import { Badge, Card, CardHeader, EmptyState, ErrorState, Spinner, StatusBadge } from '../components/ui'

type Tab = 'itinerary' | 'budget' | 'activity'

export default function TripPage() {
  const { id = '' } = useParams()
  const { view, trace, error, streaming, refresh, resumed } = useTrip(id)
  const [tab, setTab] = useState<Tab>('activity')
  const running = !view || view.status === 'running' || streaming
  const hasPlan = !!view?.itinerary

  useEffect(() => { localStorage.setItem('musafir.lastTrip', id) }, [id])
  // watch the agent while it works, then jump to the result
  useEffect(() => {
    if (!running && hasPlan) setTab((t) => (t === 'activity' ? 'itinerary' : t))
    if (running) setTab('activity')
  }, [running, hasPlan])

  if (error && !view) return <ErrorState message={error} onRetry={refresh} />

  const tabs: { k: Tab; label: string; icon: typeof MapIcon; disabled?: boolean }[] = [
    { k: 'itinerary', label: 'Itinerary', icon: MapIcon, disabled: !hasPlan },
    { k: 'budget', label: 'Budget', icon: Wallet, disabled: !hasPlan },
    { k: 'activity', label: 'Agent activity', icon: Activity },
  ]
  const stats = view?.stats

  return (
    <div>
      <Link to="/trips" className="mb-4 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"><ArrowLeft className="size-3.5" />All trips</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-xl font-semibold tracking-tight">{view?.itinerary?.title ?? 'Planning your trip'}</h1>
            {view && <StatusBadge status={streaming ? 'running' : view.status} />}
            {view && view.version > 0 && <Badge tone="slate">v{view.version}</Badge>}
          </div>
          <p className="mt-1 max-w-3xl truncate text-sm text-slate-500">{view?.goal ?? '…'}</p>
        </div>
        {stats && (
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="slate">{stats.steps} steps</Badge>
            <Badge tone="slate">{stats.llm_calls} LLM calls</Badge>
            <Badge tone={stats.replans ? 'amber' : 'slate'}>{stats.replans} replans</Badge>
            <Badge tone={stats.retries ? 'red' : 'slate'}>{stats.retries} retries</Badge>
            {stats.prompt_version && <Badge tone="slate">prompt {stats.prompt_version}</Badge>}
          </div>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0">
          <div className="mb-5 flex gap-1 border-b border-slate-200">
            {tabs.map(({ k, label, icon: Icon, disabled }) => (
              <button key={k} disabled={disabled} onClick={() => setTab(k)}
                className={cn('-mb-px flex items-center gap-2 border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors disabled:opacity-40',
                  tab === k ? 'border-accent-700 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800')}>
                <Icon className="size-4" />{label}
                {k === 'activity' && running && <span className="size-1.5 animate-pulse rounded-full bg-accent-600" />}
              </button>
            ))}
          </div>
          {tab === 'activity' && <Card className="p-5"><ActivityTimeline trace={trace} live={running} /></Card>}
          {tab === 'itinerary' && (hasPlan ? <Itinerary it={view!.itinerary!} /> : <EmptyState title="No itinerary yet" />)}
          {tab === 'budget' && (hasPlan ? <BudgetPanel it={view!.itinerary!} /> : <EmptyState title="No budget yet" />)}
          {!hasPlan && !running && view && view.status !== 'needs_clarification' && (
            <div className="mt-4"><EmptyState title={`Trip ${view.status}`}>{view.message}</EmptyState></div>
          )}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-0 xl:self-start">
          {view && !running && <ActionPanel key={`${view.status}-${view.version}-${view.stats.replans}`} view={view} onResumed={resumed} />}
          {running && (
            <Card className="flex items-center gap-3 p-5 text-sm text-slate-600">
              <Spinner className="size-5 text-accent-600" />
              <div>
                <div className="font-medium text-slate-900">Agent is planning</div>
                <div className="text-xs">Routes, weather, guides and costs are being checked.</div>
              </div>
            </Card>
          )}

          {view?.validation && (
            <Card>
              <CardHeader title="Validation" icon={view.validation.valid ? <CheckCircle2 className="size-4 text-emerald-600" /> : <XCircle className="size-4 text-red-600" />}
                subtitle={view.validation.valid ? 'Plan passes every hard check' : 'Plan breaks a constraint'} />
              {view.validation.issues.length > 0 ? (
                <ul className="space-y-2 px-5 py-4">
                  {view.validation.issues.map((i, n) => (
                    <li key={n} className="flex gap-2 text-xs">
                      <CircleAlert className={cn('mt-0.5 size-3.5 shrink-0', i.severity === 'error' ? 'text-red-600' : 'text-amber-600')} />
                      <span className="text-slate-700">{i.message}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="px-5 py-4 text-xs text-slate-500">No warnings.</p>}
            </Card>
          )}

          {view?.sub_goals && view.sub_goals.length > 0 && (
            <Card>
              <CardHeader title="Sub-goals" icon={<ListChecks className="size-4" />} subtitle={`${view.sub_goals.filter((g) => g.status === 'done').length} of ${view.sub_goals.length} done`} />
              <ul className="space-y-2 px-5 py-4">
                {view.sub_goals.map((g) => (
                  <li key={g.id} className="flex items-start gap-2 text-xs">
                    {g.status === 'done' ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                      : g.status === 'failed' ? <XCircle className="mt-0.5 size-3.5 shrink-0 text-red-600" />
                      : <Circle className="mt-0.5 size-3.5 shrink-0 text-slate-300" />}
                    <span className="text-slate-700">{g.description}<span className="ml-1 font-mono text-[10px] text-slate-400">{g.tool}</span></span>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {view && view.replan_history.length > 0 && (
            <Card>
              <CardHeader title="Replans" icon={<GitBranch className="size-4" />} />
              <ol className="space-y-2.5 px-5 py-4">
                {view.replan_history.map((r, i) => (
                  <li key={i} className="text-xs">
                    <div className="flex items-center gap-1.5">
                      <Badge tone={r.trigger === 'user' ? 'violet' : 'amber'}>{r.trigger === 'user' ? 'you' : 'agent'}</Badge>
                      <span className="font-medium text-slate-800">{String(r.strategy ?? '').replace(/_/g, ' ')}</span>
                    </div>
                    <p className="mt-1 text-slate-500">{String(r.reason ?? '')}</p>
                  </li>
                ))}
              </ol>
            </Card>
          )}

          {view?.itinerary && (
            <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
              Total {pkr(view.itinerary.total_est_cost_pkr)} is an estimate. {view.itinerary.disclaimer}
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
