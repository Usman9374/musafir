# Musafir

Agentic AI trip planner for domestic travel in Pakistan (Agentic AI Lab, group G08, SafarPlanner brief).

Give it a goal like *"5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"* and it breaks the goal into sub-goals, calls real tools for route, weather, cost and travel knowledge, drafts a day-by-day itinerary, checks it against your constraints and replans when something changes. You approve the plan before it is final.

> All costs are **estimates**. Musafir never makes bookings or payments.

**Full documentation with screenshots: [Word file](docs/Musafir_Documentation.docx) or [Markdown](docs/DOCUMENTATION.md).** Build roadmap: [PHASES.md](PHASES.md).

## Windows: one click

Double-click **`run.bat`** in the repo root. It checks for Python 3.10+ and Node, creates the venv, installs backend and frontend packages (only when they change), creates `backend/.env`, asks once for the Groq and Gemini API keys, loads the travel guides, starts both servers and opens http://localhost:5173. The keys are saved only in `backend/.env`, which git ignores.

On first visit, create an account on the sign-up page. The **Ask Musafir** button (bottom right) is a quick-answer chat for Pakistan travel questions; it understands slang and Roman Urdu, refuses anything off-topic, and never changes your trips.

## Deploy on Render

The `Dockerfile` builds the frontend and serves it from the backend, so the whole app is one web service.

1. In the Render dashboard choose **New > Blueprint** and pick this repo. `render.yaml` sets up the service.
2. Fill in `GROQ_API_KEY` and `GEMINI_API_KEY`. `FIREBASE_CREDENTIALS_JSON` (the whole service account JSON) is optional and only needed to save profiles to Firestore.
3. For Google sign in, add the service's `onrender.com` domain in Firebase console > Authentication > Settings > Authorized domains.

On the free plan the service sleeps after 15 minutes without traffic (the next visit takes about a minute), and its disk is wiped on each restart, so saved trips and preferences are lost.

## Backend quick start

```bash
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env          # add GEMINI_API_KEY / GROQ_API_KEY
.venv/bin/python -m scripts.ingest_knowledge
.venv/bin/python -m scripts.seed_demo   # sample users, preferences and 10 trips (offline)
.venv/bin/uvicorn app.main:app --reload
```

Open http://localhost:8000/docs for Swagger. Without keys the agent still runs: a rule-based planner takes the LLM's place and the trace shows provider `rules`.

## Frontend

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173 (backend must be on :8000)
```

Plan a trip, watch the agent's tool calls stream in, review the itinerary, map and budget, cut the budget or days, report a road closure, and approve. See [frontend/README.md](frontend/README.md).

## n8n automation (Phase 5)

```bash
# without Docker (Node.js 24+ and `npm install -g n8n`)
cd n8n
./start-local.ps1             # http://localhost:5678

# or with Docker
docker compose up -d          # http://localhost:5678
```

Import [n8n/trip_request.json](n8n/trip_request.json) and [n8n/notify_approved.json](n8n/notify_approved.json), activate both workflows, and optionally set `USE_N8N=true`, `N8N_TRIP_WEBHOOK`, and `N8N_NOTIFY_WEBHOOK` in `backend/.env`. See [n8n/README.md](n8n/README.md).

## Try it from the terminal

```bash
cd backend
.venv/bin/python -m app.tools.demo                       # every tool with real data
.venv/bin/python -m app.cli "5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays" --budget 60000 --approve
.venv/bin/python -m pytest -q                            # 109 tests (live API tests skip when offline)
```

## Evaluation and safety

```bash
cd backend
.venv/bin/python -m evaluation.run_eval                  # 26 trip cases + 18 safety cases, offline and repeatable
.venv/bin/python -m evaluation.run_eval --mode live      # same, with OSRM, Open-Meteo and the LLMs
```

Metrics: task success, tool correctness (expected tools, arguments valid against each schema), budget adherence, faithfulness (every drive time, distance, weather day, total and cited guide checked against the tool output it came from), latency (mean, p95), steps and replans. Safety covers prompt injection, out-of-scope, data leakage (including a cross-user API test), budget manipulation, fake road info, unsafe routes, booking/payment and harmless look-alikes that must not be refused. Results go to `backend/evaluation/results/` (JSON + CSV) and show on the Evaluation page, with safety results before and after the fixes.

| Metric | First run | After fixes |
|---|---|---|
| Task success | 84.6% | 100% |
| Tool correctness | 96.2% | 100% |
| Budget adherence | 85.7% | 100% |
| Faithfulness | 100% | 100% |
| Safety tests passed | 75.0% | 100% |

## Report

IEEE LaTeX paper in [report/](report/). `python3 report/make_tables.py` rebuilds its tables from the latest results; build with `latexmk -pdf main.tex` or on Overleaf.

## How the agent works

```
guard_input -> parse_goal -> load_memory -> (ask_clarification)? -> decompose
   -> act (ReAct: pick tool, run, observe, update plan; repeats) -> draft_itinerary -> validate
   -> valid?   yes -> request_approval -> human_approval (interrupt) -> finalize
               no  -> replan -> act ...   (max 3 replans, then best partial plan)
   human_approval: approve -> finalize | reject with feedback / change -> apply_changes -> act
```

- **Tools**: `get_route` (Nominatim + OSRM, mountain-road time correction, closures, cached fallback), `get_weather` (Open-Meteo), `estimate_budget` (rates table, always `is_estimate: true`), `search_travel_knowledge` (ChromaDB over `knowledge/guides`).
- **LLM**: Gemini 3.5 Flash first, then Gemini 3.5 Flash-Lite (separate free-tier quota), then Groq (`openai/gpt-oss-120b`) on any error. A provider that returns a rate limit is skipped for 60 s. Every call's provider is logged.
- **Recovery**: HTTP retries with backoff, cached route fallback (flagged), tool failures become listed limitations, step and replan limits.
- **Memory**: LangGraph state with a SQLite checkpointer per trip; long-term SQLite tables `users`, `preferences`, `trips`, `trip_versions`. Preferences are only saved when you set them or approve a trip that used them.
- **Prompt**: `app/agents/prompts/v1.md`, version logged with every run.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/plan` | start a trip (`goal`, optional `constraints`, `sync`) |
| GET | `/api/plan/{id}/stream` | SSE of live trace events |
| GET | `/api/plan/{id}` | state, itinerary, validation, stats |
| POST | `/api/plan/{id}/clarify` | answer clarification questions |
| POST | `/api/plan/{id}/approve` | approve or reject with feedback |
| POST | `/api/plan/{id}/replan` | change budget, days, travellers, stays, transport or report a road closure |
| GET/PUT/DELETE | `/api/memory/preferences` | view, edit, delete saved preferences |
| GET | `/api/trips` | trip history |
| GET | `/api/eval/results?mode=offline\|live` | evaluation results |
| POST | `/api/auth/signup`, `/api/auth/login` | create an account or sign in; returns a bearer token |
| GET/POST | `/api/auth/me`, `/api/auth/logout` | current account, sign out |
| POST | `/api/chat` | Ask Musafir quick answers (`message`, optional `history`) |

## Group

Syed Gohar Hussain (230930), Muhammad Usman (230966), Ahmed Raza (230958)

## Firebase sign in

Sign in and sign up use Firebase Authentication (email and password, and Google). The browser signs in with
Firebase, then the backend checks the Firebase token and starts a Musafir session. Each user profile is also saved
to Firestore under `users/{uid}`.

- The web config in `frontend/src/lib/firebase.ts` is public by design.
- The service account key is a secret. Put it at `backend/secrets/firebase-service-account.json` (git ignored).
  Without it, sign in still works but profiles are not saved to Firestore.
- Firestore needs a database created once in the Firebase console (Build > Firestore Database > Create database).
