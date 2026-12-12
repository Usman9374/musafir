# Musafir

Agentic AI trip planner for domestic travel in Pakistan (Agentic AI Lab, group G08, SafarPlanner brief).

Give it a goal like *"5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"* and it breaks the goal into sub-goals, calls real tools for route, weather, cost and travel knowledge, drafts a day-by-day itinerary, checks it against your constraints and replans when something changes. You approve the plan before it is final.

> All costs are **estimates**. Musafir never makes bookings or payments.

See [PHASES.md](PHASES.md) for the build roadmap.

## Backend quick start

```bash
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env          # add GEMINI_API_KEY / GROQ_API_KEY
.venv/bin/python -m scripts.ingest_knowledge
.venv/bin/uvicorn app.main:app --reload
```

Open http://localhost:8000/docs for Swagger. Without keys the agent still runs: a rule-based planner takes the LLM's place and the trace shows provider `rules`.

## Try it from the terminal

```bash
cd backend
.venv/bin/python -m app.tools.demo                       # every tool with real data
.venv/bin/python -m app.cli "5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays" --budget 60000 --approve
.venv/bin/python -m pytest -q                            # 49 tests (live API tests skip when offline)
```

## How the agent works

```
guard_input -> parse_goal -> load_memory -> (ask_clarification)? -> decompose
   -> act (ReAct: pick tool, run, observe, update plan; repeats) -> draft_itinerary -> validate
   -> valid?   yes -> request_approval -> human_approval (interrupt) -> finalize
               no  -> replan -> act ...   (max 3 replans, then best partial plan)
   human_approval: approve -> finalize | reject with feedback / change -> apply_changes -> act
```

- **Tools**: `get_route` (Nominatim + OSRM, mountain-road time correction, closures, cached fallback), `get_weather` (Open-Meteo), `estimate_budget` (rates table, always `is_estimate: true`), `search_travel_knowledge` (ChromaDB over `knowledge/guides`).
- **LLM**: Gemini first, Groq on any error; every call's provider is logged.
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
| GET | `/api/eval/results` | evaluation results (phase 4) |

## Group

Syed Gohar Hussain (230930), Muhammad Usman (230966), Ahmed Raza (230958)
