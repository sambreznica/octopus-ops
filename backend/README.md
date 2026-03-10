# Octopus Ops — Compliance Operations Dashboard

Real-time compliance operations dashboard for the Beacon Returns and Verifications pipelines. Pulls live data from HubSpot, with an AI copilot powered by Claude.

**Built by:** Sam Breznica | March 2026

---

## What It Does

- **Live pipeline snapshot** — Open tickets, Evastore queue, waiting on customer, closed. Refreshes every 5 minutes.
- **SLA tracking** — On track / at risk / breached for both internal team and Evastore, with historic compliance rates.
- **Per-person tracking** — Drill down into Hamza, Sahana, and Evastore team members. See their open queue, today's activity timeline with timestamps, pace (minutes per ticket), and completions.
- **Pipeline efficiency** — First-pass rate, query rate (bounced to Octopus Query), Evastore turnaround time.
- **Backlog health** — Age distribution, throughput velocity (speeding up or slowing down), capacity forecast.
- **Action required lists** — Breached and at-risk tickets with direct HubSpot links.
- **AI Copilot** — Ask questions like "how many has Sahana done this morning?", "why are tickets stuck in Octopus Query?", "draft a message to Rebecca about breached tickets". Press `/` or click COPILOT to open.

---

## Access

**URL:** *(will be updated after Render deployment)*

No login required — internal tool.

---

## Data Source

All data comes from HubSpot via the existing Private App token. The dashboard reads from:

- **Beacon Returns** pipeline (ID: 97745030)
- **Legal Ops / Verifications** pipeline (ID: 111609647) — currently disabled, Beacon only

Data is cached for 5 minutes to avoid HubSpot rate limits. There may be a 1-2 ticket discrepancy vs the live HubSpot board due to search API indexing delay (~30 minutes). This is a HubSpot platform limitation.

---

## How It Works

| What | How |
|------|-----|
| **"Our Action"** | Tickets in Documents received + Octopus Query |
| **"Evastore Queue"** | Tickets in Ready to be processed + Being Processed |
| **Internal "Done"** | Ticket entered "Ready to be processed (Evastore)" — the handoff |
| **Evastore "Done"** | Ticket entered Return Processed or Confirm delivered |
| **Attribution** | Compliance Owner (never changes) → fallback to Ticket Owner |
| **SLA** | 1 business day (action), 3 days (overall). Weekends excluded. |

---

## Key Features

### Daily / All Time Toggle
Switch between a focused daily view (today's activity, pace metrics) and the full historical dashboard.

### Person Drill-Down
Click any team member's row to see:
- **Pace panel** — tickets done today, minutes per ticket, rate per hour, AM/PM split
- **Activity timeline** — every ticket processed today with exact timestamp and stage transition
- **Open queue** — tickets waiting with age in hours/days and HubSpot links

### AI Copilot
Press `/` to open. Useful prompts:
- "Morning briefing"
- "How many has Sahana done today?"
- "Why are there tickets stuck in Octopus Query?"
- "Compare Hamza vs Sahana this week"
- "Draft a message to Rebecca about the breached Evastore tickets"
- "What should I prioritise today?"

---

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Frontend | React + Vite + Recharts |
| Backend | Node.js + Express |
| Data | HubSpot CRM API (Private App) |
| AI | Claude API (Anthropic) |
| Hosting | Render (Web Service + Static Site) |

---

## Running Locally

```bash
# Backend
cd backend
cp .env.example .env   # Fill in HUBSPOT_TOKEN and ANTHROPIC_API_KEY
npm install
npm start              # Runs on port 3001

# Frontend (new terminal)
cd frontend
npm install
npm run dev            # Runs on port 5173, proxies API to backend
```

Open `http://localhost:5173`

---

## Environment Variables

| Variable | Description |
|----------|-------------|
| `HUBSPOT_TOKEN` | HubSpot Private App token (same as Google Sheets dashboards) |
| `ANTHROPIC_API_KEY` | Anthropic API key for the copilot |
| `PORT` | Backend port (default: 3001) |
| `CORS_ORIGIN` | Frontend URL (default: http://localhost:5173) |

---

## Deployment (Render)

The repo includes a `render.yaml` blueprint:

1. Push to GitHub
2. Go to render.com → New → Blueprint
3. Connect the repo
4. Add environment variables
5. Deploy

Two services are created:
- **octopus-ops-api** — Node.js web service (backend)
- **octopus-ops** — Static site (frontend)

---

## Notes

- The Google Sheets dashboards (Beacon Returns + Verifications) continue to run independently on their hourly triggers. This web dashboard is a separate, more feature-rich view of the same data.
- Evastore SLA is tracked separately from internal SLA. Their queue and compliance are shown in their own section.
- Winback tickets are excluded from all SLA metrics but tracked as a conversion rate.
- The copilot rebuilds its data context on every message, so it always uses the latest cached data.
