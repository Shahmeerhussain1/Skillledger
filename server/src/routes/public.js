// Public / shared endpoints: profiles, search, endorsements, shortlist, catalogue, stats.
import { Router } from 'express';
import { asUser, query } from '../db.js';
import { requireAuth, wrap } from '../auth.js';

const r = Router();
const run = (req, fn) => asUser(req.user || null, fn);
const int = (v, d = null) => (Number.isInteger(+v) ? +v : d);

// ---- catalogue + landing numbers ----
r.get('/skills', wrap(async (req, res) => {
  const { rows } = await run(req, (c) => c.query('SELECT s.skill_id, s.name, sc.category_id, sc.name AS category FROM skill s JOIN skill_category sc USING (category_id) ORDER BY sc.category_id, s.name'));
  res.json(rows);
}));

let statsCache = { at: 0, data: null };
r.get('/stats', wrap(async (_req, res) => {
  if (Date.now() - statsCache.at > 60_000) { statsCache = { at: Date.now(), data: (await query('SELECT public_stats() AS s')).rows[0].s }; }
  res.json(statsCache.data);
}));

// ---- one profile (what you may see depends on your role; PostgreSQL decides) ----
async function profileByUsername(req, username) {
  return run(req, async (c) => {
    const id = (await c.query('SELECT user_id FROM student_profile WHERE username = $1', [username.toLowerCase()])).rows[0]?.user_id;
    if (!id) return null;
    const p = (await c.query('SELECT build_profile_json($1) AS p', [id])).rows[0].p;
    return p;
  });
}
r.get('/profiles/:username', wrap(async (req, res) => {
  const p = await profileByUsername(req, req.params.username);
  if (!p) return res.status(404).json({ error: 'No public profile with that username.' });
  res.json(p);
}));

// time travel for any profile you are allowed to see versions of (owner, recruiter, admin)
r.get('/profiles/:username/history', requireAuth('student', 'recruiter', 'admin'), wrap(async (req, res) => {
  const rows = await run(req, async (c) => {
    const id = (await c.query('SELECT user_id FROM student_profile WHERE username = $1', [req.params.username.toLowerCase()])).rows[0]?.user_id;
    if (!id) return null;
    return (await c.query(`SELECT history_id, lower(valid_during) AS valid_from, upper(valid_during) AS valid_to, reason,
        jsonb_array_length(snapshot->'skills') AS skills, snapshot->>'headline' AS headline, (snapshot->>'completeness')::int AS completeness
        FROM profile_history WHERE user_id = $1 ORDER BY lower(valid_during) DESC`, [id])).rows;
  });
  if (!rows) return res.status(404).json({ error: 'Profile not found.' });
  res.json(rows);
}));
r.get('/profiles/:username/as-of', requireAuth('student', 'recruiter', 'admin'), wrap(async (req, res) => {
  const at = new Date(String(req.query.at || ''));
  if (isNaN(at)) return res.status(400).json({ error: 'Give a valid date in ?at=' });
  const row = await run(req, async (c) => {
    const id = (await c.query('SELECT user_id FROM student_profile WHERE username = $1', [req.params.username.toLowerCase()])).rows[0]?.user_id;
    if (!id) return null;
    return (await c.query('SELECT history_id, lower(valid_during) AS valid_from, upper(valid_during) AS valid_to, snapshot FROM profile_history WHERE user_id = $1 AND valid_during @> $2::timestamptz', [id, at.toISOString()])).rows[0] || { none: true };
  });
  if (!row) return res.status(404).json({ error: 'Profile not found.' });
  if (row.none) return res.status(404).json({ error: 'No version existed at that moment.' });
  res.json(row);
}));

// ---- endorsements ----
r.post('/claims/:id/endorse', requireAuth('student', 'endorser'), wrap(async (req, res) => {
  const out = await run(req, (c) => c.query('SELECT endorse_claim($1, $2) AS trust', [int(req.params.id), req.body?.comment || null]));
  res.json({ ok: true, trust: out.rows[0].trust });
}));
r.delete('/endorsements/:id', requireAuth('student', 'endorser'), wrap(async (req, res) => {
  const { rowCount } = await run(req, (c) => c.query('DELETE FROM endorsement WHERE endorsement_id = $1', [int(req.params.id)]));
  res.json({ ok: rowCount > 0 });
}));

// ---- search: three modes, each backed by a different kind of index ----
r.get('/search', wrap(async (req, res) => {
  const mode = String(req.query.mode || 'ai');
  const q = String(req.query.q || '').trim().slice(0, 300);
  const limit = Math.min(48, int(req.query.limit, 24));
  if (!q) return res.json({ mode, ms: 0, results: [], interpreted: [] });
  const t0 = process.hrtime.bigint();
  const out = await run(req, async (c) => {
    if (mode === 'skill') return { rows: (await c.query('SELECT * FROM search_students_skill($1, $2, $3)', [q, Number(req.query.min_trust) || 0, limit])).rows };
    if (mode === 'name') return { rows: (await c.query('SELECT * FROM search_students_name($1, $2)', [q, limit])).rows };
    const rows = (await c.query('SELECT * FROM search_students_ai($1, $2)', [q, limit])).rows;
    const interpreted = (await c.query(`SELECT sc.name FROM unnest(embed_query($1)) WITH ORDINALITY AS t(x, i) JOIN skill_category sc ON sc.category_id = t.i WHERE t.x > 0 ORDER BY t.x DESC`, [q])).rows.map((x) => x.name);
    return { rows, interpreted };
  });
  res.json({ mode, ms: Number(process.hrtime.bigint() - t0) / 1e6, results: out.rows, interpreted: out.interpreted || [] });
}));

// ---- recruiter shortlist ----
r.get('/shortlist', requireAuth('recruiter'), wrap(async (req, res) => {
  const { rows } = await run(req, (c) => c.query(`SELECT s.student_id, p.username, u.full_name, p.headline, p.university, s.note, s.created_at
    FROM shortlist s JOIN student_profile p ON p.user_id = s.student_id JOIN app_user u ON u.user_id = s.student_id ORDER BY s.created_at DESC`));
  res.json(rows);
}));
r.post('/shortlist', requireAuth('recruiter'), wrap(async (req, res) => {
  await run(req, (c) => c.query('INSERT INTO shortlist (recruiter_id, student_id, note) VALUES (app_uid(), $1, $2) ON CONFLICT (recruiter_id, student_id) DO UPDATE SET note = EXCLUDED.note', [int(req.body?.student_id), req.body?.note || null]));
  res.json({ ok: true });
}));
r.delete('/shortlist/:studentId', requireAuth('recruiter'), wrap(async (req, res) => {
  await run(req, (c) => c.query('DELETE FROM shortlist WHERE student_id = $1', [int(req.params.studentId)]));
  res.json({ ok: true });
}));

export default r;
