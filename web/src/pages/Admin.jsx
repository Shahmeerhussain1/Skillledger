import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import { Counter, Page, Reveal, Spinner, Tilt, fmtDateTime } from '../components/ui.jsx';

export default function Admin() {
  const { toast } = useApp();
  const [o, setO] = useState(null);
  const [audit, setAudit] = useState([]);
  const [stats, setStats] = useState(null);
  useEffect(() => {
    api('/admin/overview').then(setO).catch((e) => toast(e.message, 'err'));
    api('/admin/audit?limit=40').then(setAudit).catch(() => {});
    api('/stats').then(setStats).catch(() => {});
  }, [toast]);
  if (!o) return <Page><Spinner label="Crunching the numbers…" /></Page>;
  const maxB = Math.max(...o.trustHistogram.map((b) => b.n), 1);
  const maxS = Math.max(...o.topSkills.map((s) => s.claims), 1);
  return (
    <Page>
      <span className="label">Administration</span><h1 style={{ marginTop: 18 }}>Platform <span className="it">overview.</span></h1>
      <p className="muted">The admin role is the only one allowed to read the audit log and every private row.</p>
      <div className="grid g4">
        {o.roles.map((r) => <Tilt key={r.role} className="card stat"><b><Counter to={r.n} /></b><span>{r.role}s</span></Tilt>)}
      </div>
      <div className="grid g2" style={{ marginTop: 18 }}>
        <Reveal><div className="card"><h3>Trust score distribution</h3><p className="muted small">How many skill claims fall in each 10-point band.</p>
          <div className="bars" style={{ marginTop: 26 }}>{o.trustHistogram.map((b) => <div key={b.bucket} style={{ height: `${(b.n / maxB) * 100}%` }}><span>{b.n >= 1000 ? Math.round(b.n / 1000) + 'k' : b.n}</span></div>)}</div>
          <div className="row" style={{ justifyContent: 'space-between' }}><small className="muted">0</small><small className="muted">100</small></div></div></Reveal>
        <Reveal delay={0.1}><div className="card"><h3>Most claimed skills</h3>
          {o.topSkills.map((s) => <div key={s.name} style={{ margin: '8px 0' }}><div className="row" style={{ justifyContent: 'space-between' }}><span>{s.name}</span><small className="muted">{s.claims.toLocaleString()} · avg trust {s.avg_trust}</small></div>
            <div className="race-bar fast" style={{ height: 8 }}><div style={{ width: `${(s.claims / maxS) * 100}%`, minWidth: 4 }} /></div></div>)}</div></Reveal>
      </div>
      <div className="grid g2" style={{ marginTop: 18 }}>
        <div className="card"><h3>Top endorsers</h3>{o.topEndorsers.map((t) => <div key={t.full_name} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}><span>{t.full_name}</span><span className="chip">{t.endorsements.toLocaleString()}</span></div>)}</div>
        <div className="card"><h3>Universities</h3>{o.universities.map((u) => <div key={u.university} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}><span>{u.university}</span><span className="chip sec">{u.students.toLocaleString()}</span></div>)}</div>
      </div>
      <div className="card" style={{ marginTop: 18 }}>
        <h3>Audit log <span className="chip">written by a trigger</span></h3>
        <p className="muted small">Nobody calls this from the app. A MongoDB <b>change stream</b> listens to the database and writes every change into a capped (fixed-size, rolling) log.</p>
        <div style={{ overflow: 'auto' }}><table className="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead><tbody>
          {audit.map((a) => <tr key={a.audit_id}><td>{fmtDateTime(a.at)}</td><td>{a.actor || '—'}</td><td><span className="chip">{a.action}</span></td><td>{a.entity} #{a.entity_id}</td><td><code>{JSON.stringify(a.detail)}</code></td></tr>)}
        </tbody></table></div>
        {stats && <p className="muted small" style={{ marginTop: 12 }}>Database total: {stats.students.toLocaleString()} students · {stats.skills.toLocaleString()} skill claims.</p>}
      </div>
    </Page>
  );
}
