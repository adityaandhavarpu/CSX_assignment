import { useEffect, useState, useCallback } from "react";
import { api } from "./api";
import IntakeForm from "./components/IntakeForm";
import BulkUpload from "./components/BulkUpload";
import LeadDetail from "./components/LeadDetail";
import "./App.css";

const FILTERS = [
  { key: "ALL", label: "All" },
  { key: "AUTO_QUALIFIED", label: "Auto-Qualified" },
  { key: "NEEDS_REVIEW", label: "Needs Review" },
  { key: "APPROVED", label: "Approved" },
  { key: "REJECTED", label: "Rejected" },
];

export default function App() {
  const [filter, setFilter] = useState("ALL");
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [webhook, setWebhook] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { leads } = await api.listLeads(filter);
      setLeads(leads);
    } catch {
      setLeads([]);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.getSettings().then((s) => setWebhook(s.outbound_webhook_url || "")).catch(() => {});
  }, []);

  async function saveWebhook() {
    try {
      await api.putSettings(webhook);
      setSavedMsg("Saved ✓");
      setTimeout(() => setSavedMsg(""), 1500);
    } catch (e) {
      setSavedMsg("Error: " + e.message);
    }
  }

  async function openLead(id) {
    const full = await api.getLead(id);
    setSelected(full);
  }

  return (
    <div className="app">
      <header>
        <h1>Lead Intake & Triage</h1>
        <div className="settings">
          <input
            placeholder="Outbound webhook URL (webhook.site, Slack, Discord…)"
            value={webhook}
            onChange={(e) => setWebhook(e.target.value)}
          />
          <button className="btn" onClick={saveWebhook}>Save webhook</button>
          <span className="muted small">{savedMsg}</span>
        </div>
      </header>

      <div className="intake">
        <IntakeForm onCreated={load} />
        <BulkUpload onDone={load} />
      </div>

      <div className="toolbar">
        <div className="filters">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              className={`tab ${filter === f.key ? "active" : ""}`}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <button className="btn" onClick={load}>Refresh</button>
          <a className="btn" href={api.exportUrl(filter)}>Export CSV</a>
        </div>
      </div>

      <div className="card">
        {loading ? (
          <p className="muted">Loading…</p>
        ) : leads.length === 0 ? (
          <p className="muted">No leads yet. Submit one above or upload a CSV.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Status</th><th>Company</th><th>Contact</th><th>Email</th>
                <th>Intent</th><th>Conf.</th><th>Source</th><th>Webhook</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => {
                const e = l.extracted || {};
                return (
                  <tr key={l.lead_id} onClick={() => openLead(l.lead_id)}>
                    <td><span className={`badge ${l.status}`}>{l.status}</span></td>
                    <td>{e.company_name || "—"}</td>
                    <td>{e.contact_name || "—"}</td>
                    <td>{e.email || "—"}</td>
                    <td>{e.intent}</td>
                    <td>{e.confidence_score}</td>
                    <td>{l.source}</td>
                    <td className="muted small">{l.outbound_status || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <LeadDetail
          lead={selected}
          onClose={() => setSelected(null)}
          onChanged={() => { load(); api.getLead(selected.lead_id).then(setSelected).catch(() => {}); }}
        />
      )}
    </div>
  );
}
