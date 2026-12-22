import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import { Empty, Page, Spinner, Tilt, fmtDateTime, initials } from '../components/ui.jsx';

export default function Shortlist() {
  const { toast } = useApp();
  const nav = useNavigate();
  const [rows, setRows] = useState(null);
  const load = () => api('/shortlist').then(setRows).catch((e) => toast(e.message, 'err'));
  useEffect(() => { load(); }, []); // eslint-disable-line
  const remove = async (id) => { await api(`/shortlist/${id}`, { method: 'DELETE' }); load(); };
  if (!rows) return <Page><Spinner /></Page>;
  return (
    <Page>
      <span className="label">Recruiter</span><h1 style={{ marginTop: 18 }}>Your <span className="it">shortlist.</span></h1>
      <p className="muted">Only you can see this list. Every query is filtered by your own recruiter id, so no other recruiter can see it.</p>
      {!rows.length && <Empty>Nobody yet. Use Explore and tap “Shortlist” on a profile.</Empty>}
      <div className="grid gauto">
        <AnimatePresence>
          {rows.map((r) => (
            <motion.div key={r.student_id} layout exit={{ opacity: 0, scale: 0.8 }}>
              <Tilt className="card" onClick={() => nav(`/u/${r.username}`)} style={{ cursor: 'pointer' }}>
                <div className="row"><div className="avatar">{initials(r.full_name)}</div><div><b>{r.full_name}</b><br /><small className="muted">{r.university}</small></div></div>
                <p className="muted small" style={{ margin: '10px 0' }}>{r.headline}</p>
                <small className="muted">Added {fmtDateTime(r.created_at)}</small>
                <div style={{ marginTop: 10 }}><button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); remove(r.student_id); }}>Remove</button></div>
              </Tilt>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </Page>
  );
}
