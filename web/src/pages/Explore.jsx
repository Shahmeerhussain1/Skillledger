import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import { Empty, Icon, Page, Tilt, TrustBar, initials } from '../components/ui.jsx';

const MODES = [
  ['ai', 'AI search', 'Describe who you need in plain words'],
  ['skill', 'By skill', 'Exact skill + minimum trust'],
  ['name', 'By name', 'Name prefixes (word index)'],
];
const IDEAS = ['someone who can build a mobile app', 'data person who loves machine learning', 'designer with strong UX skills', 'backend engineer, cloud and databases', 'cybersecurity enthusiast'];

export default function Explore() {
  const { user, toast } = useApp();
  const nav = useNavigate();
  const [mode, setMode] = useState('ai');
  const [q, setQ] = useState('');
  const [minTrust, setMinTrust] = useState(40);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const t = useRef();

  const run = async (text = q, m = mode) => {
    if (!text.trim()) { setRes(null); return; }
    setBusy(true);
    try { setRes(await api(`/search?mode=${m}&q=${encodeURIComponent(text)}&min_trust=${minTrust}&limit=24`)); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  useEffect(() => { clearTimeout(t.current); t.current = setTimeout(() => run(), 380); return () => clearTimeout(t.current); }, [q, mode, minTrust]); // eslint-disable-line

  const shortlist = async (e, r) => {
    e.stopPropagation();
    try { await api('/shortlist', { method: 'POST', body: { student_id: r.user_id } }); toast(`${r.full_name} shortlisted`); } catch (er) { toast(er.message, 'err'); }
  };

  return (
    <Page>
      <span className="label">Explore</span><h1 style={{ marginTop: 18 }}>Find <span className="it">real talent.</span></h1>
      <p className="muted">Search every public student profile. Skills shown here are backed by evidence and endorsements.</p>
      <div className="card search-bar">
        <input className="big" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === 'ai' ? 'e.g. someone who can build a mobile app…' : mode === 'skill' ? 'e.g. React' : 'e.g. hassan kh'} />
        <div className="seg">{MODES.map(([id, label]) => <button key={id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)} title={MODES.find((m) => m[0] === id)[2]}>{label}</button>)}</div>
        {mode === 'skill' && <label className="row small muted">min trust {minTrust}<input type="range" min={0} max={100} value={minTrust} onChange={(e) => setMinTrust(+e.target.value)} style={{ width: 130 }} /></label>}
      </div>

      {!q && mode === 'ai' && <div className="chips" style={{ marginTop: 14 }}>{IDEAS.map((i) => <button key={i} className="pill" style={{ cursor: 'pointer' }} onClick={() => setQ(i)}>{i}</button>)}</div>}

      {res && (
        <div className="row" style={{ margin: '18px 0 8px' }}>
          <span className="ms-badge">{res.ms.toFixed(1)} ms</span><span className="muted small">{res.results.length} result(s)</span>
          {!!res.interpreted?.length && <><span className="muted small">Understood as:</span>{res.interpreted.map((c) => <span key={c} className="chip sec">{c}</span>)}</>}
        </div>
      )}
      {busy && !res && <p className="muted">Searching…</p>}
      {res && !res.results.length && <Empty>Nobody found. Try different words.</Empty>}

      <div className="grid gauto" style={{ marginTop: 10 }}>
        {res?.results.map((r, i) => (
          <motion.div key={r.user_id} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.035 }}>
            <Tilt className="card result-card" onClick={() => nav(`/u/${r.username}`)}>
              <div className="top"><div className="avatar">{initials(r.full_name)}</div><div style={{ minWidth: 0 }}><b>{r.full_name}</b><br /><small className="muted">{r.university || '—'}</small></div>
                {r.score != null && <span className="score">{Math.round(r.score * 100)}%</span>}</div>
              <div className="muted small">{r.headline || 'No headline'}</div>
              {r.top_skills && <div className="chips">{r.top_skills.map((s) => <span key={s} className="chip">{s}</span>)}</div>}
              {r.trust_score != null && <><div className="chips"><span className="chip">Level {r.level}/5</span></div><TrustBar value={r.trust_score} /></>}
              {user?.role === 'recruiter' && <button className="btn ghost sm" style={{ marginTop: 'auto' }} onClick={(e) => shortlist(e, r)}><Icon name="star" size={14} /> Shortlist</button>}
            </Tilt>
          </motion.div>
        ))}
      </div>
    </Page>
  );
}
