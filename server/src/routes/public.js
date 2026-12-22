// Public / shared endpoints: profiles, search, endorsements, shortlist, catalogue, stats.
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import { H, oid, httpErr } from '../db.js';
import { requireAuth, wrap } from '../auth.js';
import { mutateProfile, toApi, embedQuery } from '../lib/profiles.js';
import { tokens } from '../lib/scoring.js';
import { historyRow } from './me.js';

const r = Router();
const int = (v, d = null) => (Number.isInteger(+v) && v !== '' && v != null ? +v : d);
const canSee = (p, u) => p.is_public || (u && (u.role === 'admin' || u.id === String(p._id)));   // "row-level security", done in the API layer

r.get('/skills', wrap(async (_req, res) => {
  const rows = await H().skills.find().sort({ category_id: 1, name: 1 }).toArray();
  res.json(rows.map((s) => ({ skill_id: s._id, name: s.name, category_id: s.category_id, category: s.category })));
}));

let statsCache = { at: 0, data: null };
r.get('/stats', wrap(async (_req, res) => {
  if (Date.now() - statsCache.at > 60_000) {
    const [agg] = await H().profiles.aggregate([{ $group: { _id: null, students: { $sum: 1 }, skills: { $sum: { $size: '$skills' } },
      evidence: { $sum: { $reduce: { input: '$skills', initialValue: 0, in: { $add: ['$$value', { $size: '$$this.evidence' }] } } } },
      endorsements: { $sum: { $reduce: { input: '$skills', initialValue: 0, in: { $add: ['$$value', { $size: '$$this.endorsements' }] } } } } } }]).toArray();
    const teachers = await H().users.countDocuments({ role: 'endorser' });
    statsCache = { at: Date.now(), data: { students: agg?.students || 0, skills: agg?.skills || 0, evidence: agg?.evidence || 0, endorsements: agg?.endorsements || 0, teachers } };
  }
  res.json(statsCache.data);
}));

async function byUsername(req) {
  const p = await H().profiles.findOne({ username: String(req.params.username).toLowerCase() });
  if (!p || !canSee(p, req.user)) return null;
  return p;
}
r.get('/profiles/:username', wrap(async (req, res) => {
  const p = await byUsername(req);
  if (!p) return res.status(404).json({ error: 'No public profile with that username.' });
  res.json(toApi(p));
}));

// time travel for any profile you may see (owner, recruiter, admin)
r.get('/profiles/:username/history', requireAuth('student', 'recruiter', 'admin'), wrap(async (req, res) => {
  const p = await byUsername(req);
  if (!p) return res.status(404).json({ error: 'Profile not found.' });
  res.json((await H().history.find({ user_id: p._id }).sort({ valid_from: -1 }).toArray()).map(historyRow));
}));
r.get('/profiles/:username/as-of', requireAuth('student', 'recruiter', 'admin'), wrap(async (req, res) => {
  const at = new Date(String(req.query.at || ''));
  if (isNaN(at)) return res.status(400).json({ error: 'Give a valid date in ?at=' });
  const p = await byUsername(req);
  if (!p) return res.status(404).json({ error: 'Profile not found.' });
  const h = await H().history.findOne({ user_id: p._id, valid_from: { $lte: at }, $or: [{ valid_to: null }, { valid_to: { $gt: at } }] });
  if (!h) return res.status(404).json({ error: 'No version existed at that moment.' });
  res.json({ history_id: h._id, valid_from: h.valid_from, valid_to: h.valid_to, snapshot: h.snapshot });
}));

// ---- endorsements ----
r.post('/claims/:id/endorse', requireAuth('student', 'endorser'), wrap(async (req, res) => {
  const claimId = oid(req.params.id);
  const owner = claimId && await H().profiles.findOne({ 'skills.claim_id': claimId }, { projection: { _id: 1, is_public: 1 } });
  if (!owner) throw httpErr(404, 'Skill claim not found.');
  const me = oid(req.user.id);
  if (owner._id.equals(me)) throw httpErr(403, 'You cannot endorse your own skill.');
  if (!owner.is_public) throw httpErr(403, 'This profile is private.');
  const comment = String(req.body?.comment || '').trim().slice(0, 300) || null;
  const trust = await mutateProfile(owner._id, 'endorsement added', me, (p) => {
    const c = p.skills.find((s) => s.claim_id.equals(claimId));
    if (!c) throw httpErr(404, 'Skill claim not found.');
    if (c.endorsements.some((e) => e.by_id.equals(me))) throw httpErr(409, 'You already endorsed this skill.');
    c.endorsements.push({ endorsement_id: new ObjectId(), by_id: me, by: req.user.name, comment, at: new Date() });
    return c;
  });
  res.json({ ok: true, trust: trust.trust });
}));
r.delete('/endorsements/:id', requireAuth('student', 'endorser'), wrap(async (req, res) => {
  const id = oid(req.params.id); const me = oid(req.user.id);
  const owner = id && await H().profiles.findOne({ 'skills.endorsements.endorsement_id': id }, { projection: { _id: 1 } });
  if (!owner) return res.json({ ok: false });
  const ok = await mutateProfile(owner._id, 'endorsement removed', me, (p) => {
    let hit = false;
    for (const s of p.skills) { const n = s.endorsements.length; s.endorsements = s.endorsements.filter((e) => !(e.endorsement_id.equals(id) && e.by_id.equals(me))); hit ||= n !== s.endorsements.length; }
    return hit;
  });
  res.json({ ok });
}));

// ---- search: three modes, each backed by a different kind of index ----
const card = { user_id: '$_id', full_name: 1, username: 1, headline: 1, university: 1, _id: 0 };
const SIM = (qv) => ({ $multiply: [
  { $reduce: { input: { $range: [0, 16] }, initialValue: 0, in: { $add: ['$$value', { $multiply: [{ $arrayElemAt: ['$embedding', '$$this'] }, { $arrayElemAt: [qv, '$$this'] }] }] } } },
  { $add: [0.75, { $multiply: [0.25, { $min: [1, { $divide: ['$strength', 40] }] }] }] }] });

export async function searchAi(q, limit) {
  const { qv, skillIds, skillNames, words } = await embedQuery(q);
  const mx = Math.max(...qv);
  const dims = mx > 0 ? qv.map((x, i) => (x >= 0.5 * mx ? i + 1 : 0)).filter(Boolean) : [];
  const cats = await H().categories.find().toArray();
  const catNames = qv.map((x, i) => [x, i + 1]).filter(([x]) => x > 0).sort((a, b) => b[0] - a[0]).map(([, c]) => cats.find((k) => k._id === c)?.name);
  if (!dims.length && !skillIds.length) return textFallback(words, limit);
  const hasSkills = skillIds.length > 0;
  // how well does this person cover the NAMED skills? each one counts 0.5 for having it + up to 0.3 for level + up to 0.2 for trust
  const matched = { $filter: { input: '$skills', cond: { $in: ['$$this.skill_id', skillIds] } } };
  const skillScore = { $min: [1, { $divide: [{ $sum: { $map: { input: '$m', as: 's', in: { $add: [0.5, { $multiply: [0.3, { $divide: ['$$s.level', 5] }] }, { $multiply: [0.2, { $divide: ['$$s.trust', 100] }] }] } } } }, skillIds.length || 1] }] };
  const rows = await H().profiles.aggregate([
    { $match: { is_public: true, $or: [...(dims.length ? [{ concepts: { $in: dims } }] : []), ...(hasSkills ? [{ 'skills.skill_id': { $in: skillIds } }] : [])] } },   // two multikey indexes
    { $addFields: { m: matched, sim: SIM(qv) } },                                                  // cosine similarity inside the database
    { $addFields: { score: hasSkills ? { $add: [{ $multiply: [0.35, '$sim'] }, { $multiply: [0.65, skillScore] }] } : '$sim' } },
    { $sort: { score: -1, _id: 1 } }, { $limit: limit },
    { $project: { ...card, score: 1, top_skills: { $slice: [{ $concatArrays: [{ $map: { input: '$m', as: 's', in: '$$s.skill' } },
      { $map: { input: { $slice: [{ $sortArray: { input: { $filter: { input: '$skills', cond: { $not: [{ $in: ['$$this.skill_id', skillIds] }] } } }, sortBy: { trust: -1, level: -1 } } }, 5] }, as: 's', in: '$$s.skill' } }] }, 5] } } },
  ]).toArray();
  return { rows, interpreted: [...skillNames, ...catNames] };
}
/** Nothing in the dictionary matched: look for the words in headlines, bios and skill names instead of returning nothing. */
async function textFallback(words, limit) {
  const ws = words.filter((w) => w.length >= 3).slice(0, 4);
  if (!ws.length) return { rows: [], interpreted: [] };
  const re = (w) => new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const rows = await H().profiles.aggregate([
    { $match: { is_public: true, $and: ws.map((w) => ({ $or: [{ headline: re(w) }, { bio: re(w) }, { 'skills.skill': re(w) }] })) } },
    { $sort: { strength: -1, _id: 1 } }, { $limit: limit },
    { $project: { ...card, top_skills: { $map: { input: { $slice: [{ $sortArray: { input: '$skills', sortBy: { trust: -1, level: -1 } } }, 5] }, as: 's', in: '$$s.skill' } } } },
  ]).toArray();
  return { rows, interpreted: [`text match: ${ws.join(', ')}`] };
}
export async function searchSkill(q, minTrust, limit) {
  const skill = await H().skills.findOne({ name_lc: q.toLowerCase() });
  if (!skill) return { rows: [] };
  const rows = await H().profiles.aggregate([
    { $match: { is_public: true, skills: { $elemMatch: { skill_id: skill._id, trust: { $gte: minTrust } } } } },
    { $addFields: { m: { $first: { $filter: { input: '$skills', cond: { $eq: ['$$this.skill_id', skill._id] } } } } } },
    { $sort: { 'm.trust': -1, 'm.level': -1, _id: 1 } }, { $limit: limit },
    { $project: { ...card, level: '$m.level', trust_score: '$m.trust' } },
  ]).toArray();
  return { rows };
}
export const nameFilter = (q) => {
  const words = tokens(q.replace(/[^a-z0-9 ]/gi, ' ')).filter(Boolean);
  return { is_public: true, $and: words.map((w) => ({ name_tokens: { $regex: `^${w.replace(/[.+*?^${}()|[\]\\]/g, '\\$&')}` } })) };
};
export async function searchName(q, limit) {
  if (!tokens(q).length) return { rows: [] };
  const rows = await H().profiles.find(nameFilter(q)).sort({ name_lc: 1, _id: 1 }).limit(limit).project(card).toArray();
  return { rows };
}

r.get('/search', wrap(async (req, res) => {
  const mode = String(req.query.mode || 'ai');
  const q = String(req.query.q || '').trim().slice(0, 300);
  const limit = Math.min(48, int(req.query.limit, 24));
  if (!q) return res.json({ mode, ms: 0, results: [], interpreted: [] });
  const t0 = process.hrtime.bigint();
  const out = mode === 'skill' ? await searchSkill(q, Number(req.query.min_trust) || 0, limit) : mode === 'name' ? await searchName(q, limit) : await searchAi(q, limit);
  res.json({ mode, ms: Number(process.hrtime.bigint() - t0) / 1e6, results: out.rows, interpreted: out.interpreted || [] });
}));

// ---- recruiter shortlist (every query is filtered by the recruiter id from the token) ----
r.get('/shortlist', requireAuth('recruiter'), wrap(async (req, res) => {
  res.json(await H().shortlists.aggregate([
    { $match: { recruiter_id: oid(req.user.id) } },
    { $lookup: { from: 'profiles', localField: 'student_id', foreignField: '_id', as: 'p' } }, { $unwind: '$p' },                  // a join
    { $sort: { created_at: -1 } },
    { $project: { _id: 0, student_id: 1, username: '$p.username', full_name: '$p.full_name', headline: '$p.headline', university: '$p.university', note: 1, created_at: 1 } },
  ]).toArray());
}));
r.post('/shortlist', requireAuth('recruiter'), wrap(async (req, res) => {
  const sid = oid(req.body?.student_id);
  const p = sid && await H().profiles.findOne({ _id: sid }, { projection: { is_public: 1 } });
  if (!p || !p.is_public) throw httpErr(404, 'Student not found.');
  await H().shortlists.updateOne({ recruiter_id: oid(req.user.id), student_id: sid }, { $set: { note: req.body?.note || null }, $setOnInsert: { created_at: new Date() } }, { upsert: true });
  res.json({ ok: true });
}));
r.delete('/shortlist/:studentId', requireAuth('recruiter'), wrap(async (req, res) => {
  await H().shortlists.deleteOne({ recruiter_id: oid(req.user.id), student_id: oid(req.params.studentId) });
  res.json({ ok: true });
}));

export default r;
