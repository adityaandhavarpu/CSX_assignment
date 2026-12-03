import prisma from "../config/prisma.js";
import { toIngestResponse } from "../utils/format.js";

const SETTING_KEY = "outbound_webhook_url";
const WEBHOOK_TIMEOUT_MS = 8000;

export async function getWebhookUrl() {
  const row = await prisma.appSetting.findUnique({ where: { key: SETTING_KEY } });
  return (row?.value || process.env.OUTBOUND_WEBHOOK_URL || "").trim();
}

export async function setWebhookUrl(url) {
  const value = String(url || "").trim();
  await prisma.appSetting.upsert({
    where: { key: SETTING_KEY },
    update: { value },
    create: { key: SETTING_KEY, value },
  });
  return value;
}

async function recordDelivery(leadId, status, attempts, detail) {
  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  const trace = Array.isArray(lead?.trace) ? lead.trace : [];
  trace.push({ step: "webhook", at: new Date().toISOString(), detail: { status, attempt: attempts, ...detail } });
  return prisma.lead.update({
    where: { id: leadId },
    data: { outboundStatus: status, outboundAttempts: attempts, trace },
  });
}

/**
 * POST the lead JSON to the configured outbound webhook.
 * Records delivery status + a trace entry on the lead. Never throws.
 * @returns {Promise<{ ok: boolean, status: string, lead: object }>}
 */
export async function dispatchWebhook(lead) {
  const url = await getWebhookUrl();
  const attempts = (lead.outboundAttempts || 0) + 1;

  if (!url) {
    const updated = await recordDelivery(lead.id, "no_webhook_configured", attempts, {
      ok: false,
      reason: "no outbound webhook URL configured",
    });
    return { ok: false, status: "no_webhook_configured", lead: updated };
  }

  const payload = toIngestResponse(lead);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEBHOOK_TIMEOUT_MS);
  let status, detail;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    status = res.ok ? `delivered_${res.status}` : `failed_${res.status}`;
    detail = { ok: res.ok, http_status: res.status };
  } catch (e) {
    status = "failed_error";
    detail = { ok: false, error: controller.signal.aborted ? "timeout" : String(e.message || e) };
  } finally {
    clearTimeout(timer);
  }

  const updated = await recordDelivery(lead.id, status, attempts, detail);
  return { ok: detail.ok === true, status, lead: updated };
}
