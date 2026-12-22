// Everything a student does to THEIR OWN profile. The user id always comes from the signed token,
// never from the request, so a student can only ever touch their own document.
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { H, oid, httpErr } from '../db.js';
import { requireAuth, wrap } from '../auth.js';
import { EVIDENCE_TYPES } from '../lib/scoring.js';
import { mutateProfile, getProfile, ensureSkill, newClaim, jobMatch, toApi } from '../lib/profiles.js';

const r = Router();
r.use('/me', requireAuth('student'));
const me = (req) => oid(req.user.id);
const str = (v, n = 600) => (v === '' || v == null ? null : String(v).slice(0, n));
const findClaim = (p, id) => { const c = p.skills.find((s) => s.claim_id.equals(oid(id) || new ObjectId())); if (!c) throw httpErr(404, 'Skill not found.'); return c; };

r.get('/me/profile', wrap(async (req, res) => res.json(await getProfile(me(req)))));

r.patch('/me/profile', wrap(async (req, res) => {
  const b = req.body || {};
  const fields = ['headline', 'bio', 'university', 'theme', 'is_public', 'settings', 'location'].filter((k) => k in b);
  if (!fields.length) return res.status(400).json({ error: 'Nothing to update.' });
  res.json(await mutateProfile(me(req), 'profile updated', me(req), (p) => {
    for (const k of ['headline', 'bio', 'university', 'theme']) if (k in b) p[k] = str(b[k]);
    if ('is_public' in b) p.is_public = !!b.is_public;
    if (b.settings && typeof b.settings === 'object') p.settings = { ...p.settings, ...b.settings };       // merge, do not replace
    if (b.location) p.location = { city: str(b.location.city, 80), country: str(b.location.country, 80) };
  }));
}));

// ---- skill claims ----
r.post('/me/claims', wrap(async (req, res) => {
  const { skill_id, skill_name, category_id, level = 3 } = req.body || {};
  const lv = Number(level);
  if (!(lv >= 1 && lv <= 5)) throw httpErr(400, 'Level must be between 1 and 5.');
  let skill = Number.isInteger(+skill_id) && skill_id != null ? await H().skills.findOne({ _id: +skill_id }) : null;
  if (!skill) {
    if (!skill_name || !Number.isInteger(+category_id)) throw httpErr(400, 'Pick a skill or type a new one with a category.');
    skill = await ensureSkill(skill_name, +category_id);
  }
  const claim = newClaim(skill, Math.round(lv));
  await mutateProfile(me(req), `skill added: ${skill.name}`, me(req), (p) => {
    if (p.skills.some((s) => s.skill_id === skill._id)) throw httpErr(409, 'You already claimed this skill.');
    p.skills.push(claim);
  });
  res.json({ claim_id: claim.claim_id });
}));
r.patch('/me/claims/:id', wrap(async (req, res) => {
  const lv = Number(req.body?.level);
  if (!(lv >= 1 && lv <= 5)) throw httpErr(400, 'Level must be between 1 and 5.');
  await mutateProfile(me(req), 'skill level changed', me(req), (p) => { findClaim(p, req.params.id).level = Math.round(lv); });
  res.json({ ok: true });
}));
r.delete('/me/claims/:id', wrap(async (req, res) => {
  const out = await mutateProfile(me(req), 'skill removed', me(req), (p) => { const n = p.skills.length; p.skills = p.skills.filter((s) => !s.claim_id.equals(oid(req.params.id) || new ObjectId())); return n !== p.skills.length; });
  res.json({ ok: out });
}));

// ---- evidence ----
r.post('/me/claims/:id/evidence', wrap(async (req, res) => {
  const { type = 'other', title, url } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Give the evidence a title.' });
  if (!EVIDENCE_TYPES.includes(type)) return res.status(400).json({ error: `Type must be one of: ${EVIDENCE_TYPES.join(', ')}.` });
  const ev = { evidence_id: new ObjectId(), type, title: String(title).slice(0, 200), url: str(url, 500) };
  const trust = await mutateProfile(me(req), 'evidence added', me(req), (p) => { const c = findClaim(p, req.params.id); c.evidence.push(ev); return c; });
  res.json({ evidence_id: ev.evidence_id, trust: trust.trust ?? undefined });
}));
r.delete('/me/evidence/:id', wrap(async (req, res) => {
  const id = oid(req.params.id) || new ObjectId();
  const out = await mutateProfile(me(req), 'evidence removed', me(req), (p) => { let hit = false; for (const s of p.skills) { const n = s.evidence.length; s.evidence = s.evidence.filter((e) => !e.evidence_id.equals(id)); hit ||= n !== s.evidence.length; } return hit; });
  res.json({ ok: out });
}));

// ---- projects and education / experience ----
r.post('/me/projects', wrap(async (req, res) => {
  const { title, description, url, tech = [] } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Give the project a title.' });
  const doc = { project_id: new ObjectId(), title: String(title).slice(0, 200), description: str(description, 1000), url: str(url, 500),
    tech: (Array.isArray(tech) ? tech : String(tech).split(',')).map((s) => String(s).trim()).filter(Boolean).slice(0, 12) };
  await mutateProfile(me(req), 'project added', me(req), (p) => { p.projects.push(doc); });
  res.json({ project_id: doc.project_id });
}));
r.delete('/me/projects/:id', wrap(async (req, res) => {
  const id = oid(req.params.id) || new ObjectId();
  res.json({ ok: await mutateProfile(me(req), 'project removed', me(req), (p) => { const n = p.projects.length; p.projects = p.projects.filter((x) => !x.project_id.equals(id)); return n !== p.projects.length; }) });
}));
r.post('/me/items', wrap(async (req, res) => {
  const { kind = 'experience', title, organization, start_date, end_date, details } = req.body || {};
  if (!title) return res.status(400).json({ error: 'Give it a title.' });
  if (!['education', 'experience'].includes(kind)) return res.status(400).json({ error: 'Kind must be education or experience.' });
  const doc = { item_id: new ObjectId(), kind, title: String(title).slice(0, 200), organization: str(organization, 200), start_date: str(start_date, 10), end_date: str(end_date, 10), details: str(details, 1000) };
  await mutateProfile(me(req), 'item added', me(req), (p) => { p.items.push(doc); });
  res.json({ item_id: doc.item_id });
}));
r.delete('/me/items/:id', wrap(async (req, res) => {
  const id = oid(req.params.id) || new ObjectId();
  res.json({ ok: await mutateProfile(me(req), 'item removed', me(req), (p) => { const n = p.items.length; p.items = p.items.filter((x) => !x.item_id.equals(id)); return n !== p.items.length; }) });
}));

// ---- time travel ----
export const historyRow = (h) => ({ history_id: h._id, valid_from: h.valid_from, valid_to: h.valid_to, reason: h.reason,
  skills: h.snapshot.skills.length, headline: h.snapshot.headline ?? null, completeness: h.snapshot.completeness });
r.get('/me/history', wrap(async (req, res) => {
  res.json((await H().history.find({ user_id: me(req) }).sort({ valid_from: -1 }).toArray()).map(historyRow));
}));
r.get('/me/history/:id', wrap(async (req, res) => {
  const h = await H().history.findOne({ _id: oid(req.params.id), user_id: me(req) });
  if (!h) return res.status(404).json({ error: 'Version not found.' });
  res.json({ history_id: h._id, valid_from: h.valid_from, valid_to: h.valid_to, snapshot: h.snapshot });
}));
r.post('/me/history/:id/restore', wrap(async (req, res) => {
  const h = await H().history.findOne({ _id: oid(req.params.id), user_id: me(req) });
  if (!h) return res.status(404).json({ error: 'Version not found.' });
  const s = h.snapshot;
  res.json(await mutateProfile(me(req), 'restored an older version', me(req), async (p) => {
    for (const k of ['headline', 'bio', 'university', 'theme']) p[k] = s[k] ?? null;
    p.settings = s.settings ?? p.settings;
    for (const old of s.skills) {
      const c = p.skills.find((x) => x.skill_id === old.skill_id);
      if (c) c.level = old.level; else p.skills.push({ ...old, evidence: old.evidence || [], endorsements: (old.endorsements || []).map((e) => ({ ...e, at: new Date() })) });
    }
  }));
}));

// ---- job match ----
r.post('/me/job-match', wrap(async (req, res) => {
  const text = String(req.body?.text || '').slice(0, 8000);
  if (text.trim().length < 5) return res.status(400).json({ error: 'Paste a job description first.' });
  const rows = await jobMatch(await H().profiles.findOne({ _id: me(req) }), text);
  const have = rows.filter((x) => x.has_skill).length;
  res.json({ required: rows.length, matched: have, percent: rows.length ? Math.round((have / rows.length) * 100) : 0, skills: rows });
}));

export default r;
