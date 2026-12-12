# n8n Automation (Phase 5)

Visual workflow automation around Musafir. The planning loop stays inside LangGraph (`backend/app/workflows/trip_graph.py`); n8n handles webhooks, polling, branching, retries, and post-approval notifications.

## 1. Start n8n (no Docker required)

With Node.js 24+ and `n8n` installed globally (`npm install -g n8n`), start n8n directly on Windows:

```powershell
cd C:\Dev\musafir\n8n
.\start-local.ps1
```

Or manually:

```powershell
$env:GENERIC_TIMEZONE="Asia/Karachi"
$env:N8N_SECURE_COOKIE="false"
n8n start
```

Open http://localhost:5678 and create your local n8n owner account on first launch.

> **Using Docker instead?** Run `docker compose up -d` inside `n8n/`, and in `Init Request` inside `trip_request.json` change `backendUrl` from `http://127.0.0.1:8000` to `http://host.docker.internal:8000`.

## 2. Import the workflows

In the n8n UI, open **Workflows → Add workflow → Import from file** (or import via CLI with `n8n import:workflow --input=n8n/trip_request.json`):

1. `trip_request.json` (**musafir trip request**)
   - Listens on `POST http://localhost:5678/webhook/musafir-trip`
   - Calls `POST http://127.0.0.1:8000/api/plan?direct=true` (`direct=true` prevents forwarding loops when `USE_N8N=true`)
   - Polls `GET /api/plan/{thread_id}` every 5 seconds (up to 24 polls)
   - Routes outcomes:
     - `awaiting_approval` (full or best `partial` plan) → returns 200 with itinerary, `partial` flag, explanation, and trip URL
     - `refused` or `needs_clarification` → returns 200 with the agent message (no retry)
     - `failed`, unreachable backend, or polling timeout → retries up to 3 attempts, otherwise returns 502
2. `notify_approved.json` (**musafir notify approved**)
   - Listens on `POST http://localhost:5678/webhook/musafir-notify`
   - Triggered by the backend's `finalize` node **only after human approval** when `N8N_NOTIFY_WEBHOOK` is set
   - Formats an approval summary explicitly stating that all costs are estimates and nothing was booked
   - Optional: connect an **Email (SMTP/Gmail)** or **Telegram** node after `Format Approval Summary` with your own credentials inside n8n (never commit credentials to git).

Toggle both workflows to **Active** (or **Publish**) in n8n after importing.

## 3. Enable in the backend (optional)

In `backend/.env`:

```ini
USE_N8N=true
N8N_TRIP_WEBHOOK=http://localhost:5678/webhook/musafir-trip
N8N_NOTIFY_WEBHOOK=http://localhost:5678/webhook/musafir-notify
```

## 4. Test

```powershell
curl.exe -X POST http://localhost:5678/webhook/musafir-trip `
  -H "Content-Type: application/json" `
  -d "{\"goal\":\"5 days, Islamabad to Hunza, PKR 80,000, scenic, comfortable stays\"}"
```

To verify the retry branch for report screenshots, temporarily stop `uvicorn` before calling the webhook (then start it again after one attempt) so `Attempt < 3?` retries and succeeds on the next attempt.
