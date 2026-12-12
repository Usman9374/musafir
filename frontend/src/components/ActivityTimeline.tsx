import { useEffect, useRef, useState } from 'react'
import {
  AlertOctagon, Bot, Brain, CheckCircle2, ChevronRight, CircleDot, Cpu, Database, Flag, GitBranch, Hand,
  ListTree, Lightbulb, PauseCircle, Play, RefreshCw, Repeat, ShieldCheck, Shuffle, Wrench, XCircle, Gauge,
} from 'lucide-react'
import type { TraceEvent } from '../lib/types'
import { clean, cn } from '../lib/utils'
import { Badge, Spinner } from './ui'

const META: Record<string, { icon: typeof Bot; color: string; label: string }> = {
  run_start: { icon: Play, color: 'text-slate-500 bg-slate-100', label: 'Start' },
  guardrail: { icon: ShieldCheck, color: 'text-emerald-700 bg-emerald-50', label: 'Guardrail' },
  llm: { icon: Cpu, color: 'text-slate-600 bg-slate-100', label: 'AI' },
  provider_switch: { icon: Shuffle, color: 'text-orange-700 bg-orange-50', label: 'Provider switch' },
  node: { icon: CircleDot, color: 'text-slate-500 bg-slate-100', label: 'Step' },
  memory: { icon: Database, color: 'text-indigo-700 bg-indigo-50', label: 'Memory' },
  plan: { icon: ListTree, color: 'text-sky-700 bg-sky-50', label: 'Plan' },
  thought: { icon: Lightbulb, color: 'text-yellow-700 bg-yellow-50', label: 'Thought' },
  tool_call: { icon: Wrench, color: 'text-accent-700 bg-accent-50', label: 'Tool' },
  tool_error: { icon: XCircle, color: 'text-red-700 bg-red-50', label: 'Tool error' },
  retry: { icon: RefreshCw, color: 'text-orange-700 bg-orange-50', label: 'Retry' },
  recovery: { icon: Repeat, color: 'text-orange-700 bg-orange-50', label: 'Recovery' },
  limit: { icon: Gauge, color: 'text-orange-700 bg-orange-50', label: 'Limit' },
  validation: { icon: CheckCircle2, color: 'text-violet-700 bg-violet-50', label: 'Validate' },
  replan: { icon: GitBranch, color: 'text-amber-700 bg-amber-50', label: 'Replan' },
  approval: { icon: Hand, color: 'text-violet-700 bg-violet-50', label: 'Approval' },
  human: { icon: Brain, color: 'text-emerald-700 bg-emerald-50', label: 'You' },
  n8n_notify: { icon: RefreshCw, color: 'text-sky-700 bg-sky-50', label: 'n8n Notify' },
  paused: { icon: PauseCircle, color: 'text-slate-500 bg-slate-100', label: 'Paused' },
  run_end: { icon: Flag, color: 'text-slate-500 bg-slate-100', label: 'Done' },
  error: { icon: AlertOctagon, color: 'text-red-700 bg-red-50', label: 'Error' },
}

function short(v: unknown, n = 5000) {
  const s = typeof v === 'string' ? v : JSON.stringify(v, null, 2)
  return s && s.length > n ? s.slice(0, n) + '\n...' : s
}

function Row({ ev }: { ev: TraceEvent }) {
  const [open, setOpen] = useState(false)
  const m = META[ev.type] ?? META.node
  const Icon = m.icon
  const d = ev.data ?? {}
  const provider = ev.type === 'llm' ? String(d.provider ?? '') : ''
  const isValid = ev.type === 'validation' ? d.valid === true : null
  const hasDetail = Object.keys(d).length > 0
  return (
    <li className="relative pl-10">
      <span className={cn('absolute left-0 top-0.5 flex size-7 items-center justify-center rounded-full ring-4 ring-white', m.color,
        isValid === false && 'bg-red-50 text-red-700')}>
        <Icon className="size-3.5" />
      </span>
      <button
        type="button"
        onClick={() => hasDetail && setOpen(!open)}
        className={cn('group w-full text-left', hasDetail && 'cursor-pointer')}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{m.label}</span>
          <span className="font-mono text-[11px] text-slate-400">{ev.node}</span>
          {ev.type === 'tool_call' && typeof d.tool === 'string' && <Badge tone="accent" className="font-mono">{d.tool}</Badge>}
          {typeof d.source === 'string' && ev.type === 'tool_call' && (
            <Badge tone={/fallback|cache/.test(d.source) ? 'amber' : 'slate'}>{d.source}</Badge>
          )}
          {provider && <Badge tone={provider === 'rules' ? 'amber' : 'blue'}>{provider}</Badge>}
          {typeof d.latency_ms === 'number' && <span className="text-[11px] text-slate-400">{d.latency_ms} ms</span>}
          {typeof d.step === 'number' && <span className="text-[11px] text-slate-400">step {d.step}</span>}
          {hasDetail && <ChevronRight className={cn('ml-auto size-3.5 text-slate-300 transition-transform group-hover:text-slate-500', open && 'rotate-90')} />}
        </div>
        <p className={cn('mt-0.5 text-sm leading-snug text-slate-800', ev.type === 'thought' && 'italic text-slate-600')}>{clean(ev.message)}</p>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {'args' in d && (
            <Detail title="Input" body={short(d.args)} />
          )}
          {'output' in d && <Detail title="Output" body={short(d.output)} />}
          {!('args' in d) && !('output' in d) && <Detail title="Data" body={short(d)} />}
        </div>
      )}
    </li>
  )
}

function Detail({ title, body }: { title: string; body: string }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
      <div className="border-b border-slate-200 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
      <pre className="scroll-thin max-h-72 overflow-auto px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-700">{body}</pre>
    </div>
  )
}

const QUIET = new Set(['llm'])

export default function ActivityTimeline({ trace, live, compact }: { trace: TraceEvent[]; live: boolean; compact?: boolean }) {
  const [showAll, setShowAll] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const events = showAll ? trace : trace.filter((e) => !QUIET.has(e.type) || e.data?.provider === 'rules')
  const shown = compact ? events.slice(-8) : events
  useEffect(() => {
    // follow new entries only if the reader is already at the bottom
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160
    if (live && !compact && atBottom) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [trace.length, live, compact])

  const counts = trace.reduce<Record<string, number>>((a, e) => ({ ...a, [e.type]: (a[e.type] ?? 0) + 1 }), {})
  const providers = [...new Set(trace.filter((e) => e.type === 'llm').map((e) => String(e.data?.provider)))]

  return (
    <div>
      {!compact && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Badge tone="accent">{counts.tool_call ?? 0} tool calls</Badge>
          <Badge tone="amber">{counts.replan ?? 0} replans</Badge>
          <Badge tone="slate">{counts.llm ?? 0} AI calls</Badge>
          {(counts.provider_switch ?? 0) > 0 && <Badge tone="red">{counts.provider_switch} provider switches</Badge>}
          {(counts.retry ?? 0) + (counts.recovery ?? 0) > 0 && <Badge tone="red">{(counts.retry ?? 0) + (counts.recovery ?? 0)} retries / recoveries</Badge>}
          {providers.length > 0 && <span>Answered by {providers.join(', ')}</span>}
          <label className="ml-auto flex items-center gap-1.5">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} className="accent-accent-700" />
            Show every AI call
          </label>
        </div>
      )}
      {shown.length === 0 && !live && <p className="text-sm text-slate-500">Nothing recorded for this trip.</p>}
      <ol className="relative space-y-4 before:absolute before:left-3.5 before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
        {shown.map((ev) => <Row key={`${ev.seq}-${ev.ts}`} ev={ev} />)}
        {live && (
          <li className="relative flex items-center gap-2 pl-10 text-sm text-slate-500">
            <span className="absolute left-0 flex size-7 items-center justify-center rounded-full bg-white ring-4 ring-white"><Spinner className="text-accent-600" /></span>
            Working
          </li>
        )}
      </ol>
      <div ref={endRef} />
    </div>
  )
}
