# Design Decisions

**Architecture.** Express backend split into `routes → controllers → services`, so the pipeline
logic (extraction, enrichment, triage, outbound) is framework-free and unit-testable (see
`server/scripts/test-*.js`). One `runPipeline()` backs all three ingestion channels (form, CSV,
webhook), guaranteeing identical behavior regardless of entry point. The LLM only *extracts*; the
final status is decided by deterministic code. State lives in Postgres (Neon) via Prisma; rich
pipeline output (extraction, enrichment, audit trace) is stored as JSON columns.

### 1. Batch CSV concurrency & rate limits
Rows are processed through a **bounded worker pool** (`mapWithConcurrency`, default 4 in flight),
so a 50-row file never fires 50 simultaneous Gemini/DNS/HTTP calls — the concurrency cap *is* the
rate limit, keeping us inside free-tier quotas. Each row is wrapped in its own `try/catch`: a
malformed/empty row is marked `failed` and the rest of the file continues. Progress is tracked in
an in-memory batch store and surfaced via `GET /api/batches/:id`, which the UI **polls** (chosen
over SSE: a bounded ~30–90s job polled every 1s feels real-time, survives reloads/reconnects, and
avoids long-lived-connection fragility on free-tier hosts). Trade-off: the batch store is
single-instance and lost on restart — acceptable for one-shot uploads; a `Batch` table would harden it.

### 2. Deduplication
Dedup key = **SHA-256 of the normalized raw text** (trim + lowercase + collapse whitespace), so the
same lead pasted via any channel collapses to one record. On ingest we look up the hash and return
the **existing** lead (HTTP 200) instead of creating a duplicate or re-paying for LLM + enrichment —
i.e. the webhook is **idempotent** even though POST isn't by default. In-file duplicates are also
caught synchronously inside the batch worker, closing the concurrent-insert race. Hardening: a DB
`UNIQUE` constraint on the hash would make this race-proof across processes.

### 3. LLM reliability
Every Gemini response is parsed as JSON and validated against a **strict Zod schema** with
**field-level `.catch()`** — a single bad field (e.g. an out-of-range confidence or an unknown
enum) degrades to a safe default instead of discarding the whole extraction. On malformed JSON we
**retry once**; if it still fails we return a **safe fallback** (confidence 0, intent `UNKNOWN`)
that routes to `NEEDS_REVIEW`. The lead is **never dropped** — verified by forcing a model 404,
which still produced a valid, reviewable record. `missing_fields` is recomputed deterministically
rather than trusting the model's own list.

### 4. API security & input hardening
Secrets (Gemini key, DB URLs) are read only from server-side env and never shipped in the frontend
bundle. All untrusted input is schema-validated (webhook body, CSV rows). The highest-risk surface
is the live website check, because the domain comes from untrusted LLM output: an **SSRF guard**
resolves the host and rejects loopback/private/link-local/CGNAT IPs (incl. the cloud-metadata IP
`169.254.169.254`) and non-http(s) schemes **before** fetching, re-checking every redirect hop; the
fetch has a hard 5s timeout. Upload size is capped (5 MB) and JSON body limited (1 MB).

### One real bug I hit and fixed
A clinic inquiry from `doc.rahul99@gmail.com` was wrongly **AUTO_QUALIFIED**. Gemini had set
`company_domain: "gmail.com"` (echoing the personal email), enrichment found `gmail.com` live (200),
and triage read that as a "live company website." Fix: enrichment now **excludes free-email-provider
domains from the website check**, so such leads have `website_live:false` and correctly route to
`NEEDS_REVIEW`. Lesson: never feed an LLM-inferred field into a verification step without
sanitizing it against the same rules used elsewhere.

### What I'd harden with two more weeks
- `UNIQUE` dedup constraint + a persistent `Batch` table; webhook delivery retries with backoff + a dead-letter log.
- Auth/rate-limiting on the public endpoints, request logging/metrics, and (on top of the per-redirect SSRF guard) a domain allowlist + response-size cap on enrichment fetches.
- Prisma migrations are already version-controlled; add CI tests around the pipeline and a small golden-set eval for extraction quality.
