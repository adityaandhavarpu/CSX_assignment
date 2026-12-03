import { useRef, useState } from "react";
import { api } from "../api";

export default function BulkUpload({ onDone }) {
  const fileRef = useRef(null);
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function upload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBatch(null);
    setBusy(true);
    try {
      const { batchId, total } = await api.bulkUpload(file);
      setBatch({ total, processed: 0, status: "processing", rows: [] });
      poll(batchId);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function poll(batchId) {
    const iv = setInterval(async () => {
      try {
        const b = await api.getBatch(batchId);
        setBatch(b);
        if (b.status === "done") {
          clearInterval(iv);
          setBusy(false);
          onDone && onDone();
        }
      } catch (err) {
        clearInterval(iv);
        setError(err.message);
        setBusy(false);
      }
    }, 1000);
  }

  const pct = batch && batch.total ? Math.round((batch.processed / batch.total) * 100) : 0;

  return (
    <div className="card">
      <h2>Bulk CSV upload</h2>
      <p className="muted small">
        Columns: <code>source</code>, <code>raw_text</code>, optional <code>external_id</code>
      </p>
      <input ref={fileRef} type="file" accept=".csv,text/csv" onChange={upload} disabled={busy} />
      {error && <p className="error">{error}</p>}
      {batch && (
        <div className="batch">
          <div className="progress">
            <div className="bar" style={{ width: `${pct}%` }} />
          </div>
          <div className="batch-stats">
            <span>{batch.processed}/{batch.total}</span>
            <span className="muted">
              {batch.status === "done" ? "done" : "processing…"} · ok {batch.succeeded || 0} · dup{" "}
              {batch.duplicates || 0} · fail {batch.failed || 0}
            </span>
          </div>
          {batch.rows?.length > 0 && (
            <div className="rows">
              {batch.rows.map((r) => (
                <div key={r.index} className={`rowstat ${r.status}`}>
                  #{r.index + 1} {r.status}
                  {r.lead_status ? ` → ${r.lead_status}` : ""}
                  {r.error ? ` (${r.error})` : ""}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
