// Profile service: everything that changes a profile goes through mutateProfile().
// One profile = ONE document (skills, evidence, endorsements, projects, items are embedded),
// so a change is a single atomic write. The transaction also covers the history snapshot.
import { ObjectId } from 'mongodb';
import { H, withTxn, httpErr } from '../db.js';
import { recompute, normalize, tokens } from './scoring.js';

const keep = ({ embedding, concepts, strength, rev, last_change, name_lc, name_tokens, ...rest }) => rest;

/** Document -> the JSON shape the React app expects. */
export function toApi(p) {
  const { _id, skills, ...rest } = keep(p);
  return {
    user_id: _id, ...rest,
    skills: [...skills].sort((a, b) => b.trust - a.trust || b.level - a.level || a.skill.localeCompare(b.skill))
      .map((s) => ({ ...s, endorsements: s.endorsements.map(({ at, ...e }) => e) })),
  };
}

const snapshotOf = (p) => { const { _id, ...rest } = toApi(p); return { user_id: _id, ...rest }; };

async function writeSnapshot(p, reason, session) {
  const { history } = H(); const now = new Date();
  await history.updateOne({ user_id: p._id, valid_to: null }, { $set: { valid_to: now } }, { session });       // close the old version
  await history.insertOne({ user_id: p._id, snapshot: snapshotOf(p), valid_from: now, valid_to: null, reason }, { session }); // open the new one
}

/**
 * Read -> change in memory -> recompute derived fields -> write back with an optimistic version check (rev),
 * all in one transaction. If another request changed the profile meanwhile, the rev check fails and we retry.
 */
export async function mutateProfile(userId, reason, actorId, fn) {
  const { profiles } = H();
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      return await withTxn(async (session) => {
        const p = await profiles.findOne({ _id: userId }, { session });
        if (!p) throw httpErr(404, 'Profile not found.');
        const result = await fn(p, session);
        recompute(p);
        const before = p.rev; p.rev = before + 1; p.updated_at = new Date(); p.last_change = { actor: actorId, reason };
        const r = await profiles.replaceOne({ _id: userId, rev: before }, p, { session });
        if (!r.matchedCount) throw Object.assign(new Error('rev conflict'), { rev: true });
        await writeSnapshot(p, reason, session);
        return result ?? toApi(p);
      });
    } catch (e) { if (e.rev) continue; throw e; }
  }
  throw httpErr(409, 'Too many people are editing this profile right now. Please try again.');
}

export const getProfile = async (userId) => { const p = await H().profiles.findOne({ _id: userId }); return p ? toApi(p) : null; };

// ---- skills catalogue ----
export async function ensureSkill(name, categoryId) {
  const { skills, aliases, counters, categories } = H();
  const lc = String(name).trim().toLowerCase();
  if (lc.length < 2 || lc.length > 60) throw httpErr(400, 'Skill names need 2 to 60 characters.');
  const found = await skills.findOne({ name_lc: lc });
  if (found) return found;
  const cat = await categories.findOne({ _id: categoryId });
  if (!cat) throw httpErr(400, 'Unknown category.');
  const { seq } = await counters.findOneAndUpdate({ _id: 'skill_id' }, { $inc: { seq: 1 } }, { returnDocument: 'after', upsert: true });   // atomic counter = sequence
  const doc = { _id: seq, name: String(name).trim(), name_lc: lc, category_id: cat._id, category: cat.name };
  try { await skills.insertOne(doc); } catch (e) { if (e.code === 11000) return skills.findOne({ name_lc: lc }); throw e; }
  await aliases.insertOne({ alias: lc, category_id: cat._id, skill_id: seq, weight: 2 }).catch(() => {});
  return doc;
}

export function newClaim(skill, level) {
  return { claim_id: new ObjectId(), skill_id: skill._id, skill: skill.name, category_id: skill.category_id, category: skill.category, level, trust: 0, evidence: [], endorsements: [] };
}

// ---- AI search helpers ----
const STOP = new Set('a an and are as at be but by can could do does for from get has have i in is it its looking me my need needs of on or our person people someone somebody student students that the their them they this to want we who will with would you your good best strong skilled experienced expert experts who knows know knowing able build builds built make makes work works working find show give'.split(' '));
/** Words of a search phrase, without filler words, plus 1-3 word phrases ("machine learning") and singular forms ("apps" -> "app"). */
export function searchTerms(text) {
  const words = (String(text).toLowerCase().match(/[a-z0-9#+.]+/g) || []).map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
  const keep = words.filter((w) => !STOP.has(w));
  const forms = (w) => { const f = [w]; if (w.length > 3 && w.endsWith('ies')) f.push(`${w.slice(0, -3)}y`); else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) f.push(w.slice(0, -1)); return f; };
  const grams = new Set();
  for (let n = 1; n <= 3; n++) for (let i = 0; i + n <= keep.length; i++) { const slice = keep.slice(i, i + n); if (n === 1) forms(slice[0]).forEach((x) => grams.add(x)); else { grams.add(slice.join(' ')); if (n === 2) forms(slice[1]).forEach((x) => grams.add(`${slice[0]} ${x}`)); } }
  return { words: keep, grams: [...grams] };
}

/** Turns a phrase into (1) a 16-number category fingerprint and (2) the exact skills it names. */
export async function embedQuery(text) {
  const { grams, words } = searchTerms(text);
  const v = new Array(16).fill(0);
  if (!grams.length) return { qv: normalize(v), skillIds: [], skillNames: [], words };
  const rows = await H().aliases.find({ alias: { $in: grams } }).toArray();
  const skillIds = new Set();
  for (const r of rows) { v[r.category_id - 1] += r.weight; if (r.skill_id != null) skillIds.add(r.skill_id); }
  const names = skillIds.size ? (await H().skills.find({ _id: { $in: [...skillIds] } }).project({ name: 1 }).toArray()).map((s) => s.name) : [];
  return { qv: normalize(v), skillIds: [...skillIds], skillNames: names, words };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export async function jobMatch(profile, text) {
  const { skills, aliases } = H();
  const all = await skills.find().toArray();
  const lower = text.toLowerCase();
  const req = new Map();
  for (const s of all) if (new RegExp(`(^|[^a-z0-9])${escapeRe(s.name_lc)}($|[^a-z0-9])`).test(lower)) req.set(s._id, s);
  const hits = await aliases.find({ alias: { $in: tokens(text) }, skill_id: { $ne: null } }).toArray();
  for (const a of hits) if (!req.has(a.skill_id)) req.set(a.skill_id, all.find((s) => s._id === a.skill_id));
  const mine = new Map(profile.skills.map((c) => [c.skill_id, c]));
  return [...req.values()].filter(Boolean).map((s) => { const c = mine.get(s._id); return { skill: s.name, category: s.category, has_skill: !!c, level: c?.level ?? 0, trust: c?.trust ?? 0 }; })
    .sort((a, b) => Number(b.has_skill) - Number(a.has_skill) || a.skill.localeCompare(b.skill));
}
