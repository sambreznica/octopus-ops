# OCTOPUS OPS — Build Context for Cursor

## What This Is
AI-powered compliance operations dashboard for Octopus Legacy. Dark theme, Palantir-style. 
Two pipelines: Beacon Returns (will returns) and Verifications (identity verification).
Claude-powered copilot sidebar for insights and team messaging.

## Architecture

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   React Frontend │────▸│  Node.js Backend  │────▸│   HubSpot API   │
│   (Render Static)│     │  (Render Web Svc) │     │                 │
│                  │     │                   │────▸│  Claude API     │
└─────────────────┘     └──────────────────┘     └─────────────────┘
```

- **Frontend**: React + Tailwind + Recharts. Static site on Render.
- **Backend**: Node.js + Express. Web service on Render. Handles HubSpot API calls and Claude API proxying.
- **No auth needed** — internal tool, no public-facing data.
- **No database** — all data pulled fresh from HubSpot on each request, cached in memory for 5 minutes.

## Project Structure

```
octopus-ops/
├── backend/
│   ├── server.js          # Express server
│   ├── hubspot.js         # HubSpot API client
│   ├── pipelines/
│   │   ├── beacon.js      # Beacon Returns pipeline logic
│   │   └── verifications.js # Verifications pipeline logic
│   ├── cache.js           # Simple in-memory cache (5 min TTL)
│   ├── package.json
│   └── .env               # HUBSPOT_TOKEN, ANTHROPIC_API_KEY
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── components/
│   │   │   ├── Dashboard.jsx
│   │   │   ├── Copilot.jsx
│   │   │   ├── MetricCard.jsx
│   │   │   ├── TeamTable.jsx
│   │   │   ├── SLABadge.jsx
│   │   │   └── CompletionsList.jsx
│   │   ├── hooks/
│   │   │   └── useData.js    # Polling hook, fetches from backend
│   │   └── index.css
│   ├── package.json
│   └── vite.config.js
├── render.yaml            # Render blueprint for one-click deploy
└── README.md
```

## Backend API Endpoints

### GET /api/beacon
Returns full Beacon Returns pipeline data:
```json
{
  "snapshot": { "ourAction": 2, "evastoreQueue": 33, "waitingOnCustomer": 435, "closed": 3186 },
  "sla": { "onTrack": 2, "atRisk": 0, "breached": 1, "compliance": 67, "met": 1535, "missed": 1666, "historic": 48 },
  "evastoreSla": { "onTrack": 8, "atRisk": 1, "breached": 11, "compliance": 40 },
  "efficiency": { "firstPass": 95, "queryRate": 5, "evaTurnaround": 0.4 },
  "backlog": { "under1": 1, "d1to3": 1, "d3to7": 0, "over7": 0 },
  "volume": {
    "today": { "created": 23, "handoffs": 14, "closed": 0 },
    "week": { "created": 123, "handoffs": 88, "closed": 0 },
    "month": { "created": 470, "handoffs": 340, "closed": 7 }
  },
  "team": {
    "internal": [{ "name": "Hamza Beldo", "open": 1, "doneToday": 9, ... }],
    "evastore": [{ "name": "Rebecca Walker", "open": 4, ... }]
  },
  "weeklyTrend": [{ "week": "03/03", "created": 123, "handoffs": 88, "net": 35 }],
  "recentCompletions": [{ "id": "...", "ticket": "...", "customer": "...", "by": "...", "days": 5 }],
  "stages": [{ "name": "...", "count": 17, "pct": 0 }],
  "winback": { "total": 212, "won": 5, "lost": 1, "pending": 206, "rate": 2 }
}
```

### GET /api/verifications
Same structure adapted for Legal Ops pipeline.

### POST /api/copilot
Proxies to Claude API with pipeline context injected.
```json
// Request
{ "messages": [{ "role": "user", "content": "Draft an escalation to Evastore" }] }
// Response
{ "response": "Here's a draft message..." }
```

### GET /api/health
Returns `{ "status": "ok", "lastFetch": "2026-03-10T15:00:00Z" }`

## HubSpot API Details

### Authentication
Private App token stored in env var `HUBSPOT_TOKEN`.
Header: `Authorization: Bearer {token}`

### Beacon Returns Pipeline
- **Pipeline ID**: 97745030
- **Pipeline Name**: Beacon - Returns

**Stages:**
| Stage | ID | Classification |
|-------|-----|----------------|
| Return requested - waiting on customer | 178986408 | Waiting on Customer |
| Documents received | 1038484994 | Internal Action (Our Action) |
| Customer Query | 1038484995 | Waiting on Customer |
| Octopus Query | 1276813612 | Internal Action (Our Action) |
| Ready to be processed (Evastore) | 1276813613 | Evastore Action |
| Being Processed (Evastore) | 1295832427 | Evastore Action |
| Return Processed | 178986409 | Closed |
| Delivery failed | 180072002 | Closed |
| Confirm delivered or destroyed | 178986411 | Closed |
| Winback | 1038215688 | Winback (excluded) |
| Winback successful | 1038547637 | Winback (excluded) |
| Winback unsuccessful | 1128888066 | Winback (excluded) |

**Key business logic:**
- "Our Action" = Documents received + Octopus Query ONLY
- "Evastore Queue" = Ready to be processed + Being Processed
- Internal team "Done" = ticket entered "Ready to be processed (Evastore)" (handoff date)
- Evastore "Done" = ticket entered Return Processed or Confirm delivered
- Internal attribution uses `compliance_owner` property (falls back to `hubspot_owner_id`)
- compliance_owner stores a userId, not ownerId — must map via /crm/v3/owners (both o.id AND o.userId)
- SLA: 1 business day action, 3 days overall
- Query Rate = % of tickets that entered Octopus Query before handoff
- First-Pass Rate = % that went straight through without Octopus Query

**Internal Team**: Hamza Beldo, Sahana Sathianathan
**Evastore Team**: Rebecca Walker, Andrew Tombs, Gary Tait (partial match)

### Verifications Pipeline  
- **Pipeline ID**: 111609647
- **Pipeline Name**: Legal Ops
- **Ticket filter**: name contains "Verification documents"

**Stages:**
| Stage | ID | Classification |
|-------|-----|----------------|
| New | 199428997 | Our Action |
| Customer Chasing | 1173149224 | Our Action (rarely used) |
| Waiting on customer | 199428998 | Waiting on Customer |
| In progress | 199428999 | Our Action |
| Finalised | 199429000 | Closed |
| Approved (Compliance Check - Passed) | 1306293877 | Closed (unused) |

- SLA: 3 business days
- Attribution: ticket owner (simple, no compliance owner complexity)
- Team: everyone with assigned tickets, sorted by activity

### API Calls Used

**Search tickets:**
```
POST /crm/v3/objects/tickets/search
{
  "limit": 100,
  "properties": ["hs_object_id"],
  "filterGroups": [{ "filters": [
    { "propertyName": "hs_pipeline", "operator": "EQ", "value": "97745030" }
  ]}],
  "sorts": [{ "propertyName": "createdate", "direction": "ASCENDING" }]
}
```
Paginate with `after` from `body.paging.next.after`. Cap at 10,000 results — use date windowing if needed.

**Batch read properties:**
```
POST /crm/v3/objects/tickets/batch/read
{
  "properties": ["hs_object_id", "subject", "hs_pipeline_stage", "createdate", "closed_date", 
    "hubspot_owner_id", "compliance_owner", "hs_updated_by_user_id", "customer_name",
    "return_type__sync_", "hs_ticket_priority", "hs_lastactivitydate",
    "hs_time_in_STAGEID", "hs_v2_date_entered_STAGEID", "hs_v2_date_exited_STAGEID"],
  "inputs": [{ "id": "123" }, { "id": "456" }]
}
```
Max 100 per batch.

**Owner lookup:**
```
GET /crm/v3/owners?limit=100&archived=false
```
Map BOTH `o.id` AND `o.userId` to name. compliance_owner stores userId.

**Portal ID:**
```
GET /account-info/v3/details
```

### Working Days Calculation
Count Mon-Fri between two dates. Weekends excluded. No bank holidays.

## Frontend — Existing React Component

The dashboard React component (compliance-ops.jsx) is already built with mock data.
Key changes needed:
1. Replace BEACON_DATA / VERIF_DATA constants with `useData` hook that polls the backend
2. Copilot panel should POST to /api/copilot instead of calling Claude API directly
3. Add loading states and error handling
4. Add auto-refresh (poll every 5 minutes)

## Copilot System Prompt

The copilot should receive the FULL current pipeline data in its system prompt on every message. It knows:
- Pipeline structure and stage meanings
- Who owns what (compliance owner vs ticket owner)
- What "done" means for each team
- SLA targets and how they're calculated
- Sam's communication style (direct, warm, authoritative but not cold)

It can:
- Draft Slack messages to team members
- Explain why tickets are breaching
- Analyse team performance trends
- Suggest actions based on current data
- Generate daily briefings

## Render Deployment

### render.yaml (Blueprint)
```yaml
services:
  - type: web
    name: octopus-ops-api
    runtime: node
    region: frankfurt
    buildCommand: cd backend && npm install
    startCommand: cd backend && node server.js
    envVars:
      - key: HUBSPOT_TOKEN
        sync: false
      - key: ANTHROPIC_API_KEY
        sync: false
      - key: NODE_ENV
        value: production
      - key: PORT
        value: 3001
        
  - type: static
    name: octopus-ops
    buildCommand: cd frontend && npm install && npm run build
    staticPublishPath: frontend/dist
    headers:
      - path: /*
        name: Cache-Control
        value: no-cache
    routes:
      - type: rewrite
        source: /*
        destination: /index.html
```

### Deploy Steps
1. Push to GitHub
2. Go to render.com → New → Blueprint
3. Connect repo → select render.yaml
4. Add env vars: HUBSPOT_TOKEN and ANTHROPIC_API_KEY
5. Deploy

### Environment Variables
- `HUBSPOT_TOKEN` — same Private App token used in the Google Sheets dashboards
- `ANTHROPIC_API_KEY` — Anthropic API key for copilot
- `PORT` — 3001 (backend)
- `CORS_ORIGIN` — frontend URL once deployed (e.g. https://octopus-ops.onrender.com)

## Important Notes

- HubSpot search API has ~30 min indexing delay vs live board. This is a platform limitation.
- Backend should cache data for 5 minutes to avoid hitting HubSpot rate limits.
- All dates should be handled as proper Date objects, not strings. The Google Sheets version had dd/MM vs MM/dd bugs — avoid by using ISO format internally and formatting only for display.
- Working days calculation: iterate day by day, skip Saturday (6) and Sunday (0).
- The frontend prototype (compliance-ops.jsx) already has the full layout, copilot panel, and all components. It just needs the mock data replaced with API calls.
