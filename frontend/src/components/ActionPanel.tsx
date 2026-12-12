import { useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleSlash, Construction, MessageSquare, SlidersHorizontal, ThumbsUp } from 'lucide-react'
import { api, type ReplanBody } from '../lib/api'
import type { PlanView } from '../lib/types'
import { cn, pkr } from '../lib/utils'
import { Button, Card, ErrorState, Input, Label, Select, Textarea } from './ui'

type Mode = null | 'feedback' | 'change' | 'closure'
const CLOSURES = [
  { v: 'babusar', l: 'Babusar Pass (N-15)' },
  { v: 'khunjerab', l: 'Khunjerab Pass' },
  { v: 'naran road', l: 'Naran road (above Naran)' },
]

export default function ActionPanel({ view, onResumed }: { view: PlanView; onResumed: (v: PlanView) => void }) {
  const [mode, setMode] = useState<Mode>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const [answer, setAnswer] = useState('')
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
    const body: ReplanBody = {}
    if (budget && Number(budget) !== c?.budget_pkr) body.budget_pkr = Number(budget)
    if (days && Number(days) !== c?.days) body.days = Number(days)
    if (travellers && Number(travellers) !== c?.travellers) body.travellers = Number(travellers)
    if (stay && stay !== c?.stay_tier) body.stay_tier = stay
    if (transport && transport !== c?.transport_mode) body.transport_mode = transport
    if (!Object.keys(body).length) { setErr('Change at least one value.'); return }
    run('change', () => api.replan(view.thread_id, body))
  }

  // ---- clarification
  if (view.status === 'needs_clarification' && view.interrupt) {
    return (
      <Card className="border-amber-200 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-amber-900"><MessageSquare className="size-4" /> Musafir needs a bit more</div>
        <ul className="mt-3 space-y-1.5 text-sm text-slate-700">{(view.interrupt.questions ?? []).map((q) => <li key={q}>• {q}</li>)}</ul>
        <Textarea rows={2} className="mt-3" value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="e.g. from Islamabad, 4 days, PKR 70,000" />
        <Button className="mt-3 w-full" loading={busy === 'clarify'} disabled={!answer.trim()}
          onClick={() => run('clarify', () => api.clarify(view.thread_id, answer.trim()))}>
          Send answer
        </Button>
        {err && <div className="mt-3"><ErrorState message={err} /></div>}
      </Card>
    )
  }

  // ---- end states
  if (view.status !== 'awaiting_approval') {
    if (view.status === 'running') return null
    const ok = view.status === 'approved'
    const Icon = ok ? CheckCircle2 : view.status === 'refused' || view.status === 'failed' ? CircleSlash : AlertTriangle
    return (
      <Card className={cn('p-5', ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200')}>
        <div className={cn('flex items-center gap-2 text-sm font-semibold', ok ? 'text-emerald-800' : 'text-slate-800')}>
          <Icon className="size-4" /> {ok ? 'Trip approved and saved' : `Trip ${view.status.replace(/_/g, ' ')}`}
        </div>
        {view.message && <p className="mt-2 text-sm text-slate-600">{view.message}</p>}
        {view.itinerary && (
          <>
            <p className="mt-3 text-xs text-slate-500">You can still change it. Musafir replans from the saved state and asks you again.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={() => setMode(mode === 'change' ? null : 'change')}><SlidersHorizontal className="size-3.5" />Change</Button>
              <Button variant="outline" size="sm" onClick={() => setMode(mode === 'closure' ? null : 'closure')}><Construction className="size-3.5" />Closure</Button>
            </div>
            {renderForms()}
          </>
        )}
        {err && <div className="mt-3"><ErrorState message={err} /></div>}
      </Card>
    )
  }

  // ---- approval
  const intr = view.interrupt
  const over = intr?.budget_pkr != null && (intr.total_est_cost_pkr ?? 0) > intr.budget_pkr
  return (
    <Card className="border-violet-200 p-5 shadow-sm ring-4 ring-violet-50">
      <div className="text-xs font-semibold uppercase tracking-wide text-violet-700">Your approval</div>
      <div className="mt-2 flex items-baseline justify-between">
        <span className="text-2xl font-semibold tracking-tight">{pkr(intr?.total_est_cost_pkr)}</span>
        <span className={cn('text-xs', over ? 'text-red-600' : 'text-slate-500')}>of {pkr(intr?.budget_pkr)} budget</span>
      </div>
      {intr?.partial && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          This is the best partial plan: some constraints could not be met. See the issues below.
        </p>
      )}
      <Button className="mt-4 w-full" loading={busy === 'approve'} onClick={() => run('approve', () => api.approve(view.thread_id, 'approve'))}>
        <ThumbsUp className="size-4" /> Approve plan
      </Button>
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Button variant="outline" size="sm" className={cn(mode === 'feedback' && 'ring-2 ring-accent-500/30')} onClick={() => setMode(mode === 'feedback' ? null : 'feedback')}>
          <MessageSquare className="size-3.5" />Changes
        </Button>
        <Button variant="outline" size="sm" className={cn(mode === 'change' && 'ring-2 ring-accent-500/30')} onClick={() => setMode(mode === 'change' ? null : 'change')}>
          <SlidersHorizontal className="size-3.5" />Edit
        </Button>
        <Button variant="outline" size="sm" className={cn(mode === 'closure' && 'ring-2 ring-accent-500/30')} onClick={() => setMode(mode === 'closure' ? null : 'closure')}>
          <Construction className="size-3.5" />Closure
        </Button>
      </div>
      {mode === 'feedback' && (
        <div className="mt-4 space-y-2">
          <Label hint="the agent reads this">Request changes</Label>
          <Textarea rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="e.g. make it cheaper, only 4 days, we are 3 people" />
          <div className="flex gap-2">
            <Button size="sm" className="flex-1" loading={busy === 'reject'} disabled={!feedback.trim()}
              onClick={() => run('reject', () => api.approve(view.thread_id, 'reject', feedback.trim()))}>Send and replan</Button>
            <Button size="sm" variant="danger" loading={busy === 'reject-only'}
              onClick={() => run('reject-only', () => api.approve(view.thread_id, 'reject'))}>Reject</Button>
          </div>
        </div>
      )}
      {renderForms()}
      {err && <div className="mt-3"><ErrorState message={err} /></div>}
    </Card>
  )

  function renderForms() {
    if (mode === 'change') {
      return (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Budget (PKR)</Label><Input type="number" step={1000} value={budget} onChange={(e) => setBudget(e.target.value)} /></div>
            <div><Label>Days</Label><Input type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} /></div>
            <div><Label>Travellers</Label><Input type="number" min={1} max={20} value={travellers} onChange={(e) => setTravellers(e.target.value)} /></div>
            <div>
              <Label>Stay</Label>
              <Select value={stay} onChange={(e) => setStay(e.target.value)}>
                {['budget', 'standard', 'comfort', 'luxury'].map((s) => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
          </div>
          <div>
            <Label>Transport</Label>
            <Select value={transport} onChange={(e) => setTransport(e.target.value)}>
              <option value="own_car">Own car</option><option value="hired_car">Hired car</option>
              <option value="bus">Coach / bus</option><option value="flight">Fly where possible</option>
            </Select>
          </div>
          <Button size="sm" className="w-full" loading={busy === 'change'} onClick={submitChange}>Replan with these</Button>
        </div>
      )
    }
    if (mode === 'closure') {
      return (
        <div className="mt-4 space-y-3">
          <Label>Which road is closed?</Label>
          <Select value={closure} onChange={(e) => setClosure(e.target.value)}>
            {CLOSURES.map((x) => <option key={x.v} value={x.v}>{x.l}</option>)}
            <option value="other">Other…</option>
          </Select>
          {closure === 'other' && <Input value={closureOther} onChange={(e) => setClosureOther(e.target.value)} placeholder="road or pass name" />}
          <Button size="sm" className="w-full" loading={busy === 'closure'}
            disabled={closure === 'other' && !closureOther.trim()}
            onClick={() => run('closure', () => api.replan(view.thread_id, { road_closure: closure === 'other' ? closureOther.trim() : closure }))}>
            Report closure and reroute
          </Button>
        </div>
      )
    }
    return null
  }
}
