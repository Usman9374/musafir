import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Sparkles, X } from 'lucide-react'
import { api } from '../lib/api'
import { useUser } from '../lib/hooks'
import { cn } from '../lib/utils'
import { Button, Card, CardHeader, ErrorState, Input, Label, PageHeader, Select, Textarea } from '../components/ui'

const PREFS = ['scenic', 'comfortable', 'family', 'adventure', 'budget', 'food', 'culture', 'relaxed']
const PLACES = ['Islamabad', 'Lahore', 'Karachi', 'Peshawar', 'Rawalpindi', 'Hunza', 'Skardu', 'Gilgit', 'Fairy Meadows', 'Naran', 'Kaghan', 'Swat', 'Kalam', 'Murree', 'Nathia Gali', 'Chitral']
const EXAMPLES = [
  '5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays',
  '3 day family trip from Lahore to Murree for 4 people, budget 60k',
  'Islamabad to Skardu for a week, adventure, 2 travellers, PKR 150,000',
  'Weekend in Swat from Peshawar, cheap stays, 25000 rupees',
]

export default function NewTrip() {
  const nav = useNavigate()
  const { userId } = useUser()
  const [goal, setGoal] = useState('')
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

  // the free-text box is the goal; if it's empty, build one from the form
  const effectiveGoal = goal.trim() || (() => {
    const parts: string[] = []
    if (days) parts.push(`${days} days`)
    if (origin || dests.length) parts.push(`${origin || '?'} to ${dests.join(', ') || '?'}`)
    if (budget) parts.push(`PKR ${Number(budget).toLocaleString()}`)
    if (travellers) parts.push(`${travellers} travellers`)
    if (prefs.length) parts.push(prefs.join(', '))
    return parts.join(', ')
  })()

  const addDest = (v: string) => {
    const s = v.trim()
    if (s && !dests.some((d) => d.toLowerCase() === s.toLowerCase())) setDests([...dests, s])
    setDestInput('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (effectiveGoal.length < 3) { setError('Describe the trip or fill in at least an origin and destination.'); return }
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
    <form onSubmit={submit}>
      <PageHeader
        title="Plan a new trip"
        subtitle="Describe the trip in your own words, or fill in the details. Form fields override what Musafir reads from the text."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Your goal" icon={<Sparkles className="size-4" />} subtitle="The agent breaks this into sub-goals: route, weather, stays, activities and budget." />
            <div className="p-5">
              <Textarea
                rows={3}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. 5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"
                className="text-[15px]"
              />
              <div className="mt-3 flex flex-wrap gap-2">
                {EXAMPLES.map((ex) => (
                  <button type="button" key={ex} onClick={() => setGoal(ex)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-600 hover:border-accent-200 hover:bg-accent-50 hover:text-accent-800">
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Trip details" subtitle="Optional. Leave blank to let Musafir infer them or ask you." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <div>
                <Label>From</Label>
                <Input list="places" value={origin} onChange={(e) => setOrigin(e.target.value)} placeholder="Islamabad" />
              </div>
              <div>
                <Label hint="press Enter to add">To</Label>
                <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1.5 shadow-xs focus-within:border-accent-500 focus-within:ring-2 focus-within:ring-accent-500/20">
                  {dests.map((d) => (
                    <span key={d} className="inline-flex items-center gap-1 rounded-md bg-accent-50 px-2 py-0.5 text-xs font-medium text-accent-800">
                      {d}
                      <button type="button" onClick={() => setDests(dests.filter((x) => x !== d))}><X className="size-3" /></button>
                    </span>
                  ))}
                  <input
                    list="places"
                    value={destInput}
                    onChange={(e) => setDestInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addDest(destInput) } }}
                    onBlur={() => destInput && addDest(destInput)}
                    placeholder={dests.length ? '' : 'Hunza, Skardu…'}
                    className="min-w-24 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-slate-400"
                  />
                </div>
              </div>
              <datalist id="places">{PLACES.map((p) => <option key={p} value={p} />)}</datalist>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Days</Label>
                  <Input type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} placeholder="5" />
                </div>
                <div>
                  <Label>Travellers</Label>
                  <Input type="number" min={1} max={20} value={travellers} onChange={(e) => setTravellers(e.target.value)} placeholder="1" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Start date</Label>
                  <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </div>
                <div>
                  <Label>Budget (PKR)</Label>
                  <Input type="number" min={0} step={1000} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="80000" />
                </div>
              </div>
              <div>
                <Label>Stay</Label>
                <Select value={stay} onChange={(e) => setStay(e.target.value)}>
                  <option value="">Let Musafir choose</option>
                  <option value="budget">Budget</option>
                  <option value="standard">Standard</option>
                  <option value="comfort">Comfort</option>
                  <option value="luxury">Luxury</option>
                </Select>
              </div>
              <div>
                <Label>Transport</Label>
                <Select value={transport} onChange={(e) => setTransport(e.target.value)}>
                  <option value="">Let Musafir choose</option>
                  <option value="own_car">Own car</option>
                  <option value="hired_car">Hired car with driver</option>
                  <option value="bus">Coach / bus</option>
                  <option value="flight">Fly where possible</option>
                </Select>
              </div>
              <div className="sm:col-span-2">
                <Label>Preferences</Label>
                <div className="flex flex-wrap gap-2">
                  {PREFS.map((p) => {
                    const on = prefs.includes(p)
                    return (
                      <button type="button" key={p} onClick={() => setPrefs(on ? prefs.filter((x) => x !== p) : [...prefs, p])}
                        className={cn('rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors',
                          on ? 'border-accent-600 bg-accent-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}>
                        {p}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </Card>
        </div>

        <div className="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <Card className="p-5">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-400">Request</div>
            <p className="mt-2 min-h-12 text-sm text-slate-800">{effectiveGoal || <span className="text-slate-400">Nothing yet</span>}</p>
            {Object.keys(constraints).length > 0 && (
              <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500">
                {Object.entries(constraints).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <span>{k.replace(/_/g, ' ')}</span>
                    <span className="truncate text-right font-medium text-slate-700">{Array.isArray(v) ? v.join(', ') : String(v)}</span>
                  </div>
                ))}
              </div>
            )}
            <Button type="submit" className="mt-5 w-full" loading={busy}>
              Start planning <ArrowRight className="size-4" />
            </Button>
            {error && <div className="mt-3"><ErrorState message={error} /></div>}
          </Card>
          <div className="rounded-xl bg-slate-50 p-4 text-xs leading-relaxed text-slate-500">
            Musafir checks live routes (OSRM), weather (Open-Meteo) and its travel guides, then drafts a day-by-day plan and checks it against your budget. You approve the plan before it is saved.
          </div>
        </div>
      </div>
    </form>
  )
}
