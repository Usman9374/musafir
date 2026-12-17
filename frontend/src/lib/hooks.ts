import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api, ApiError, EVENT_TYPES } from './api'
import type { PlanView, TraceEvent } from './types'

export const UserContext = createContext<{ userId: string; setUserId: (s: string) => void }>({
  userId: 'demo',
  setUserId: () => {},
})
export const useUser = () => useContext(UserContext)

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const run = useCallback(() => {
    setLoading(true)
    setError(null)
    return fn()
      .then((d) => { setData(d); return d })
      .catch((e: unknown) => { setError(e instanceof Error ? e.message : String(e)); return null })
      .finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => { run() }, [run])
  return { data, error, loading, reload: run, setData }
}

/** Plan state plus a live trace. Opens an SSE stream whenever the run is going. */
export function useTrip(id: string) {
  const [view, setView] = useState<PlanView | null>(null)
  const [trace, setTrace] = useState<TraceEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [streaming, setStreaming] = useState(false)
  const esRef = useRef<EventSource | null>(null)
  const seqRef = useRef(0)

  const refresh = useCallback(async () => {
    try {
      const v = await api.plan(id)
      setView(v)
      setError(null)
      return v
    } catch (e) {
      // a run that just started may not have checkpointed yet
      if (e instanceof ApiError && e.status === 404) return null
      setError(e instanceof Error ? e.message : String(e))
      return null
    }
  }, [id])

  const closeStream = useCallback(() => {
    esRef.current?.close()
    esRef.current = null
    setStreaming(false)
  }, [])

  const openStream = useCallback(() => {
    if (esRef.current) return
    const es = new EventSource(`/api/plan/${id}/stream?since=${seqRef.current}`)
    esRef.current = es
    setStreaming(true)
    const onEvent = (msg: MessageEvent) => {
      let ev: TraceEvent | { status: string }
      try { ev = JSON.parse(msg.data) } catch { return }
      if ('seq' in ev) {
        seqRef.current = Math.max(seqRef.current, ev.seq + 1)
        setTrace((t) => (t.some((x) => x.seq === ev.seq) ? t : [...t, ev as TraceEvent]))
        if (['validation', 'replan', 'node'].includes(ev.type)) refresh()
        if (ev.node === 'runner' && ['paused', 'run_end', 'error'].includes(ev.type)) {
          closeStream()
          refresh()
        }
      } else {
        closeStream()
        refresh()
      }
    }
    EVENT_TYPES.forEach((t) => es.addEventListener(t, onEvent))
    es.onerror = () => {
      closeStream()
      // fall back to polling once; the run may already be over
      setTimeout(() => refresh().then((v) => {
        if (!v) setError("We couldn't find this trip. It may have been deleted.")
        else if (v.status === 'running') openStream()
      }), 1200)
    }
  }, [id, refresh, closeStream])

  // first load: fetch the full trace, then stream from where it ends
  useEffect(() => {
    let cancelled = false
    seqRef.current = 0
    setTrace([])
    setView(null)
    ;(async () => {
      const v = await refresh()
      try {
        const t = await api.trace(id)
        if (cancelled) return
        setTrace(t)
        seqRef.current = t.length ? Math.max(...t.map((e) => e.seq ?? 0)) + 1 : 0
      } catch { /* not checkpointed yet */ }
      if (!cancelled && (!v || v.status === 'running')) openStream()
    })()
    return () => { cancelled = true; closeStream() }
  }, [id, refresh, openStream, closeStream])

  /** Call after any action that resumes the graph. */
  const resumed = useCallback((v?: PlanView) => {
    if (v) setView(v)
    closeStream()
    openStream()
  }, [openStream, closeStream])

  return { view, trace, error, streaming, refresh, resumed }
}
