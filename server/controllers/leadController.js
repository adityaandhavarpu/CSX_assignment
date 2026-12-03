import prisma from "../config/prisma.js";
import { toLeadDetail } from "../utils/format.js";
import { ExtractedSchema } from "../services/extraction.js";
import { dispatchWebhook } from "../services/outbound.js";

const STATUSES = ["AUTO_QUALIFIED", "NEEDS_REVIEW", "REJECTED", "APPROVED"];

function statusFilter(query) {
  const s = query.status;
  if (s && s !== "ALL" && STATUSES.includes(s)) return { status: s };
  return {};
}

/** GET /api/leads?status=... — list leads, optionally filtered by status. */
export async function listLeads(req, res) {
  const leads = await prisma.lead.findMany({
    where: statusFilter(req.query),
    orderBy: { createdAt: "desc" },
  });
  res.json({ count: leads.length, leads: leads.map(toLeadDetail) });
}

/** GET /api/leads/:id — full detail incl. audit trace. */
export async function getLead(req, res) {
  const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
  if (!lead) return res.status(404).json({ error: "Lead not found" });
  res.json(toLeadDetail(lead));
}

/** PATCH /api/leads/:id — edit extracted fields (reviewer correction). */
export async function updateLead(req, res) {
  const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
  if (!lead) return res.status(404).json({ error: "Lead not found" });

  const incoming = req.body?.extracted;
  if (!incoming || typeof incoming !== "object") {
    return res.status(400).json({ error: "Body must include an 'extracted' object." });
  }

  const merged = ExtractedSchema.parse({ ...(lead.extracted || {}), ...incoming });
  const trace = [
    ...(lead.trace || []),
    { step: "edited", at: new Date().toISOString(), detail: { fields: Object.keys(incoming) } },
  ];
  const updated = await prisma.lead.update({
    where: { id: lead.id },
    data: { extracted: merged, trace },
  });
  res.json(toLeadDetail(updated));
}

/** POST /api/leads/:id/approve — mark APPROVED and fire the outbound webhook. */
export async function approveLead(req, res) {
  const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
  if (!lead) return res.status(404).json({ error: "Lead not found" });

  const trace = [...(lead.trace || []), { step: "approved", at: new Date().toISOString(), detail: {} }];
  const updated = await prisma.lead.update({
    where: { id: lead.id },
    data: { status: "APPROVED", routingReason: `${lead.routingReason} | Manually approved.`, trace },
  });
  const d = await dispatchWebhook(updated);
  res.json({ lead: toLeadDetail(d.lead || updated), webhook: { status: d.status, ok: d.ok } });
}

/** POST /api/leads/:id/reject — mark REJECTED. */
export async function rejectLead(req, res) {
  const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
  if (!lead) return res.status(404).json({ error: "Lead not found" });

  const trace = [...(lead.trace || []), { step: "rejected", at: new Date().toISOString(), detail: {} }];
  const updated = await prisma.lead.update({
    where: { id: lead.id },
    data: { status: "REJECTED", routingReason: `${lead.routingReason} | Manually rejected.`, trace },
  });
  res.json(toLeadDetail(updated));
}

/** POST /api/leads/:id/retry-webhook — re-attempt outbound delivery. */
export async function retryWebhook(req, res) {
  const lead = await prisma.lead.findUnique({ where: { id: req.params.id } });
  if (!lead) return res.status(404).json({ error: "Lead not found" });
  const d = await dispatchWebhook(lead);
  res.json({ lead: toLeadDetail(d.lead || lead), webhook: { status: d.status, ok: d.ok } });
}

function csvCell(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** GET /api/leads/export?status=... — CSV of the (filtered) view. */
export async function exportLeads(req, res) {
  const leads = await prisma.lead.findMany({
    where: statusFilter(req.query),
    orderBy: { createdAt: "desc" },
  });

  const headers = [
    "id", "created_at", "status", "source", "contact_name", "email", "company_name",
    "company_domain", "intent", "urgency", "budget", "confidence_score", "domain_valid",
    "is_free_email", "website_live", "website_status_code", "routing_reason", "outbound_status",
  ];
  const lines = [headers.join(",")];
  for (const l of leads) {
    const e = l.extracted || {};
    const n = l.enrichment || {};
    const createdAt = l.createdAt instanceof Date ? l.createdAt.toISOString() : l.createdAt;
    lines.push([
      l.id, createdAt, l.status, l.source, e.contact_name, e.email, e.company_name,
      e.company_domain, e.intent, e.urgency, e.budget, e.confidence_score, n.domain_valid,
      n.is_free_email, n.website_live, n.website_status_code, l.routingReason, l.outboundStatus,
    ].map(csvCell).join(","));
  }

  const suffix = req.query.status && req.query.status !== "ALL" ? `_${req.query.status}` : "";
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="leads${suffix}.csv"`);
  res.send(lines.join("\n"));
}
