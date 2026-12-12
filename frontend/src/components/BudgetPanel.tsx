import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Wallet } from 'lucide-react'
import type { Itinerary } from '../lib/types'
import { pkr, shortPkr, titleCase } from '../lib/utils'
import { Badge, Card, CardHeader, EstimateBadge, Stat } from './ui'

const catName = (k: string) => (k === 'buffer' ? 'Extra' : titleCase(k))
const CAT_COLOR: Record<string, string> = {
  transport: '#0f766e', stay: '#6366f1', food: '#f59e0b', activities: '#ec4899', buffer: '#94a3b8',
}

function DarkTip({ active, payload, label, budget }: { active?: boolean; payload?: { name: string; value: number; color?: string; payload?: Record<string, number> }[]; label?: string; budget?: number | null }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg bg-slate-900 px-3 py-2 text-xs text-white shadow-lg">
      <div className="mb-1 font-medium text-slate-300">{label}</div>
      {payload.map((p) => (
        <div key={p.name} className="flex items-center gap-2">
          <span className="size-2 rounded-full" style={{ background: p.color }} />
          <span className="text-slate-300">{p.name}</span>
          <span className="ml-auto font-semibold">{pkr(p.value)}</span>
        </div>
      ))}
      {budget != null && <div className="mt-1 border-t border-slate-700 pt-1 text-slate-400">budget {pkr(budget)}</div>}
    </div>
  )
}

export default function BudgetPanel({ it }: { it: Itinerary }) {
  const b = it.budget
  const budget = it.constraints.budget_pkr
  // the per-day figures leave the contingency out, so spread it across the days to keep the curve on the total
  const daySum = it.days.reduce((s, d) => s + d.est_cost_pkr, 0)
  const scale = daySum > 0 ? it.total_est_cost_pkr / daySum : 1
  let run = 0
  const perDay = it.days.map((d) => {
    run += d.est_cost_pkr * scale
    return { name: `Day ${d.day}`, day: Math.round(d.est_cost_pkr), cumulative: Math.round(run) }
  })
  const cats = Object.entries(b.by_category).map(([k, v]) => ({ name: catName(k), key: k, value: v }))
  const left = budget != null ? budget - it.total_est_cost_pkr : null
  const peak = Math.max(budget ?? 0, it.total_est_cost_pkr) * 1.08
  const step = peak > 200000 ? 50000 : peak > 50000 ? 20000 : 5000
  const yMax = Math.ceil(peak / step) * step

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Estimated total" value={pkr(it.total_est_cost_pkr)} sub={<EstimateBadge />} icon={<Wallet className="size-4" />} />
        <Stat label="Budget" value={pkr(budget)} sub={left == null ? 'No budget given' : left >= 0 ? `${pkr(left)} left` : <span className="text-red-600">{pkr(-left)} over</span>} />
        <Stat label="Per person" value={pkr(b.per_person_pkr)} sub={`${it.constraints.travellers} ${it.constraints.travellers > 1 ? 'people' : 'person'}`} />
        <Stat label="Per day" value={pkr(b.per_day_pkr)} sub={`${it.days.length} days`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <Card>
          <CardHeader title="Spending day by day" subtitle="Running total, including 10% extra for surprises" action={<EstimateBadge />} />
          <div className="h-72 px-2 py-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={perDay} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="fillCum" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="fillDay" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366f1" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#64748b' }} tickFormatter={shortPkr} width={44} domain={[0, yMax]} />
                <Tooltip content={<DarkTip budget={budget} />} cursor={{ stroke: '#cbd5e1', strokeDasharray: '3 3' }} />
                {budget != null && (
                  <ReferenceLine y={budget} stroke="#dc2626" strokeDasharray="6 4"
                    label={{ value: `Budget ${shortPkr(budget)}`, position: 'insideTopRight', fill: '#dc2626', fontSize: 11 }} />
                )}
                <Area type="monotone" dataKey="day" name="Spent that day" stroke="#6366f1" strokeWidth={1.5} fill="url(#fillDay)" />
                <Area type="monotone" dataKey="cumulative" name="Running total" stroke="#0f766e" strokeWidth={2} fill="url(#fillCum)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <CardHeader title="Where the money goes" />
          <div className="h-72 px-2 py-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cats} layout="vertical" margin={{ top: 0, right: 20, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={shortPkr} />
                <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#334155' }} width={78} />
                <Tooltip content={<DarkTip />} cursor={{ fill: '#f1f5f9' }} />
                <Bar dataKey="value" name="Estimate" radius={[0, 4, 4, 0]} barSize={18}>
                  {cats.map((c) => <Cell key={c.key} fill={CAT_COLOR[c.key] ?? '#64748b'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Full breakdown" subtitle={`Rates from ${b.rates_version}`} />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-5 py-2.5 font-medium">What</th>
                <th className="px-5 py-2.5 font-medium">Category</th>
                <th className="px-5 py-2.5 font-medium">How we worked it out</th>
                <th className="px-5 py-2.5 text-right font-medium">Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {b.line_items.map((l, i) => (
                <tr key={i}>
                  <td className="px-5 py-2.5 text-slate-900">{l.label}</td>
                  <td className="px-5 py-2.5">
                    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <span className="size-2 rounded-full" style={{ background: CAT_COLOR[l.category] ?? '#64748b' }} />{catName(l.category)}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-xs text-slate-500">{l.basis}</td>
                  <td className="px-5 py-2.5 text-right font-medium tabular-nums">{pkr(l.amount_pkr)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50/60">
                <td colSpan={3} className="px-5 py-3 text-sm font-semibold">Total <Badge tone="amber" className="ml-2">Estimate</Badge></td>
                <td className="px-5 py-3 text-right font-semibold tabular-nums">{pkr(b.total_pkr)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {b.notes.length > 0 && <ul className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">{b.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      </Card>
    </div>
  )
}
