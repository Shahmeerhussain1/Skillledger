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
      <Concept><b>Indexing + query optimisation.</b> MongoDB's query planner picks an index or reads the whole collection. We run the same query twice: normally, and forced to scan everything with <code>{'.hint({ $natural: 1 })'}</code>. The plan comes from <code>{'explain("executionStats")'}</code>: look at <code>totalDocsExamined</code>.</Concept>
      <div className="row" style={{ marginBottom: 16 }}>
        {[['profile', 'B-tree: one profile'], ['skill', 'Multikey: strong React students'], ['name', 'Multikey: name prefix'], ['covered', 'Covered query']].map(([id, l]) => <button key={id} className={`btn ${exp === id && out ? '' : 'ghost'}`} disabled={busy} onClick={() => go(id)}>{l}</button>)}
      </div>
      {busy && <p className="muted">Running explain() on 100,000 profile documents…</p>}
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
          <p className="muted small" style={{ marginTop: 14 }}>Documents examined: <b>{out.withoutIndex.docsExamined.toLocaleString()}</b> without the index, <b>{out.withIndex.docsExamined.toLocaleString()}</b> with it (index keys read: {out.withIndex.keysExamined.toLocaleString()}).</p>
          <details style={{ marginTop: 14 }}><summary>Plan stages</summary>
            <table className="table"><thead><tr><th>Mode</th><th>Stage</th><th>Collection / index</th><th>Returned</th><th>ms</th></tr></thead><tbody>
              {[['without', out.withoutIndex], ['with', out.withIndex]].flatMap(([m, x]) => x.nodes.map((n, i) => <tr key={m + i}><td>{m}</td><td>{n.type}</td><td>{n.index || n.relation || ''}</td><td>{n.rows}</td><td>{n.ms}</td></tr>))}
            </tbody></table></details>
          <details><summary>All indexes on the profiles collection</summary>
            <table className="table"><thead><tr><th>Name</th><th>Keys</th><th>Size</th></tr></thead><tbody>{out.indexes.map((i) => <tr key={i.indexname}><td>{i.indexname}</td><td><code>{i.indexdef}</code></td><td>{i.size}</td></tr>)}</tbody></table></details>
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
      <Concept><b>Transactions &amp; ACID.</b> Moving 200 from Alice to Bob needs two updates. Without a transaction, a crash between them destroys money. With <code>{'session.startTransaction() … commitTransaction()'}</code> MongoDB undoes half-finished work (Atomicity) and a <code>$jsonSchema</code> validator (balance &gt;= 0) protects Consistency.</Concept>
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
      <Concept><b>Locking.</b> Two real sessions (A and B) fight over the same <i>document</i>. MongoDB locks single documents: a second transaction on the same document fails fast with a <code>WriteConflict</code>, a plain write waits, readers are never blocked, and a version field gives you optimistic locking.</Concept>
      <button className="btn" disabled={busy} onClick={() => run()}>{busy ? 'Running 5 scenarios…' : 'Run the lock experiments'}</button>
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
      <Concept><b>MVCC (versioning).</b> WiredTiger never overwrites a document in place: an update creates a <i>new version</i> (watch the counter <code>v</code> change). Readers use a snapshot, so writers never block readers. A transaction with <code>{'readConcern: snapshot'}</code> keeps seeing the same data until it ends.</Concept>
      <button className="btn" disabled={busy} onClick={() => run()}>{busy ? 'Running…' : 'Run the snapshot experiment'}</button>
      <div className="grid g2" style={{ marginTop: 16 }}>
        {out && Object.entries(out).map(([level, steps]) => (
          <div key={level} className="card"><h3>{level}</h3>
            {steps.map((s, i) => <div key={i} className="step"><span className="n">{s.who}</span><div><code>{s.sql}</code><small>{s.result}</small></div></div>)}
            <div className={`verdict ${level.startsWith('SNAPSHOT') ? 'good' : 'bad'}`}>{level.startsWith('SNAPSHOT') ? 'A kept seeing the same snapshot until it finished.' : 'A saw B\'s change between two reads (a non-repeatable read).'}</div></div>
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
      <Concept><b>Recovery &amp; durability (WAL).</b> A write with <code>j: true</code> only returns after WiredTiger has flushed its <b>journal</b> (the write-ahead log) to disk. After a crash MongoDB replays the journal from the last checkpoint; the replica set also keeps an <b>oplog</b>. We write one tiny update and show the cluster time it was acknowledged at. When your Atlas user may read server statistics, we also show how many journal bytes it added.</Concept>
      <button className="btn" disabled={busy} onClick={() => run()}>{busy ? 'Measuring…' : 'Write one update and read the log'}</button>
      {out && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="grid g3"><div className="acct"><span className="muted small">Before</span><b style={{ fontSize: '1.1rem' }}>{out.before}</b></div><div className="acct"><span className="muted small">After</span><b style={{ fontSize: '1.1rem' }}>{out.after}</b></div><div className="acct"><span className="muted small">Journal written</span><b>{out.bytes == null ? 'hidden on this tier' : `${out.bytes} bytes`}</b></div></div>
          <h3 style={{ marginTop: 16 }}>Durability facts of this server</h3>
          <table className="table"><tbody>{out.settings.map((s) => <tr key={s.name}><td><code>{s.name}</code></td><td>{s.setting}</td></tr>)}</tbody></table>
          <p className="muted small">Atlas also takes backups for you and replays the oplog to restore to a point in time. Notes in <code>db/demo/recovery.md</code>.</p></div>
      )}
    </>
  );
}

/* ---------- security ---------- */
function RbacLab() {
  const { user } = useApp();
  const [log, setLog] = useState([]);
  const db = useRun(() => api('/lab/security', { method: 'POST' }));
  const push = (e) => setLog((l) => [e, ...l]);
  const attempt = async (title, why, fn) => {
    try { const r = await fn(); push({ title, why, ok: true, msg: 'Allowed. ' + (r?.error || '') }); }
    catch (e) { push({ title, why, ok: false, msg: `${e.status || ''} ${e.message}` }); }
  };
  const tests = [
    ['Read the admin audit log', 'The API only lets the admin role read it.', () => api('/admin/audit')],
    ['Shortlist a student', 'Only recruiters have a shortlist.', async () => { const s = await api('/search?mode=skill&q=React&limit=1'); return api('/shortlist', { method: 'POST', body: { student_id: s.results[0].user_id } }); }],
    ['Endorse my own skill', 'The endorsement service rejects self-endorsement.', async () => {
      const p = await api('/me/profile'); if (!p.skills.length) throw new Error('Add a skill first.');
      return api(`/claims/${p.skills[0].claim_id}/endorse`, { method: 'POST', body: {} });
    }],
    ['Open a profile that does not exist or is private', 'Private profiles are hidden from everyone except their owner and the admin.', () => api('/profiles/this-user-does-not-exist')],
  ];
  return (
    <>
      <Concept><b>Security in two layers.</b> MongoDB has no row-level security, so we split the job. <b>The database</b> enforces read-only views, schema validators, unique indexes and a capped audit log (button below). <b>The API</b> enforces "who owns this document" using the signed login token (second panel). Logged in as <b>{user.role}</b>.</Concept>
      <button className="btn" disabled={db.busy} onClick={() => db.run()}>{db.busy ? 'Running the trials…' : 'Run the database-level trials'}</button>
      <div className="grid g2" style={{ marginTop: 16 }}>
        {db.out?.map((l, i) => <motion.div key={i} className="card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}>
          <b>{l.title}</b> <span className="label">{l.who}</span><Code>{l.cmd}</Code>
          <div className={`verdict ${l.ok ? 'good' : 'bad'}`}>{l.blocked ? 'Blocked by MongoDB. ' : ''}{l.msg}</div><p className="muted small" style={{ margin: '8px 0 0' }}>{l.why}</p></motion.div>)}
      </div>
      <h3 style={{ marginTop: 28 }}>API-level rules</h3>
      <div className="row">{tests.map(([t, w, f]) => <button key={t} className="btn ghost" onClick={() => attempt(t, w, f)}>{t}</button>)}</div>
      <div className="grid" style={{ marginTop: 16 }}>
        {log.map((l, i) => <motion.div key={i} className="card" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }}><b>{l.title}</b><div className={`verdict ${l.ok ? 'good' : 'bad'}`}>{l.ok ? 'Allowed. ' : 'Blocked. '}{l.msg}</div><p className="muted small" style={{ margin: '8px 0 0' }}>{l.why}</p></motion.div>)}
        {!log.length && <p className="muted">Tip: log out and in as a different role (Landing page, demo accounts) to see different results.</p>}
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
      <p className="muted">Every advanced database concept used in this project, running live against the real database. Each button talks to MongoDB.</p>
      <div className="lab-tabs">{TABS.map(([id, l]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{l}</button>)}</div>
      <View key={tab} />
    </Page>
  );
}
