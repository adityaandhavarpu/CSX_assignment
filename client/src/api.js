const BASE = import.meta.env.VITE_API_URL || "http://localhost:4000";

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) throw new Error((data && data.error) || res.statusText);
  return data;
}

export const api = {
  base: BASE,
  listLeads: (status) =>
    req(`/api/leads${status && status !== "ALL" ? `?status=${status}` : ""}`),
  getLead: (id) => req(`/api/leads/${id}`),
  ingest: (body) => req(`/api/ingest`, { method: "POST", body: JSON.stringify(body) }),
  approve: (id) => req(`/api/leads/${id}/approve`, { method: "POST" }),
  reject: (id) => req(`/api/leads/${id}/reject`, { method: "POST" }),
  retry: (id) => req(`/api/leads/${id}/retry-webhook`, { method: "POST" }),
  updateLead: (id, extracted) =>
    req(`/api/leads/${id}`, { method: "PATCH", body: JSON.stringify({ extracted }) }),
  getSettings: () => req(`/api/settings`),
  putSettings: (url) =>
    req(`/api/settings`, { method: "PUT", body: JSON.stringify({ outbound_webhook_url: url }) }),
  getBatch: (id) => req(`/api/batches/${id}`),
  async bulkUpload(file) {
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch(BASE + "/api/leads/bulk", { method: "POST", body: fd });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error || "upload failed");
    return d;
  },
  exportUrl: (status) =>
    `${BASE}/api/leads/export${status && status !== "ALL" ? `?status=${status}` : ""}`,
};
