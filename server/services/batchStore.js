import crypto from "crypto";

/**
 * In-memory tracker for bulk-upload progress, keyed by batchId.
 * The UI polls GET /api/batches/:id to render progress + per-row status.
 * Trade-off (documented in DECISIONS.md): single-instance only and lost on
 * restart — acceptable for a one-shot CSV job; a Batch table would survive restarts.
 */
const batches = new Map();
const TTL_MS = 60 * 60 * 1000; // expire after 1 hour to bound memory

export function createBatch(total) {
  const id = crypto.randomUUID();
  const batch = {
    id,
    total,
    processed: 0,
    succeeded: 0,
    duplicates: 0,
    failed: 0,
    status: "processing",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    rows: Array.from({ length: total }, (_, i) => ({ index: i, status: "pending" })),
  };
  batches.set(id, batch);
  const t = setTimeout(() => batches.delete(id), TTL_MS);
  if (typeof t.unref === "function") t.unref();
  return batch;
}

export function updateRow(id, index, patch) {
  const b = batches.get(id);
  if (!b || !b.rows[index]) return;
  Object.assign(b.rows[index], patch);
  b.processed++;
  if (patch.status === "processed") b.succeeded++;
  else if (patch.status === "duplicate") b.duplicates++;
  else if (patch.status === "failed") b.failed++;
}

export function finishBatch(id) {
  const b = batches.get(id);
  if (b) {
    b.status = "done";
    b.finishedAt = new Date().toISOString();
  }
}

export function getBatchById(id) {
  return batches.get(id) || null;
}
