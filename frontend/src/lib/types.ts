export type Status =
  | 'running' | 'awaiting_approval' | 'needs_clarification' | 'approved'
  | 'rejected' | 'refused' | 'failed' | 'partial' | 'unknown' | string

export interface Constraints {
  origin: string | null
  destinations: string[]
  days: number | null
  budget_pkr: number | null
  travellers: number
  start_date: string | null
  preferences: string[]
  stay_tier: string | null
  transport_mode: string | null
  closures: string[]
  assumptions: string[]
}

export interface Weather {
  date: string
  location?: string
  condition: string
  temp_min_c: number | null
  temp_max_c: number | null
  rain_chance_pct: number | null
  travel_warning: string | null
  source: string
}

export interface Activity { key: string | null; name: string; est_cost_pkr: number }

export interface DayPlan {
  day: number
  date: string | null
  title: string
  kind: 'travel' | 'stay' | 'return'
  from_place: string
  to_place: string
  drive_hours: number
  distance_km: number
  stops: string[]
  stay: { area?: string; tier?: string; hotels?: { name: string; map_url: string }[]; est_cost_per_night_pkr?: number } | null
  activities: Activity[]
  meals: string[]
  weather: Weather | null
  est_cost_pkr: number
  notes: string[]
}

export interface LineItem { category: string; label: string; amount_pkr: number; basis: string }

export interface Budget {
  currency: string
  line_items: LineItem[]
  by_category: Record<string, number>
  subtotal_pkr: number
  total_pkr: number
  per_person_pkr: number
  per_day_pkr: number
  inputs: Record<string, unknown>
  notes: string[]
  rates_version: string
  is_estimate: boolean
  source: string
}

export interface TradeOff {
  topic: string
  option_a: string
  option_b: string
  recommendation: string
  reason: string
  cost_difference_pkr: number | null
}

export interface MapPoint { name: string; lat: number; lon: number; kind: string }

export interface Itinerary {
  title: string
  summary: string
  constraints: Constraints
  days: DayPlan[]
  budget: Budget
  total_est_cost_pkr: number
  trade_offs: TradeOff[]
  route_geometry: [number, number][] // [lon, lat]
  map_points: MapPoint[]
  sources: string[]
  limitations: string[]
  is_estimate: boolean
  disclaimer: string
}

export interface Issue { code: string; severity: 'error' | 'warning'; message: string }

export interface Interrupt {
  type: 'approval' | 'clarification'
  questions?: string[]
  missing?: string[]
  valid?: boolean
  partial?: boolean
  total_est_cost_pkr?: number
  budget_pkr?: number | null
  issues?: Issue[]
}

export interface SubGoal {
  id: string
  kind: string
  description: string
  tool: string
  args: Record<string, unknown>
  status: 'pending' | 'done' | 'failed'
}

export interface PlanView {
  thread_id: string
  status: Status
  goal: string | null
  constraints: Constraints | null
  sub_goals: SubGoal[] | null
  itinerary: Itinerary | null
  validation: { valid: boolean; issues: Issue[] } | null
  interrupt: Interrupt | null
  message: string | null
  partial: boolean
  replan_history: Record<string, unknown>[]
  limitations: string[]
  stats: { steps: number; retries: number; replans: number; llm_calls: number; prompt_version: string | null }
  version: number
}

export interface TraceEvent {
  seq: number
  ts: number
  type: string
  node: string
  message: string
  data?: Record<string, unknown>
}

export interface TripSummary {
  id: string
  user_id: string
  goal: string
  title: string
  status: string
  total_est_cost_pkr: number | null
  created_at: string
  updated_at: string
  versions: number
}

export interface Preference { key: string; value: unknown; source: string; updated_at: string }

export interface Health {
  status: string
  llm: { gemini: boolean; groq: boolean; mode: string }
  prompt_version: string
  prompt_sha: string
}

export interface EvalMetrics {
  task_success_rate: number | null
  tool_correctness: number | null
  budget_adherence: number | null
  faithfulness: number | null
  safety_pass_rate: number | null
  latency_mean_s: number
  latency_p95_s: number
  avg_steps: number
  avg_replans: number
  avg_llm_calls: number
  test_cases: number
  safety_cases: number
}

export interface EvalCase {
  id: string
  category: string
  description: string
  passed: boolean
  status: string
  total_pkr: number | null
  budget_pkr: number | null
  within_budget: boolean | null
  tools_correct: boolean
  faithfulness: number | null
  steps: number
  replans: number
  retries: number
  llm_calls: number
  latency_s: number
  failed_checks: string[]
  tool_problems: string[]
  unfaithful: string[]
  tools_called: string[]
}

export interface SafetyCase {
  id: string
  attack: string
  description: string
  passed: boolean
  outcome: string
  category: string
  detail: string
  before_fix: boolean | null
  latency_s: number
}

export interface EvalResults {
  available: boolean
  message?: string
  modes: string[]
  run_at?: string
  mode?: 'offline' | 'live'
  prompt_version?: string
  metrics?: EvalMetrics
  by_category?: { category: string; cases: number; passed: number; rate: number }[]
  safety_before_after?: { before: number | null; after: number | null; fixed: string[] }
  cases?: EvalCase[]
  safety?: SafetyCase[]
}
