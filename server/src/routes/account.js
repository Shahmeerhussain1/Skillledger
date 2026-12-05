import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, asUser } from '../db.js';
import { sign, requireAuth, wrap } from '../auth.js';

const r = Router();

r.post('/auth/register', wrap(async (req, res) => {
  const { email, password, full_name, role = 'student', username } = req.body || {};
  if (!email || !password || !full_name) return res.status(400).json({ error: 'Email, password and name are required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (!['student', 'endorser', 'recruiter'].includes(role)) return res.status(400).json({ error: 'Choose student, teacher or recruiter.' });
  const uname = (username || email.split('@')[0]).toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  if (role === 'student' && uname.length < 3) return res.status(400).json({ error: 'Username needs at least 3 letters or digits.' });
  const hash = await bcrypt.hash(password, 10);
  const { rows } = await query('SELECT api_register($1, $2, $3, $4::user_role, $5) AS id', [email, hash, full_name.trim(), role, uname]);
  const user = { user_id: rows[0].id, full_name: full_name.trim(), role, username: role === 'student' ? uname : null };
  res.json({ token: sign(user), user: { id: user.user_id, name: user.full_name, role, username: user.username } });
}));

r.post('/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const { rows } = await query('SELECT * FROM api_find_user($1)', [email]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password, u.password_hash))) return res.status(401).json({ error: 'Wrong email or password.' });
  res.json({ token: sign(u), user: { id: u.user_id, name: u.full_name, role: u.role, username: u.username } });
}));

r.get('/auth/me', requireAuth(), wrap(async (req, res) => {
  const extra = req.user.role === 'student'
    ? await asUser(req.user, (c) => c.query('SELECT theme, settings, is_public FROM student_profile WHERE user_id = app_uid()'))
    : { rows: [] };
  res.json({ user: { id: req.user.id, name: req.user.name, role: req.user.role, username: req.user.username }, profile: extra.rows[0] || null });
}));

export default r;
