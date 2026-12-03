import { triage } from "../services/triage.js";

const cases = [
  {
    label: "FreightPulse — SALES, high conf, live site",
    extracted: { intent: "SALES", confidence_score: 0.95, email: "neha@freightpulse.com", contact_name: "Neha", company_domain: "freightpulse.com" },
    enrichment: { is_free_email: false, domain_valid: true, website_live: true, enrichment_errors: [] },
    expect: "AUTO_QUALIFIED",
  },
  {
    label: "Spam",
    extracted: { intent: "SPAM", confidence_score: 0, email: null },
    enrichment: { is_free_email: false, domain_valid: false, website_live: false, enrichment_errors: [] },
    expect: "REJECTED",
  },
  {
    label: "Gibberish — UNKNOWN, no fields",
    extracted: { intent: "UNKNOWN", confidence_score: 0, email: null, company_name: null, company_domain: null },
    enrichment: { is_free_email: false, domain_valid: false, website_live: false, enrichment_errors: [] },
    expect: "REJECTED",
  },
  {
    label: "Clinic — SALES but gmail, no website",
    extracted: { intent: "SALES", confidence_score: 0.8, email: "doc.rahul99@gmail.com", contact_name: "Rahul", company_domain: null },
    enrichment: { is_free_email: true, domain_valid: true, website_live: false, enrichment_errors: ["website: no company domain to check"] },
    expect: "NEEDS_REVIEW",
  },
  {
    label: "Support request, no email",
    extracted: { intent: "SUPPORT", confidence_score: 0.3, email: null },
    enrichment: { is_free_email: false, domain_valid: false, website_live: false, enrichment_errors: [] },
    expect: "NEEDS_REVIEW",
  },
  {
    label: "SALES high conf but dead domain",
    extracted: { intent: "SALES", confidence_score: 0.9, email: "a@deadco.io", contact_name: "Sam", company_domain: "deadco.io" },
    enrichment: { is_free_email: false, domain_valid: false, website_live: false, enrichment_errors: ["website_check_failed: ENOTFOUND"] },
    expect: "NEEDS_REVIEW",
  },
];

let pass = 0;
for (const c of cases) {
  const r = triage(c.extracted, c.enrichment);
  const ok = r.status === c.expect;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${c.label}`);
  console.log(`      -> ${r.status}  (expected ${c.expect})`);
  console.log(`      reason: ${r.routing_reason}`);
}
console.log(`\n${pass}/${cases.length} passed`);
process.exit(pass === cases.length ? 0 : 1);
