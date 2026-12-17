import { useState } from 'react'
import { CheckCircle2, Construction, MessageSquare, SlidersHorizontal, ThumbsUp, X } from 'lucide-react'
import { api, type ReplanBody } from '../lib/api'
import type { PlanView } from '../lib/types'
import { clean, cn } from '../lib/utils'
import { checkPlace, checkWhole, LIMITS } from '../lib/checks'
import { Button, ErrorState, Input, Label, Select, Textarea } from './ui'

type Mode = null | 'feedback' | 'change' | 'closure'
const CLOSURES = [
  { v: 'babusar', l: 'Babusar Pass' },
  { v: 'khunjerab', l: 'Khunjerab Pass' },
  { v: 'naran road', l: 'Road above Naran' },
]

/** The bar under the trip title: approve, ask for changes, answer questions. */
export default function ActionPanel({ view, onResumed }: { view: PlanView; onResumed: (v: PlanView) => void }) {
  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const [answer, setAnswer] = useState<Record<string, string>>({})
  const c = view.constraints
  const [budget, setBudget] = useState(String(c?.budget_pkr ?? ''))
  const [days, setDays] = useState(String(c?.days ?? ''))
  const [travellers, setTravellers] = useState(String(c?.travellers ?? ''))
  const [stay, setStay] = useState(c?.stay_tier ?? '')
  const [transport, setTransport] = useState(c?.transport_mode ?? '')
  const [closure, setClosure] = useState('babusar')
  const [closureOther, setClosureOther] = useState('')

  async function run(label: string, fn: () => Promise<PlanView>) {
    setBusy(label)
    setErr(null)
    try {
      const v = await fn()
      setMode(null)
      onResumed(v)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const submitChange = () => {
    const problem = checkWhole(budget, 'Budget', 0, LIMITS.maxBudget) || checkWhole(days, 'Days', 1, LIMITS.maxDays)
      || checkWhole(travellers, 'People', 1, LIMITS.maxTravellers)
    if (problem) { setErr(problem); return }
    const body: ReplanBody = {}
    if (budget && Number(budget) !== c?.budget_pkr) body.budget_pkr = Number(budget)
    if (days && Number(days) !== c?.days) body.days = Number(days)
    if (travellers && Number(travellers) !== c?.travellers) body.travellers = Number(travellers)
    if (stay && stay !== c?.stay_tier) body.stay_tier = stay
    if (transport && transport !== c?.transport_mode) body.transport_mode = transport
    if (!Object.keys(body).length) { setErr('Nothing changed yet.'); return }
    run('change', () => api.replan(view.thread_id, body))
  }

  if (view.status === 'needs_clarification' && view.interrupt) {
    const missing = view.interrupt.missing ?? []
    const questions = view.interrupt.questions ?? []
    const unknown = questions.filter((q) => q.startsWith("I couldn't find"))
    const fields = [
      (missing.includes('destination') || unknown.length > 0) && { k: 'place', label: unknown.length ? 'Correct place name' : 'Where do you want to go?', type: 'text', placeholder: 'Multan' },
      missing.includes('days') && { k: 'days', label: 'How many days?', type: 'number', placeholder: '3' },
      missing.includes('budget_pkr') && { k: 'budget', label: 'Total budget in PKR', type: 'number', placeholder: '60000' },
    ].filter((f): f is { k: string; label: string; type: string; placeholder: string } => !!f)
    const ready = fields.every((f) => answer[f.k]?.trim())
    const send = () => {
      if (!ready || busy) return
      const problem = checkWhole(answer.days ?? '', 'Days', 1, LIMITS.maxDays) || checkWhole(answer.budget ?? '', 'Budget', 1000, LIMITS.maxBudget)
      if (problem) { setErr(problem); return }
      const text = [answer.place?.trim(), answer.days && `${answer.days} days`, answer.budget && `PKR ${answer.budget}`].filter(Boolean).join(', ')
      run('clarify', () => api.clarify(view.thread_id, text))
    }
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
        <div className="font-medium text-amber-900">Fill this in and press Continue</div>
        {unknown.map((q) => <p key={q} className="mt-1 text-sm text-amber-900/80">{clean(q)}</p>)}
        <div className="mt-3 flex flex-wrap items-end gap-3">
          {fields.map((f) => (
            <div key={f.k} className="min-w-44 flex-1">
              <Label>{f.label}</Label>
              <Input type={f.type} maxLength={100} placeholder={f.placeholder} value={answer[f.k] ?? ''}
                onChange={(e) => setAnswer({ ...answer, [f.k]: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && send()} />
            </div>
          ))}
          <Button loading={busy === 'clarify'} disabled={!ready} onClick={send}>Continue</Button>
        </div>
        {err && <div className="mt-3"><ErrorState message={err} /></div>}
      </div>
    )
  }
  if (view.status === 'running') return null

  const awaiting = view.status === 'awaiting_approval'
  const approved = view.status === 'approved'
  const tab = (m: Exclude<Mode, null>, icon: React.ReactNode, label: string) => (
    <Button variant="outline" onClick={() => setMode(mode === m ? null : m)} className={cn(mode === m && 'border-slate-900')}>
      {icon}{label}
    </Button>
  )

  return (
    <div className={cn('rounded-xl border p-4', awaiting ? 'border-violet-200 bg-violet-50/60' : approved ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          {awaiting && <div className="font-medium text-slate-900">Your plan is ready</div>}
          {awaiting && !view.partial && <div className="text-sm text-slate-600">Read it below. Press Approve to save it, or change anything you don't like.</div>}
          {awaiting && view.partial && <div className="text-sm text-amber-800">Some of your limits couldn't be met. The notes below say which.</div>}
          {approved && <div className="flex items-center gap-1.5 font-medium text-emerald-800"><CheckCircle2 className="size-4" />Saved to My trips</div>}
          {!awaiting && !approved && <div className="font-medium text-slate-900">{clean(view.message) || `This trip is ${view.status.replace(/_/g, ' ')}.`}</div>}
        </div>
        {awaiting && (
          <Button loading={busy === 'approve'} onClick={() => run('approve', () => api.approve(view.thread_id, 'approve'))}>
            <ThumbsUp className="size-4" />Approve
          </Button>
        )}
        {view.itinerary && (
          <>
            {awaiting && tab('feedback', <MessageSquare className="size-4" />, 'Ask for changes')}
            {tab('change', <SlidersHorizontal className="size-4" />, 'Edit budget or days')}
            {tab('closure', <Construction className="size-4" />, 'Road closed')}
          </>
        )}
      </div>

      {mode && (
        <div className="relative mt-4 rounded-lg border border-slate-200 bg-white p-4">
          <button onClick={() => setMode(null)} className="absolute right-3 top-3 text-slate-400 hover:text-slate-700"><X className="size-4" /></button>
          {mode === 'feedback' && (
            <div className="space-y-3">
              <Label>What should change?</Label>
              <Textarea rows={2} maxLength={1000} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Make it cheaper, only 4 days, we are 3 people" />
              <div className="flex gap-2">
                <Button loading={busy === 'reject'} disabled={!feedback.trim()}
                  onClick={() => run('reject', () => api.approve(view.thread_id, 'reject', feedback.trim()))}>Replan</Button>
                <Button variant="danger" loading={busy === 'reject-only'}
                  onClick={() => run('reject-only', () => api.approve(view.thread_id, 'reject'))}>Reject the plan</Button>
              </div>
            </div>
          )}
          {mode === 'change' && (
            <div className="grid gap-3 sm:grid-cols-6">
              <div className="sm:col-span-2"><Label>Budget (PKR)</Label><Input type="number" min={0} max={LIMITS.maxBudget} value={budget} onChange={(e) => setBudget(e.target.value)} /></div>
              <div><Label>Days</Label><Input type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} /></div>
              <div><Label>People</Label><Input type="number" min={1} max={20} value={travellers} onChange={(e) => setTravellers(e.target.value)} /></div>
              <div>
                <Label>Hotels</Label>
                <Select value={stay} onChange={(e) => setStay(e.target.value)}>
                  {['budget', 'standard', 'comfort', 'luxury'].map((s) => <option key={s} value={s} className="capitalize">{s}</option>)}
                </Select>
              </div>
              <div>
                <Label>Transport</Label>
                <Select value={transport} onChange={(e) => setTransport(e.target.value)}>
                  <option value="own_car">Own car</option><option value="hired_car">Hired car</option>
                  <option value="bus">Coach</option><option value="flight">Fly</option>
                </Select>
              </div>
              <div className="sm:col-span-6"><Button loading={busy === 'change'} onClick={submitChange}>Replan</Button></div>
            </div>
          )}
          {mode === 'closure' && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-48">
                <Label>Which road is closed?</Label>
                <Select value={closure} onChange={(e) => setClosure(e.target.value)}>
                  {CLOSURES.map((x) => <option key={x.v} value={x.v}>{x.l}</option>)}
                  <option value="other">Somewhere else</option>
                </Select>
              </div>
              {closure === 'other' && <div className="min-w-48 flex-1"><Label>Road or pass</Label><Input value={closureOther} onChange={(e) => setClosureOther(e.target.value)} /></div>}
              <Button loading={busy === 'closure'} disabled={closure === 'other' && !closureOther.trim()}
                onClick={() => {
                  const road = closure === 'other' ? closureOther.trim() : closure
                  const problem = checkPlace(road, 'Road name')
                  if (problem) { setErr(problem); return }
                  run('closure', () => api.replan(view.thread_id, { road_closure: road }))
                }}>
                Find another route
              </Button>
            </div>
          )}
        </div>
      )}
      {err && <div className="mt-3"><ErrorState message={err} /></div>}
    </div>
  )
}
