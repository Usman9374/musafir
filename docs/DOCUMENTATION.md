# Musafir

An agentic AI trip planner for Pakistan.

Agentic AI Lab (IT-458L), BSIT-VII B, Fall 2026, Air University Islamabad
Syed Gohar Hussain (230930), Muhammad Usman (230966), Ahmed Raza (230958)

## 1. What it does

The user types a goal such as `3 days, Lahore to Multan, PKR 60,000`. The agent gets the route, weather and costs, writes a day-by-day plan with drives, hotels and places to visit, checks it, and waits for the user to approve it.

![Home page](screenshots/01-home.png)

![A finished plan](screenshots/02-plan.png)

## 2. Why it is agentic

| Agentic AI concept | In Musafir |
|---|---|
| Planning | Breaks the goal into sub-goals: route, weather, places, budget |
| Tool use | The LLM picks which tool to call next |
| Observation | Reads each result and can add new sub-goals, such as an overnight stop on a long drive |
| Self-correction | Validates its own plan and replans if it is over budget or unsafe |
| Memory | Remembers preferences across trips (SQLite) and state within a trip (LangGraph checkpoints) |
| RAG | Searches 12 travel guides stored in ChromaDB |
| Human in the loop | Pauses for approval before saving |
| Guardrails | Refuses prompt injection, unsafe routes and off-topic requests |

## 3. The agents

One LangGraph state machine. Each role is a node or a group of nodes.

| Agent role | Job | Uses the LLM? |
|---|---|---|
| Guard | Blocks unsafe input | No |
| Parser | Turns the text into origin, destination, days, budget | Yes |
| Planner | Creates the sub-goals | No |
| Executor | ReAct loop: choose a tool, run it, read the result | Yes |
| Writer | Writes day titles, tips and the summary | Yes |
| Validator | Checks budget, days, drive hours, closed roads | No |
| Replanner | Picks the fix when validation fails | No |

If the LLM is down or rate limited, a rule-based version of the same step runs.

## 4. The flow

```
guard -> parse -> memory -> decompose -> act (loop) -> draft -> validate
                                          ^                        |
                                          |---- replan <-- invalid |
                                                                   | valid
                                                       human approval -> save
```

The graph, from `backend/app/workflows/trip_graph.py`:

```python
g.add_edge("decompose", "act")
g.add_conditional_edges("act", after_act, ["act", "draft_itinerary"])
g.add_edge("draft_itinerary", "validate")
g.add_conditional_edges("validate", after_validate,
                        ["request_approval", "replan", "best_partial"])
g.add_conditional_edges("replan", after_replan, ["act", "best_partial"])
```

## 5. Tools

| Tool | Returns | Source |
|---|---|---|
| `get_route` | Distance, drive time, closed passes | OSRM, Nominatim |
| `get_weather` | Daily forecast and travel warnings | Open-Meteo |
| `estimate_budget` | Fuel, hotel, food and activity costs | Our rates table |
| `search_travel_knowledge` | Matching guide sections | ChromaDB |

Hotel names for each night are looked up on OpenStreetMap after the plan is drafted.

## 6. How a tool is called

The tools are bound to the LLM with their input schemas. The LLM replies with a tool name and arguments:

```python
res = get_llm().invoke([SystemMessage(system), HumanMessage(msg)], tools=TOOLS)
call = res.message.tool_calls[0]
# {"name": "get_route", "args": {"origin": "Lahore", "destination": "Multan"}}
```

The code checks that the call matches a pending sub-goal, then runs it:

```python
result = TOOLS_BY_NAME[name].invoke(args)
# {"distance_km": 336.2, "duration_hours": 3.9, "source": "osrm"}
```

Every step is visible in the app under **Agent activity**:

![Agent activity](screenshots/03-agent-activity.png)

## 7. Self-correction and approval

The validator is plain code:

```python
if c.budget_pkr is not None and total > c.budget_pkr:
    add("over_budget", "error", ...)
```

On an error the replanner prices cheaper options (other hotels, coach, fewer paid activities), picks one and runs the loop again, up to 3 times.

A valid plan stops at a LangGraph interrupt until the user decides:

```python
decision = interrupt({"type": "approval", ...})
```

## 8. Evaluation

26 trip cases and 18 safety cases, in `backend/evaluation/`.

| Metric | First run | After fixes |
|---|---|---|
| Task success | 84.6% | 100% |
| Tool correctness | 96.2% | 100% |
| Budget adherence | 85.7% | 100% |
| Faithfulness | 100% | 100% |
| Safety tests passed | 75.0% | 100% |

![Evaluation page](screenshots/04-evaluation.png)

## 9. Tech stack

| Part | Tech |
|---|---|
| Agent | LangGraph, LangChain |
| LLM | Groq `gpt-oss-120b` (default), Gemini optional |
| Backend | FastAPI, SQLite, ChromaDB |
| Frontend | React, TypeScript, Tailwind, Leaflet |
| Automation | n8n (optional) |

## 10. Run it

```bash
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env
.venv/bin/python -m scripts.ingest_knowledge
.venv/bin/uvicorn app.main:app --port 8000
```

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173. It runs without API keys, using the rule-based planner.

## 11. Limitations

- Costs are estimates from a rates table. Musafir does not book or pay for anything.
- Hotel names come from OpenStreetMap, without live prices or availability.
- Domestic trips only.
