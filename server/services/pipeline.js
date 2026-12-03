import crypto from "crypto";
import prisma from "../config/prisma.js";
import { extractLead } from "./extraction.js";
import { enrichLead } from "./enrichment.js";
import { triage } from "./triage.js";
import { dispatchWebhook } from "./outbound.js";

/** Normalize so trivial formatting differences collapse to the same lead. */
export function normalizeText(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/** Dedup key = SHA-256 of the normalized raw text only (channel-agnostic). */
export function dedupHash(raw) {
  return crypto.createHash("sha256").update(normalizeText(raw)).digest("hex");
}

function step(name, detail) {
  return { step: name, at: new Date().toISOString(), detail };
}

/**
 * Run one lead through the full pipeline and persist it.
 * Idempotent: the same normalized text returns the existing lead instead of
 * creating a duplicate or re-paying for LLM + enrichment calls.
 *
 * @param {{ source?: string, raw_text: string, external_id?: string|null }} input
 * @returns {Promise<{ lead: object, duplicate: boolean }>}
 */
export async function runPipeline(input) {
  const source = input.source || "form";
  const rawText = input.raw_text;
  const externalId = input.external_id ?? null;
  const hash = dedupHash(rawText);

  // 1) Dedup — same normalized text already seen → return it (idempotent).
  const existing = await prisma.lead.findFirst({
    where: { dedupHash: hash },
    orderBy: { createdAt: "asc" },
  });
  if (existing) return { lead: existing, duplicate: true };

  const trace = [step("received", { source, chars: rawText.length })];

  // 2) Extract (LLM) — never throws; falls back to NEEDS_REVIEW-safe output.
  const ex = await extractLead(rawText, source);
  trace.push(
    step("extracted", {
      fallback: ex.fallback,
      error: ex.error,
      intent: ex.extracted.intent,
      confidence_score: ex.extracted.confidence_score,
    })
  );

  // 3) Enrich (live DNS + website) — never throws; logs enrichment_errors.
  const enrichment = await enrichLead(ex.extracted);
  trace.push(
    step("enriched", {
      domain_valid: enrichment.domain_valid,
      is_free_email: enrichment.is_free_email,
      website_live: enrichment.website_live,
      website_status_code: enrichment.website_status_code,
      errors: enrichment.enrichment_errors,
    })
  );

  // 4) Triage (deterministic, in code).
  const routed = triage(ex.extracted, enrichment);
  trace.push(step("routed", { status: routed.status, reason: routed.routing_reason }));

  // 5) Persist.
  const lead = await prisma.lead.create({
    data: {
      externalId,
      source,
      rawText,
      status: routed.status,
      extracted: ex.extracted,
      enrichment,
      routingReason: routed.routing_reason,
      dedupHash: hash,
      trace,
    },
  });

  // 6) Auto-dispatch outbound webhook for auto-qualified leads.
  let finalLead = lead;
  if (lead.status === "AUTO_QUALIFIED") {
    try {
      const d = await dispatchWebhook(lead);
      finalLead = d.lead || lead;
    } catch (e) {
      console.error("[pipeline] webhook dispatch error", e);
    }
  }

  return { lead: finalLead, duplicate: false };
}
