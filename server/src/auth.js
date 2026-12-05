import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

export const sign = (u) =>
  jwt.sign({ id: Number(u.user_id), role: u.role, name: u.full_name, username: u.username || null }, SECRET, { expiresIn: '7d' });

/** Attaches req.user when a valid token is present; never rejects. */
export function authOptional(req, _res, next) {
  const h = req.headers.authorization;
  if (h && h.startsWith('Bearer ')) {
    try { req.user = jwt.verify(h.slice(7), SECRET); } catch { /* ignore bad token */ }
  }
  next();
}

export const requireAuth = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
  if (roles.length && !roles.includes(req.user.role)) {
    return res.status(403).json({ error: `This needs one of these roles: ${roles.join(', ')}.` });
  }
  next();
};

/** Wraps an async route so thrown errors reach the error handler. */
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
