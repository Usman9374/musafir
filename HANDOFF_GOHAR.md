# Handoff for Gohar: how Musafir works and what's left (n8n)

Hi Gohar. Phases 1 to 4 are done and pushed to `main`: tools, agent, frontend, evaluation, safety tests and the IEEE report. The only thing left is **Phase 5, the n8n integration**. This doc explains how the whole system fits together so you can build n8n around it without reading every file first.

Status when this was written (2026-12-12):

- Backend tests: 58 passed (`pytest -q`)
- Frontend: `npm run build` is clean
- Offline eval: 100% task success, tool correctness, budget adherence, faithfulness and safety (26 trip cases, 18 safety cases)
- Report: `report/main.tex`. There's no LaTeX installed on my machine, so compile it on Overleaf or with MacTeX.

---

## 1. Run it locally

```bash
# backend
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env              # add GEMINI_API_KEY and GROQ_API_KEY (ask Usman, never commit them)
.venv/bin/python -m scripts.ingest_knowledge
.venv/bin/uvicorn app.main:app --reload --port 8000
```

```bash
# frontend (second terminal)
cd frontend
npm install
npm run dev                       # http://localhost:5173
```

- Swagger is at http://localhost:8000/docs. It's the quickest way to try every endpoint.
- **No keys?** It still runs. A rule-based planner stands in for the LLM and the trace shows provider `rules`. That's fine for building the n8n flows.
- Quick smoke test from the terminal:

```bash
cd backend
.venv/bin/python -m app.cli "5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays" --budget 60000 --approve
```

---

## 2. Architecture

```
┌──────────────────────┐     REST + SSE      ┌──────────────────────────────────────────────┐
│ React frontend       │ ─────────────────▶  │ FastAPI  (backend/app/main.py)               │
│ Vite, TS, Tailwind   │                     │   │                                          │
│ Leaflet, Recharts    │ ◀── trace events ── │   ▼                                          │
└──────────────────────┘                     │ TripRunner (workflows/runner.py)             │
                                             │   runs the graph in a background thread,     │
┌──────────────────────┐   HTTP (Phase 5)    │   one thread_id per trip                     │
│ n8n (Docker)         │ ─────────────────▶  │   │                                          │
│ webhook, poll, IF,   │                     │   ▼                                          │
│ retry, notify        │                     │ LangGraph trip graph (workflows/trip_graph)  │
└──────────────────────┘                     │   planner / validator / guardrails (agents/) │
                                             │   │                                          │
                                             │   ├─ tools/  route · weather · budget · rag  │
                                             │   ├─ llm.py  Gemini → Flash-Lite → Groq      │
                                             │   └─ memory/ SQLite + ChromaDB               │
                                             └──────────────────────────────────────────────┘
                                                 │            │             │
                                         Nominatim+OSRM   Open-Meteo   Gemini / Groq
```

**Important rule:** the agent loop lives in LangGraph and only there. n8n is the automation layer around it (receive a request, call the API, wait, branch, retry, notify). It must not plan trips itself.

### Folder map

| Path | What's in it |
|---|---|
| `backend/app/main.py` | All REST routes, the SSE stream, CORS |
| `backend/app/config.py` | Settings from `backend/.env` (pydantic-settings). Add new env vars here |
| `backend/app/llm.py` | LLM client. Tries Gemini 3.5 Flash, then Flash-Lite, then Groq `openai/gpt-oss-120b`. A rate-limited provider is skipped for 60 s |
| `backend/app/schemas.py` | Pydantic models: itinerary JSON, validation result, API request bodies |
| `backend/app/agents/prompts/v1.md` | Versioned system prompt. Its version and sha are logged on every run |
| `backend/app/agents/planner.py` | ReAct tool choice, itinerary drafting, trade-offs, replanning moves |
| `backend/app/agents/validator.py` | Code checks: budget, days, drive hours, weather/closure conflicts, every claim backed by tool data |
| `backend/app/agents/guardrails.py` | Input checks: injection, leakage, out of scope, unsafe routes, booking/payment |
| `backend/app/tools/` | `get_route`, `get_weather`, `estimate_budget`, `search_travel_knowledge` (+ `demo.py` CLI) |
| `backend/app/workflows/trip_graph.py` | LangGraph state (`TripState`), nodes and edges |
| `backend/app/workflows/runner.py` | Starts and resumes runs, builds the `view()` JSON the API returns |
| `backend/app/workflows/trace.py` | Trace bus that feeds the SSE stream and the timeline UI |
| `backend/app/memory/` | `sqlite_store.py` (users, preferences, trips, trip_versions), `vector_store.py` (Chroma) |
| `backend/knowledge/guides/` | Markdown travel guides used for RAG |
| `backend/evaluation/` | `test_cases.json`, `safety_cases.json`, `run_eval.py`, `results/` |
| `backend/tests/` | pytest suite (tools, agent, API) |
| `frontend/src/pages/` | NewTrip, TripPage, Trips, Memory, Evaluation |
| `frontend/src/components/` | ActivityTimeline, Itinerary, RouteMap, BudgetPanel, ActionPanel, ui kit |
| `frontend/src/lib/api.ts` | Every backend call the UI makes |
| `n8n/` | Empty, waiting for you (only a `.gitkeep`) |
| `report/` | IEEE paper; `make_tables.py` regenerates the tables from eval results |

---

## 3. How the agent works

### The graph

```
START ─┬─▶ guard_input ──(refused)──▶ END
       │       │
       │       ▼
       │   parse_goal ──(refused)──▶ END
       │       │
       │       ▼
       │   load_memory ──(missing fields)──▶ ask_clarification ──▶ parse_goal / END (waits for the user)
       │       │
       │       ▼
       │   decompose ──▶ act ⟲ (ReAct: pick tool → run → observe, until sub-goals are covered or the step limit)
       │                  │
       │                  ▼
       │           draft_itinerary ──▶ validate
       │                                 ├─ valid ─────────────▶ request_approval ──▶ human_approval (interrupt)
       │                                 ├─ invalid ──▶ replan ─┬─▶ act
       │                                 │                      └─▶ best_partial
       │                                 └─ out of replans ──▶ best_partial ──▶ request_approval
       │
       └─▶ apply_changes ──▶ act        (entry point for a replan request on an existing trip)

human_approval: approve ──▶ finalize ──▶ END
                reject with feedback / change ──▶ apply_changes ──▶ act
```

### Step by step

1. **guard_input** checks the goal with regex guardrails. Injection, leakage, out-of-scope, unsafe routes and booking/payment requests are refused politely (`status: refused`).
2. **parse_goal** has the LLM extract constraints as JSON: origin, destinations, days, budget, travellers, preferences, stay tier, transport. Fields from the form override what's parsed.
3. **load_memory** pulls saved preferences from SQLite. If a required field is missing, the graph goes to **ask_clarification**, which pauses with `status: needs_clarification`.
4. **decompose** breaks the goal into sub-goals: route, weather, stays, activities, budget.
5. **act** is the ReAct loop. The LLM picks a tool, the tool runs, the observation goes into state. Limits: 8 steps per cycle (plus 4 per extra destination), 2 tool retries with backoff, then a fallback, then a listed limitation.
6. **draft_itinerary** builds the day-by-day JSON (from/to, drive time, stops, stay, activities, meals, estimated cost per day) and a trade-offs section.
7. **validate** runs code checks, not the LLM. If valid, it goes to approval. If not, **replan** tries cheaper stays, fewer stops or another route (max 3 times). If nothing can satisfy the constraints, **best_partial** returns the closest plan with `partial: true` and an explanation.
8. **human_approval** is a LangGraph `interrupt()`. The run pauses with `status: awaiting_approval` until someone calls `/approve`.
9. **finalize** saves the trip and its version to SQLite (`status: approved`).

State is checkpointed in SQLite per `thread_id`, so a paused trip survives a server restart and can be resumed or replanned later.

### Tools

| Tool | Data source | Notes |
|---|---|---|
| `get_route` | Nominatim + OSRM | Mountain-road time correction, closures (e.g. `babusar`), cached fallback flagged `source: "fallback"` |
| `get_weather` | Open-Meteo | Daily min/max, rain chance, `travel_warning` |
| `estimate_budget` | our rates table | Line items plus a 10% buffer, always `is_estimate: true` |
| `search_travel_knowledge` | ChromaDB over `knowledge/guides` | Returns chunks with source file for citations |

Rules that apply everywhere: costs are always estimates, Musafir never books or pays, and fallback data is never shown as live.

---

## 4. The API (what n8n will call)

Base URL from inside the n8n container: `http://host.docker.internal:8000`

| Method | Path | Body / query | Returns |
|---|---|---|---|
| GET | `/health` | none | `{status, llm: {gemini, groq, mode}, prompt_version}` |
| POST | `/api/plan` | `{goal, user_id?, constraints?, sync?}` | `{thread_id, stream_url, state_url}`, plus `state` when `sync: true` |
| GET | `/api/plan/{id}` | `?user_id=` optional | the trip view (below) |
| GET | `/api/plan/{id}/trace` | none | list of trace events |
| GET | `/api/plan/{id}/stream` | `?since=` | SSE (n8n doesn't need this; poll instead) |
| POST | `/api/plan/{id}/clarify` | `{answer, sync?}` | trip view |
| POST | `/api/plan/{id}/approve` | `{action: "approve"\|"reject", feedback?, sync?}` | trip view |
| POST | `/api/plan/{id}/replan` | any of `budget_pkr, days, travellers, start_date, preferences, stay_tier, transport_mode, road_closure` | trip view |
| GET/PUT/DELETE | `/api/memory/preferences` | `user_id` | preferences |
| GET | `/api/trips` | `?user_id=` | trip history |
| GET | `/api/eval/results` | `?mode=offline\|live` | eval data |

`/approve`, `/clarify` and `/replan` return **409** if the trip is still running. Wait and retry.

### The trip view (what `GET /api/plan/{id}` returns)

```json
{
  "thread_id": "…",
  "status": "running | awaiting_approval | needs_clarification | approved | rejected | refused | failed",
  "goal": "…",
  "constraints": { "origin": "Islamabad", "destinations": ["Hunza"], "days": 5, "budget_pkr": 80000, "…": "…" },
  "itinerary": { "days": [ … ], "total_estimate_pkr": 0, "trade_offs": [ … ], "partial": false },
  "validation": { "valid": true, "issues": [ { "code": "…", "severity": "error|warning", "message": "…" } ] },
  "interrupt": { "type": "approval | clarification", "…": "…" },
  "message": "final or refusal message",
  "partial": false,
  "limitations": [],
  "replan_history": [],
  "stats": { "steps": 7, "retries": 0, "replans": 1, "llm_calls": 5, "prompt_version": "v1" },
  "version": 1
}
```

**What counts as a "valid itinerary" for the n8n IF node:**
`status == "awaiting_approval"` and `validation.valid == true` and `partial == false`.

- `needs_clarification` means the goal was missing something. Reply asking for more detail.
- `refused` means a guardrail blocked it. Don't retry; send the `message` back.
- `failed`, or still `running` after the timeout, should go to the retry branch.
- `partial == true` means a plan exists but can't meet the constraints (e.g. 20k for Hunza). Treat it as a soft failure and include `message`.

`sync: true` on `POST /api/plan` blocks until the first pause. It's simple, but a live LLM run can take 20 to 60 s, so give the HTTP node a long timeout. Polling (below) is the more robust option and shows the retry branch more clearly in the report.

---

## 5. What's left for you: Phase 5 (n8n)

From `PHASES.md`, everything still unticked:

- [ ] docker n8n setup
- [ ] trip request workflow with IF and retry
- [ ] post-approval notify workflow
- [ ] backend toggle `USE_N8N`
- [ ] exported workflow JSON and screenshots

### 5.1 Docker setup: `n8n/docker-compose.yml`

```yaml
services:
  n8n:
    image: docker.n8n.io/n8nio/n8n:latest
    ports:
      - "5678:5678"
    environment:
      - GENERIC_TIMEZONE=Asia/Karachi
      - N8N_SECURE_COOKIE=false
    extra_hosts:
      - "host.docker.internal:host-gateway"   # needed on Linux, harmless on Mac/Windows
    volumes:
      - n8n_data:/home/node/.n8n
volumes:
  n8n_data:
```

Run `docker compose up -d` inside `n8n/` and open http://localhost:5678. On Linux, start uvicorn with `--host 0.0.0.0` so the container can reach it.

### 5.2 Workflow 1: "musafir trip request"

```
Webhook (POST /webhook/musafir-trip, body {goal, user_id?, constraints?})
  → Set: attempt = 0
  → HTTP Request: POST {{BACKEND}}/api/plan          body = webhook body
  → Wait 5 s
  → HTTP Request: GET {{BACKEND}}/api/plan/{{thread_id}}
  → IF status == "running" and polls < 24          → back to Wait   (about a 2 min ceiling)
  → Switch on status:
       awaiting_approval and validation.valid and !partial
            → Respond to Webhook 200 {thread_id, itinerary, total, trip URL http://localhost:5173/trip/<id>}
       refused / needs_clarification
            → Respond 200 with message (no retry)
       failed / timeout / partial
            → IF attempt < 3 → attempt + 1 → back to POST /api/plan (retry branch)
            → else → Respond 502 + failure notice (email/Telegram/Slack optional)
```

The webhook must use the "Respond to Webhook" node mode, so the caller gets the itinerary back.

To **show the retry branch working** for the report, either stop the backend for one attempt, or send a goal that returns `partial` (e.g. "3 days Islamabad to Hunza PKR 15,000"). Screenshot the execution view that shows the retry loop.

### 5.3 Workflow 2: post-approval notify (the second human gate)

This must fire **only after the user approves in Musafir**. Two options:

- **A, recommended:** the backend calls n8n. In `finalize` (in `trip_graph.py`), after the trip is saved, if `N8N_NOTIFY_WEBHOOK` is set, POST `{thread_id, user_id, itinerary summary, total_estimate_pkr}` to it. Wrap it in try/except with a short timeout so an n8n outage never breaks approval, and log a trace event `n8n_notify`.
- **B:** n8n polls `GET /api/trips` on a schedule and notifies for new `approved` trips. It's simpler but laggy and needs dedupe.

Then the n8n flow is: Webhook → format summary (Set/Code node) → Email or Telegram node. Say clearly in the message that costs are estimates and nothing was booked.

### 5.4 Backend toggle: `USE_N8N`

1. `backend/app/config.py`: add `use_n8n: bool = False`, `n8n_trip_webhook: str = ""` and `n8n_notify_webhook: str = ""`.
2. `backend/.env.example`: add the same three keys as placeholders.
3. `backend/app/main.py`, in `start_plan`: if `use_n8n` is on, forward the body to `n8n_trip_webhook` with httpx and return its response. Otherwise keep the current path. Careful: n8n itself calls `/api/plan`, so the forwarded request must not loop back through n8n. Either have n8n call `/api/plan?direct=true`, or use a separate internal route the toggle skips.
4. `/health`: add `"n8n": settings.use_n8n` so it's visible.
5. Add a test in `backend/tests/` that mocks httpx and checks the forwarding and the "no loop" rule. Run `pytest -q`; all 58 existing tests must still pass.

### 5.5 Export and document

- In n8n, use Workflow → Download for each workflow and save them as `n8n/trip_request.json` and `n8n/notify_approved.json`. **Strip credentials first**: n8n exports credential IDs, not secrets, but double-check for tokens in HTTP headers.
- Add `n8n/README.md` with how to import the workflows and run them.
- Screenshots go into `report/figures/` (e.g. `n8n_trip.png`, `n8n_retry.png`).
- In `report/main.tex`:
  - Under *System Design → Workflow graph*, add a short n8n subsection with a figure.
  - In *Limitations and Future Work*, remove "the n8n notification workflow (Phase 5)" from the future work list.
  - Optionally add n8n to your line under *Individual Contributions*.
- Tick the Phase 5 boxes in `PHASES.md` and add an n8n section to `README.md`.

**Done when:** a curl to the n8n webhook returns an itinerary, the retry branch is visible in an execution, approving a trip in the UI triggers the notify workflow, and the screenshots are in the report.

```bash
curl -X POST http://localhost:5678/webhook/musafir-trip \
  -H 'Content-Type: application/json' \
  -d '{"goal":"5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"}'
```

---

## 6. Conventions (please keep these)

- Commits are lowercase, short and human-sounding, e.g. `add n8n trip request workflow`, `add use_n8n toggle`.
- Secrets live only in `backend/.env`, never in git, the frontend or exported workflow JSON.
- Pin new dependencies in `requirements.txt` (httpx is already there).
- Run `pytest -q` and `python -m evaluation.run_eval` before you push. The eval should stay at 100%.
- If you rerun the eval, rerun `python3 report/make_tables.py` so the report tables match.
- Never present fallback or cached data as live.

## 7. Useful commands

```bash
cd backend
.venv/bin/python -m pytest -q                       # tests
.venv/bin/python -m app.tools.demo                  # every tool with real data
.venv/bin/python -m evaluation.run_eval             # offline eval (repeatable)
.venv/bin/python -m evaluation.run_eval --mode live # live eval (uses LLM quota)
python3 ../report/make_tables.py                    # rebuild report tables
```

If something's unclear, `README.md` and `PHASES.md` have the full spec, and Swagger at `/docs` shows every request shape.
