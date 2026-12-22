import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import SkillGalaxy from '../components/SkillGalaxy.jsx';
import Portfolio, { PORTFOLIOS } from '../components/Portfolio.jsx';
import { CVS, CVSheet, useCVPrint } from '../components/CV.jsx';
import { ThemeGrid } from '../components/ThemePicker.jsx';
import { Empty, Icon, Level, Modal, Page, Ring, Spinner, Tilt, TrustBar, celebrate, fmtDateTime } from '../components/ui.jsx';
import { catColor } from '../themes.js';

const TABS = [['overview', '01', 'Overview'], ['skills', '02', 'Skills'], ['projects', '03', 'Projects and journey'], ['history', '04', 'Time travel'],
  ['cv', '05', 'CV studio'], ['portfolio', '06', 'Portfolio studio'], ['match', '07', 'Job match'], ['settings', '08', 'Settings']];

export default function Dashboard() {
  const { toast } = useApp();
  const [tab, setTab] = useState('overview');
  const [p, setP] = useState(null);
  const reload = useCallback(() => api('/me/profile').then(setP).catch((e) => toast(e.message, 'err')), [toast]);
  useEffect(() => { reload(); }, [reload]);
  if (!p) return <Page><Spinner label="Opening your ledger…" /></Page>;
  const ctx = { p, setP, reload, toast };
  return (
    <Page>
      <div className="dash">
        <aside className="side card">{TABS.map(([id, ico, label]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><span>{ico}</span>{label}</button>)}</aside>
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.25 }} style={{ minWidth: 0 }}>
            {tab === 'overview' && <Overview {...ctx} go={setTab} />}
            {tab === 'skills' && <Skills {...ctx} />}
            {tab === 'projects' && <ProjectsTab {...ctx} />}
            {tab === 'history' && <History {...ctx} />}
            {tab === 'cv' && <CVStudio {...ctx} />}
            {tab === 'portfolio' && <PortfolioStudio {...ctx} />}
            {tab === 'match' && <Match {...ctx} />}
            {tab === 'settings' && <Settings {...ctx} />}
          </motion.div>
        </AnimatePresence>
      </div>
    </Page>
  );
}

/* ---------------- overview ---------------- */
function Overview({ p, go }) {
  const verified = p.skills.filter((s) => s.trust >= 60).length;
  const tips = [];
  if (!p.headline) tips.push('Add a headline in Settings');
  if (!p.bio) tips.push('Write a short bio');
  if (p.skills.length < 5) tips.push('Claim at least 5 skills');
  if (p.skills.some((s) => !s.evidence.length)) tips.push('Attach evidence to every skill (links, certificates, repos)');
  if (!p.projects.length) tips.push('Add a project');
  return (
    <div className="grid" style={{ gap: 18 }}>
      <div className="card profile-hero">
        <div className="big-avatar">{p.full_name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</div>
        <div><h2 style={{ marginBottom: 4 }}>{p.full_name}</h2><div className="muted">{p.headline || 'No headline yet'}</div>
          <div className="chips" style={{ marginTop: 10 }}><span className="chip">@{p.username}</span>{p.university && <span className="chip">{p.university}</span>}<span className="chip sec">{p.is_public ? 'Public' : 'Private'}</span></div></div>
        <Ring value={p.completeness} label={`${p.completeness}%`} sub="complete" />
      </div>
      <div className="grid g3">
        <Tilt className="card stat"><b>{p.skills.length}</b><span>Skills</span></Tilt>
        <Tilt className="card stat"><b>{verified}</b><span>Verified (trust ≥ 60)</span></Tilt>
        <Tilt className="card stat"><b>{p.skills.reduce((a, s) => a + s.endorsements.length, 0)}</b><span>Endorsements</span></Tilt>
      </div>
      <div className="card"><h3>Skill constellation</h3><p className="muted small">Each point is a skill: larger means a higher level, brighter means more trust. Drag to rotate.</p><SkillGalaxy skills={p.skills} /></div>
      {!!tips.length && <div className="card"><h3>Next steps</h3><ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9 }}>{tips.map((t) => <li key={t}>{t}</li>)}</ul></div>}
      <div className="row"><Link className="btn" to={`/u/${p.username}`}>View public page</Link><button className="btn ghost" onClick={() => go('skills')}>Add skills</button></div>
    </div>
  );
}

/* ---------------- skills ---------------- */
function Skills({ p, reload, toast }) {
  const [catalog, setCatalog] = useState([]);
  const [add, setAdd] = useState({ q: '', level: 3 });
  const [ev, setEv] = useState(null);       // claim being given evidence
  const [evf, setEvf] = useState({ type: 'github', title: '', url: '' });
  useEffect(() => { api('/skills').then(setCatalog).catch(() => {}); }, []);
  const owned = new Set(p.skills.map((s) => s.skill.toLowerCase()));
  const matches = useMemo(() => (add.q.length < 1 ? [] : catalog.filter((s) => s.name.toLowerCase().includes(add.q.toLowerCase()) && !owned.has(s.name.toLowerCase())).slice(0, 8)), [add.q, catalog, p]);
  const cats = useMemo(() => [...new Map(catalog.map((s) => [s.category_id, s.category]))], [catalog]);
  const [newCat, setNewCat] = useState('');

  const claim = async (body) => {
    try { await api('/me/claims', { method: 'POST', body: { ...body, level: add.level } }); setAdd({ q: '', level: add.level }); await reload(); toast('Skill added. Now attach evidence to raise its trust'); }
    catch (e) { toast(e.message, 'err'); }
  };
  const setLevel = async (c, level) => { try { await api(`/me/claims/${c.claim_id}`, { method: 'PATCH', body: { level } }); reload(); } catch (e) { toast(e.message, 'err'); } };
  const remove = async (c) => { if (!confirm(`Remove ${c.skill}?`)) return; await api(`/me/claims/${c.claim_id}`, { method: 'DELETE' }); reload(); };
  const addEvidence = async (e) => {
    e.preventDefault();
    try { const r = await api(`/me/claims/${ev.claim_id}/evidence`, { method: 'POST', body: evf }); toast(`Evidence added. Trust is now ${Math.round(r.trust)}`); if (r.trust >= 60) celebrate(); setEv(null); setEvf({ type: 'github', title: '', url: '' }); reload(); }
    catch (er) { toast(er.message, 'err'); }
  };
  const delEv = async (id) => { await api(`/me/evidence/${id}`, { method: 'DELETE' }); reload(); };

  return (
    <div className="grid" style={{ gap: 18 }}>
      <div className="card">
        <h3>Claim a new skill</h3>
        <div className="row"><div className="grow" style={{ position: 'relative' }}>
          <input value={add.q} onChange={(e) => setAdd({ ...add, q: e.target.value })} placeholder="Type a skill, e.g. React, Docker, Figma…" />
          {!!add.q && (
            <div className="card" style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, top: '110%', padding: 8, background: 'var(--surface-solid)' }}>
              {matches.map((m) => <button key={m.skill_id} className="btn ghost sm" style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }} onClick={() => claim({ skill_id: m.skill_id })}><span className="cat-dot" style={{ background: catColor(m.category_id) }} /> {m.name} <span className="muted">· {m.category}</span></button>)}
              {!matches.length && (
                <div className="row"><span className="muted small">Not in the catalogue. Create it in:</span>
                  <select style={{ width: 'auto' }} value={newCat} onChange={(e) => setNewCat(e.target.value)}><option value="">category…</option>{cats.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
                  <button className="btn sm" disabled={!newCat} onClick={() => claim({ skill_name: add.q, category_id: newCat })}>Create "{add.q}"</button></div>
              )}
            </div>
          )}
        </div>
          <div><small className="muted">My level</small><br /><Level value={add.level} onChange={(n) => setAdd({ ...add, level: n })} /></div></div>
      </div>

      <div className="card">
        <h3>Your skills ({p.skills.length})</h3>
        {!p.skills.length && <Empty>No skills yet. Claim your first one above.</Empty>}
        {p.skills.map((c) => (
          <motion.div layout key={c.claim_id} className="skill-row">
            <div><b><span className="cat-dot" style={{ background: catColor(c.category_id) }} /> {c.skill}</b><br /><small className="muted">{c.category}</small></div>
            <div><Level value={c.level} onChange={(n) => setLevel(c, n)} /></div>
            <div><TrustBar value={c.trust} />
              {c.evidence.map((e) => <div className="evi" key={e.evidence_id}><Icon name="link" size={14} /> {e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : e.title}<span className="chip">{e.type}</span><button className="icon-btn" onClick={() => delEv(e.evidence_id)}><Icon name="close" size={14} /></button></div>)}
              {c.endorsements.map((n) => <div className="evi" key={n.endorsement_id}><Icon name="check" size={14} /> <b>{n.by}</b>{n.comment ? ` — “${n.comment}”` : ''}</div>)}</div>
            <div className="row"><button className="btn ghost sm" onClick={() => setEv(c)}>+ Evidence</button><button className="icon-btn" onClick={() => remove(c)} title="Remove"><Icon name="trash" size={16} /></button></div>
          </motion.div>
        ))}
      </div>

      <Modal open={!!ev} onClose={() => setEv(null)} title={`Evidence for ${ev?.skill || ''}`}>
        <form onSubmit={addEvidence}>
          <label className="f">Type<select value={evf.type} onChange={(e) => setEvf({ ...evf, type: e.target.value })}>{['github', 'certificate', 'project', 'article', 'video', 'other'].map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="f">Title<input required value={evf.title} onChange={(e) => setEvf({ ...evf, title: e.target.value })} placeholder="e.g. Open-source dashboard repo" /></label>
          <label className="f">Link (optional)<input value={evf.url} onChange={(e) => setEvf({ ...evf, url: e.target.value })} placeholder="https://…" /></label>
          <button className="btn">Add evidence</button>
        </form>
      </Modal>
    </div>
  );
}

/* ---------------- projects + journey ---------------- */
function ProjectsTab({ p, reload, toast }) {
  const [pf, setPf] = useState({ title: '', description: '', url: '', tech: '' });
  const [itf, setItf] = useState({ kind: 'education', title: '', organization: '', start_date: '', end_date: '', details: '' });
  const post = async (path, body, reset) => { try { await api(path, { method: 'POST', body }); reset(); reload(); toast('Saved'); } catch (e) { toast(e.message, 'err'); } };
  const del = async (path) => { await api(path, { method: 'DELETE' }); reload(); };
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      <div className="card"><h3>Projects</h3>
        {p.projects.map((j) => <div key={j.project_id} className="evi" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div style={{ flex: 1 }}><b style={{ color: 'var(--text)' }}>{j.title}</b><br />{j.description}<div className="chips">{(j.tech || []).map((t) => <span key={t} className="chip sec">{t}</span>)}</div></div><button className="icon-btn" onClick={() => del(`/me/projects/${j.project_id}`)}><Icon name="trash" size={16} /></button></div>)}
        <form style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); post('/me/projects', pf, () => setPf({ title: '', description: '', url: '', tech: '' })); }}>
          <label className="f">Title<input required value={pf.title} onChange={(e) => setPf({ ...pf, title: e.target.value })} /></label>
          <label className="f">Description<textarea value={pf.description} onChange={(e) => setPf({ ...pf, description: e.target.value })} /></label>
          <label className="f">Tech (comma separated)<input value={pf.tech} onChange={(e) => setPf({ ...pf, tech: e.target.value })} placeholder="React, Node, MongoDB" /></label>
          <label className="f">Link<input value={pf.url} onChange={(e) => setPf({ ...pf, url: e.target.value })} /></label>
          <button className="btn">Add project</button></form></div>
      <div className="card"><h3>Education &amp; experience</h3>
        {p.items.map((i) => <div key={i.item_id} className="evi" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}><div style={{ flex: 1 }}><span className="chip">{i.kind}</span> <b style={{ color: 'var(--text)' }}>{i.title}</b><br />{i.organization}</div><button className="icon-btn" onClick={() => del(`/me/items/${i.item_id}`)}><Icon name="trash" size={16} /></button></div>)}
        <form style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); post('/me/items', itf, () => setItf({ kind: 'education', title: '', organization: '', start_date: '', end_date: '', details: '' })); }}>
          <label className="f">Kind<select value={itf.kind} onChange={(e) => setItf({ ...itf, kind: e.target.value })}><option value="education">Education</option><option value="experience">Experience</option></select></label>
          <label className="f">Title<input required value={itf.title} onChange={(e) => setItf({ ...itf, title: e.target.value })} /></label>
          <label className="f">Organization<input value={itf.organization} onChange={(e) => setItf({ ...itf, organization: e.target.value })} /></label>
          <div className="row"><label className="f grow">From<input type="date" value={itf.start_date} onChange={(e) => setItf({ ...itf, start_date: e.target.value })} /></label><label className="f grow">To<input type="date" value={itf.end_date} onChange={(e) => setItf({ ...itf, end_date: e.target.value })} /></label></div>
          <label className="f">Details<textarea value={itf.details} onChange={(e) => setItf({ ...itf, details: e.target.value })} /></label>
          <button className="btn">Add</button></form></div>
    </div>
  );
}

/* ---------------- time travel ---------------- */
export function TimeTravel({ username, own, onRestored }) {
  const { toast } = useApp();
  const [versions, setVersions] = useState([]);
  const [idx, setIdx] = useState(0);
  const [snap, setSnap] = useState(null);
  const load = useCallback(() => api(own ? '/me/history' : `/profiles/${username}/history`).then((v) => { setVersions(v); setIdx(0); }), [own, username]);
  useEffect(() => { load().catch((e) => toast(e.message, 'err')); }, [load, toast]);
  const v = versions[idx];
  useEffect(() => {
    if (!v) return;
    api(own ? `/me/history/${v.history_id}` : `/profiles/${username}/as-of?at=${encodeURIComponent(v.valid_from)}`).then((d) => setSnap(d.snapshot)).catch(() => setSnap(null));
  }, [v, own, username]);
  const restore = async () => {
    if (!confirm('Restore this version? Your current profile will be saved as a new version first, so nothing is lost.')) return;
    try { await api(`/me/history/${v.history_id}/restore`, { method: 'POST' }); toast('Version restored'); celebrate(); onRestored?.(); load(); } catch (e) { toast(e.message, 'err'); }
  };
  if (!versions.length) return <Empty>No history yet.</Empty>;
  const ordered = [...versions].reverse();   // oldest -> newest for the slider
  const sIdx = versions.length - 1 - idx;
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card">
        <h3>Move through time</h3>
        <p className="muted small">Every change stores a full copy of the profile with a <code>valid_from</code> and <code>valid_to</code> date. A partial unique index guarantees there is only ever one open version.</p>
        <input type="range" min={0} max={versions.length - 1} value={sIdx} onChange={(e) => setIdx(versions.length - 1 - +e.target.value)} />
        <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}><small className="muted">{fmtDateTime(ordered[0].valid_from)}</small><small className="muted">now</small></div>
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card"><h3>Version {versions.length - idx} {idx === 0 && <span className="chip">current</span>}</h3>
          <p className="small muted">Valid {fmtDateTime(v.valid_from)} → {v.valid_to ? fmtDateTime(v.valid_to) : 'now'}</p>
          {v.reason && <p className="small">Reason: <code>{v.reason}</code></p>}
          {snap && <><p><b>{snap.headline || '(no headline)'}</b></p><div className="chips">{(snap.skills || []).map((s) => <span key={s.skill} className="chip">{s.skill} · L{s.level}</span>)}</div></>}
          {own && idx !== 0 && <button className="btn" style={{ marginTop: 16 }} onClick={restore}><Icon name="restore" size={16} /> Restore this version</button>}</div>
        <div className="card"><h3>Timeline</h3><div className="timeline">{versions.map((x, i) => (
          <div key={x.history_id} className={`tl-item ${i === 0 ? 'now' : ''}`} style={{ cursor: 'pointer', opacity: i === idx ? 1 : 0.6 }} onClick={() => setIdx(i)}>
            <b>{fmtDateTime(x.valid_from)}</b><br /><small className="muted">{x.skills} skills · {x.completeness}% complete{x.reason ? ` · ${x.reason}` : ''}</small></div>))}</div></div>
      </div>
    </div>
  );
}
const History = ({ p, reload }) => <TimeTravel own username={p.username} onRestored={reload} />;

/* ---------------- CV studio ---------------- */
function CVStudio({ p, setP, toast }) {
  const [tpl, setTpl] = useState(p.settings?.cv || 'modern');
  const { print, portal } = useCVPrint(p, tpl);
  const pick = (id) => { setTpl(id); api('/me/profile', { method: 'PATCH', body: { settings: { cv: id } } }).then(setP).catch(() => {}); };
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card"><h3>CV studio</h3><p className="muted small">Pick a template, then press the button and choose “Save as PDF” in the print window.</p>
        <div className="grid g3" style={{ gap: 10 }}>{CVS.map((c) => <button key={c.id} className={`btn ghost ${tpl === c.id ? 'active' : ''}`} style={tpl === c.id ? { borderColor: 'var(--primary)', background: 'rgba(var(--primary-rgb), .25)' } : {}} onClick={() => pick(c.id)}>{c.name}</button>)}</div>
        <button className="btn" style={{ marginTop: 16 }} onClick={() => { print(); toast('Choose “Save as PDF” as the destination', 'info'); }}><Icon name="download" size={16} /> Download as PDF</button></div>
      <div className="cv-wrap"><div style={{ width: 794, zoom: 0.78 }}><CVSheet profile={p} template={tpl} /></div></div>
      {portal}
    </div>
  );
}

/* ---------------- portfolio studio ---------------- */
function PortfolioStudio({ p, setP }) {
  const [v, setV] = useState(p.settings?.portfolio || 'editorial');
  const pick = (id) => { setV(id); api('/me/profile', { method: 'PATCH', body: { settings: { portfolio: id } } }).then(setP).catch(() => {}); };
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card"><h3>Portfolio studio</h3><p className="muted small">Your public page at <Link to={`/u/${p.username}`}>/u/{p.username}</Link> uses the look you choose here.</p>
        <div className="grid g3" style={{ gap: 10 }}>{PORTFOLIOS.map((x) => <button key={x.id} className="btn ghost" style={v === x.id ? { borderColor: 'var(--primary)', background: 'rgba(var(--primary-rgb), .25)' } : {}} onClick={() => pick(x.id)}>{x.name}</button>)}</div></div>
      <Portfolio key={v} profile={p} variant={v} />
    </div>
  );
}

/* ---------------- job match ---------------- */
function Match({ toast }) {
  const [text, setText] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const go = async () => { setBusy(true); try { const r = await api('/me/job-match', { method: 'POST', body: { text } }); setRes(r); if (r.percent >= 70) celebrate(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card"><h3>Job match</h3><p className="muted small">Paste a job description. The database finds the skills it mentions and compares them with yours.</p>
        <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="We are looking for a React + TypeScript developer with Docker and MongoDB experience…" />
        <button className="btn" style={{ marginTop: 12 }} disabled={busy || text.length < 5} onClick={go}>{busy ? 'Matching…' : 'Check my match'}</button></div>
      {res && (
        <div className="card">
          <div className="row" style={{ gap: 28 }}><Ring value={res.percent} size={130} label={`${res.percent}%`} sub="match" /><div><h3>{res.matched} of {res.required} skills matched</h3><p className="muted">{res.required ? 'Green means you have it. Grey means a gap you could close.' : 'No known skills were found in that text.'}</p></div></div>
          <div className="chips" style={{ marginTop: 14 }}>{res.skills.map((s) => <span key={s.skill} className="chip" style={{ opacity: s.has_skill ? 1 : 0.55, borderColor: s.has_skill ? 'var(--accent)' : undefined }}>{s.has_skill ? '✓' : '·'} {s.skill}{s.has_skill ? ` · trust ${Math.round(s.trust)}` : ''}</span>)}</div>
        </div>
      )}
    </div>
  );
}

/* ---------------- settings ---------------- */
function Settings({ p, setP, toast }) {
  const [f, setF] = useState({ headline: p.headline || '', bio: p.bio || '', university: p.university || '', city: p.location?.city || '', country: p.location?.country || '', is_public: p.is_public });
  const save = async (e) => {
    e.preventDefault();
    try { setP(await api('/me/profile', { method: 'PATCH', body: { headline: f.headline, bio: f.bio, university: f.university, is_public: f.is_public, location: { city: f.city, country: f.country } } })); toast('Profile saved'); }
    catch (er) { toast(er.message, 'err'); }
  };
  return (
    <div className="grid" style={{ gap: 16 }}>
      <form className="card" onSubmit={save}><h3>Profile details</h3>
        <label className="f">Headline<input value={f.headline} onChange={(e) => setF({ ...f, headline: e.target.value })} placeholder="Full-stack developer who loves databases" /></label>
        <label className="f">Bio<textarea value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></label>
        <label className="f">University<input value={f.university} onChange={(e) => setF({ ...f, university: e.target.value })} /></label>
        <div className="row"><label className="f grow">City<input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></label><label className="f grow">Country<input value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} /></label></div>
        <label className="switch-row"><input type="checkbox" checked={f.is_public} onChange={(e) => setF({ ...f, is_public: e.target.checked })} /> Public profile (when off, the API hides you from everyone except you and the admin)</label>
        <button className="btn" style={{ marginTop: 14 }}>Save</button></form>
      <div className="card"><h3>App theme</h3><ThemeGrid /></div>
    </div>
  );
}
