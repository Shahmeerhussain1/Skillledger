// CV generator: 6 templates. "Download PDF" uses the browser's print dialog (Save as PDF) via a #print-root portal.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtDate } from './ui.jsx';

export const CVS = [
  { id: 'classic', name: 'Classic' }, { id: 'modern', name: 'Sidebar' }, { id: 'minimal', name: 'Minimal' },
  { id: 'bold', name: 'Swiss' }, { id: 'creative', name: 'Editorial' }, { id: 'tech', name: 'Technical' },
];

const top = (p, n = 12) => [...(p.skills || [])].sort((a, b) => b.trust - a.trust || b.level - a.level).slice(0, n);
const period = (it) => (it.start_date ? `${fmtDate(it.start_date)} – ${it.end_date ? fmtDate(it.end_date) : 'Present'}` : '');
const kinds = (p, ...k) => (p.items || []).filter((i) => k.includes(i.kind));

function Skills({ p, n, bars }) {
  return (
    <ul className={`cv-skills ${bars ? 'bars' : ''}`}>
      {top(p, n).map((s) => (
        <li key={s.claim_id}><span>{s.skill}{s.trust >= 60 && <em title="verified"> ✓</em>}</span>
          {bars ? <i><b style={{ width: `${s.level * 20}%` }} /></i> : <small>{'●'.repeat(s.level)}<span style={{ opacity: 0.25 }}>{'●'.repeat(5 - s.level)}</span></small>}</li>
      ))}
    </ul>
  );
}
function Entries({ list }) {
  return list.map((it) => (
    <div className="cv-entry" key={it.item_id}>
      <div className="cv-entry-head"><b>{it.title}</b><span>{period(it)}</span></div>
      <div className="cv-org">{it.organization}</div>{it.details && <p>{it.details}</p>}
    </div>
  ));
}
function Projects({ p }) {
  return (p.projects || []).map((j) => (
    <div className="cv-entry" key={j.project_id}>
      <div className="cv-entry-head"><b>{j.title}</b><span>{(j.tech || []).join(' · ')}</span></div>
      {j.description && <p>{j.description}</p>}
    </div>
  ));
}
const Sec = ({ title, children }) => <section className="cv-sec"><h3>{title}</h3>{children}</section>;
const contact = (p) => [p.university, p.location?.city && `${p.location.city}${p.location.country ? ', ' + p.location.country : ''}`, `skillledger.dev/u/${p.username}`].filter(Boolean);

export function CVSheet({ profile: p, template = 'classic' }) {
  const exp = kinds(p, 'experience', 'volunteering', 'certification', 'award');
  const edu = kinds(p, 'education');
  const body = (
    <>
      {p.bio && <Sec title="Profile"><p>{p.bio}</p></Sec>}
      {!!exp.length && <Sec title="Experience"><Entries list={exp} /></Sec>}
      {!!(p.projects || []).length && <Sec title="Projects"><Projects p={p} /></Sec>}
      {!!edu.length && <Sec title="Education"><Entries list={edu} /></Sec>}
    </>
  );
  const verified = <div className="cv-verify">Skills marked ✓ are verified by evidence &amp; endorsements on SkillLedger</div>;
  if (template === 'modern') return (
    <div className="cv cv-modern">
      <aside><div className="cv-av">{p.full_name.split(' ').map((x) => x[0]).slice(0, 2).join('')}</div><h1>{p.full_name}</h1><div className="cv-sub">{p.headline}</div>
        <Sec title="Contact">{contact(p).map((c) => <div key={c} className="cv-line">{c}</div>)}</Sec><Sec title="Skills"><Skills p={p} n={14} bars /></Sec></aside>
      <div className="cv-main">{body}{verified}</div>
    </div>
  );
  if (template === 'bold') return (
    <div className="cv cv-bold"><header><h1>{p.full_name}</h1><div className="cv-sub">{p.headline}</div><div className="cv-contact">{contact(p).join('  •  ')}</div></header>
      <div className="cv-cols"><div className="cv-main">{body}</div><div className="cv-side"><Sec title="Skills"><Skills p={p} n={14} bars /></Sec>{verified}</div></div></div>
  );
  if (template === 'creative') return (
    <div className="cv cv-creative"><header><h1>{p.full_name}</h1><div className="cv-sub">{p.headline}</div></header>
      <div className="cv-chips">{top(p, 14).map((s) => <span key={s.claim_id}>{s.skill}{s.trust >= 60 ? ' ✓' : ''}</span>)}</div><div className="cv-contact">{contact(p).join('  •  ')}</div>{body}{verified}</div>
  );
  if (template === 'tech') return (
    <div className="cv cv-tech"><header><div className="cv-prompt">$ whoami</div><h1>{p.full_name}</h1><div className="cv-sub"># {p.headline}</div><div className="cv-contact">{contact(p).join(' | ')}</div></header>
      <Sec title="skills"><Skills p={p} n={16} /></Sec>{body}{verified}</div>
  );
  if (template === 'minimal') return (
    <div className="cv cv-minimal"><header><h1>{p.full_name}</h1><div className="cv-sub">{p.headline}</div><div className="cv-contact">{contact(p).join('  ·  ')}</div></header>
      {body}<Sec title="Skills"><div className="cv-inline">{top(p, 16).map((s) => <span key={s.claim_id}>{s.skill}{s.trust >= 60 ? ' ✓' : ''}</span>)}</div></Sec>{verified}</div>
  );
  return (
    <div className="cv cv-classic"><header><h1>{p.full_name}</h1><div className="cv-sub">{p.headline}</div><div className="cv-contact">{contact(p).join('  |  ')}</div></header>
      {body}<Sec title="Skills"><Skills p={p} n={14} /></Sec>{verified}</div>
  );
}

// Hook: gives a `print()` function plus a portal element that must be rendered once.
export function useCVPrint(profile, template) {
  const [printing, setPrinting] = useState(false);
  const print = useCallback(() => setPrinting(true), []);
  useEffect(() => {
    if (!printing) return;
    document.documentElement.classList.add('printing');
    const done = () => { document.documentElement.classList.remove('printing'); setPrinting(false); };
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 250);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done); document.documentElement.classList.remove('printing'); };
  }, [printing]);
  const portal = printing && profile ? createPortal(<CVSheet profile={profile} template={template} />, document.getElementById('print-root')) : null;
  return { print, portal };
}
