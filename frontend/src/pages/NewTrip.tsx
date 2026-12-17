import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, ChevronDown, X } from 'lucide-react'
import { api } from '../lib/api'
import { useAsync, useUser } from '../lib/hooks'
import { checkTripForm, LIMITS } from '../lib/checks'
import { cn, fmtDateTime, pkr } from '../lib/utils'
import { Button, ErrorState, Input, Label, Select, StatusBadge } from '../components/ui'

const PREFS = ['scenic', 'comfortable', 'family', 'adventure', 'budget', 'food', 'culture', 'relaxed']
const PLACES = ['Islamabad', 'Lahore', 'Karachi', 'Peshawar', 'Rawalpindi', 'Hunza', 'Skardu', 'Gilgit', 'Fairy Meadows', 'Naran', 'Kaghan', 'Swat', 'Kalam', 'Murree', 'Nathia Gali', 'Chitral']
const EXAMPLES = [
  { label: 'Hunza, 5 days', text: '5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays' },
  { label: 'Murree with family', text: '3 day family trip from Lahore to Murree for 4 people, budget 60k' },
  { label: 'Skardu, one week', text: 'Islamabad to Skardu for a week, adventure, 2 travellers, PKR 150,000' },
  { label: 'Cheap weekend in Swat', text: 'Weekend in Swat from Peshawar, cheap stays, 25000 rupees' },
]
const POPULAR = [
  { name: 'Hunza', line: 'Forts, Attabad Lake, Passu', text: '5 days, Islamabad to Hunza, PKR 120,000' },
  { name: 'Skardu', line: 'Lakes, Shigar, cold desert', text: '6 days, Islamabad to Skardu, PKR 150,000' },
  { name: 'Swat', line: 'Malam Jabba, Kalam, rivers', text: '4 days, Islamabad to Swat, PKR 70,000' },
  { name: 'Murree', line: 'Pine hills, Nathia Gali', text: '3 days, Lahore to Murree, PKR 60,000' },
  { name: 'Lahore', line: 'Fort, Badshahi, food streets', text: '3 days, Islamabad to Lahore, PKR 60,000' },
  { name: 'Multan', line: 'Shrines, old city, pottery', text: '3 days, Lahore to Multan, PKR 60,000' },
  { name: 'Karachi', line: 'Beaches, old town, seafood', text: '5 days, Lahore to Karachi, PKR 150,000' },
  { name: 'Gwadar', line: 'Coastline and fish harbour', text: '6 days, Karachi to Gwadar, PKR 160,000' },
]

export default function NewTrip() {
  const nav = useNavigate()
  const { userId } = useUser()
  const recent = useAsync(() => api.trips(userId), [userId])
  const [goal, setGoal] = useState('')
  const [more, setMore] = useState(false)
  const [origin, setOrigin] = useState('')
  const [dests, setDests] = useState<string[]>([])
  const [destInput, setDestInput] = useState('')
  const [days, setDays] = useState('')
  const [startDate, setStartDate] = useState('')
  const [budget, setBudget] = useState('')
  const [travellers, setTravellers] = useState('')
  const [stay, setStay] = useState('')
  const [transport, setTransport] = useState('')
  const [prefs, setPrefs] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const constraints = useMemo(() => {
    const c: Record<string, unknown> = {}
    if (origin.trim()) c.origin = origin.trim()
    if (dests.length) c.destinations = dests
    if (days) c.days = Number(days)
    if (budget) c.budget_pkr = Number(budget)
    if (travellers) c.travellers = Number(travellers)
    if (startDate) c.start_date = startDate
    if (stay) c.stay_tier = stay
    if (transport) c.transport_mode = transport
    if (prefs.length) c.preferences = prefs
    return c
  }, [origin, dests, days, budget, travellers, startDate, stay, transport, prefs])
  const filled = Object.keys(constraints).length

  // if the text box is empty, build the request from the details
  const effectiveGoal = goal.trim() || [
    days && `${days} days`,
    (origin || dests.length) && `${origin || '?'} to ${dests.join(', ') || '?'}`,
    budget && `PKR ${Number(budget).toLocaleString()}`,
    travellers && `${travellers} travellers`,
    prefs.length && prefs.join(', '),
  ].filter(Boolean).join(', ')

  const addDest = (v: string) => {
    const s = v.trim()
    if (s && dests.length >= LIMITS.maxDestinations) { setError(`Pick at most ${LIMITS.maxDestinations} places to visit.`); setDestInput(''); return }
    if (s && !dests.some((d) => d.toLowerCase() === s.toLowerCase())) setDests([...dests, s])
    setDestInput('')
  }

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
    if (effectiveGoal.length < 3) { setError('Tell us where you want to go, or fill in the details.'); return }
    const problems = checkTripForm({ goal, origin, dests, days, budget, travellers, startDate })
    if (problems.length) { setError(problems.join(' ')); setMore(true); return }
    setBusy(true)
    setError(null)
    try {
      const r = await api.startPlan(effectiveGoal, userId, constraints)
      localStorage.setItem('musafir.lastTrip', r.thread_id)
      nav(`/trip/${r.thread_id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <>
      <section>
        <form onSubmit={submit} className="mx-auto max-w-3xl px-5 pb-4 pt-8 text-center">
          <h1 className="text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">Where do you want to go?</h1>

          <div className="mt-5 rounded-2xl border border-slate-200 bg-white p-2 text-left shadow-lg shadow-slate-200/60 focus-within:border-accent-500">
            <textarea
              rows={2}
              maxLength={2000}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit() } }}
              placeholder="5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"
              className="w-full resize-none bg-transparent px-3 py-2 text-lg outline-none placeholder:text-slate-400"
            />
            <div className="flex items-center gap-2 px-1 pb-1">
              <button type="button" onClick={() => setMore(!more)}
                className="flex items-center gap-1 rounded-full px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100">
                Add details{filled > 0 && <span className="rounded-full bg-accent-700 px-1.5 text-xs text-white">{filled}</span>}
                <ChevronDown className={cn('size-4 transition-transform', more && 'rotate-180')} />
              </button>
              <Button type="submit" loading={busy} className="ml-auto rounded-xl">Plan my trip <ArrowRight className="size-4" /></Button>
            </div>

            {more && (
              <div className="grid gap-3 border-t border-slate-100 px-2 pb-2 pt-4 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <Label>From</Label>
                  <Input list="places" value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Islamabad" />
                </div>
                <div className="sm:col-span-2">
                  <Label>To</Label>
                  <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1.5 focus-within:border-accent-500">
                    {dests.map((d) => (
                      <span key={d} className="inline-flex items-center gap-1 rounded-md bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-800">
                        {d}<button type="button" onClick={() => setDests(dests.filter((x) => x !== d))}><X className="size-3" /></button>
                      </span>
                    ))}
                    <input list="places" value={destInput} onChange={(e) => setDestInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addDest(destInput) } }}
                      onBlur={() => destInput && addDest(destInput)}
                      placeholder={dests.length ? '' : 'Hunza, Skardu'}
                      className="min-w-20 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-slate-400" />
                  </div>
                </div>
                <datalist id="places">{PLACES.map((p) => <option key={p} value={p} />)}</datalist>
                <div><Label>Days</Label><Input type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} placeholder="5" /></div>
                <div><Label>People</Label><Input type="number" min={1} max={20} value={travellers} onChange={(e) => setTravellers(e.target.value)} placeholder="1" /></div>
                <div><Label>Budget (PKR)</Label><Input type="number" min={0} max={LIMITS.maxBudget} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="80000" /></div>
                <div><Label>Start date</Label><Input type="date" min={new Date().toLocaleDateString('en-CA')} value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
                <div className="sm:col-span-2">
                  <Label>Hotels</Label>
                  <Select value={stay} onChange={(e) => setStay(e.target.value)}>
                    <option value="">Any</option><option value="budget">Budget</option><option value="standard">Standard</option>
                    <option value="comfort">Comfort</option><option value="luxury">Luxury</option>
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Label>Getting there</Label>
                  <Select value={transport} onChange={(e) => setTransport(e.target.value)}>
                    <option value="">Any</option><option value="own_car">My own car</option><option value="hired_car">Hired car with driver</option>
                    <option value="bus">Coach</option><option value="flight">Fly where I can</option>
                  </Select>
                </div>
                <div className="sm:col-span-4">
                  <Label>I like</Label>
                  <div className="flex flex-wrap gap-2">
                    {PREFS.map((p) => {
                      const on = prefs.includes(p)
                      return (
                        <button type="button" key={p} onClick={() => setPrefs(on ? prefs.filter((x) => x !== p) : [...prefs, p])}
                          className={cn('rounded-full border px-3 py-1 text-sm capitalize transition-colors',
                            on ? 'border-accent-700 bg-accent-700 text-white' : 'border-slate-200 text-slate-600 hover:border-slate-300')}>
                          {p}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {error && <div className="mt-4 text-left"><ErrorState message={error} /></div>}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm">
            <span className="text-slate-500">Try</span>
            {EXAMPLES.map((ex) => (
              <button type="button" key={ex.label} onClick={() => setGoal(ex.text)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-slate-700 hover:border-accent-500 hover:text-accent-800">
                {ex.label}
              </button>
            ))}
          </div>
        </form>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-4">
        <h2 className="text-lg font-semibold">Popular trips</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {POPULAR.map((d) => (
            <button type="button" key={d.name} onClick={() => { setGoal(d.text); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
              className="rounded-xl border border-slate-200 p-4 text-left transition-colors hover:border-accent-500 hover:bg-accent-50/40">
              <div className="font-semibold text-slate-900">{d.name}</div>
              <div className="mt-0.5 text-xs text-slate-500">{d.line}</div>
            </button>
          ))}
        </div>

        {recent.data && recent.data.length > 0 && (
          <div className="mt-6">
            <div className="flex items-baseline justify-between">
              <h2 className="text-lg font-semibold">Your recent trips</h2>
              <Link to="/trips" className="text-sm text-accent-700 hover:underline">See all</Link>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recent.data.slice(0, 3).map((t) => (
                <Link key={t.id} to={`/trip/${t.id}`}
                  className="rounded-xl border border-slate-200 p-4 transition-colors hover:border-accent-500 hover:bg-accent-50/40">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-slate-900">{t.title || 'Trip'}</span>
                    <StatusBadge status={t.status} />
                  </div>
                  <div className="mt-2 text-sm text-slate-600">{pkr(t.total_est_cost_pkr)} estimated</div>
                  <div className="mt-0.5 text-xs text-slate-400">{fmtDateTime(t.updated_at)}</div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>
    </>
  )
}
