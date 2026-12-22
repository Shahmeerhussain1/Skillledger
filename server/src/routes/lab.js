// ADBMS LAB: live, safe demonstrations of the course concepts, driven from the browser.
//   - explain() with / without an index        (indexing, query optimisation)
//   - multi-document transactions              (ACID)
//   - document-level locking, write conflicts  (concurrency control)
//   - snapshot reads                           (MVCC / isolation)
//   - journal + oplog                          (recovery, durability)
//   - database users, custom roles, views      (security)
// Only the scratch collection lab_ledger is ever written to; everything else is read-only.
import { Router } from 'express';
import { MongoClient } from 'mongodb';
import { client, H, URI, DB_NAME, withTxn } from '../db.js';
import { requireAuth, wrap } from '../auth.js';
import { nameFilter } from './public.js';

const r = Router();
r.use('/lab', requireAuth());
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ms = (t0) => +(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(3);

// ------------------------------------------------------------------ EXPLAIN
function flatten(stage, rel, out = []) {
  if (!stage) return out;
  out.push({ type: stage.stage, relation: stage.stage === 'COLLSCAN' || stage.stage === 'FETCH' ? rel : null, index: stage.indexName || null, rows: stage.nReturned, ms: stage.executionTimeMillisEstimate ?? 0 });
  for (const s of stage.inputStages || (stage.inputStage ? [stage.inputStage] : [])) flatten(s, rel, out);
  return out;
}
async function measure(col, filter, projection, noIndex) {
  const make = () => { let c = col.find(filter, { projection }); if (noIndex) c = c.hint({ $natural: 1 }); return c; };
  let best = Infinity;
  for (let i = 0; i < 3; i++) { const t0 = process.hrtime.bigint(); await make().toArray(); best = Math.min(best, ms(t0)); }   // first run warms the cache, keep the best
  const ex = await make().explain('executionStats');
  const st = ex.executionStats;
  return { executionMs: +best.toFixed(2), docsExamined: st.totalDocsExamined, keysExamined: st.totalKeysExamined, returned: st.nReturned,
           nodes: flatten(st.executionStages, col.collectionName) };
}

r.get('/lab/explain', wrap(async (req, res) => {
  const which = String(req.query.exp || 'profile');
  const P = H().profiles;
  const skillName = String(req.query.skill || 'React');
  const sk = await H().skills.findOne({ name_lc: skillName.toLowerCase() });
  const text = String(req.query.q || 'hassan kh').slice(0, 40);
  const E = {
    profile: { title: 'Load one student profile by username', index: 'uq_username', kind: 'Unique B-tree index on username',
      explain: 'The profile page asks for ONE profile out of the whole collection. With the index MongoDB jumps straight to it; without it, it reads every document (COLLSCAN).',
      query: `db.profiles.find({ username: "alex" })`, filter: { username: 'alex' }, projection: undefined },
    skill: { title: `Recruiter search: public "${skillName}" students with trust >= 60`, index: 'ix_skill_trust', kind: 'Compound multikey index on skills.skill_id, skills.trust',
      explain: 'Each skill inside the skills array gets its own index entry (a multikey index), so $elemMatch on skill and trust becomes a tight index range instead of a full scan.',
      query: `db.profiles.find({ is_public: true, skills: { $elemMatch: { skill_id: ${sk?._id ?? 1}, trust: { $gte: 60 } } } })`,
      filter: { is_public: true, skills: { $elemMatch: { skill_id: sk?._id ?? 1, trust: { $gte: 60 } } } }, projection: { _id: 1 } },
    name: { title: `Name search by word prefix "${text}"`, index: 'ix_name_tokens', kind: 'Multikey index on name_tokens (lower-case words of the name)',
      explain: 'MongoDB has no trigram index, so each name is stored as a list of lower-case words and every search word becomes an anchored prefix (^hass). Anchored prefixes can use the index; "contains" searches cannot.',
      query: `db.profiles.find({ is_public: true, $and: [${text.split(/\s+/).map((w) => `{ name_tokens: /^${w}/ }`).join(', ')}] })`, filter: nameFilter(text), projection: { full_name: 1 } },
    covered: { title: 'Covered query: usernames starting with "ay"', index: 'uq_username', kind: 'Covered query (answered from the index alone)',
      explain: 'When the projection asks only for fields that are inside the index, MongoDB never opens the documents at all: totalDocsExamined is 0.',
      query: `db.profiles.find({ username: /^ay/ }, { username: 1, _id: 0 })`, filter: { username: { $regex: '^ay' } }, projection: { username: 1, _id: 0 } },
  };
  const e = E[which] || E.profile;
  const withIndex = await measure(P, e.filter, e.projection, false);
  const withoutIndex = await measure(P, e.filter, e.projection, true);
  const stats = await H().db.command({ collStats: 'profiles' });
  const idx = (await P.indexes()).map((i) => ({ indexname: i.name, indexdef: JSON.stringify(i.key) + (i.unique ? ' unique' : '') + (i.partialFilterExpression ? ' partial' : ''), size: `${(stats.indexSizes[i.name] / 1048576).toFixed(1)} MB` }));
  const { filter, projection, ...pub } = e;
  res.json({ ...pub, sql: e.query, key: which, withIndex, withoutIndex, speedup: +(withoutIndex.executionMs / Math.max(withIndex.executionMs, 0.01)).toFixed(1),
             indexes: idx, tableSizes: { profiles: await P.estimatedDocumentCount(), users: await H().users.estimatedDocumentCount() } });
}));

// ------------------------------------------------------------------ TRANSACTIONS / ACID
const L = () => H().ledger;
const balances = async (session) => (await L().find({}, { session }).sort({ _id: 1 }).toArray()).map((x) => ({ id: x._id, label: x.label, balance: x.balance }));
const resetLedger = () => Promise.all([L().updateOne({ _id: 1 }, { $set: { balance: 1000, v: 1 } }), L().updateOne({ _id: 2 }, { $set: { balance: 500, v: 1 } })]);
r.post('/lab/reset', wrap(async (_req, res) => { await resetLedger(); res.json({ ok: true }); }));

r.post('/lab/transaction', wrap(async (req, res) => {
  const mode = req.body?.mode === 'naive' ? 'naive' : 'transaction';
  const amount = Math.max(1, Math.min(100000, Number(req.body?.amount) || 200));
  const crash = !!req.body?.crash;
  const steps = [];
  await resetLedger();
  const before = await balances();
  const debit = `db.lab_ledger.updateOne({ _id: 1 }, { $inc: { balance: -${amount} } })`;
  const credit = `db.lab_ledger.updateOne({ _id: 2 }, { $inc: { balance: ${amount} } })`;
  const run = async (cmd, note, filter, inc, session) => {
    try { await L().updateOne(filter, { $inc: { balance: inc } }, { session }); steps.push({ sql: cmd, note, ok: true }); return true; }
    catch (e) { steps.push({ sql: cmd, note: e.message, ok: false, code: e.code }); return false; }
  };
  if (mode === 'naive') {
    steps.push({ sql: '// no session, no transaction: every write is committed by itself', note: 'each statement is its own tiny transaction', ok: true });
    const a = await run(debit, 'Alice is debited and that is already permanent', { _id: 1 }, -amount);
    if (a && crash) steps.push({ sql: '// the server crashes here', note: 'step 2 never runs', ok: false });
    else if (a) await run(credit, 'Bob is credited', { _id: 2 }, amount);
  } else {
    const session = client.startSession();
    try {
      session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
      steps.push({ sql: 'session.startTransaction()', note: 'start a multi-document transaction', ok: true });
      let good = await run(debit, 'Alice is debited (invisible to everyone else for now)', { _id: 1 }, -amount, session);
      if (good && crash) { steps.push({ sql: '// the server crashes here', note: 'the transaction never reaches commitTransaction()', ok: false }); good = false; }
      else if (good) good = await run(credit, 'Bob is credited', { _id: 2 }, amount, session);
      if (good) { await session.commitTransaction(); steps.push({ sql: 'session.commitTransaction()', note: 'both changes become permanent together', ok: true }); }
      else { await session.abortTransaction(); steps.push({ sql: 'session.abortTransaction()', note: 'everything is undone, as if nothing happened', ok: true }); }
    } finally { await session.endSession(); }
  }
  const after = await balances();
  const total = (rows) => rows.reduce((s, x) => s + x.balance, 0);
  res.json({ mode, amount, crash, steps, before, after, totalBefore: total(before), totalAfter: total(after), consistent: total(before) === total(after) });
}));

// ------------------------------------------------------------------ LOCKING / CONCURRENCY CONTROL
r.post('/lab/locking', wrap(async (_req, res) => {
  const results = [];
  await resetLedger();
  const inc = (id) => `db.lab_ledger.updateOne({ _id: ${id} }, { $inc: { v: 1 } })`;
  const two = async (fn) => {
    const a = client.startSession(); const b = client.startSession();
    try { return await fn(a, b); } finally { for (const s of [a, b]) { if (s.inTransaction()) await s.abortTransaction().catch(() => {}); await s.endSession(); } }
  };
  const bump = (id, session) => L().updateOne({ _id: id }, { $inc: { v: 1 } }, { session });

  await two(async (a, b) => {
    a.startTransaction(); b.startTransaction();
    await bump(1, a);
    let outcome, ok = true;
    try { await bump(2, b); outcome = 'B updated the other document immediately'; } catch (e) { outcome = e.message; ok = false; }
    results.push({ title: 'Different documents', a: `session A (in a transaction): ${inc(1)}`, b: `session B (in a transaction): ${inc(2)}`, outcome, ok, expected: ok === true,
      why: 'MongoDB locks one DOCUMENT at a time, not a whole collection. Two writers on different documents never wait for each other.' });
  });

  await two(async (a, b) => {
    a.startTransaction(); b.startTransaction();
    await bump(1, a);
    let outcome, ok = true;
    const t0 = process.hrtime.bigint();
    try { await bump(1, b); outcome = 'B got in (unexpected)'; } catch (e) { ok = false; outcome = `B was refused at once after ${ms(t0).toFixed(0)} ms: ${e.codeName || 'WriteConflict'} (code ${e.code}), labelled TransientTransactionError`; }
    results.push({ title: 'Same document, two transactions', a: `session A (in a transaction): ${inc(1)}`, b: `session B (in a transaction): ${inc(1)}`, outcome, ok, expected: ok === false,
      why: 'The first writer owns the document. The second transaction does not wait: it fails fast and the driver is told to retry the whole transaction (this is the equivalent of NOWAIT).' });
  });

  await two(async (a) => {
    a.startTransaction(); await bump(1, a);
    const t0 = process.hrtime.bigint();
    const seen = await L().findOne({ _id: 1 });
    results.push({ title: 'A reader meets a writer', a: `session A (in a transaction): ${inc(1)}   (not committed yet)`, b: 'plain read: db.lab_ledger.findOne({ _id: 1 })',
      outcome: `B read the last committed version (v = ${seen.v}) in ${ms(t0).toFixed(1)} ms without waiting`, ok: true, expected: true,
      why: 'Readers never block writers and writers never block readers: a read sees the last committed version of the document (MVCC snapshot).' });
  });

  await two(async (a) => {
    a.startTransaction(); await bump(1, a);
    const t0 = process.hrtime.bigint();
    const waiting = L().updateOne({ _id: 1 }, { $inc: { v: 1 } }, { maxTimeMS: 8000 }).then(() => ms(t0));
    await sleep(700);
    await a.commitTransaction();
    const waited = await waiting;
    results.push({ title: 'A single write waits for a transaction', a: `session A (in a transaction): ${inc(1)}, then commit`, b: `plain write, no transaction: ${inc(1)}`,
      outcome: `B waited about ${Math.round(waited)} ms and continued the moment A committed`, ok: true, expected: true,
      why: 'A write outside a transaction is retried internally by the server until the document is free, so it simply waits (like a normal exclusive lock).' });
  });

  {
    await resetLedger();
    const doc = await L().findOne({ _id: 2 });
    const bothRead = doc.v;
    const w1 = await L().updateOne({ _id: 2, v: bothRead }, { $inc: { balance: 10, v: 1 } });
    const w2 = await L().updateOne({ _id: 2, v: bothRead }, { $inc: { balance: 10, v: 1 } });
    results.push({ title: 'Optimistic locking with a version field', a: `updateOne({ _id: 2, v: ${bothRead} }, { $inc: { balance: 10, v: 1 } })`, b: `updateOne({ _id: 2, v: ${bothRead} }, ...)   (same, now stale)`,
      outcome: `A matched ${w1.matchedCount} document, B matched ${w2.matchedCount}: B knows its copy was stale and must read again`, ok: w2.matchedCount === 0 ? false : true, expected: w2.matchedCount === 0 && w1.matchedCount === 1,
      why: 'No lock is held. Every update says "only if the version is still what I read". This is how the profile service avoids lost updates (field rev).' });
    await resetLedger();
  }
  res.json({ results });
}));

// ------------------------------------------------------------------ MVCC / ISOLATION
r.post('/lab/mvcc', wrap(async (_req, res) => {
  const out = {};
  const read = async (steps, who, session) => {
    const x = await L().findOne({ _id: 2 }, { session });
    steps.push({ who, sql: `db.lab_ledger.findOne({ _id: 2 })${session ? '   // inside A\'s transaction' : ''}`, result: `balance = ${x.balance}, version v = ${x.v}` });
  };
  const bWrites = async (steps) => { await L().updateOne({ _id: 2 }, { $inc: { balance: 100, v: 1 } }); steps.push({ who: 'B', sql: 'db.lab_ledger.updateOne({ _id: 2 }, { $inc: { balance: 100, v: 1 } })', result: 'B commits a NEW version of the document. A is not blocked.' }); };
  try {
    await resetLedger();
    {
      const steps = []; const a = client.startSession();
      try {
        a.startTransaction({ readConcern: { level: 'snapshot' } }); steps.push({ who: 'A', sql: 'session.startTransaction({ readConcern: { level: "snapshot" } })', result: 'A takes a snapshot of the database' });
        await read(steps, 'A', a); await bWrites(steps); await read(steps, 'A', a);
        await a.commitTransaction(); steps.push({ who: 'A', sql: 'session.commitTransaction()', result: 'A finishes' }); await read(steps, 'A');
      } finally { await a.endSession(); }
      out['SNAPSHOT (inside a transaction)'] = steps;
    }
    await resetLedger();
    {
      const steps = []; steps.push({ who: 'A', sql: '// no transaction: readConcern "local"', result: 'A just reads, no snapshot is held' });
      await read(steps, 'A'); await bWrites(steps); await read(steps, 'A');
      out['PLAIN READS (no transaction)'] = steps;
    }
  } finally { await resetLedger(); }
  res.json(out);
}));

// ------------------------------------------------------------------ JOURNAL / OPLOG / DURABILITY
const wtLog = async () => (await H().db.admin().command({ serverStatus: 1 })).wiredTiger?.log ?? {};
const lastOp = async () => { const [o] = await client.db('local').collection('oplog.rs').find({}, { projection: { ts: 1, op: 1, ns: 1 } }).sort({ $natural: -1 }).limit(1).toArray(); return o; };
r.post('/lab/wal', wrap(async (_req, res) => {
  const [b, ob] = [await wtLog(), await lastOp()];
  await L().updateOne({ _id: 1 }, { $inc: { v: 1 } }, { writeConcern: { w: 'majority', j: true } });        // returns only after the journal is flushed to disk
  const [a, oa] = [await wtLog(), await lastOp()];
  const key = 'log bytes written';
  const ss = await H().db.admin().command({ serverStatus: 1 });
  const tsText = (o) => `${o.ts.high ?? o.ts.t}:${o.ts.low ?? o.ts.i}  (${o.op} on ${o.ns})`;
  const settings = [
    { name: 'storage engine', setting: `${ss.storageEngine?.name} (persistent: ${ss.storageEngine?.persistent})` },
    { name: 'replica set', setting: `${ss.repl?.setName} (the oplog is a second, replayable log)` },
    { name: 'write concern used here', setting: '{ w: "majority", j: true }  (wait for journal flush)' },
    { name: 'journal commit interval', setting: 'about 100 ms between group flushes; j: true forces one now' },
    { name: 'checkpoints', setting: 'WiredTiger writes a full checkpoint about every 60 seconds' },
    { name: 'log bytes written (total)', setting: String(a[key] ?? 'n/a') },
  ];
  res.json({ before: tsText(ob), after: tsText(oa), bytes: Math.max(0, (a[key] ?? 0) - (b[key] ?? 0)), settings });
}));

// ------------------------------------------------------------------ SECURITY: real database users
const asUser = (user, pwd) => { const u = new URL(URI); u.username = user; u.password = pwd; u.searchParams.set('authSource', 'admin'); return new MongoClient(u.toString(), { serverSelectionTimeoutMS: 4000 }); };
r.post('/lab/security', wrap(async (_req, res) => {
  const out = [];
  const trial = async (title, who, pwd, cmd, why, shouldBlock, fn) => {
    const c = asUser(who, pwd);
    try { await c.connect(); const msg = await fn(c.db(DB_NAME)); out.push({ title, who, cmd, ok: !shouldBlock, blocked: false, msg: msg || 'Allowed.', why }); }
    catch (e) { out.push({ title, who, cmd, ok: shouldBlock, blocked: true, msg: `${e.codeName || 'Error'} (code ${e.code}): ${e.message.slice(0, 110)}`, why }); }
    finally { await c.close().catch(() => {}); }
  };
  await trial('Read the public view', 'sl_reader', 'skillledger_reader', 'db.public_profiles.findOne()', 'The reader role may only read the view, and the view hides private profiles and internal fields.', false,
    async (d) => { const x = await d.collection('public_profiles').findOne(); return `Allowed. Fields returned: ${Object.keys(x).length}. "embedding" present? ${'embedding' in x}.`; });
  await trial('Count private profiles through the view', 'sl_reader', 'skillledger_reader', 'db.public_profiles.countDocuments({ is_public: false })', 'The view is defined with $match: { is_public: true }, so private rows simply do not exist for this user.', false,
    async (d) => `Allowed, but the answer is ${await d.collection('public_profiles').countDocuments({ is_public: false })} private profiles.`);
  await trial('Read the real profiles collection', 'sl_reader', 'skillledger_reader', 'db.profiles.findOne()', 'The role has no privilege on the base collection.', true, (d) => d.collection('profiles').findOne());
  await trial('Write through the view', 'sl_reader', 'skillledger_reader', 'db.public_profiles.insertOne({ ... })', 'Views are read-only.', true, (d) => d.collection('public_profiles').insertOne({ x: 1 }));
  await trial('Read the audit log', 'sl_auditor', 'skillledger_auditor', 'db.audit_log.find().limit(1)', 'The auditor role has the find privilege on audit_log only.', false,
    async (d) => `Allowed. ${(await d.collection('audit_log').find().limit(3).toArray()).length} newest rows read.`);
  await trial('Edit the audit log', 'sl_auditor', 'skillledger_auditor', 'db.audit_log.updateOne(...)', 'No update privilege, and a capped collection also refuses growing or deleting documents.', true, (d) => d.collection('audit_log').updateOne({}, { $set: { actor: 'x' } }));
  await trial('Read user accounts', 'sl_auditor', 'skillledger_auditor', 'db.users.findOne()', 'Password hashes live in users; the auditor role cannot see them.', true, (d) => d.collection('users').findOne());
  await trial('Delete audit rows as the app', 'sl_app', 'skillledger_app', 'db.audit_log.deleteMany({})', 'Even the application user can only find and insert on audit_log: it is append-only.', true, (d) => d.collection('audit_log').deleteMany({}));
  res.json(out);
}));

export default r;
