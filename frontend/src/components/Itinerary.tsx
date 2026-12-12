import { BedDouble, BookOpen, Car, CloudRain, CloudSnow, Cloud, Sun, CloudSun, AlertTriangle, Scale, Utensils, MapPin, CalendarDays } from 'lucide-react'
import type { DayPlan, Itinerary as It, Weather } from '../lib/types'
import { cn, fmtDate, pkr, titleCase } from '../lib/utils'
import { Badge, Card, CardHeader, EstimateBadge } from './ui'
import RouteMap from './RouteMap'

function WeatherChip({ w }: { w: Weather }) {
  const c = w.condition.toLowerCase()
  const Icon = /snow/.test(c) ? CloudSnow : /rain|drizzle|shower|storm/.test(c) ? CloudRain : /overcast|cloud/.test(c) ? Cloud : /partly/.test(c) ? CloudSun : Sun
  return (
    <div className={cn('inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs ring-1 ring-inset',
      w.travel_warning ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-sky-50 text-sky-900 ring-sky-100')}
      title={`${w.travel_warning ?? ''} (source: ${w.source})`}>
      <Icon className="size-3.5" />
      <span className="capitalize">{w.condition}</span>
      {w.temp_min_c != null && <span className="text-slate-500">{Math.round(w.temp_min_c)}° / {Math.round(w.temp_max_c ?? 0)}°</span>}
      {w.rain_chance_pct != null && <span className="text-slate-500">· {Math.round(w.rain_chance_pct)}%</span>}
    </div>
  )
}

function DayCard({ d }: { d: DayPlan }) {
  const travel = d.drive_hours > 0
  return (
    <Card className="overflow-hidden">
      <div className="flex items-stretch">
        <div className={cn('flex w-16 shrink-0 flex-col items-center justify-center border-r border-slate-100 py-4',
          d.kind === 'stay' ? 'bg-accent-50/60' : 'bg-slate-50')}>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Day</span>
          <span className="text-2xl font-semibold leading-none text-slate-900">{d.day}</span>
        </div>
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-xs text-slate-500">{fmtDate(d.date)}</div>
              <h4 className="text-[15px] font-semibold text-slate-900">{d.title}</h4>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">{pkr(d.est_cost_pkr)}</span>
              <EstimateBadge />
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            {travel ? (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1">
                <Car className="size-3.5" /> {d.from_place} → {d.to_place} · {d.distance_km.toFixed(0)} km · {d.drive_hours.toFixed(1)} h
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1"><MapPin className="size-3.5" /> {d.to_place}</span>
            )}
            {d.weather ? <WeatherChip w={d.weather} /> : <Badge tone="slate">no weather data</Badge>}
            {d.stay && (
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2 py-1">
                <BedDouble className="size-3.5" /> {d.stay.area} · {titleCase(d.stay.tier ?? '')}
                {d.stay.est_cost_per_night_pkr != null && <span className="text-slate-400">~{pkr(d.stay.est_cost_per_night_pkr)}/night</span>}
              </span>
            )}
          </div>
          {d.stops.length > 0 && <p className="mt-2 text-xs text-slate-500">Stops: {d.stops.join(' · ')}</p>}
          {d.activities.length > 0 && (
            <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {d.activities.map((a) => (
                <li key={a.name} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-2.5 py-1.5 text-sm">
                  <span className="truncate text-slate-800">{a.name}</span>
                  <span className="shrink-0 text-xs text-slate-500">{a.est_cost_pkr ? pkr(a.est_cost_pkr) : 'free'}</span>
                </li>
              ))}
            </ul>
          )}
          {d.meals.length > 0 && (
            <p className="mt-2.5 flex gap-1.5 text-xs text-slate-500"><Utensils className="mt-0.5 size-3.5 shrink-0" />{d.meals.join(' · ')}</p>
          )}
          {d.notes.length > 0 && (
            <ul className="mt-2.5 space-y-1">
              {d.notes.map((n, i) => (
                <li key={i} className={cn('flex gap-1.5 text-xs', /warning|closed|snow|long drive/i.test(n) ? 'text-amber-800' : 'text-slate-600')}>
                  <span className="mt-1.5 size-1 shrink-0 rounded-full bg-current" />{n}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  )
}

export default function Itinerary({ it }: { it: It }) {
  const c = it.constraints
  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <div className="grid lg:grid-cols-[1fr_1.1fr]">
          <div className="p-5">
            <h2 className="text-lg font-semibold tracking-tight">{it.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{it.summary}</p>
            <div className="mt-4 flex flex-wrap gap-1.5">
              <Badge tone="slate"><CalendarDays className="size-3" />{c.days} days{c.start_date ? ` from ${fmtDate(c.start_date)}` : ''}</Badge>
              <Badge tone="slate">{c.travellers} traveller{c.travellers > 1 ? 's' : ''}</Badge>
              {c.transport_mode && <Badge tone="slate">{titleCase(c.transport_mode)}</Badge>}
              {c.stay_tier && <Badge tone="slate">{titleCase(c.stay_tier)} stays</Badge>}
              {c.preferences.map((p) => <Badge key={p} tone="accent">{p}</Badge>)}
              {c.closures.map((p) => <Badge key={p} tone="red">closed: {p}</Badge>)}
            </div>
            {c.assumptions.length > 0 && (
              <div className="mt-4 rounded-lg bg-slate-50 p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Assumptions</div>
                <ul className="mt-1 space-y-0.5 text-xs text-slate-600">{c.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
              </div>
            )}
          </div>
          <div className="h-72 border-t border-slate-100 lg:h-auto lg:min-h-80 lg:border-l lg:border-t-0">
            {it.map_points.length > 0 ? <RouteMap geometry={it.route_geometry} points={it.map_points} /> : (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">No route data</div>
            )}
          </div>
        </div>
      </Card>

      <div className="space-y-3">{it.days.map((d) => <DayCard key={d.day} d={d} />)}</div>

      {it.trade_offs.length > 0 && (
        <Card>
          <CardHeader title="Trade-offs" icon={<Scale className="size-4" />} subtitle="Options the agent priced with the same tools before choosing." />
          <div className="divide-y divide-slate-100">
            {it.trade_offs.map((t) => (
              <div key={t.topic} className="grid gap-2 px-5 py-4 sm:grid-cols-[180px_1fr]">
                <div>
                  <div className="text-sm font-medium text-slate-900">{t.topic}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{t.option_a} vs {t.option_b}</div>
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="accent">{t.recommendation}</Badge>
                    {t.cost_difference_pkr != null && t.cost_difference_pkr !== 0 && (
                      <span className="text-xs text-slate-500">difference {pkr(Math.abs(t.cost_difference_pkr))}</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm text-slate-600">{t.reason}</p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {it.limitations.length > 0 && (
          <Card>
            <CardHeader title="Limitations" icon={<AlertTriangle className="size-4" />} />
            <ul className="space-y-1.5 px-5 py-4 text-sm text-slate-600">{it.limitations.map((l) => <li key={l}>• {l}</li>)}</ul>
          </Card>
        )}
        {it.sources.length > 0 && (
          <Card>
            <CardHeader title="Sources" icon={<BookOpen className="size-4" />} subtitle="Every figure comes from one of these." />
            <div className="flex flex-wrap gap-1.5 px-5 py-4">{it.sources.map((s) => <Badge key={s} tone="slate" className="font-mono">{s}</Badge>)}</div>
          </Card>
        )}
      </div>
    </div>
  )
}
