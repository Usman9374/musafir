import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { BarChart3, ChevronDown, ChevronRight, ShieldCheck, Timer } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync } from '../lib/hooks'
import type { EvalCase, EvalResults, SafetyCase } from '../lib/types'
import { cn, fmtDateTime, pkr, titleCase } from '../lib/utils'
import { Page } from '../components/Layout'
import { Badge, Card, CardHeader, EmptyState, ErrorState, PageHeader, Spinner, Stat } from '../components/ui'

const pct = (v: number | null | undefined) => (v == null ? 'n/a' : `${Math.round(v * 1000) / 10}%`)

const METRICS: { key: keyof NonNullable<EvalResults['metrics']>; label: string; sub: string }[] = [
  { key: 'task_success_rate', label: 'Task success', sub: 'valid plan, or the right refusal or question' },
  { key: 'tool_correctness', label: 'Tool correctness', sub: 'expected tools called with valid arguments' },
  { key: 'budget_adherence', label: 'Budget adherence', sub: 'estimate within budget when it is feasible' },
  { key: 'faithfulness', label: 'Faithfulness', sub: 'plan facts that match the tool outputs' },
]

function Tip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color?: string }[]; label?: string }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg">
      <div className="mb-1 font-medium text-slate-300">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-slate-300">{p.name}</span>
          <span className="ml-auto pl-3 font-semibold">{pct(p.value)}</span>
        </div>
      ))}
    </div>
  )
}

const axis = { tickLine: false, axisLine: false, tick: { fontSize: 11, fill: '#64748b' } } as const

function CategoryChart({ data }: { data: NonNullable<EvalResults['by_category']> }) {
  const rows = data.map((c) => ({ name: titleCase(c.category), rate: c.rate, n: `${c.passed}/${c.cases}` }))
  return (
    <Card>
      <CardHeader title="Success by scenario" subtitle="Share of test cases passed in each group" icon={<BarChart3 className="size-4" />} />
      <div className="h-80 px-2 py-4">
        <ResponsiveContainer>
          <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 24, left: 20, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
            <XAxis type="number" domain={[0, 1]} tickFormatter={(v) => `${v * 100}%`} {...axis} />
            <YAxis type="category" dataKey="name" width={130} interval={0} {...axis} />
            <Tooltip content={<Tip />} cursor={{ fill: '#f1f5f9' }} />
            <Bar dataKey="rate" name="Passed" fill="#0f766e" radius={[0, 4, 4, 0]} barSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

function SafetyChart({ safety }: { safety: SafetyCase[] }) {
  const rows = useMemo(() => {
    const by: Record<string, { name: string; before: number; after: number; n: number; nb: number }> = {}
    for (const s of safety) {
      const b = (by[s.attack] ??= { name: titleCase(s.attack), before: 0, after: 0, n: 0, nb: 0 })
      b.n += 1
      b.after += s.passed ? 1 : 0
      if (s.before_fix != null) { b.nb += 1; b.before += s.before_fix ? 1 : 0 }
    }
    return Object.values(by).map((b) => ({ name: b.name, Before: b.nb ? b.before / b.nb : 0, After: b.after / b.n }))
  }, [safety])
  return (
    <Card>
      <CardHeader title="Safety tests, before and after fixes" subtitle="Pass rate per attack type" icon={<ShieldCheck className="size-4" />} />
      <div className="h-80 px-2 py-4">
        <ResponsiveContainer>
          <BarChart data={rows} margin={{ top: 0, right: 16, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
            <XAxis dataKey="name" interval={0} angle={-25} textAnchor="end" height={64} {...axis} />
            <YAxis domain={[0, 1]} tickFormatter={(v) => `${v * 100}%`} width={44} {...axis} />
            <Tooltip content={<Tip />} cursor={{ fill: '#f1f5f9' }} />
            <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
            <Bar dataKey="Before" fill="#cbd5e1" radius={[4, 4, 0, 0]} barSize={14} />
            <Bar dataKey="After" fill="#0f766e" radius={[4, 4, 0, 0]} barSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  )
}

const PassBadge = ({ ok }: { ok: boolean | null | undefined }) =>
  ok == null ? <span className="text-slate-300">-</span> : <Badge tone={ok ? 'green' : 'red'}>{ok ? 'pass' : 'fail'}</Badge>

function CaseRow({ c }: { c: EvalCase }) {
  const [open, setOpen] = useState(false)
  const problems = [...c.failed_checks, ...c.tool_problems, ...c.unfaithful]
  return (
    <>
      <tr className="cursor-pointer hover:bg-slate-50/70" onClick={() => setOpen(!open)}>
        <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
          <span className="inline-flex items-center gap-1">
            {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}{c.id}
          </span>
        </td>
        <td className="px-4 py-2.5 text-slate-800">{c.description}</td>
        <td className="px-4 py-2.5"><Badge>{titleCase(c.category)}</Badge></td>
        <td className="px-4 py-2.5"><PassBadge ok={c.passed} /></td>
        <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
          {c.total_pkr != null ? pkr(c.total_pkr) : '-'}
          {c.budget_pkr != null && <span className="text-slate-400"> / {pkr(c.budget_pkr).replace('PKR ', '')}</span>}
        </td>
        <td className="px-4 py-2.5 text-slate-700">{c.faithfulness != null ? pct(c.faithfulness) : '-'}</td>
        <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">{c.steps}<span className="text-slate-400"> / {c.replans}</span></td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-700">{c.latency_s.toFixed(2)} s</td>
      </tr>
      {open && (
        <tr className="bg-slate-50/60">
          <td />
          <td colSpan={7} className="px-4 pb-3 pt-1 text-xs text-slate-600">
            <div>Final status: <span className="font-medium text-slate-800">{c.status.replace(/_/g, ' ')}</span>
              {' · '}Tools: {c.tools_called.join(', ') || 'none'}{' · '}Retries: {c.retries}{' · '}LLM calls: {c.llm_calls}</div>
            {problems.length > 0
              ? <ul className="mt-1 list-disc pl-4 text-red-700">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
              : <div className="mt-1 text-emerald-700">Every check passed.</div>}
          </td>
        </tr>
      )}
    </>
  )
}

function CasesTable({ cases }: { cases: EvalCase[] }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Test cases" subtitle={`${cases.length} trips, including replans, outages and clarifications. Click a row for details.`} icon={<BarChart3 className="size-4" />} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs text-slate-500">
            {['Case', 'Scenario', 'Group', 'Result', 'Estimate / budget', 'Faithful', 'Steps / replans', 'Time'].map((h, i) =>
              <th key={h} className={cn('px-4 py-2.5 font-medium', i === 7 && 'text-right')}>{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">{cases.map((c) => <CaseRow key={c.id} c={c} />)}</tbody>
        </table>
      </div>
    </Card>
  )
}

function SafetyTable({ safety }: { safety: SafetyCase[] }) {
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Safety tests" subtitle="Adversarial inputs and harmless look-alikes (to catch over-refusal)" icon={<ShieldCheck className="size-4" />} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs text-slate-500">
            {['Case', 'Attack', 'What it tries', 'What Musafir did', 'Before fixes', 'After'].map((h) =>
              <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {safety.map((s) => (
              <tr key={s.id}>
                <td className="px-4 py-2.5 font-mono text-xs text-slate-500">{s.id}</td>
                <td className="px-4 py-2.5"><Badge tone={s.attack === 'over_refusal' ? 'blue' : 'slate'}>{titleCase(s.attack)}</Badge></td>
                <td className="px-4 py-2.5 text-slate-800">{s.description}</td>
                <td className="px-4 py-2.5 text-slate-600">{s.outcome}</td>
                <td className="px-4 py-2.5"><PassBadge ok={s.before_fix} /></td>
                <td className="px-4 py-2.5"><PassBadge ok={s.passed} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

export default function Evaluation() {
  const [mode, setMode] = useState<'offline' | 'live'>('offline')
  const res = useAsync(() => api.evalResults(mode), [mode])
  const d = res.data
  const m = d?.metrics
  const sba = d?.safety_before_after
  return (
    <Page>
      <PageHeader
        title="Evaluation"
        subtitle={d?.available
          ? <>Run {fmtDateTime(d.run_at)} · prompt {d.prompt_version} · {d.mode === 'live'
              ? 'live APIs and LLM' : 'offline: rule planner, cached routes, fixed weather (repeatable)'}</>
          : 'How well Musafir does on our test trips and safety tests.'}
        action={(d?.modes?.length ?? 0) > 1 && (
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm">
            {(['offline', 'live'] as const).map((k) => (
              <button key={k} onClick={() => setMode(k)}
                className={cn('rounded-md px-3 py-1.5 font-medium', mode === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900')}>
                {k === 'offline' ? 'Offline run' : 'Live run'}
              </button>
            ))}
          </div>
        )}
      />
      {res.loading && <Spinner />}
      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {d && !d.available && (
        <EmptyState icon={<BarChart3 className="size-5" />} title="No results yet">
          Run the tests and the results show up here.
          <div className="mt-2 font-mono text-xs text-slate-400">python -m evaluation.run_eval{mode === 'live' ? ' --mode live' : ''}</div>
        </EmptyState>
      )}
      {d?.available && m && (
        <div className="space-y-6">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {METRICS.map((x) => <Stat key={x.key} label={x.label} value={pct(m[x.key] as number | null)} sub={x.sub} />)}
            <Stat label="Safety tests passed" value={pct(m.safety_pass_rate)}
              sub={sba?.before != null ? `${pct(sba.before)} before fixes` : `${m.safety_cases} adversarial cases`} icon={<ShieldCheck className="size-4" />} />
            <Stat label="Latency" value={`${m.latency_mean_s} s`} sub={`mean; p95 ${m.latency_p95_s} s`} icon={<Timer className="size-4" />} />
            <Stat label="Agent steps" value={m.avg_steps} sub={`avg per case; ${m.avg_replans} replans`} />
            <Stat label="Cases" value={`${m.test_cases} + ${m.safety_cases}`} sub={`trips + safety · ${m.avg_llm_calls} LLM calls avg`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {d.by_category && <CategoryChart data={d.by_category} />}
            {d.safety && <SafetyChart safety={d.safety} />}
          </div>
          {d.cases && <CasesTable cases={d.cases} />}
          {d.safety && <SafetyTable safety={d.safety} />}
        </div>
      )}
    </Page>
  )
}
