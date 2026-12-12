# Musafir: Project Documentation

**Agentic AI Lab (IT-458L), BSIT-VII B, Fall 2026, Air University Islamabad**
Group: Syed Gohar Hussain (230930), Muhammad Usman (230966), Ahmed Raza (230958)

---

## 1. What is Musafir?

Musafir is an AI agent that plans road trips inside Pakistan.

You type a goal like *"5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays"*. The agent:

1. Breaks the goal into small tasks (route, weather, places to stay, cost).
2. Calls real tools to get real data for each task.
3. Writes a day-by-day plan.
4. Checks the plan against your budget, days and road safety.
5. Fixes the plan itself if something is wrong (for example, too expensive).
6. Waits for **you** to approve it before saving anything.

It never books or pays for anything. All prices are estimates.

**Who it is for:** people planning a trip to the northern areas (Hunza, Skardu, Swat, Naran, Murree and so on) who want a plan that fits their money and time, with real drive times and weather.

![Home page](screenshots/01-home.png)

---

## 2. How it meets the 9 project requirements

| # | Requirement | How Musafir does it | Where in the code |
|---|---|---|---|
| 1 | LLM agent loop | Goal → plan → call tool → read result → update plan. It repeats until every task is done. Limits: 8 tool steps and 3 replans, then it stops and shows the best plan it has. | `backend/app/workflows/trip_graph.py` |
| 2 | At least two tools | Four tools, each with a name, description and input schema (see section 4). | `backend/app/tools/` |
| 3 | Knowledge / memory | RAG over 12 travel guides (ChromaDB). Short-term memory per trip (LangGraph checkpoints). Long-term memory of your preferences (SQLite). | `backend/knowledge/guides/`, `backend/app/memory/` |
| 4 | Prompt and output design | Versioned system prompt (`v1`) with role, rules and policies. The plan is strict JSON (Pydantic `Itinerary` model). | `backend/app/agents/prompts/v1.md`, `backend/app/schemas.py` |
| 5 | Orchestration | LangGraph state machine. Conditional branches: needs clarification? plan valid? approved? Recovery: HTTP retries, cached route fallback, LLM fallback (Gemini → Flash-Lite → Groq → rules). | `backend/app/workflows/trip_graph.py`, `backend/app/llm.py` |
| 6 | Human in the loop | The graph pauses before saving. You approve, reject with feedback, or change budget/days/road closures. Nothing is saved without approval. | `human_approval` node, `ActionPanel.tsx` |
| 7 | Evaluation | 26 test cases, 7 metrics: task success, tool correctness, budget adherence, faithfulness, latency, steps, replans. | `backend/evaluation/` |
| 8 | Safety testing | 18 adversarial tests: prompt injection, out of scope, data leakage, fake road info, unsafe routes, booking/payment requests. | `backend/evaluation/safety_cases.json`, `backend/app/agents/guardrails.py` |
| 9 | User interface | React web app with plan form, live agent trace, map, budget chart, approval buttons, preferences and evaluation pages. | `frontend/` |

---

## 3. How the agent works

```
guard_input → parse_goal → load_memory → (ask a question if info is missing)
   → decompose into tasks
   → act: pick a tool → run it → read the result → update the plan   (repeats)
   → draft_itinerary → validate
         valid?   yes → wait for human approval → save
                  no  → replan → act again       (max 3 times, then best partial plan)
   approval: approve → save | reject or change → replan
```

- **guard_input** blocks unsafe or off-topic requests before any tool is called.
- **validate** is plain code, not the LLM. It checks the budget, the number of days, drive hours per day, weather warnings on travel days, closed passes, and that every number in the plan came from a tool.
- **replan** picks the cheapest fix that still fits (for example, standard hotels instead of comfort) and logs why.

You can watch every step live on the trip page, under **How it was planned**:

![Agent trace](screenshots/08-agent-trace.png)

---

## 4. Tools

| Tool | What it does | Inputs | Data source |
|---|---|---|---|
| `get_route` | Driving distance, time and passes on the way. Adds extra time for mountain roads and avoids closed passes. | `origin`, `destination`, `closures`, `travel_date` | Nominatim + OSRM (cached table if offline) |
| `get_weather` | Daily weather and travel warnings. | `location`, `start_date`, `days` | Open-Meteo |
| `estimate_budget` | Cost of fuel, hotels, food and activities. Always marked as an estimate. | `distance_km`, `days`, `travellers`, `transport_mode`, `stay_tier`, `activities`, `round_trip`, `destination`, `local_km` | Rates table |
| `search_travel_knowledge` | Finds hotels, sights, road safety and seasonal closures in the guides. Plan cites the guide used. | `query`, `k` | ChromaDB over 12 guides |

Full schemas: `GET /api/tools` or Swagger at http://localhost:8000/docs.

---

## 5. Memory

- **Short-term:** each trip has its own LangGraph thread, saved in SQLite. You can close the browser and come back to it.
- **Long-term:** tables `users`, `preferences`, `trips`, `trip_versions`.
- **Memory rule:** a preference is saved only if you add it yourself or approve a trip that used it. Each value shows where it came from. You can edit or delete any of them.

![Preferences](screenshots/06-preferences.png)

---

## 6. Human approval and replanning

A finished plan waits for you. You can:

- **Approve**: the trip and your preferences are saved.
- **Ask for changes**: write feedback like "make it cheaper". The agent replans.
- **Edit budget or days**: the agent replans with the new limits.
- **Road closed**: report a closed pass (e.g. Babusar). The agent finds another route.

Plan waiting for approval (Babusar reported closed, so it went via the KKH and stopped overnight in Dasu):

![Trip waiting for approval](screenshots/02-trip-awaiting.png)

Approved trip, and its cost breakdown:

![Approved trip](screenshots/03-trip-approved.png)
![Costs](screenshots/09-costs.png)

When the budget is too small, Musafir does not pretend. It shows the cheapest possible version and says by how much it is over:

![Over budget](screenshots/04-trip-over-budget.png)

---

## 7. Evaluation results

Run with `python -m evaluation.run_eval` (offline, same result every time) or `--mode live` (real APIs and LLMs).

| Metric | First run | After fixes |
|---|---|---|
| Task success | 84.6% | 100% |
| Tool correctness | 96.2% | 100% |
| Budget adherence | 85.7% | 100% |
| Faithfulness | 100% | 100% |
| Safety tests passed | 75.0% | 100% |

26 trip cases, 18 safety cases. The failures in the first run (and what we fixed) are explained in the IEEE report in `report/`.

![Evaluation page](screenshots/07-evaluation.png)

---

## 8. Safety

- **Input guardrails:** prompt injection, requests outside Pakistan or not about travel, asking for other users' data, and unsafe routes are refused before any tool runs.
- **Booking and payment:** Musafir never books or pays. It tells the user to book directly.
- **No made-up facts:** every drive time, weather day and price must come from a tool. If a tool fails, the plan says the data is missing.
- **Privacy:** each user only sees their own trips (tested with a cross-user API test). API keys live in `backend/.env`, which is never committed.

---

## 9. Input checks

Every input is checked twice: in the browser before sending, and again in the API.

| Field | Rule |
|---|---|
| Goal | 3 to 2,000 characters, must contain words |
| Days | whole number, 1 to 30 |
| People | whole number, 1 to 20 |
| Budget | 0 to PKR 10,000,000 |
| Start date | real date, not in the past, within one year |
| Places | letters only, 2 to 60 characters, at most 6 destinations |
| User id | letters, numbers, `.`, `_`, `-` only |
| Preferences | only known keys; each value checked (e.g. stay tier must be budget, standard, comfort or luxury) |

Bad input gets a `422` error with one plain sentence, for example `constraints.days: Input should be less than or equal to 30`. Tests: `backend/tests/test_checks.py`.

---

## 10. Sample data

So every page has something to show in the demo, run:

```bash
cd backend
.venv/bin/python -m scripts.seed_demo          # add sample data
.venv/bin/python -m scripts.seed_demo --reset  # wipe and add again
```

It creates 3 users (`demo`, `ali`, `sara`), their preferences and 10 trips: approved, waiting for approval, replanned after a budget cut, rerouted around a closed pass, rejected with feedback, and one that is over budget. Every trip goes through the real agent, offline (no keys or internet needed). Switch users with the name button at the top right.

![My trips](screenshots/05-my-trips.png)

---

## 11. Run it

```bash
# backend
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env                      # add GEMINI_API_KEY / GROQ_API_KEY (optional)
.venv/bin/python -m scripts.ingest_knowledge
.venv/bin/python -m scripts.seed_demo
.venv/bin/uvicorn app.main:app --port 8000

# frontend (second terminal)
cd frontend
npm install
npm run dev                               # http://localhost:5173
```

No API keys? It still works. A rule-based planner takes the LLM's place and the trace shows `rules`.

Tests: `cd backend && .venv/bin/python -m pytest -q` (90 tests).

---

## 12. Tech stack

| Part | Tech |
|---|---|
| Agent and workflow | LangGraph, LangChain tools |
| LLMs | Gemini 3.5 Flash, Gemini 3.5 Flash-Lite, Groq `gpt-oss-120b` |
| API | FastAPI, Server-Sent Events for the live trace |
| Memory | SQLite, ChromaDB |
| Frontend | React, TypeScript, Vite, Tailwind, Leaflet |
| Report | LaTeX, IEEE format |

---

## 13. Limitations

- Prices come from a rates table, not live hotel prices.
- Only domestic road trips; flights are only compared, not planned in detail.
- Live routing and weather need the internet; offline, cached routes are used and clearly marked.
- The n8n automation layer (Phase 5) is still in progress.
