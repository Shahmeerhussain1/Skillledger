import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import { Counter, Icon, Label, Magnetic, Page, Reveal, SectionTitle, SplitText } from '../components/ui.jsx';
import { ThemeGrid } from '../components/ThemePicker.jsx';

const DEMOS = [
  { email: 'student@skillledger.dev', name: 'Student', sub: 'Alex Rivera builds and curates a verified profile' },
  { email: 'recruiter@skillledger.dev', name: 'Recruiter', sub: 'Searches by meaning and keeps a private shortlist' },
  { email: 'teacher@skillledger.dev', name: 'Teacher', sub: 'Endorses skills and lifts their trust scores' },
  { email: 'admin@skillledger.dev', name: 'Administrator', sub: 'Platform statistics and the audit trail' },
];
const IDEAS = [
  ['Proof, not claims', 'Every skill carries evidence and endorsements. Its trust score is calculated by the server inside the same transaction as the change, so nobody can type their own number.'],
  ['Search by meaning', 'Ask for "someone who can ship a mobile app". Profiles are matched on what they are good at, ranked in milliseconds across one hundred thousand students.'],
  ['A profile with memory', 'Every change is kept as a dated version. Scrub back to any moment, compare, and restore.'],
  ['CVs and portfolio sites', 'One source of truth becomes six CV templates and six portfolio designs, each with its own 3D hero.'],
  ['Security at the data layer', 'Custom database roles, read-only views and schema validators are enforced by MongoDB itself, with ownership rules in the API.'],
];
const CONCEPTS = ['Compound and multikey indexes', 'Covered queries', 'explain() plans', 'Multi-document ACID transactions', 'Document-level locking', 'Snapshot isolation', 'Journal and oplog', 'Roles, users and views', 'Change streams', 'Embedded documents', 'Time-travel versions', '$jsonSchema validation'];

export default function Landing() {
  const { login, toast, user } = useApp();
  const nav = useNavigate();
  const [stats, setStats] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { api('/stats').then(setStats).catch(() => {}); }, []);

  const demo = async (email) => {
    setBusy(email);
    try { const d = await api('/auth/login', { method: 'POST', body: { email, password: 'demo1234' } }); login(d); nav(d.user.role === 'student' ? '/dashboard' : d.user.role === 'admin' ? '/admin' : '/explore'); toast(`Signed in as ${d.user.name}`); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(''); }
  };

  return (
    <Page>
      <section className="hero">
        <div className="metaline label"><span>MongoDB Atlas</span><span>Thousands of profiles</span><span>Verified skills</span></div>
        <h1><SplitText text="Skills, with receipts." italic={[2]} delay={0.15} /></h1>
        <div className="hero-sub">
          <p>SkillLedger is a student profile where every skill is backed by evidence, endorsed by people who know the work, and scored by the database. Recruiters find talent by meaning. Students leave with a CV and a portfolio site.</p>
          <div className="hero-cta">
            <Magnetic><Link className="btn lg" to={user ? (user.role === 'student' ? '/dashboard' : '/explore') : '/auth?mode=register'}>{user ? 'Open workspace' : 'Create your ledger'}<Icon name="arrow" /></Link></Magnetic>
            <Link className="linkarrow" to="/explore">Try the search <Icon name="arrow" size={16} /></Link>
          </div>
        </div>
      </section>

      <div className="stats4">
        {[['students', 'Profiles'], ['skills', 'Skill claims'], ['evidence', 'Evidence items'], ['endorsements', 'Endorsements']].map(([k, l]) => (
          <Reveal key={k}><div className="stat"><b><Counter to={stats?.[k] || 0} /></b><span>{l}</span></div></Reveal>
        ))}
      </div>

      <SectionTitle index="01" kicker="Principles" title="Built around proof." />
      <div className="rows">
        {IDEAS.map(([t, d], i) => (
          <Reveal key={t} delay={i * 0.05}><div className="row-item"><span className="n">0{i + 1}</span><h3>{t}</h3><p>{d}</p><Icon name="arrow" /></div></Reveal>
        ))}
      </div>

      <SectionTitle index="02" kicker="Enter" title="Step inside as anyone." sub="Four demo accounts, one password: demo1234." />
      <div className="rows">
        {DEMOS.map((d, i) => (
          <Reveal key={d.email} delay={i * 0.05}><button className="row-item" disabled={!!busy} onClick={() => demo(d.email)}><span className="n">0{i + 1}</span><h3>{d.name}</h3><p>{busy === d.email ? 'Signing in' : d.sub}</p><Icon name="arrow" /></button></Reveal>
        ))}
      </div>

      <SectionTitle index="03" kicker="Themes" title="Eight palettes. One quiet system." sub="Colour, typography and the 3D form behind the page all change together." />
      <Reveal><ThemeGrid /></Reveal>

      <div className="marquee"><div className="marquee-track">{[...CONCEPTS, ...CONCEPTS].map((c, i) => <span key={i}>{c}</span>)}</div></div>
      <div className="marquee rev" style={{ marginTop: 0, borderTop: 0 }}><div className="marquee-track">{[...CONCEPTS].reverse().concat([...CONCEPTS].reverse()).map((c, i) => <span key={i}>{c}</span>)}</div></div>
      <p className="label" style={{ marginTop: 22 }}>Advanced database concepts, each demonstrated live in the Database lab</p>
    </Page>
  );
}
