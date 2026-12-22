import { expireSession, getToken } from './session'
import type { EvalResults, Health, PlanView, Preference, TraceEvent, TripSummary } from './types'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  const token = getToken()
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers,
      },
    })
  } catch {
    throw new ApiError(0, "Can't reach the Musafir server. Check your connection and try again.")
  }
  if (res.status === 401) expireSession()
  if (!res.ok) {
    let msg = res.statusText
    try {
      const body = await res.json()
      msg = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail ?? body)
    } catch { /* keep statusText */ }
    throw new ApiError(res.status, msg)
  }
  return res.json() as Promise<T>
}

const q = (o: Record<string, string | undefined>) =>
  '?' + new URLSearchParams(Object.entries(o).filter(([, v]) => v != null) as [string, string][]).toString()

export interface ReplanBody {
  budget_pkr?: number
  days?: number
  travellers?: number
  start_date?: string
  preferences?: string[]
  stay_tier?: string
  transport_mode?: string
  road_closure?: string
  note?: string
}

export const api = {
  health: () => req<Health>('/health'),
  startPlan: (goal: string, user_id: string, constraints?: Record<string, unknown>) =>
    req<{ thread_id: string; stream_url: string }>('/api/plan', {
      method: 'POST',
      body: JSON.stringify({ goal, user_id, constraints: constraints && Object.keys(constraints).length ? constraints : null }),
    }),
  plan: (id: string) => req<PlanView>(`/api/plan/${id}`),
  trace: (id: string) => req<TraceEvent[]>(`/api/plan/${id}/trace`),
  approve: (id: string, action: 'approve' | 'reject', feedback?: string) =>
    req<PlanView>(`/api/plan/${id}/approve`, { method: 'POST', body: JSON.stringify({ action, feedback }) }),
  clarify: (id: string, answer: string) =>
    req<PlanView>(`/api/plan/${id}/clarify`, { method: 'POST', body: JSON.stringify({ answer }) }),
  replan: (id: string, body: ReplanBody) =>
    req<PlanView>(`/api/plan/${id}/replan`, { method: 'POST', body: JSON.stringify(body) }),
  preferences: (user_id: string) =>
    req<{ user_id: string; preferences: Preference[]; allowed_keys: string[] }>(`/api/memory/preferences${q({ user_id })}`),
  setPreferences: (user_id: string, preferences: Record<string, unknown>) =>
    req<{ preferences: Preference[] }>('/api/memory/preferences', { method: 'PUT', body: JSON.stringify({ user_id, preferences }) }),
  deletePreference: (user_id: string, key?: string) =>
    req<{ deleted: number }>(`/api/memory/preferences${q({ user_id, key })}`, { method: 'DELETE' }),
  trips: (user_id: string) => req<TripSummary[]>(`/api/trips${q({ user_id })}`),
  deleteTrip: (id: string, user_id: string) => req<{ deleted: number }>(`/api/trips/${id}${q({ user_id })}`, { method: 'DELETE' }),
  evalResults: (mode: 'offline' | 'live' = 'offline') => req<EvalResults>(`/api/eval/results?mode=${mode}`),
}

// sse_starlette sends named events, so EventSource needs a listener per type
export const EVENT_TYPES = [
  'run_start', 'guardrail', 'llm', 'provider_switch', 'node', 'memory', 'plan', 'thought', 'tool_call',
  'tool_error', 'retry', 'recovery', 'limit', 'validation', 'replan', 'approval', 'human', 'n8n_notify', 'paused',
  'run_end', 'error', 'status',
]
