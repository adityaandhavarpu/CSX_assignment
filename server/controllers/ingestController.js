import { runPipeline } from "../services/pipeline.js";
import { toIngestResponse } from "../utils/format.js";

const VALID_SOURCES = ["email", "form", "dm", "transcript"];

/**
 * POST /api/ingest — public webhook. Push one lead into the pipeline.
 * 400 if raw_text is missing, empty, or not a string.
 * 201 for a new lead, 200 if it was a duplicate (idempotent).
 */
export async function ingestLead(req, res) {
  const { raw_text, source, external_id } = req.body || {};

  if (typeof raw_text !== "string" || raw_text.trim().length === 0) {
    return res
      .status(400)
      .json({ error: "raw_text is required and must be a non-empty string." });
  }

  const normalizedSource = VALID_SOURCES.includes(source) ? source : "form";

  const { lead, duplicate } = await runPipeline({
    source: normalizedSource,
    raw_text,
    external_id: typeof external_id === "string" ? external_id : null,
  });

  return res
    .status(duplicate ? 200 : 201)
    .json({ ...toIngestResponse(lead), duplicate });
}
