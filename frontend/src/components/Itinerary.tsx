import { BedDouble, Car, CloudRain, CloudSnow, Cloud, Sun, CloudSun, MapPin, Utensils } from 'lucide-react'
import type { DayPlan, Itinerary as It, Weather } from '../lib/types'
import { clean, cn, fmtDate, pkr, titleCase } from '../lib/utils'
import { Badge } from './ui'
import RouteMap from './RouteMap'

function WeatherChip({ w }: { w: Weather }) {
  const c = w.condition.toLowerCase()
  const Icon = /snow/.test(c) ? CloudSnow : /rain|drizzle|shower|storm/.test(c) ? CloudRain : /overcast|cloud/.test(c) ? Cloud : /partly/.test(c) ? CloudSun : Sun
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs',
      w.travel_warning ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-sky-900')} title={`Source: ${w.source}`}>
      <Icon className="size-3.5" />
      <span className="capitalize">{w.condition}</span>
      {w.temp_min_c != null && <span className="opacity-70">{Math.round(w.temp_min_c)}° to {Math.round(w.temp_max_c ?? 0)}°</span>}
      {w.rain_chance_pct != null && <span className="opacity-70">{Math.round(w.rain_chance_pct)}% rain</span>}
    </span>
  )
}

function Day({ d }: { d: DayPlan }) {
  const travel = d.drive_hours > 0
  return (
    <article className="grid gap-4 border-b border-slate-100 py-6 last:border-0 sm:grid-cols-[120px_1fr]">
      <div>
        <div className="text-sm font-semibold text-accent-700">Day {d.day}</div>
        <div className="text-sm text-slate-500">{fmtDate(d.date)}</div>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold text-slate-900">{clean(d.title)}</h3>
          <span className="text-sm text-slate-600">about <span className="font-semibold text-slate-900">{pkr(d.est_cost_pkr)}</span></span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-700">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1">
            {travel ? <><Car className="size-3.5" />{d.from_place} to {d.to_place}, {d.distance_km.toFixed(0)} km, {d.drive_hours.toFixed(1)} h</> : <><MapPin className="size-3.5" />{d.to_place}</>}
          </span>
          {d.weather && <WeatherChip w={d.weather} />}
          {d.stay && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1">
              <BedDouble className="size-3.5" />{d.stay.area}, {titleCase(d.stay.tier ?? '').toLowerCase()} hotel
              {d.stay.est_cost_per_night_pkr != null && <span className="opacity-70">{pkr(d.stay.est_cost_per_night_pkr)} a night</span>}
            </span>
          )}
        </div>
        {d.stops.length > 0 && <p className="mt-3 text-sm text-slate-600"><span className="text-slate-400">Stops:</span> {d.stops.join(', ')}</p>}
        {d.activities.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {d.activities.map((a) => (
              <li key={a.name} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm">
                {a.name} <span className="text-slate-500">{a.est_cost_pkr ? pkr(a.est_cost_pkr) : 'free'}</span>
              </li>
            ))}
          </ul>
        )}
        {d.meals.length > 0 && (
          <p className="mt-3 flex gap-1.5 text-sm text-slate-600"><Utensils className="mt-0.5 size-3.5 shrink-0 text-slate-400" />{d.meals.map(clean).join('. ')}</p>
        )}
        {d.notes.length > 0 && (
          <ul className="mt-3 space-y-1 text-sm">
            {d.notes.map((n, i) => (
              <li key={i} className={cn('flex gap-2', /warning|closed|snow|long drive|icy/i.test(n) ? 'text-amber-800' : 'text-slate-600')}>
                <span className="mt-2 size-1 shrink-0 rounded-full bg-current" />{clean(n)}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  )
}

export default function Itinerary({ it }: { it: It }) {
  const c = it.constraints
  return (
    <div className="space-y-10">
      <section className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <div>
          <p className="text-[15px] leading-relaxed text-slate-700">{clean(it.summary)}</p>
          {(c.preferences.length > 0 || c.closures.length > 0) && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {c.preferences.map((p) => <Badge key={p} tone="accent" className="capitalize">{p}</Badge>)}
              {c.closures.map((p) => <Badge key={p} tone="red">{titleCase(p)} closed</Badge>)}
            </div>
          )}
          {c.assumptions.length > 0 && (
            <div className="mt-5 text-sm text-slate-500">
              <div className="font-medium text-slate-700">We assumed</div>
              <ul className="mt-1 space-y-0.5">{c.assumptions.map((a) => <li key={a}>{clean(a)}</li>)}</ul>
            </div>
          )}
        </div>
        <div className="h-80 overflow-hidden rounded-xl border border-slate-200">
          {it.map_points.length > 0 || it.route_geometry.length > 1 ? <RouteMap geometry={it.route_geometry} points={it.map_points} />
            : <div className="flex h-full items-center justify-center text-sm text-slate-400">No route to show</div>}
        </div>
      </section>

      <section>
        <h2 className="text-xl font-semibold">Your days</h2>
        <div className="mt-2">{it.days.map((d) => <Day key={d.day} d={d} />)}</div>
      </section>

      {it.trade_offs.length > 0 && (
        <section>
          <h2 className="text-xl font-semibold">Why this plan</h2>
          <p className="mt-1 text-sm text-slate-500">Musafir priced the other options too. Here is what it compared.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {it.trade_offs.map((t) => (
              <div key={t.topic} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">{t.topic}</h3>
                  <Badge tone="accent">{clean(t.recommendation)}</Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500">{clean(t.option_a)} or {clean(t.option_b)}</p>
                <p className="mt-2 text-sm text-slate-700">{clean(t.reason)}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {(it.limitations.length > 0 || it.sources.length > 0) && (
        <section className="grid gap-6 rounded-xl bg-slate-50 p-5 text-sm md:grid-cols-2">
          {it.limitations.length > 0 && (
            <div>
              <h3 className="font-semibold">Keep in mind</h3>
              <ul className="mt-2 space-y-1 text-slate-600">{it.limitations.map((l) => <li key={l}>{clean(l)}</li>)}</ul>
            </div>
          )}
          {it.sources.length > 0 && (
            <div>
              <h3 className="font-semibold">Where the facts come from</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">{it.sources.map((s) => <Badge key={s} tone="slate" className="font-mono">{s}</Badge>)}</div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
