import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MessageCircle, Send, Sparkles, Trash2, X } from 'lucide-react'
import { authReq } from '../lib/auth'
import { cn } from '../lib/utils'

interface Msg { role: 'user' | 'assistant'; content: string; provider?: string; blocked?: boolean; error?: boolean }

const MAX = 500
const STORE = 'musafir.chat'
const SUGGESTIONS = [
  'Best time to visit Hunza?',
  'Naran jana hai December mein, kya pack karun?',
  'Is the Babusar pass open in winter?',
  'Cheapest way from Lahore to Swat?',
]

/** Tiny, safe renderer: **bold** and "- " bullets. No HTML is injected. */
function render(text: string): ReactNode {
  const lines = text.split('\n')
  const out: ReactNode[] = []
  let list: ReactNode[] = []
  const inline = (s: string, k: number) =>
    s.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((p, i) =>
      p.startsWith('**') && p.endsWith('**') ? <strong key={`${k}-${i}`}>{p.slice(2, -2)}</strong>
        : p.length > 2 && p.startsWith('*') && p.endsWith('*') ? <em key={`${k}-${i}`}>{p.slice(1, -1)}</em>
          : <span key={`${k}-${i}`}>{p}</span>)
  const flush = () => { if (list.length) { out.push(<ul key={`u${out.length}`} className="my-1 list-disc space-y-0.5 pl-4">{list}</ul>); list = [] } }
  lines.forEach((raw, i) => {
    const l = raw.trimEnd()
    const m = l.match(/^\s*[-*•]\s+(.*)$/)
    if (m) { list.push(<li key={i}>{inline(m[1], i)}</li>); return }
    flush()
    if (l.trim()) out.push(<p key={i} className="my-1">{inline(l.replace(/^#+\s*/, ''), i)}</p>)
  })
  flush()
  return out
}

export default function ChatWidget() {
  const [open, setOpen] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try { return JSON.parse(sessionStorage.getItem(STORE) || '[]') } catch { return [] }
  })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [inlineErr, setInlineErr] = useState<string | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => { sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-30))) }, [msgs])
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [msgs, busy, open])
  useEffect(() => { if (open) inputRef.current?.focus() }, [open])
  useEffect(() => {
    const k = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  async function send(q: string) {
    const message = q.replace(/\s+/g, ' ').trim()
    setInlineErr(null)
    if (!message) { setInlineErr('Type a question first.'); return }
    if (message.length > MAX) { setInlineErr(`Keep it under ${MAX} characters.`); return }
    if (!/[A-Za-z\u0600-\u06FF0-9]/.test(message)) { setInlineErr('Type a question in words.'); return }
    if (busy) return
    const history = msgs.filter((m) => !m.error).slice(-8).map(({ role, content }) => ({ role, content }))
    setMsgs((m) => [...m, { role: 'user', content: message }])
    setText('')
    setBusy(true)
    try {
      const r = await authReq<{ answer: string; provider: string; blocked: boolean }>('/api/chat', {
        method: 'POST', body: JSON.stringify({ message, history }),
      })
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, provider: r.provider, blocked: r.blocked }])
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: e instanceof Error ? e.message : 'Something went wrong.', error: true }])
    } finally {
      setBusy(false)
    }
  }

  const submit = (e: FormEvent) => { e.preventDefault(); send(text) }

  return (
    <div className="print:hidden">
      {open && (
        <section role="dialog" aria-label="Ask Musafir"
          className="fixed bottom-20 right-4 z-[1000] flex h-[min(560px,calc(100vh-7rem))] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <header className="flex items-center gap-2 border-b border-slate-100 bg-black px-4 py-3 text-white">
            <Sparkles className="size-4" />
            <div className="flex-1">
              <p className="text-sm font-semibold leading-tight">Ask Musafir</p>
              <p className="text-[11px] text-neutral-400">Quick answers about travel in Pakistan</p>
            </div>
            {msgs.length > 0 && (
              <button onClick={() => setMsgs([])} aria-label="Clear chat" title="Clear chat" className="rounded-md p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white">
                <Trash2 className="size-4" />
              </button>
            )}
            <button onClick={() => setOpen(false)} aria-label="Close chat" className="rounded-md p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white">
              <X className="size-4" />
            </button>
          </header>

          <div className="scroll-thin flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            {msgs.length === 0 && (
              <div className="text-sm text-slate-600">
                <p>Ask anything about travelling in Pakistan: seasons, roads, packing, rough costs. English, Roman Urdu, slang, all fine.</p>
                <p className="mt-2 text-xs text-slate-400">For a full day-by-day plan, use the "Plan a trip" form. This chat doesn't change your trips.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-200 px-3 py-1.5 text-left text-xs text-slate-700 hover:border-slate-900">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed',
                  m.role === 'user' ? 'rounded-br-md bg-black text-white'
                    : m.error ? 'rounded-bl-md bg-red-50 text-red-700'
                      : m.blocked ? 'rounded-bl-md bg-amber-50 text-amber-900'
                        : 'rounded-bl-md bg-slate-100 text-slate-800')}>
                  {m.role === 'user' ? m.content : render(m.content)}
                  {m.role === 'assistant' && m.provider && !m.error && (
                    <p className="mt-1 text-[10px] uppercase tracking-wide text-slate-400">
                      {m.blocked ? 'guardrail' : m.provider === 'rules' ? 'from guides' : m.provider}
                    </p>
                  )}
                </div>
              </div>
            ))}
            {busy && (
              <div className="flex justify-start">
                <div className="flex gap-1 rounded-2xl rounded-bl-md bg-slate-100 px-4 py-3">
                  {[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: `${i * 120}ms` }} />)}
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form onSubmit={submit} className="border-t border-slate-100 p-3">
            <div className="flex items-end gap-2">
              <textarea ref={inputRef} rows={1} value={text} maxLength={MAX}
                onChange={(e) => { setText(e.target.value); setInlineErr(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(text) } }}
                placeholder="e.g. skardu kab jana sahi hai?"
                aria-label="Your question"
                className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-slate-200 px-3 py-2.5 text-sm focus:border-slate-900 focus:outline-none" />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send"
                className="flex size-10 items-center justify-center rounded-xl bg-black text-white disabled:opacity-40">
                <Send className="size-4" />
              </button>
            </div>
            <div className="mt-1 flex justify-between text-[11px]">
              <span className="text-red-600">{inlineErr}</span>
              <span className={cn(text.length > MAX * 0.9 ? 'text-amber-600' : 'text-slate-400')}>{text.length}/{MAX}</span>
            </div>
          </form>
        </section>
      )}

      <button onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close Ask Musafir' : 'Open Ask Musafir'}
        className="fixed bottom-4 right-4 z-[1000] flex h-12 items-center gap-2 rounded-full bg-black px-4 text-sm font-medium text-white shadow-lg transition hover:bg-neutral-800">
        {open ? <X className="size-5" /> : <MessageCircle className="size-5" />}
        <span className="hidden sm:inline">{open ? 'Close' : 'Ask Musafir'}</span>
      </button>
    </div>
  )
}
