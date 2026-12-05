// ADBMS LAB: live, safe demonstrations of the course concepts, driven from the browser.
//   - EXPLAIN comparison with / without an index      (Lectures 3, 6)
//   - transactions and ACID                           (Lecture 4)
//   - shared / exclusive locks between two connections (Lecture 4)
//   - MVCC and isolation levels                       (Lecture 4)
//   - write-ahead log and durability                  (Lecture 5)
// Only the scratch table lab_ledger is ever written to; everything else is read-only.
import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, wrap } from '../auth.js';

const r = Router();
r.use('/lab', requireAuth());

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const NO_INDEX = ['enable_indexscan', 'enable_bitmapscan', 'enable_indexonlyscan'];

async function admin(fn) {                       // one connection acting as sl_admin, always cleaned up
  const c = await pool.connect();
  try { await c.query('SET ROLE sl_admin'); return await fn(c); }
  finally { await c.query('RESET ROLE').catch(() => {}); c.release(); }
}

// ------------------------------------------------------------------ EXPLAIN
function flatten(node, out = []) {
  out.push({ type: node['Node Type'], relation: node['Relation Name'] || null, index: node['Index Name'] || null,
             rows: node['Actual Rows'], ms: +(node['Actual Total Time'] ?? 0).toFixed(3) });
  (node.Plans || []).forEach((p) => flatten(p, out));
  return out;
}
async function explain(c, sql, noIndex) {
  const runs = [];
  for (let i = 0; i < 3; i++) {                 // 3 runs, keep the best (first one warms the cache)
    await c.query('BEGIN');
    if (noIndex) for (const s of NO_INDEX) await c.query(`SET LOCAL ${s} = off`);
    const res = await c.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${sql}`);
    await c.query('ROLLBACK');
    const p = res.rows[0]['QUERY PLAN'][0];
    runs.push({ ms: p['Execution Time'], plan: p.Plan, planning: p['Planning Time'] });
  }
  const best = runs.reduce((a, b) => (b.ms < a.ms ? b : a));
  return { executionMs: +best.ms.toFixed(3), planningMs: +best.planning.toFixed(3), nodes: flatten(best.plan),
           bufferHits: best.plan['Shared Hit Blocks'] ?? 0, bufferReads: best.plan['Shared Read Blocks'] ?? 0 };
}

r.get('/lab/explain', wrap(async (req, res) => {
  const which = String(req.query.exp || 'profile');
  const out = await admin(async (c) => {
    const alex = (await c.query(`SELECT user_id FROM app_user WHERE email = 'student@skillledger.dev'`)).rows[0].user_id;
    const skillName = String(req.query.skill || 'React');
    const sk = (await c.query('SELECT skill_id FROM skill WHERE lower(name) = lower($1)', [skillName])).rows[0];
    const skillId = sk ? sk.skill_id : 1;
    const text = String(req.query.q || 'hassan kh').slice(0, 40);
    const E = {
      profile: { title: "Load one student's skills", index: 'idx_claim_user', kind: 'B-tree secondary index',
                 explain: 'The profile page asks for every claim of ONE user out of ~500,000. With the index PostgreSQL jumps straight to them; without it, it reads the whole table.',
                 sql: `SELECT * FROM skill_claim WHERE user_id = ${+alex}` },
      skill: { title: `Recruiter search: best "${skillName}" students`, index: 'idx_claim_skill_trust', kind: 'Covering B-tree (skill_id, trust_score DESC) INCLUDE (user_id, level)',
               explain: 'Equality on skill_id plus a range on trust_score, already sorted: an Index Only Scan never even touches the table.',
               sql: `SELECT user_id, level, trust_score FROM skill_claim WHERE skill_id = ${+skillId} AND trust_score >= 60 ORDER BY trust_score DESC LIMIT 20` },
      name: { title: `Partial name search "%${text}%"`, index: 'idx_user_name_trgm', kind: 'GIN trigram index',
              explain: 'A normal B-tree cannot help with ILIKE %text%. A GIN index over 3-letter chunks (trigrams) can.',
              sql: `SELECT user_id, full_name FROM app_user WHERE full_name ILIKE ${c.escapeLiteral('%' + text + '%')}` },
    };
    const e = E[which] || E.profile;
    const withIndex = await explain(c, e.sql, false);
    const withoutIndex = await explain(c, e.sql, true);
    const idx = (await c.query(`SELECT indexname, indexdef, pg_size_pretty(pg_relation_size(indexname::regclass)) AS size
                                FROM pg_indexes WHERE schemaname = 'public' AND tablename IN ('skill_claim','app_user','student_profile') ORDER BY tablename, indexname`)).rows;
    const rows = (await c.query('SELECT (SELECT count(*) FROM skill_claim)::int AS claims, (SELECT count(*) FROM app_user)::int AS users')).rows[0];
    return { ...e, key: which, withIndex, withoutIndex, speedup: +(withoutIndex.executionMs / Math.max(withIndex.executionMs, 0.001)).toFixed(1), indexes: idx, tableSizes: rows };
  });
  res.json(out);
}));

// ------------------------------------------------------------------ TRANSACTIONS / ACID
const balances = async (c) => (await c.query('SELECT id, label, balance FROM lab_ledger ORDER BY id')).rows;
r.post('/lab/reset', wrap(async (_req, res) => {
  await admin((c) => c.query(`UPDATE lab_ledger SET balance = CASE id WHEN 1 THEN 1000 ELSE 500 END`));
  res.json({ ok: true });
}));

r.post('/lab/transaction', wrap(async (req, res) => {
  const mode = req.body?.mode === 'naive' ? 'naive' : 'transaction';
  const amount = Math.max(1, Math.min(100000, Number(req.body?.amount) || 200));
  const crash = !!req.body?.crash;
  const steps = [];
  const out = await admin(async (c) => {
    await c.query(`UPDATE lab_ledger SET balance = CASE id WHEN 1 THEN 1000 ELSE 500 END`);
    const before = await balances(c);
    const exec = async (sql, params, note) => {
      try { await c.query(sql, params); steps.push({ sql: sql.replace(/\$1/g, amount), note, ok: true }); return true; }
      catch (e) { steps.push({ sql: sql.replace(/\$1/g, amount), note: `${e.message}`, ok: false, code: e.code }); return false; }
    };
    if (mode === 'naive') {
      steps.push({ sql: '-- no BEGIN: every statement commits by itself', note: 'autocommit mode', ok: true });
      const a = await exec('UPDATE lab_ledger SET balance = balance - $1 WHERE id = 1', [amount], 'Alice is debited and that is already committed');
      if (a && crash) steps.push({ sql: '-- 💥 the server crashes here', note: 'step 2 never runs', ok: false });
      else if (a) await exec('UPDATE lab_ledger SET balance = balance + $1 WHERE id = 2', [amount], 'Bob is credited');
    } else {
      await c.query('BEGIN'); steps.push({ sql: 'BEGIN', note: 'start a transaction', ok: true });
      const a = await exec('UPDATE lab_ledger SET balance = balance - $1 WHERE id = 1', [amount], 'Alice is debited (not visible to anyone yet)');
      let good = a;
      if (a && crash) { steps.push({ sql: '-- 💥 the server crashes here', note: 'the transaction never reaches COMMIT', ok: false }); good = false; }
      else if (a) good = await exec('UPDATE lab_ledger SET balance = balance + $1 WHERE id = 2', [amount], 'Bob is credited');
      if (good) { await c.query('COMMIT'); steps.push({ sql: 'COMMIT', note: 'both changes become permanent together', ok: true }); }
      else { await c.query('ROLLBACK'); steps.push({ sql: 'ROLLBACK', note: 'everything is undone, as if nothing happened', ok: true }); }
    }
    const after = await balances(c);
    return { before, after };
  });
  const total = (rows) => rows.reduce((s, x) => s + x.balance, 0);
  res.json({ mode, amount, crash, steps, ...out, totalBefore: total(out.before), totalAfter: total(out.after), consistent: total(out.before) === total(out.after) });
}));

// ------------------------------------------------------------------ LOCKING
async function twoSessions(fn) {
  const a = await pool.connect(); const b = await pool.connect(); const spy = await pool.connect();
  try {
    for (const c of [a, b]) { await c.query('SET ROLE sl_admin'); await c.query('BEGIN'); }
    return await fn(a, b, spy);
  } finally {
    for (const c of [a, b]) { await c.query('ROLLBACK').catch(() => {}); await c.query('RESET ROLE').catch(() => {}); c.release(); }
    spy.release();
  }
}

r.post('/lab/locking', wrap(async (_req, res) => {
  const results = [];
  const attempt = async (title, aSql, bSql, why, expectOk) => {
    await twoSessions(async (a, b) => {
      await a.query(aSql);
      let outcome, ok;
      try { await b.query(bSql); outcome = 'B got the lock immediately'; ok = true; }
      catch (e) { outcome = e.code === '55P03' ? 'B was refused: lock not available (55P03)' : e.message; ok = false; }
      results.push({ title, a: aSql, b: bSql, outcome, ok, expected: expectOk === ok, why });
    });
  };
  const row = 'SELECT * FROM lab_ledger WHERE id = 1';
  await attempt('Shared + Shared', `${row} FOR SHARE`, `${row} FOR SHARE NOWAIT`, 'Two readers can hold shared locks together.', true);
  await attempt('Shared + Exclusive', `${row} FOR SHARE`, `${row} FOR UPDATE NOWAIT`, 'A writer cannot take an exclusive lock while someone holds a shared lock.', false);
  await attempt('Exclusive + Exclusive', `${row} FOR UPDATE`, `${row} FOR UPDATE NOWAIT`, 'Two writers can never hold the same row at the same time.', false);

  // exclusive lock: B WAITS (instead of failing) and continues after A commits
  await twoSessions(async (a, b, spy) => {
    await a.query('UPDATE lab_ledger SET balance = balance WHERE id = 1');
    const pid = (await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const t0 = Date.now();
    const bDone = b.query('UPDATE lab_ledger SET balance = balance WHERE id = 1').then(() => Date.now() - t0);
    await sleep(700);
    const w = (await spy.query(`SELECT wait_event_type, wait_event, state FROM pg_stat_activity WHERE pid = $1`, [pid])).rows[0];
    const locks = (await spy.query(`SELECT mode, granted, pid FROM pg_locks WHERE locktype IN ('transactionid','tuple') ORDER BY granted DESC, pid LIMIT 6`)).rows;
    await a.query('COMMIT');
    const waited = await bDone;
    results.push({ title: 'Exclusive lock makes B wait', a: 'UPDATE ... WHERE id = 1   (held, not yet committed)', b: 'UPDATE ... WHERE id = 1   (blocks)',
                   outcome: `B waited ${waited} ms, then continued the moment A committed`, ok: true, expected: true,
                   why: `While waiting, pg_stat_activity showed B as wait_event_type = ${w?.wait_event_type}, wait_event = ${w?.wait_event}.`, waitState: w, locks });
  });
  res.json({ results });
}));

// ------------------------------------------------------------------ MVCC / ISOLATION
r.post('/lab/mvcc', wrap(async (_req, res) => {
  const out = {};
  for (const level of ['REPEATABLE READ', 'READ COMMITTED']) {
    const a = await pool.connect(); const b = await pool.connect();
    const steps = [];
    try {
      await a.query('SET ROLE sl_admin'); await b.query('SET ROLE sl_admin');
      await b.query('UPDATE lab_ledger SET balance = 500 WHERE id = 2');
      const read = async (who, c) => { const x = (await c.query('SELECT balance, xmin::text AS xmin FROM lab_ledger WHERE id = 2')).rows[0]; steps.push({ who, sql: 'SELECT balance, xmin FROM lab_ledger WHERE id = 2', result: `balance = ${x.balance}, row version (xmin) = ${x.xmin}` }); };
      await a.query(`BEGIN ISOLATION LEVEL ${level}`); steps.push({ who: 'A', sql: `BEGIN ISOLATION LEVEL ${level}`, result: 'A starts a transaction' });
      await read('A', a);
      await b.query('UPDATE lab_ledger SET balance = balance + 100 WHERE id = 2'); steps.push({ who: 'B', sql: 'UPDATE lab_ledger SET balance = balance + 100 WHERE id = 2;  COMMIT', result: 'B writes a NEW row version. A is not blocked.' });
      await read('A', a);
      await a.query('COMMIT'); steps.push({ who: 'A', sql: 'COMMIT', result: 'A finishes' });
      await read('A', a);
      out[level] = steps;
    } finally {
      await b.query('UPDATE lab_ledger SET balance = 500 WHERE id = 2').catch(() => {});
      for (const c of [a, b]) { await c.query('ROLLBACK').catch(() => {}); await c.query('RESET ROLE').catch(() => {}); c.release(); }
    }
  }
  res.json(out);
}));

// ------------------------------------------------------------------ WAL / DURABILITY
r.post('/lab/wal', wrap(async (_req, res) => {
  const c = await pool.connect();
  try {
    const lsn = async () => (await c.query('SELECT pg_current_wal_lsn()::text AS l')).rows[0].l;
    const before = await lsn();
    await c.query('BEGIN'); await c.query('SET LOCAL ROLE sl_admin');
    await c.query('UPDATE lab_ledger SET balance = balance WHERE id = 1');
    await c.query('COMMIT');
    const after = await lsn();
    const diff = (await c.query('SELECT pg_wal_lsn_diff($1::pg_lsn, $2::pg_lsn)::int AS bytes', [after, before])).rows[0].bytes;
    const settings = (await c.query(`SELECT name, setting, unit FROM pg_settings WHERE name IN ('wal_level','fsync','synchronous_commit','full_page_writes','checkpoint_timeout','max_wal_size') ORDER BY name`)).rows;
    res.json({ before, after, bytes: diff, settings });
  } finally { c.release(); }
}));

export default r;
