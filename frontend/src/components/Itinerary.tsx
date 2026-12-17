import { useState } from 'react'
import { Backpack, BedDouble, Car, Check, Cloud, CloudRain, CloudSnow, CloudSun, Copy, ExternalLink, Landmark, MapPin, Moon, Navigation, Phone, Printer, Route, Sun, Utensils } from 'lucide-react'
import type { DayPlan, Itinerary as It, Weather } from '../lib/types'
import { clean, cn, fmtDate, pkr, titleCase } from '../lib/utils'
import { Badge, Button } from './ui'
import RouteMap from './RouteMap'

const maps = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
const directions = (from: string, to: string) =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(`${from}, Pakistan`)}&destination=${encodeURIComponent(`${to}, Pakistan`)}`

const duration = (h: number) => {
  const m = Math.round(h * 60)
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`
}
const clock = (minutes: number) => {
  const h = Math.floor(minutes / 60) % 24
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** Departure, breaks and arrival for a drive, leaving at 7 am with a 30 min break every 4 hours. */
function driveSchedule(d: DayPlan) {
  const out: { time: string; what: string }[] = []
  let t = 7 * 60
  out.push({ time: clock(t), what: `Leave ${d.from_place}` })
  let left = Math.round(d.drive_hours * 60)
  let stop = 0
  while (left > 270) {
    t += 240
    left -= 240
    const place = d.stops[stop++]
    out.push({ time: clock(t), what: place ? `Break near ${place}, 30 min` : 'Food and fuel break, 30 min' })
    t += 30
  }
  out.push({ time: clock(t + left), what: `Arrive in ${d.to_place}` })
  return out
}

function WeatherChip({ w }: { w: Weather }) {
  const c = w.condition.toLowerCase()
  const Icon = /snow/.test(c) ? CloudSnow : /rain|drizzle|shower|storm/.test(c) ? CloudRain : /overcast|cloud/.test(c) ? Cloud : /partly/.test(c) ? CloudSun : Sun
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs',
      w.travel_warning ? 'bg-amber-100 text-amber-900' : 'bg-sky-50 text-sky-900')}>
      <Icon className="size-3.5" />
      <span className="capitalize">{w.condition}</span>
      {w.temp_min_c != null && <span className="opacity-70">{Math.round(w.temp_min_c)}° to {Math.round(w.temp_max_c ?? 0)}°C</span>}
      {w.rain_chance_pct != null && <span className="opacity-70">{Math.round(w.rain_chance_pct)}% rain</span>}
    </span>
  )
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-100 p-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{icon}{title}</div>
      {children}
    </div>
  )
}

function Day({ d }: { d: DayPlan }) {
  const travel = d.drive_hours > 0 && d.from_place !== d.to_place
  return (
    <article className="break-inside-avoid rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold text-white">Day {d.day}</span>
        <span className="text-sm text-slate-500">{fmtDate(d.date)}</span>
        <h3 className="text-lg font-semibold text-slate-900">{clean(d.title)}</h3>
        {d.weather && <WeatherChip w={d.weather} />}
        <span className="ml-auto text-sm text-slate-600">about <span className="font-semibold text-slate-900">{pkr(d.est_cost_pkr)}</span></span>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {travel && (
          <Section icon={<Car className="size-4" />} title="Drive">
            <div className="text-sm font-medium">{d.from_place} to {d.to_place}</div>
            <div className="text-sm text-slate-600">{d.distance_km.toFixed(0)} km, {duration(d.drive_hours)}</div>
            <ol className="mt-2 space-y-1 text-sm">
              {driveSchedule(d).map((s, i) => (
                <li key={i} className="flex gap-3"><span className="w-16 shrink-0 tabular-nums text-slate-500">{s.time}</span>{s.what}</li>
              ))}
            </ol>
            {d.stops.length > 0 && <div className="mt-2 text-xs text-slate-500">On the way: {d.stops.join(', ')}</div>}
            <a href={directions(d.from_place, d.to_place)} target="_blank" rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-800 print:hidden">
              <Navigation className="size-3.5" />Open directions
            </a>
          </Section>
        )}
        {d.stay && (
          <Section icon={<BedDouble className="size-4" />} title="Hotel">
            <div className="text-sm font-medium">{d.stay.area}</div>
            <div className="text-sm text-slate-600">
              {titleCase(d.stay.tier ?? 'standard')}{d.stay.est_cost_per_night_pkr != null && `, about ${pkr(d.stay.est_cost_per_night_pkr)} a night`}
            </div>
            <ul className="mt-2 space-y-1 text-sm">
              {(d.stay.hotels ?? []).map((h) => (
                <li key={h.name}>
                  <a href={h.map_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-accent-800 hover:underline">
                    <MapPin className="size-3.5" />{h.name}
                  </a>
                </li>
              ))}
              <li>
                <a href={maps(`hotels in ${d.stay.area}, Pakistan`)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-900">
                  <ExternalLink className="size-3.5" />{d.stay.hotels?.length ? 'More hotels' : 'Find hotels'} on Google Maps
                </a>
              </li>
            </ul>
          </Section>
        )}
        {d.activities.length > 0 && (
          <Section icon={<Landmark className="size-4" />} title="Things to do">
            <ul className="space-y-1 text-sm">
              {d.activities.map((a) => (
                <li key={a.name} className="flex items-baseline justify-between gap-3">
                  <a href={maps(`${a.name}, ${d.to_place}, Pakistan`)} target="_blank" rel="noreferrer" className="text-slate-800 hover:text-accent-800 hover:underline">{a.name}</a>
                  <span className="shrink-0 text-xs text-slate-500">{a.est_cost_pkr ? pkr(a.est_cost_pkr) : 'Free'}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        {d.meals.length > 0 && (
          <Section icon={<Utensils className="size-4" />} title="Food">
            <ul className="space-y-1 text-sm text-slate-700">{d.meals.map((m) => <li key={m}>{clean(m)}</li>)}</ul>
          </Section>
        )}
      </div>

      {d.notes.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {d.notes.map((n, i) => (
            <li key={i} className={cn('flex gap-2', /warning|closed|snow|long drive|icy/i.test(n) ? 'text-amber-800' : 'text-slate-600')}>
              <span className="mt-2 size-1 shrink-0 rounded-full bg-current" />{clean(n)}
            </li>
          ))}
        </ul>
      )}
    </article>
  )
}

function packingList(it: It): string[] {
  const w = it.days.flatMap((d) => (d.weather ? [d.weather] : []))
  const min = Math.min(...w.map((x) => x.temp_min_c ?? 99))
  const max = Math.max(...w.map((x) => x.temp_max_c ?? -99))
  const out = ['CNIC and a copy', 'Cash for tolls and small places', 'Medicines and a first aid kit', 'Phone charger and power bank', 'Water and snacks']
  if (w.length && min < 5) out.push(`Heavy jacket, gloves, cap (down to ${Math.round(min)}°C)`)
  else if (w.length && min < 15) out.push(`A warm layer for nights (${Math.round(min)}°C)`)
  if (w.length && max > 30) out.push(`Sunscreen and light clothes (up to ${Math.round(max)}°C)`)
  if (w.some((x) => (x.rain_chance_pct ?? 0) >= 40 || /rain|snow|shower/i.test(x.condition))) out.push('Raincoat and waterproof shoes')
  if (it.constraints.transport_mode === 'own_car') out.push('Car papers, licence, spare tyre')
  return out
}

const NUMBERS = [['Rescue and ambulance', '1122'], ['Police', '15'], ['Motorway police', '130'], ['Fire', '16']]

function asText(it: It) {
  const lines = [clean(it.title), `Estimated total: ${pkr(it.total_est_cost_pkr)}`, '']
  for (const d of it.days) {
    lines.push(`Day ${d.day}, ${fmtDate(d.date)}: ${clean(d.title)}`)
    if (d.drive_hours > 0) lines.push(`  Drive: ${d.from_place} to ${d.to_place}, ${d.distance_km.toFixed(0)} km, ${duration(d.drive_hours)}`)
    if (d.stay) lines.push(`  Hotel: ${d.stay.hotels?.map((h) => h.name).join(' / ') || d.stay.area}`)
    if (d.activities.length) lines.push(`  To do: ${d.activities.map((a) => a.name).join(', ')}`)
  }
  return lines.join('\n')
}

const INTERNAL = /knowledge base|cached|live routing was unavailable/i

export default function Itinerary({ it }: { it: It }) {
  const c = it.constraints
  const limitations = it.limitations.filter((l) => !INTERNAL.test(l))
  const [copied, setCopied] = useState<'ok' | 'failed' | null>(null)
  const km = it.days.reduce((s, d) => s + d.distance_km, 0)
  const hours = it.days.reduce((s, d) => s + d.drive_hours, 0)
  const places = new Set(it.days.flatMap((d) => d.activities.map((a) => a.name))).size
  const stats = [
    { icon: <Route className="size-4" />, label: 'Distance', value: `${Math.round(km).toLocaleString()} km` },
    { icon: <Car className="size-4" />, label: 'Driving', value: duration(hours) },
    { icon: <Moon className="size-4" />, label: 'Nights', value: String(it.days.filter((d) => d.stay).length) },
    { icon: <Landmark className="size-4" />, label: 'Things to do', value: String(places) },
  ]
  const copy = () => navigator.clipboard.writeText(asText(it)).then(() => setCopied('ok'), () => setCopied('failed'))

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-slate-500">{s.icon}{s.label}</div>
            <div className="mt-1 text-xl font-semibold">{s.value}</div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <p className="text-[15px] leading-relaxed text-slate-700">{clean(it.summary)}</p>
          {(c.closures.length > 0 || c.assumptions.length > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {c.closures.map((p) => <Badge key={p} tone="red">{titleCase(p)} closed</Badge>)}
              {c.assumptions.map((a) => <Badge key={a} className="whitespace-normal">{clean(a)}</Badge>)}
            </div>
          )}
          {it.days.map((d) => <Day key={d.day} d={d} />)}
        </div>

        <aside className="space-y-4">
          <div className="h-64 overflow-hidden rounded-xl border border-slate-200 print:hidden">
            {it.map_points.length > 0 || it.route_geometry.length > 1 ? <RouteMap geometry={it.route_geometry} points={it.map_points} />
              : <div className="flex h-full items-center justify-center text-sm text-slate-400">No map for this trip</div>}
          </div>
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" size="sm" className="flex-1" onClick={copy}>
              {copied === 'ok' ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied === 'ok' ? 'Copied' : copied === 'failed' ? "Couldn't copy" : 'Copy plan'}
            </Button>
            <Button variant="outline" size="sm" className="flex-1" onClick={() => window.print()}><Printer className="size-4" />Save as PDF</Button>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Backpack className="size-4" />What to pack</h3>
            <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
              {packingList(it).map((p) => (
                <li key={p}><label className="flex items-start gap-2"><input type="checkbox" className="mt-1 accent-accent-700" />{p}</label></li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-slate-200 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold"><Phone className="size-4" />Emergency numbers</h3>
            <ul className="mt-2 space-y-1.5 text-sm">
              {NUMBERS.map(([l, n]) => (
                <li key={n} className="flex justify-between"><span className="text-slate-600">{l}</span><a href={`tel:${n}`} className="font-semibold">{n}</a></li>
              ))}
            </ul>
          </div>
          {limitations.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <h3 className="text-sm font-semibold text-amber-900">Keep in mind</h3>
              <ul className="mt-2 space-y-1.5 text-sm text-amber-900/90">{limitations.map((l) => <li key={l}>{clean(l).replace(/\s*\([\w_]+\.md\)/g, '')}</li>)}</ul>
            </div>
          )}
        </aside>
      </div>

      {it.trade_offs.length > 0 && (
        <section className="print:hidden">
          <h2 className="text-lg font-semibold">Other options</h2>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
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
    </div>
  )
}
