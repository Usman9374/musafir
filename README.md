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

Open http://localhost:8000/docs for Swagger.

## Group

Syed Gohar Hussain (230930), Muhammad Usman (230966), Ahmed Raza (230958)
