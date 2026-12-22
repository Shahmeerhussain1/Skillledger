import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { ObjectId } from 'mongodb';
import { H, oid, withTxn } from '../db.js';
import { sign, requireAuth, wrap } from '../auth.js';
import { recompute, nameTokens } from '../lib/scoring.js';
import { toApi } from '../lib/profiles.js';

const r = Router();

r.post('/auth/register', wrap(async (req, res) => {
  const { email, password, full_name, role = 'student', username } = req.body || {};
  if (!email || !password || !full_name) return res.status(400).json({ error: 'Email, password and name are required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (!['student', 'endorser', 'recruiter'].includes(role)) return res.status(400).json({ error: 'Choose student, teacher or recruiter.' });
  const base = (username || email.split('@')[0]).toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  if (role === 'student' && base.length < 3) return res.status(400).json({ error: 'Username needs at least 3 letters or digits.' });
  const name = full_name.trim();
  const mail = String(email).toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return res.status(400).json({ error: 'That does not look like an email address.' });
  if (await H().users.findOne({ email: mail }, { projection: { _id: 1 } })) return res.status(409).json({ error: 'That email is already registered. Try logging in instead.' });
  const user = { _id: new ObjectId(), email: mail, password_hash: await bcrypt.hash(password, 10), full_name: name, role, created_at: new Date() };
  // The form has no username box, so it is derived from the email. If it is taken we add a number instead of failing.
  let uname = base;
  if (role === 'student') {
    const taken = new Set((await H().profiles.find({ username: { $regex: `^${base.replace(/[.]/g, '\\.')}[0-9]*$` } }).project({ username: 1 }).limit(500).toArray()).map((x) => x.username));
    for (let n = 2; taken.has(uname); n++) uname = `${base}${n}`;
  }
  // user + profile + first history version are created together or not at all
  for (let attempt = 0; ; attempt++) {
   try { await withTxn(async (session) => {
    const { users, profiles, history } = H();
    await users.insertOne(user, { session });
    if (role === 'student') {
      const p = recompute({ _id: user._id, username: uname, full_name: name, name_lc: name.toLowerCase(), name_tokens: nameTokens(name), headline: null, bio: null, university: null,
        location: { city: null, country: null }, is_public: true, theme: 'aurora', settings: {}, skills: [], projects: [], items: [], rev: 1, updated_at: new Date(), last_change: { actor: user._id, reason: 'registered' } });
      await profiles.insertOne(p, { session });
      await history.insertOne({ user_id: user._id, snapshot: toApi(p), valid_from: new Date(), valid_to: null, reason: 'registered' }, { session });
    }
   }); break; }
   catch (e) {
     const dupUser = e.code === 11000 && /username/.test(`${e.message} ${JSON.stringify(e.keyPattern || {})}`);
     if (dupUser && attempt < 5) { uname = `${base}${Math.floor(100 + Math.random() * 9000)}`; continue; }     // someone took it a moment ago
     throw e;
   }
  }
  const u = { ...user, username: role === 'student' ? uname : null };
  res.json({ token: sign(u), user: { id: user._id, name, role, username: u.username } });
}));

r.post('/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const u = await H().users.findOne({ email: String(email).toLowerCase().trim() });
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return res.status(401).json({ error: 'Wrong email or password.' });
  const p = u.role === 'student' ? await H().profiles.findOne({ _id: u._id }, { projection: { username: 1 } }) : null;
  u.username = p?.username || null;
  res.json({ token: sign(u), user: { id: u._id, name: u.full_name, role: u.role, username: u.username } });
}));

r.get('/auth/me', requireAuth(), wrap(async (req, res) => {
  const p = req.user.role === 'student' ? await H().profiles.findOne({ _id: oid(req.user.id) }, { projection: { theme: 1, settings: 1, is_public: 1 } }) : null;
  res.json({ user: { id: req.user.id, name: req.user.name, role: req.user.role, username: req.user.username },
             profile: p ? { theme: p.theme, settings: p.settings, is_public: p.is_public } : null });
}));

export default r;
