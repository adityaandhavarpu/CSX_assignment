import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

// Lazy client + model read, so env vars are resolved at first call (not import time).
let _ai;
function getAI() {
  if (!_ai) _ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return _ai;
}
const modelName = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export const INTENTS = ["SALES", "PARTNERSHIP", "SUPPORT", "SPAM", "UNKNOWN"];
export const URGENCIES = ["HIGH", "MEDIUM", "LOW"];

const nullableStr = z.string().trim().min(1).nullable().catch(null);

/**
 * The strict schema EVERY LLM response is validated against.
 * Field-level .catch() means one bad field degrades to a safe default
 * instead of discarding the whole extraction.
 */
export const ExtractedSchema = z.object({
  contact_name: nullableStr,
  email: nullableStr,
  company_name: nullableStr,
  company_domain: nullableStr,
  intent: z.enum(INTENTS).catch("UNKNOWN"),
  urgency: z.enum(URGENCIES).catch("LOW"),
  budget: nullableStr,
  summary: z.string().catch(""),
  confidence_score: z
    .preprocess((v) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
    }, z.number())
    .catch(0),
  missing_fields: z.array(z.string()).catch([]),
});

const CHECK_FIELDS = ["contact_name", "email", "company_name", "company_domain", "budget"];

function buildPrompt(rawText, source) {
  return `You extract structured B2B lead data from messy inbound text.

SOURCE CHANNEL: ${source}
RAW TEXT:
"""
${rawText}
"""

Return ONLY a JSON object with EXACTLY these keys:
- contact_name: string | null
- email: string | null
- company_name: string | null
- company_domain: string | null  (company web domain like "acme.com"; infer from the email or text only if clear, else null)
- intent: one of ${JSON.stringify(INTENTS)}
- urgency: one of ${JSON.stringify(URGENCIES)}
- budget: string | null  (keep the original wording, e.g. "$8k")
- summary: string  (one concise sentence describing what they want)
- confidence_score: number 0..1  (confidence this is a real, actionable business lead)
- missing_fields: array of the above field names that are not present

Rules:
- Never invent values. If something is not clearly present, use null.
- intent: SALES = wants to buy/use the product; PARTNERSHIP = proposes partnering/reselling; SUPPORT = existing customer needing help; SPAM = promotional/junk/irrelevant; UNKNOWN = unclear.
- Output valid JSON only. No markdown, no code fences, no commentary.`;
}

export function stripFences(text) {
  return String(text || "")
    .replace(/^\s*```(?:json)?/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

export function domainFromEmail(email) {
  if (!email) return null;
  const m = String(email).match(/@([^\s@>,;]+)/);
  return m ? m[1].toLowerCase().replace(/[.,;]+$/, "") : null;
}

function finalize(parsed, rawText) {
  const out = { ...parsed };
  // Infer company domain from the email if the model didn't give one.
  if (!out.company_domain && out.email) out.company_domain = domainFromEmail(out.email);
  // Recompute missing_fields deterministically — don't trust the model's own list.
  out.missing_fields = CHECK_FIELDS.filter((f) => !out[f]);
  if (!out.summary) out.summary = rawText.slice(0, 200);
  return out;
}

function safeFallback(rawText) {
  return {
    contact_name: null,
    email: null,
    company_name: null,
    company_domain: null,
    intent: "UNKNOWN",
    urgency: "LOW",
    budget: null,
    summary: rawText.slice(0, 200),
    confidence_score: 0,
    missing_fields: [...CHECK_FIELDS],
  };
}

async function callGemini(prompt) {
  const res = await getAI().models.generateContent({
    model: modelName(),
    contents: prompt,
    config: { responseMimeType: "application/json", temperature: 0 },
  });
  return res.text;
}

/**
 * Extract structured fields from raw lead text.
 * Never throws and never drops the lead: on repeated failure it returns a safe
 * fallback (confidence 0, intent UNKNOWN) so triage routes it to NEEDS_REVIEW.
 * @returns {Promise<{ extracted: object, fallback: boolean, error: string|null }>}
 */
export async function extractLead(rawText, source = "form") {
  const prompt = buildPrompt(rawText, source);
  let lastErr = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const text = await callGemini(prompt);
      const json = JSON.parse(stripFences(text));
      const parsed = ExtractedSchema.parse(json);
      return { extracted: finalize(parsed, rawText), fallback: false, error: null };
    } catch (e) {
      lastErr = e;
    }
  }

  return {
    extracted: safeFallback(rawText),
    fallback: true,
    error: lastErr ? String(lastErr.message || lastErr) : "extraction failed",
  };
}
