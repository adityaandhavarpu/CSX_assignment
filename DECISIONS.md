# Design Decisions

**Architecture.** Express backend split into `routes → controllers → services`, so the pipeline
logic (extraction, enrichment, triage, outbound) is framework-free and unit-testable (see
`server/scripts/test-*.js`). One `runPipeline()` backs all three ingestion channels (form, CSV,
webhook), guaranteeing identical behavior regardless of entry point. The LLM only _extracts_; the
final status is decided by deterministic code. State lives in Postgres (Neon) via Prisma; rich
pipeline output (extraction, enrichment, audit trace) is stored as JSON columns.

### 1. Batch CSV concurrency & rate limits

Rows are processed through a **bounded worker pool** (`mapWithConcurrency`, default 4 in flight),
so a 50-row file never fires 50 simultaneous Gemini/DNS/HTTP calls — the concurrency cap _is_ the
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

### Bugs I hit and fixed

**1. LLM returned Markdown-fenced JSON (the main one).** Clear SALES leads were occasionally landing
in **NEEDS_REVIEW with confidence 0**, as if extraction had failed. Despite
`responseMimeType: "application/json"` and a "no code fences" instruction, Gemini would sometimes
wrap its reply in a Markdown fence (` ```json … ``` `), so `JSON.parse()` threw on the backticks, the
response was treated as malformed, and the lead fell to the safe fallback (`UNKNOWN`, confidence 0).
Good, hot leads were being silently demoted. **Fix:** a `stripFences()` step strips the fence before
parsing (`services/extraction.js`), backed by the one-retry + safe-fallback path so a genuinely bad
response still never drops a lead. Pinned by a regression test (`scripts/test-fence.js`).
**Lesson:** treat LLM output as untrusted _text_, not JSON — normalize before parsing, keep the
failure mode safe.

**2. "Can't reach database server" was actually a DNS resolution failure.** The app couldn't connect
and `/api/health` reported `db: "error"` even though the connection string and Neon were correct — so
the error _looked_ like a code or credentials bug. The real cause: my machine's ISP DNS resolver
returned `ENOTFOUND` for the Neon host (`ep-…-pooler.…aws.neon.tech`), while public resolvers
(`8.8.8.8` / `1.1.1.1`) resolved it fine. Prisma's query engine uses the **OS resolver**, not Node's
`dns` module, so it couldn't be patched in code. **Fix:** point the adapter's DNS at `8.8.8.8 /
1.1.1.1` + `ipconfig /flushdns` (doesn't affect the Render deploy — its DNS is fine). **Lesson:**
when a DB "connection" error has a correct URL, test name resolution (`dns.lookup` against a public
resolver) before touching code.

**3. Gemini API geo-blocked by the deploy region (Asia-East failed, US-West worked).** The backend
ran fine locally and passed health checks, but on the first cloud deploy — in an **Asia-East
(Singapore)** region — _every_ extraction failed with
`400 FAILED_PRECONDITION — "User location is not supported for the API use."` The pipeline degraded
safely (lead → safe fallback → review, never dropped), so health looked green and only the LLM step
was dead. Root cause: Google's AI Studio Gemini endpoint (`generativelanguage.googleapis.com`) is
geo-restricted by the **server's egress IP**, not the API key — the same key worked from my machine,
but the Singapore datacenter IP was refused. **Fix:** redeploy the backend in a **US (Oregon /
us-west)** region; extraction then worked on the first try (verified live). **Lesson:** managed-LLM
endpoints can be region-locked by caller IP — pick the deploy region against the provider's supported
list, and keep graceful degradation so a blocked model never takes the whole request down.

### What I'd harden with two more weeks

- `UNIQUE` dedup constraint + a persistent `Batch` table; webhook delivery retries with backoff + a dead-letter log.
- Auth/rate-limiting on the public endpoints, request logging/metrics, and (on top of the per-redirect SSRF guard) a domain allowlist + response-size cap on enrichment fetches.
- Prisma migrations are already version-controlled; add CI tests around the pipeline and a small golden-set eval for extraction quality.
