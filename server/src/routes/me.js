// Everything a student does to THEIR OWN profile.  Each call runs as role sl_student,
// so PostgreSQL itself (grants + row-level security) enforces "own rows only".
import { Router } from 'express';
import { asUser } from '../db.js';
import { requireAuth, wrap } from '../auth.js';

const r = Router();
r.use('/me', requireAuth('student'));
const run = (req, fn) => asUser(req.user, fn);
const int = (v) => (Number.isInteger(+v) ? +v : null);

r.get('/me/profile', wrap(async (req, res) => {
  const { rows } = await run(req, (c) => c.query('SELECT build_profile_json(app_uid()) AS p'));
  res.json(rows[0].p);
}));

r.patch('/me/profile', wrap(async (req, res) => {
  const b = req.body || {};
  const sets = []; const vals = [];
  const add = (col, expr, v) => { vals.push(v); sets.push(`${col} = ${expr.replace('?', '$' + vals.length)}`); };
  for (const col of ['headline', 'bio', 'university', 'theme']) if (col in b) add(col, '?', b[col] === '' ? null : String(b[col]).slice(0, 600));
  if ('is_public' in b) add('is_public', '?', !!b.is_public);
  if (b.settings && typeof b.settings === 'object') add('settings', 'settings || ?::jsonb', JSON.stringify(b.settings));   // merge, do not replace
  if (b.location) { vals.push(b.location.city || null, b.location.country || null); sets.push(`location = ROW($${vals.length - 1}, $${vals.length})::geo_location`); }
  if (!sets.length) return res.status(400).json({ error: 'Nothing to update.' });
  await run(req, (c) => c.query(`UPDATE student_profile SET ${sets.join(', ')} WHERE user_id = app_uid()`, vals));
  const { rows } = await run(req, (c) => c.query('SELECT build_profile_json(app_uid()) AS p'));
  res.json(rows[0].p);
}));

// ---- skill claims ----
r.post('/me/claims', wrap(async (req, res) => {
  const { skill_id, skill_name, category_id, level = 3 } = req.body || {};
  const out = await run(req, async (c) => {
    let sid = int(skill_id);
    if (!sid) {
      if (!skill_name || !int(category_id)) { const e = new Error('Pick a skill or type a new one with a category.'); e.status = 400; throw e; }
      sid = (await c.query('SELECT ensure_skill($1, $2) AS id', [skill_name, int(category_id)])).rows[0].id;
    }
    return (await c.query('INSERT INTO skill_claim (user_id, skill_id, level) VALUES (app_uid(), $1, $2) RETURNING claim_id', [sid, level])).rows[0];
  });
  res.json(out);
}));
r.patch('/me/claims/:id', wrap(async (req, res) => {
  const { rowCount } = await run(req, (c) => c.query('UPDATE skill_claim SET level = $1 WHERE claim_id = $2', [req.body.level, int(req.params.id)]));
  if (!rowCount) return res.status(404).json({ error: 'Skill not found.' });
  res.json({ ok: true });
}));
r.delete('/me/claims/:id', wrap(async (req, res) => {
  const { rowCount } = await run(req, (c) => c.query('DELETE FROM skill_claim WHERE claim_id = $1', [int(req.params.id)]));
  res.json({ ok: rowCount > 0 });
}));

// ---- evidence ----
r.post('/me/claims/:id/evidence', wrap(async (req, res) => {
  const { type = 'other', title, url } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Give the evidence a title.' });
  const { rows } = await run(req, (c) => c.query(
    'INSERT INTO evidence (claim_id, type, title, url) VALUES ($1, $2::evidence_type, $3, $4) RETURNING evidence_id, (SELECT trust_score FROM skill_claim WHERE claim_id = $1) AS trust',
    [int(req.params.id), type, title, url || null]));
  const { rows: t } = await run(req, (c) => c.query('SELECT trust_score FROM skill_claim WHERE claim_id = $1', [int(req.params.id)]));
  res.json({ evidence_id: rows[0].evidence_id, trust: t[0]?.trust_score });
}));
r.delete('/me/evidence/:id', wrap(async (req, res) => {
  const { rowCount } = await run(req, (c) => c.query('DELETE FROM evidence WHERE evidence_id = $1', [int(req.params.id)]));
  res.json({ ok: rowCount > 0 });
}));

// ---- projects and education / experience ----
r.post('/me/projects', wrap(async (req, res) => {
  const { title, description, url, tech = [] } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Give the project a title.' });
  const { rows } = await run(req, (c) => c.query(
    'INSERT INTO project (user_id, title, description, url, tech) VALUES (app_uid(), $1, $2, $3, $4) RETURNING project_id',
    [title, description || null, url || null, Array.isArray(tech) ? tech : String(tech).split(',').map((s) => s.trim()).filter(Boolean)]));
  res.json(rows[0]);
}));
r.delete('/me/projects/:id', wrap(async (req, res) => {
  const { rowCount } = await run(req, (c) => c.query('DELETE FROM project WHERE project_id = $1', [int(req.params.id)]));
  res.json({ ok: rowCount > 0 });
}));
r.post('/me/items', wrap(async (req, res) => {
  const { kind = 'experience', title, organization, start_date, end_date, details } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Give it a title.' });
  const { rows } = await run(req, (c) => c.query(
    'INSERT INTO profile_item (user_id, kind, title, organization, start_date, end_date, details) VALUES (app_uid(), $1::item_kind, $2, $3, $4, $5, $6) RETURNING item_id',
    [kind, title, organization || null, start_date || null, end_date || null, details || null]));
  res.json(rows[0]);
}));
r.delete('/me/items/:id', wrap(async (req, res) => {
  const { rowCount } = await run(req, (c) => c.query('DELETE FROM profile_item WHERE item_id = $1', [int(req.params.id)]));
  res.json({ ok: rowCount > 0 });
}));

// ---- time travel ----
const HISTORY_SQL = `SELECT history_id, lower(valid_during) AS valid_from, upper(valid_during) AS valid_to, reason,
  jsonb_array_length(snapshot->'skills') AS skills, snapshot->>'headline' AS headline, (snapshot->>'completeness')::int AS completeness
  FROM profile_history WHERE user_id = $1 ORDER BY lower(valid_during) DESC`;
r.get('/me/history', wrap(async (req, res) => {
  const { rows } = await run(req, (c) => c.query(HISTORY_SQL, [req.user.id]));
  res.json(rows);
}));
r.get('/me/history/:id', wrap(async (req, res) => {
  const { rows } = await run(req, (c) => c.query('SELECT history_id, lower(valid_during) AS valid_from, upper(valid_during) AS valid_to, snapshot FROM profile_history WHERE history_id = $1', [int(req.params.id)]));
  if (!rows[0]) return res.status(404).json({ error: 'Version not found.' });
  res.json(rows[0]);
}));
r.post('/me/history/:id/restore', wrap(async (req, res) => {
  await run(req, (c) => c.query('SELECT restore_profile($1)', [int(req.params.id)]));
  const { rows } = await run(req, (c) => c.query('SELECT build_profile_json(app_uid()) AS p'));
  res.json(rows[0].p);
}));

// ---- job match ----
r.post('/me/job-match', wrap(async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 8000);
  if (text.trim().length < 5) return res.status(400).json({ error: 'Paste a job description first.' });
  const { rows } = await run(req, (c) => c.query('SELECT * FROM job_match(app_uid(), $1)', [text]));
  const have = rows.filter((x) => x.has_skill).length;
  res.json({ required: rows.length, matched: have, percent: rows.length ? Math.round((have / rows.length) * 100) : 0, skills: rows });
}));

export default r;
