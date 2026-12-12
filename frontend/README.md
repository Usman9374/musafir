# frontend

React 19 + Vite + TypeScript + Tailwind v4 UI for Musafir (phase 3). Recharts for the budget charts, Leaflet with OpenStreetMap tiles for the route map, lucide-react icons.

```bash
npm install
npm run dev        # http://localhost:5173, proxies /api and /health to the backend on :8000
npm run build
```

The backend must be running (`uvicorn app.main:app` in `../backend`). No keys live here: the browser only talks to the backend.

## Pages

| Route | What it shows |
|---|---|
| `/` | New trip: free-text goal, example prompts, optional form fields (origin, destinations, days, dates, budget, travellers, stay, transport, preference chips) |
| `/trip/:id` | Agent activity (live SSE timeline with tool inputs/outputs, provider switches, retries, replans), itinerary (day cards, weather chips, Leaflet route, trade-offs, sources), budget (stats, running-cost-vs-budget area chart, category bars, line items), approval panel (approve, request changes, edit budget/days/travellers/stay/transport, report a road closure), validation, sub-goals and replan history |
| `/trips` | Trip history for the current user, with delete |
| `/memory` | Saved preferences: view, add, edit, delete, forget all |
| `/evaluation` | Metrics and case tables from `backend/evaluation/results/latest.json` (phase 4) |

The user id (default `demo`) is set in the sidebar and kept in localStorage.

## Layout

```
src/
  lib/api.ts         fetch client and SSE event names
  lib/hooks.ts       useTrip (state + live trace stream), useAsync, user context
  lib/types.ts       types mirroring backend/app/schemas.py and the runner view
  components/        ui kit, ActivityTimeline, Itinerary, RouteMap, BudgetPanel, ActionPanel, Layout
  pages/             NewTrip, TripPage, Trips, Memory, Evaluation
```
