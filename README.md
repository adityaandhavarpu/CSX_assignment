# Lead Intake & Triage Pipeline

Accepts messy B2B leads via **web form**, **bulk CSV**, or a **public webhook**, extracts
structured fields with an LLM, enriches them with **live** DNS/website lookups, routes them
through **deterministic** triage with a human-review queue, and delivers qualified leads to a
configurable **outbound webhook**.

- **Live app:** https://csx-assignment-hsp9.vercel.app
- **Live API:** https://csx-assignment-1.onrender.com

## Stack
- **Backend:** Node.js + Express 5
- **Frontend:** React (Vite)
- **LLM:** Google Gemini (`@google/genai`, model `gemini-3.5-flash-lite`) with JSON output
- **Validation:** Zod (strict validation of all untrusted LLM / CSV / webhook input)
- **DB:** PostgreSQL (Neon) via Prisma 6
- **Enrichment:** Node `dns/promises` (MX) + `fetch` with a 5s timeout + an SSRF guard

## Architecture
```
ingest (form | CSV | POST /api/ingest)
  → validate (Zod)            400 if raw_text missing/empty/not a string
  → dedup (SHA-256 of normalized text)   idempotent: returns existing lead
  → extract (Gemini → JSON)   strict Zod parse, retry once, safe fallback → NEEDS_REVIEW
  → enrich (live)             DNS/MX, free-email flag, website check (5s), SSRF guard
  → triage (deterministic)    AUTO_QUALIFIED | NEEDS_REVIEW | REJECTED + routing_reason
  → persist (Postgres)        + full audit trace
  → outbound webhook          auto on AUTO_QUALIFIED / APPROVED, with retry
```
Code layout: `server/` (routes → controllers → services) + `client/` (React). See `DECISIONS.md`.

## Local setup
```bash
# backend
cd server
cp .env.example .env          # fill in DATABASE_URL, DIRECT_URL, GEMINI_API_KEY
npm install
npx prisma migrate deploy     # create tables
npm run dev                   # http://localhost:4000

# frontend (second terminal)
cd client
npm install
npm run dev                   # http://localhost:5173
```

### Environment variables (`server/.env`)
| Var | Purpose |
|---|---|
| `DATABASE_URL` | Neon **pooled** Postgres URL (app runtime) |
| `DIRECT_URL` | Neon **direct** URL (migrations) |
| `GEMINI_API_KEY` | Google AI Studio key |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` |
| `PORT` | default 4000 |
| `HTTP_TIMEOUT_MS` | website-check timeout (default 5000) |

Frontend uses `VITE_API_URL` (defaults to `http://localhost:4000`).

## API — `POST /api/ingest`
```bash
curl -X POST https://csx-assignment-1.onrender.com/api/ingest \
  -H "Content-Type: application/json" \
  -d '{"source":"email","raw_text":"Hey team, I'\''m Rohan from Acme Logistics (rohan@acmelogistics.io). Looking to automate invoice processing ASAP. Budget around $8k, need something live next month."}'
```
Returns `201` (new) or `200` (duplicate) with `lead_id`, `status`, `extracted{}`, `enrichment{}`,
`routing_reason`. Returns `400` if `raw_text` is missing, empty, or not a string.

### Other endpoints
| Method | Path | Purpose |
|---|---|---|
| POST | `/api/leads/bulk` | CSV upload (multipart `file`) → `{ batchId, total }` |
| GET | `/api/batches/:id` | batch progress (poll) |
| GET | `/api/leads?status=` | list / filter |
| GET | `/api/leads/:id` | full detail + trace |
| PATCH | `/api/leads/:id` | edit extracted fields |
| POST | `/api/leads/:id/approve` \| `/reject` \| `/retry-webhook` | review actions |
| GET | `/api/leads/export?status=` | CSV export |
| GET \| PUT | `/api/settings` | outbound webhook URL |
| GET | `/api/health` | liveness + DB check |

No login — dashboard and API are open, per the assignment.

## Deployment (Render + Neon)
1. **DB:** already on Neon (free tier). Keep the pooled + direct URLs.
2. **Backend** → Render **Web Service**, root dir `server`:
   - Build: `npm install && npx prisma generate && npx prisma migrate deploy`
   - Start: `npm start`
   - Health check path: `/api/health`
   - Env: `DATABASE_URL`, `DIRECT_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`
3. **Frontend** → Render **Static Site**, root dir `client`:
   - Build: `npm install && npm run build`
   - Publish dir: `dist`
   - Env: `VITE_API_URL` = your backend URL
