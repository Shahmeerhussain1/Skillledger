// ADBMS Lab: live, clickable demos of every database concept used in the project.
import { useState } from 'react';
import { motion } from 'framer-motion';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import { Page, celebrate } from '../components/ui.jsx';

const TABS = [['index', '01 Indexing'], ['acid', '02 Transactions'], ['lock', '03 Locking'], ['mvcc', '04 MVCC'], ['wal', '05 Recovery'], ['rbac', '06 Security']];

const Concept = ({ children }) => <div className="concept">{children}</div>;
const Code = ({ children }) => <pre className="code">{children}</pre>;

function useRun(fn) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  const run = async (...a) => { setBusy(true); try { setOut(await fn(...a)); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return { busy, out, run };
}

/* ---------- indexing ---------- */
function IndexLab() {
  const [exp, setExp] = useState('profile');
  const { busy, out, run } = useRun((e) => api(`/lab/explain?exp=${e}`));
  const go = (e) => { setExp(e); run(e).then(() => {}); };
  const mx = out ? Math.max(out.withIndex.executionMs, out.withoutIndex.executionMs) : 1;
  const w = (ms) => `${Math.max(4, (ms / mx) * 100)}%`;
  return (
    <>
      <Concept><b>Indexing + query optimisation.</b> The planner chooses a plan using statistics. We run the same query twice: once normally and once with indexes switched off using <code>SET LOCAL enable_indexscan = off</code>. Both are measured with <code>EXPLAIN (ANALYZE, BUFFERS)</code>.</Concept>
      <div className="row" style={{ marginBottom: 16 }}>
        {[['profile', 'B-tree: one profile'], ['skill', 'Covering index: best React students'], ['name', 'GIN trigram: partial name']].map(([id, l]) => <button key={id} className={`btn ${exp === id && out ? '' : 'ghost'}`} disabled={busy} onClick={() => go(id)}>{l}</button>)}
      </div>
      {busy && <p className="muted">Running EXPLAIN ANALYZE on ~500,000 rows…</p>}
      {out && !busy && (
        <div className="card">
          <h3>{out.title}</h3><p className="muted small">{out.kind} · <code>{out.index}</code></p><p>{out.explain}</p><Code>{out.sql}</Code>
          <div className="race">
            <div className="race-lane"><b>Without the index</b> <span className="muted small">({out.withoutIndex.nodes[0]?.type})</span>
              <div className="race-bar slow"><motion.div initial={{ width: 0 }} animate={{ width: w(out.withoutIndex.executionMs) }} transition={{ duration: 1.4 }}>{out.withoutIndex.executionMs} ms</motion.div></div></div>
            <div className="race-lane"><b>With the index</b> <span className="muted small">({out.withIndex.nodes[0]?.type})</span>
              <div className="race-bar fast"><motion.div initial={{ width: 0 }} animate={{ width: w(out.withIndex.executionMs) }} transition={{ duration: 0.4 }}>{out.withIndex.executionMs} ms</motion.div></div></div>
          </div>
          <div className="verdict good">{out.speedup}× faster with the index</div>
          <details style={{ marginTop: 14 }}><summary>Plan nodes</summary>
            <table className="table"><thead><tr><th>Mode</th><th>Node</th><th>Relation / index</th><th>Rows</th><th>ms</th></tr></thead><tbody>
              {[['without', out.withoutIndex], ['with', out.withIndex]].flatMap(([m, x]) => x.nodes.map((n, i) => <tr key={m + i}><td>{m}</td><td>{n.type}</td><td>{n.index || n.relation || ''}</td><td>{n.rows}</td><td>{n.ms}</td></tr>))}
            </tbody></table></details>
          <details><summary>All indexes in the database</summary>
            <table className="table"><thead><tr><th>Name</th><th>Definition</th><th>Size</th></tr></thead><tbody>{out.indexes.map((i) => <tr key={i.indexname}><td>{i.indexname}</td><td><code>{i.indexdef}</code></td><td>{i.size}</td></tr>)}</tbody></table></details>
        </div>
      )}
    </>
  );
}

/* ---------- ACID ---------- */
function Steps({ steps }) { return steps.map((s, i) => <div key={i} className={`step ${s.ok ? '' : 'bad'}`}><span className="n">{i + 1}</span><div><code>{s.sql}</code><small>{s.note}</small></div></div>); }
function Ledger({ rows, title }) { return <div><small className="muted">{title}</small><div className="ledger">{rows.map((r) => <div key={r.id} className="acct"><span className="muted small">{r.label}</span><b>{r.balance}</b></div>)}</div></div>; }
function AcidLab() {
  const [crash, setCrash] = useState(true);
  const { busy, out, run } = useRun((mode) => api('/lab/transaction', { method: 'POST', body: { mode, crash, amount: 200 } }));
  return (
    <>
      <Concept><b>Transactions &amp; ACID.</b> Moving 200 from Alice to Bob needs two UPDATEs. Without a transaction, a crash between them destroys money. With <code>BEGIN … COMMIT</code> the database undoes half-finished work (Atomicity) and a CHECK constraint protects Consistency.</Concept>
      <label className="switch-row" style={{ marginBottom: 14 }}><input type="checkbox" checked={crash} onChange={(e) => setCrash(e.target.checked)} /> Simulate a crash between the two statements</label>
      <div className="row" style={{ marginBottom: 16 }}>
        <button className="btn danger" disabled={busy} onClick={() => run('naive').then(() => {})}>Without a transaction</button>
        <button className="btn" disabled={busy} onClick={() => run('transaction').then(() => celebrate())}>With a transaction</button>
      </div>
      {out && (
        <div className="card"><div className="grid g2"><Ledger rows={out.before} title="Before" /><Ledger rows={out.after} title="After" /></div>
          <h3 style={{ marginTop: 18 }}>What happened</h3><Steps steps={out.steps} />
          <div className={`verdict ${out.consistent ? 'good' : 'bad'}`}>{out.consistent ? `Total money is still ${out.totalAfter}. The database stayed consistent.` : `${out.totalBefore - out.totalAfter} vanished. Total went from ${out.totalBefore} to ${out.totalAfter}.`}</div></div>
      )}
    </>
  );
}

/* ---------- locking ---------- */
function LockLab() {
  const { busy, out, run } = useRun(() => api('/lab/locking', { method: 'POST' }));
  return (
    <>
      <Concept><b>Locking.</b> Two real database connections (A and B) fight over the same row. Shared locks allow many readers, exclusive locks allow one writer. <code>NOWAIT</code> makes B fail instead of waiting, so we can see the refusal.</Concept>
      <button className="btn" disabled={busy} onClick={() => run()}>{busy ? 'Running 4 scenarios…' : 'Run the lock experiments'}</button>
      <div className="grid g2" style={{ marginTop: 16 }}>
        {out?.results.map((r, i) => (
          <motion.div key={r.title} className="card" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.12 }}>
            <h3>{r.title} <span className="label">{r.expected ? 'as expected' : 'unexpected'}</span></h3>
            <small className="muted">Session A</small><Code>{r.a}</Code><small className="muted">Session B</small><Code>{r.b}</Code>
            <div className={`verdict ${r.ok ? 'good' : 'bad'}`}>{r.outcome}</div><p className="muted small" style={{ marginTop: 10 }}>{r.why}</p>
          </motion.div>
        ))}
      </div>
    </>
  );
}

/* ---------- MVCC ---------- */
function MvccLab() {
  const { busy, out, run } = useRun(() => api('/lab/mvcc', { method: 'POST' }));
  return (
    <>
      <Concept><b>MVCC (versioning).</b> PostgreSQL never overwrites a row. An UPDATE writes a <i>new version</i> (see the changing <code>xmin</code>). Readers use a snapshot, so writers never block readers. The isolation level decides when a reader sees newer versions.</Concept>
      <button className="btn" disabled={busy} onClick={() => run()}>{busy ? 'Running…' : 'Run the snapshot experiment'}</button>
      <div className="grid g2" style={{ marginTop: 16 }}>
        {out && Object.entries(out).map(([level, steps]) => (
          <div key={level} className="card"><h3>{level}</h3>
            {steps.map((s, i) => <div key={i} className="step"><span className="n">{s.who}</span><div><code>{s.sql}</code><small>{s.result}</small></div></div>)}
            <div className={`verdict ${level === 'REPEATABLE READ' ? 'good' : 'bad'}`}>{level === 'REPEATABLE READ' ? 'A kept seeing the same snapshot until it finished.' : 'A saw B\'s change in the middle of its transaction (non-repeatable read).'}</div></div>
        ))}
      </div>
    </>
  );
}

/* ---------- WAL ---------- */
function WalLab() {
  const { busy, out, run } = useRun(() => api('/lab/wal', { method: 'POST' }));
  return (
    <>
      <Concept><b>Recovery &amp; durability (WAL).</b> Before a COMMIT returns, PostgreSQL writes the change to the Write-Ahead Log and flushes it to disk. After a crash it replays the log. We measure how many bytes one tiny UPDATE adds.</Concept>
      <button className="btn" disabled={busy} onClick={() => run()}>{busy ? 'Measuring…' : 'Commit one UPDATE and read the log position'}</button>
      {out && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="grid g3"><div className="acct"><span className="muted small">LSN before</span><b style={{ fontSize: '1.1rem' }}>{out.before}</b></div><div className="acct"><span className="muted small">LSN after</span><b style={{ fontSize: '1.1rem' }}>{out.after}</b></div><div className="acct"><span className="muted small">WAL written</span><b>{out.bytes} bytes</b></div></div>
          <h3 style={{ marginTop: 16 }}>Durability settings of this server</h3>
          <table className="table"><tbody>{out.settings.map((s) => <tr key={s.name}><td><code>{s.name}</code></td><td>{s.setting}{s.unit ? ` ${s.unit}` : ''}</td></tr>)}</tbody></table>
          <p className="muted small">For the live crash demo (kill -9 the server, restart, data survives) see <code>db/demo/04_recovery_and_wal.md</code>.</p></div>
      )}
    </>
  );
}

/* ---------- security ---------- */
function RbacLab() {
  const { user, toast } = useApp();
  const [log, setLog] = useState([]);
  const push = (e) => setLog((l) => [e, ...l]);
  const attempt = async (title, why, fn) => {
    try { const r = await fn(); push({ title, why, ok: true, msg: 'Allowed. ' + (r?.error || '') }); }
    catch (e) { push({ title, why, ok: false, msg: `${e.status || ''} ${e.message}` }); }
  };
  const tests = [
    ['Read the admin audit log', 'Only role sl_admin has SELECT on audit_log.', () => api('/admin/audit')],
    ['Shortlist a student', 'Only recruiters own shortlist rows (row-level security).', () => api('/shortlist', { method: 'POST', body: { student_id: 1 } })],
    ['Endorse my own skill', 'Self-endorsement is rejected by the database function.', async () => {
      const p = await api('/me/profile'); if (!p.skills.length) throw new Error('Add a skill first.');
      return api(`/claims/${p.skills[0].claim_id}/endorse`, { method: 'POST', body: {} });
    }],
    ['Open a private profile', 'Row-level security hides non-public profiles from other users.', () => api('/profiles/this-user-does-not-exist')],
  ];
  return (
    <>
      <Concept><b>Role-based access control.</b> The API does not decide permissions. Each request runs as a PostgreSQL role (<code>SET LOCAL ROLE</code>), and the database enforces <b>column-level GRANTs</b> and <b>row-level security</b>. Logged in as <b>{user.role}</b>, try forbidden actions:</Concept>
      <div className="row">{tests.map(([t, w, f]) => <button key={t} className="btn ghost" onClick={() => attempt(t, w, f)}>{t}</button>)}</div>
      <div className="grid" style={{ marginTop: 16 }}>
        {log.map((l, i) => <motion.div key={i} className="card" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }}><b>{l.title}</b><div className={`verdict ${l.ok ? 'good' : 'bad'}`}>{l.ok ? 'Allowed. ' : 'Blocked. '}{l.msg}</div><p className="muted small" style={{ margin: '8px 0 0' }}>{l.why}</p></motion.div>)}
        {!log.length && <p className="muted">Tip: log out and in as a different role (Landing page → demo accounts) to see different results.</p>}
      </div>
    </>
  );
}

export default function Lab() {
  const [tab, setTab] = useState('index');
  const View = { index: IndexLab, acid: AcidLab, lock: LockLab, mvcc: MvccLab, wal: WalLab, rbac: RbacLab }[tab];
  return (
    <Page>
      <span className="label">Advanced DBMS</span><h1 style={{ marginTop: 18 }}>Database <span className="it">lab.</span></h1>
      <p className="muted">Every advanced database concept used in this project, running live against the real database. Each button talks to PostgreSQL.</p>
      <div className="lab-tabs">{TABS.map(([id, l]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}</div>
      <View key={tab} />
    </Page>
  );
}
