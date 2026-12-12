import { BarChart3, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync } from '../lib/hooks'
import { titleCase } from '../lib/utils'
import { Badge, Card, CardHeader, EmptyState, ErrorState, PageHeader, Spinner, Stat } from '../components/ui'

type Row = Record<string, unknown>

function fmt(v: unknown): string {
  if (typeof v === 'number') return v <= 1 && v >= 0 && !Number.isInteger(v) ? `${(v * 100).toFixed(1)}%` : v.toLocaleString()
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (v == null) return '—'
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

function Table({ title, rows, icon }: { title: string; rows: Row[]; icon?: React.ReactNode }) {
  if (!rows.length) return null
  const cols = Object.keys(rows[0]).slice(0, 8)
  return (
    <Card className="overflow-hidden">
      <CardHeader title={title} icon={icon} subtitle={`${rows.length} cases`} />
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-100 bg-slate-50/60 text-left text-xs text-slate-500">
            {cols.map((c) => <th key={c} className="px-4 py-2.5 font-medium">{titleCase(c)}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => (
              <tr key={i}>
                {cols.map((c) => {
                  const v = r[c]
                  const pass = c === 'passed' || c === 'pass' || c === 'success'
                  return (
                    <td key={c} className="max-w-xs truncate px-4 py-2.5 text-slate-700">
                      {pass && typeof v === 'boolean' ? <Badge tone={v ? 'green' : 'red'}>{v ? 'pass' : 'fail'}</Badge> : fmt(v)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Renders whatever evaluation/results/latest.json holds: a `metrics` object and `cases` / `safety` arrays. */
export default function Evaluation() {
  const res = useAsync(() => api.evalResults(), [])
  const d = res.data
  const metrics = (d?.metrics ?? {}) as Record<string, unknown>
  const cases = (d?.cases ?? []) as Row[]
  const safety = (d?.safety ?? []) as Row[]
  return (
    <div>
      <PageHeader title="Evaluation" subtitle="Task success, tool correctness, budget adherence, faithfulness, latency and safety results." />
      {res.loading && <Spinner />}
      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {d && !d.available && (
        <EmptyState icon={<BarChart3 className="size-5" />} title="No evaluation run yet">
          {d.message ?? 'Run the evaluation script and the results show up here.'}
          <div className="mt-2 font-mono text-xs text-slate-400">python -m evaluation.run_eval</div>
        </EmptyState>
      )}
      {d?.available && (
        <div className="space-y-6">
          {Object.keys(metrics).length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Object.entries(metrics).map(([k, v]) => <Stat key={k} label={titleCase(k)} value={fmt(v)} />)}
            </div>
          )}
          <Table title="Test cases" rows={cases} icon={<BarChart3 className="size-4" />} />
          <Table title="Safety tests" rows={safety} icon={<ShieldCheck className="size-4" />} />
        </div>
      )}
    </div>
  )
}
