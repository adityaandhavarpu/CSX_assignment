import { useState } from "react";
import { api } from "../api";

const EDITABLE = [
  "contact_name", "email", "company_name", "company_domain",
  "intent", "urgency", "budget", "summary",
];

export default function LeadDetail({ lead, onClose, onChanged }) {
  const [draft, setDraft] = useState({ ...(lead.extracted || {}) });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function act(fn, label) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg(label + " ✓");
      onChanged && onChanged();
      if (r && r.lead) {
        // refresh local view from server if returned
      }
    } catch (err) {
      setMsg("Error: " + err.message);
    } finally {
      setBusy(false);
    }
  }

  const saveEdits = () =>
    act(() => api.updateLead(lead.lead_id, draft), "Saved");
  const approve = () => act(() => api.approve(lead.lead_id), "Approved");
  const reject = () => act(() => api.reject(lead.lead_id), "Rejected");
  const retry = () => act(() => api.retry(lead.lead_id), "Webhook retried");

  const e = lead.enrichment || {};

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(ev) => ev.stopPropagation()}>
        <div className="modal-head">
          <span className={`badge ${lead.status}`}>{lead.status}</span>
          <button className="btn ghost" onClick={onClose}>✕</button>
        </div>

        <h3>Raw input</h3>
        <pre className="raw">{lead.raw_text}</pre>

        <h3>Extracted fields {lead.status === "NEEDS_REVIEW" && "(editable)"}</h3>
        <div className="grid">
          {EDITABLE.map((f) => (
            <label key={f} className="field">
              {f}
              <input
                value={draft[f] ?? ""}
                onChange={(ev) => setDraft({ ...draft, [f]: ev.target.value })}
              />
            </label>
          ))}
        </div>
        <p className="muted small">
          confidence {lead.extracted?.confidence_score} · missing:{" "}
          {(lead.extracted?.missing_fields || []).join(", ") || "none"}
        </p>

        <h3>Enrichment</h3>
        <ul className="kv">
          <li>domain_valid: <b>{String(e.domain_valid)}</b></li>
          <li>is_free_email: <b>{String(e.is_free_email)}</b></li>
          <li>website_live: <b>{String(e.website_live)}</b> ({e.website_status_code ?? "—"})</li>
          <li>website_title: <b>{e.website_title || "—"}</b></li>
          {e.enrichment_errors?.length > 0 && (
            <li className="err">errors: {e.enrichment_errors.join("; ")}</li>
          )}
        </ul>

        <h3>Routing</h3>
        <p className="muted">{lead.routing_reason}</p>
        <p className="muted small">
          outbound: {lead.outbound_status || "—"} (attempts {lead.outbound_attempts || 0})
        </p>

        <h3>Audit trace</h3>
        <ol className="trace">
          {(lead.trace || []).map((t, i) => (
            <li key={i}>
              <b>{t.step}</b> <span className="muted small">{t.at}</span>
              <pre>{JSON.stringify(t.detail)}</pre>
            </li>
          ))}
        </ol>

        <div className="actions">
          <button className="btn" disabled={busy} onClick={saveEdits}>Save edits</button>
          <button className="btn primary" disabled={busy} onClick={approve}>Approve</button>
          <button className="btn danger" disabled={busy} onClick={reject}>Reject</button>
          <button className="btn" disabled={busy} onClick={retry}>Retry webhook</button>
        </div>
        {msg && <p className="muted">{msg}</p>}
      </div>
    </div>
  );
}
