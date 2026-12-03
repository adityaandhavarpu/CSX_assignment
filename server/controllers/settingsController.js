import { getWebhookUrl, setWebhookUrl } from "../services/outbound.js";

/** GET /api/settings — current outbound webhook URL. */
export async function getSettings(_req, res) {
  res.json({ outbound_webhook_url: await getWebhookUrl() });
}

/** PUT /api/settings — set the outbound webhook URL (empty string clears it). */
export async function updateSettings(req, res) {
  const url = req.body?.outbound_webhook_url;
  if (typeof url !== "string") {
    return res.status(400).json({ error: "outbound_webhook_url (string) is required." });
  }
  const trimmed = url.trim();
  if (trimmed && !/^https?:\/\//i.test(trimmed)) {
    return res.status(400).json({ error: "outbound_webhook_url must start with http:// or https://" });
  }
  const saved = await setWebhookUrl(trimmed);
  res.json({ outbound_webhook_url: saved });
}
