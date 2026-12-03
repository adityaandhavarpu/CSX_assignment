export const STATUS = {
  AUTO_QUALIFIED: "AUTO_QUALIFIED",
  NEEDS_REVIEW: "NEEDS_REVIEW",
  REJECTED: "REJECTED",
};

/**
 * Deterministic triage — pure function, no LLM and no I/O.
 * The LLM only *extracts*; the final status is decided here in code so it's
 * reproducible and auditable.
 *
 * Rules (from the spec):
 *  - REJECTED:       SPAM, or gibberish / no actionable business request.
 *  - AUTO_QUALIFIED: SALES|PARTNERSHIP, confidence >= 0.75, contact info present,
 *                    AND (verified non-free business email OR live company website).
 *  - NEEDS_REVIEW:   everything else (low confidence, missing contact, free email,
 *                    SUPPORT, failed enrichment, ...).
 *
 * @returns {{ status: string, routing_reason: string }}
 */
export function triage(extracted = {}, enrichment = {}) {
  const intent = extracted.intent || "UNKNOWN";
  const confidence = Number(extracted.confidence_score) || 0;
  const hasEmail = !!extracted.email;
  const hasContactInfo = hasEmail || !!extracted.contact_name;

  const isFreeEmail = enrichment.is_free_email === true;
  const domainValid = enrichment.domain_valid === true;
  const websiteLive = enrichment.website_live === true;
  const businessEmailVerified = hasEmail && !isFreeEmail && domainValid;

  // 1) REJECTED
  if (intent === "SPAM") {
    return { status: STATUS.REJECTED, routing_reason: "Rejected: classified as SPAM." };
  }
  if (
    intent === "UNKNOWN" &&
    confidence < 0.2 &&
    !hasEmail &&
    !extracted.company_name &&
    !extracted.company_domain
  ) {
    return {
      status: STATUS.REJECTED,
      routing_reason:
        "Rejected: no actionable business request detected (gibberish/irrelevant).",
    };
  }

  // 2) AUTO_QUALIFIED
  const salesOrPartner = intent === "SALES" || intent === "PARTNERSHIP";
  if (
    salesOrPartner &&
    confidence >= 0.75 &&
    hasContactInfo &&
    (businessEmailVerified || websiteLive)
  ) {
    const proof = businessEmailVerified
      ? "verified business email domain"
      : "live company website";
    return {
      status: STATUS.AUTO_QUALIFIED,
      routing_reason: `Auto-qualified: ${intent} intent, confidence ${confidence.toFixed(
        2
      )} >= 0.75, contact present, ${proof}.`,
    };
  }

  // 3) NEEDS_REVIEW (everything else) — explain what fell short
  const reasons = [];
  if (!salesOrPartner) reasons.push(`intent is ${intent}`);
  if (confidence < 0.75) reasons.push(`confidence ${confidence.toFixed(2)} < 0.75`);
  if (!hasContactInfo) reasons.push("missing contact info");
  if (isFreeEmail) reasons.push("free/personal email domain");
  if (salesOrPartner && !businessEmailVerified && !websiteLive) {
    reasons.push("no verified business email or live website");
  }
  if (Array.isArray(enrichment.enrichment_errors) && enrichment.enrichment_errors.length) {
    reasons.push("enrichment lookup issues");
  }
  return {
    status: STATUS.NEEDS_REVIEW,
    routing_reason: `Needs review: ${
      reasons.join("; ") || "does not meet auto-qualify criteria"
    }.`,
  };
}
