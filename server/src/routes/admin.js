import { Router } from 'express';
import { asUser } from '../db.js';
import { requireAuth, wrap } from '../auth.js';

const r = Router();
r.use('/admin', requireAuth('admin'));

let cache = { at: 0, data: null };
r.get('/admin/overview', wrap(async (req, res) => {
  if (Date.now() - cache.at < 30_000) return res.json(cache.data);
  const data = await asUser(req.user, async (c) => ({
    roles: (await c.query('SELECT role, count(*)::int AS n FROM app_user GROUP BY role ORDER BY n DESC')).rows,
    topSkills: (await c.query(`SELECT s.name, count(*)::int AS claims, round(avg(c.trust_score), 1) AS avg_trust
        FROM skill_claim c JOIN skill s ON s.skill_id = c.skill_id GROUP BY s.name ORDER BY claims DESC LIMIT 10`)).rows,
    trustHistogram: (await c.query(`SELECT width_bucket(trust_score, 0, 100.01, 10) AS bucket, count(*)::int AS n FROM skill_claim GROUP BY 1 ORDER BY 1`)).rows,
    topEndorsers: (await c.query(`SELECT u.full_name, count(*)::int AS endorsements FROM endorsement e JOIN app_user u ON u.user_id = e.endorser_id
        GROUP BY u.full_name, e.endorser_id ORDER BY endorsements DESC LIMIT 5`)).rows,
    universities: (await c.query(`SELECT university, count(*)::int AS students FROM student_profile WHERE university IS NOT NULL GROUP BY university ORDER BY students DESC LIMIT 8`)).rows,
  }));
  cache = { at: Date.now(), data };
  res.json(data);
}));

r.get('/admin/audit', wrap(async (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const { rows } = await asUser(req.user, (c) => c.query(`SELECT a.audit_id, a.at, a.action, a.entity, a.entity_id, a.detail, u.full_name AS actor
      FROM audit_log a LEFT JOIN app_user u ON u.user_id = a.actor_id ORDER BY a.at DESC, a.audit_id DESC LIMIT $1`, [limit]));
  res.json(rows);
}));

export default r;
