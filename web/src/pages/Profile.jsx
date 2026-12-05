import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import Portfolio from '../components/Portfolio.jsx';
import { CVS, CVSheet, useCVPrint } from '../components/CV.jsx';
import { Empty, Icon, Modal, Page, Spinner, TrustBar, celebrate } from '../components/ui.jsx';
import { TimeTravel } from './Dashboard.jsx';

export default function Profile() {
  const { username } = useParams();
  const { user, toast } = useApp();
  const [p, setP] = useState(null);
  const [err, setErr] = useState('');
  const [cvOpen, setCvOpen] = useState(false);
  const [ttOpen, setTtOpen] = useState(false);
  const [tpl, setTpl] = useState('modern');
  const [panel, setPanel] = useState(false);
  const load = useCallback(() => api(`/profiles/${username}`).then((d) => { setP(d); setErr(''); setTpl(d.settings?.cv || 'modern'); }).catch((e) => setErr(e.message)), [username]);
  useEffect(() => { setP(null); load(); }, [load]);
  const { print, portal } = useCVPrint(p, tpl);

  if (err) return <Page><Empty>{err} It may be private.</Empty></Page>;
  if (!p) return <Page><Spinner label="Loading profile…" /></Page>;
  const own = user?.id === p.user_id;
  const canEndorse = user && ['student', 'endorser'].includes(user.role) && !own;
  const canHistory = user && (own || ['recruiter', 'admin'].includes(user.role));

  const endorse = async (c) => {
    const comment = prompt(`Add a short comment for ${p.full_name}'s ${c.skill} (optional):`);
    if (comment === null) return;
    try { const r = await api(`/claims/${c.claim_id}/endorse`, { method: 'POST', body: { comment } }); toast(`Endorsed! ${c.skill} trust is now ${Math.round(r.trust)}`); celebrate(); load(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const unendorse = async (n) => { try { await api(`/endorsements/${n.endorsement_id}`, { method: 'DELETE' }); load(); } catch (e) { toast(e.message, 'err'); } };
  const shortlist = async () => { try { await api('/shortlist', { method: 'POST', body: { student_id: p.user_id } }); toast('Added to your shortlist'); } catch (e) { toast(e.message, 'err'); } };

  return (
    <Page>
      <div className="row" style={{ marginBottom: 16 }}>
        <button className="btn" onClick={() => setCvOpen(true)}><Icon name="doc" size={15} /> CV</button>
        {canHistory && <button className="btn ghost" onClick={() => setTtOpen(true)}><Icon name="clock" size={15} /> Time travel</button>}
        {canEndorse && <button className="btn ghost" onClick={() => setPanel(!panel)}><Icon name="check" size={15} /> Endorse skills</button>}
        {user?.role === 'recruiter' && <button className="btn ghost" onClick={shortlist}><Icon name="star" size={15} /> Shortlist</button>}
        {own && <Link className="btn ghost" to="/dashboard"><Icon name="edit" size={15} /> Edit</Link>}
      </div>

      {panel && canEndorse && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3>Endorse {p.full_name}'s skills</h3><p className="muted small">Each endorsement adds trust. The database allows one per person per skill, and you can never endorse yourself.</p>
          {p.skills.map((c) => {
            const mine = c.endorsements.find((n) => n.by_id === user.id);
            return (
              <div key={c.claim_id} className="skill-row" style={{ gridTemplateColumns: '1.2fr 1.4fr auto' }}>
                <b>{c.skill}</b><TrustBar value={c.trust} small />
                {mine ? <button className="btn ghost sm" onClick={() => unendorse(mine)}>Remove my endorsement</button> : <button className="btn sm" onClick={() => endorse(c)}>Endorse</button>}
              </div>
            );
          })}
        </div>
      )}

      <Portfolio profile={p} variant={p.settings?.portfolio || 'editorial'} />

      <Modal open={cvOpen} onClose={() => setCvOpen(false)} title={`${p.full_name} · CV`} wide>
        <div className="row" style={{ marginBottom: 12 }}>
          <select style={{ width: 'auto' }} value={tpl} onChange={(e) => setTpl(e.target.value)}>{CVS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <button className="btn sm" onClick={print}><Icon name="download" size={14} /> Download PDF</button>
        </div>
        <div className="cv-wrap"><div style={{ width: 794, zoom: 0.8 }}><CVSheet profile={p} template={tpl} /></div></div>
      </Modal>
      <Modal open={ttOpen} onClose={() => setTtOpen(false)} title={`${p.full_name} · profile history`} wide>{ttOpen && <TimeTravel username={username} own={own} onRestored={load} />}</Modal>
      {portal}
    </Page>
  );
}
