import { parse } from "csv-parse/sync";
import { runPipeline, dedupHash } from "../services/pipeline.js";
import { createBatch, updateRow, finishBatch, getBatchById } from "../services/batchStore.js";
import { mapWithConcurrency } from "../utils/concurrency.js";

const VALID_SOURCES = ["email", "form", "dm", "transcript"];
const CONCURRENCY = parseInt(process.env.BULK_CONCURRENCY || "4", 10);

/** Lowercase an object's keys so CSV headers are matched case-insensitively. */
function normalizeKeys(obj) {
  const out = {};
  for (const k of Object.keys(obj)) out[k.trim().toLowerCase()] = obj[k];
  return out;
}

/**
 * POST /api/leads/bulk — multipart CSV upload (field "file").
 * Validates headers, returns { batchId, total } immediately (202), then
 * processes rows in the background with bounded concurrency. Poll GET
 * /api/batches/:id for progress.
 */
export async function uploadBulk(req, res) {
  if (!req.file || !req.file.buffer) {
    return res.status(400).json({ error: "CSV file is required (multipart field 'file')." });
  }

  let records;
  try {
    records = parse(req.file.buffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_quotes: true,
      relax_column_count: true,
    });
  } catch (e) {
    return res.status(400).json({ error: "Could not parse CSV: " + e.message });
  }

  if (!records.length) {
    return res.status(400).json({ error: "CSV has no data rows." });
  }

  const firstKeys = Object.keys(normalizeKeys(records[0]));
  if (!firstKeys.includes("raw_text")) {
    return res.status(400).json({
      error: `CSV must have a 'raw_text' column. Found: ${Object.keys(records[0]).join(", ")}`,
    });
  }

  const rows = records.map((rec, i) => {
    const n = normalizeKeys(rec);
    return {
      index: i,
      source: n.source,
      raw_text: n.raw_text,
      external_id: n.external_id || null,
    };
  });

  const batch = createBatch(rows.length);
  // Respond immediately so a large file doesn't blow the request timeout.
  res.status(202).json({ batchId: batch.id, total: rows.length });

  // Fire-and-forget background processing.
  processBatch(batch.id, rows).catch((e) => console.error("[bulk] batch error", e));
}

async function processBatch(batchId, rows) {
  const seenInFile = new Set(); // in-file dedup, closes the concurrent-race gap

  await mapWithConcurrency(rows, CONCURRENCY, async (row) => {
    try {
      const text = typeof row.raw_text === "string" ? row.raw_text : "";
      if (!text.trim()) {
        updateRow(batchId, row.index, { status: "failed", error: "raw_text missing or empty" });
        return;
      }

      // Synchronous check+add (no await between) → safe against the pool race.
      const h = dedupHash(text);
      if (seenInFile.has(h)) {
        updateRow(batchId, row.index, { status: "duplicate", note: "duplicate within file" });
        return;
      }
      seenInFile.add(h);

      const source = VALID_SOURCES.includes(row.source) ? row.source : "form";
      const { lead, duplicate } = await runPipeline({
        source,
        raw_text: text,
        external_id: row.external_id,
      });

      updateRow(batchId, row.index, {
        status: duplicate ? "duplicate" : "processed",
        lead_id: lead.id,
        lead_status: lead.status,
      });
    } catch (e) {
      updateRow(batchId, row.index, { status: "failed", error: String(e.message || e) });
    }
  });

  finishBatch(batchId);
}

/** GET /api/batches/:id — current progress + per-row status. */
export function getBatch(req, res) {
  const b = getBatchById(req.params.id);
  if (!b) return res.status(404).json({ error: "Batch not found (it may have expired)." });
  res.json(b);
}
