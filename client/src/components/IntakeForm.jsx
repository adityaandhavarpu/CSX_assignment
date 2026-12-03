import { useState } from "react";
import { api } from "../api";

const PRESETS = [
  {
    label: "Legit lead",
    source: "email",
    raw_text:
      "fwd: hi!! got your contact from a friend. we run a 40-person logistics startup called FreightPulse (freightpulse.com) and our ops team is drowning in manual whatsapp orders. can we hop on a call this week? need to fix this before Q1. - Neha, neha@freightpulse.com",
  },
  {
    label: "Needs review",
    source: "dm",
    raw_text:
      "hey do u guys build custom ai agents? we might need one for our clinic soon, let me know pricing. reach me at doc.rahul99@gmail.com",
  },
  {
    label: "Spam",
    source: "form",
    raw_text: "BUY CHEAP FOLLOWERS NOW CLICK HERE!!!",
  },
];

const SOURCES = ["email", "form", "dm", "transcript"];

export default function IntakeForm({ onCreated }) {
  const [source, setSource] = useState("email");
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setResult(null);
    if (!rawText.trim()) {
      setError("Paste some lead text first.");
      return;
    }
    setBusy(true);
    try {
      const r = await api.ingest({ source, raw_text: rawText });
      setResult(r);
      onCreated && onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function applyPreset(p) {
    setSource(p.source);
    setRawText(p.raw_text);
    setResult(null);
    setError(null);
  }

  return (
    <div className="card">
      <h2>Single lead</h2>
      <div className="presets">
        {PRESETS.map((p) => (
          <button key={p.label} className="chip" type="button" onClick={() => applyPreset(p)}>
            {p.label}
          </button>
        ))}
      </div>
      <form onSubmit={submit}>
        <label>
          Source
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            {SOURCES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </label>
        <textarea
          rows={5}
          placeholder="Paste a messy email, form submission, DM, or transcript…"
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
        />
        <button className="btn primary" disabled={busy}>
          {busy ? "Processing…" : "Submit lead"}
        </button>
      </form>
      {error && <p className="error">{error}</p>}
      {result && (
        <div className="result">
          <span className={`badge ${result.status}`}>{result.status}</span>
          <span className="muted">{result.routing_reason}</span>
        </div>
      )}
    </div>
  );
}
