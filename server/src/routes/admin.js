import { Router } from 'express';
import { H } from '../db.js';
import { requireAuth, wrap } from '../auth.js';

const r = Router();
r.use('/admin', requireAuth('admin'));

let cache = { at: 0, data: null };
r.get('/admin/overview', wrap(async (_req, res) => {
  if (Date.now() - cache.at < 30_000) return res.json(cache.data);
  const P = H().profiles; const opt = { allowDiskUse: true };
  const [roles, topSkills, trustHistogram, topEndorsers, universities] = await Promise.all([
    H().users.aggregate([{ $group: { _id: '$role', n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $project: { _id: 0, role: '$_id', n: 1 } }]).toArray(),
    P.aggregate([{ $unwind: '$skills' }, { $group: { _id: '$skills.skill', claims: { $sum: 1 }, avg: { $avg: '$skills.trust' } } }, { $sort: { claims: -1 } }, { $limit: 10 },
      { $project: { _id: 0, name: '$_id', claims: 1, avg_trust: { $round: ['$avg', 1] } } }], opt).toArray(),
    P.aggregate([{ $unwind: '$skills' }, { $group: { _id: { $add: [{ $floor: { $multiply: [{ $divide: ['$skills.trust', 100.01] }, 10] } }, 1] }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }, { $project: { _id: 0, bucket: '$_id', n: 1 } }], opt).toArray(),
    P.aggregate([{ $unwind: '$skills' }, { $unwind: '$skills.endorsements' }, { $group: { _id: '$skills.endorsements.by_id', full_name: { $first: '$skills.endorsements.by' }, endorsements: { $sum: 1 } } },
      { $sort: { endorsements: -1 } }, { $limit: 5 }, { $project: { _id: 0, full_name: 1, endorsements: 1 } }], opt).toArray(),
    P.aggregate([{ $match: { university: { $ne: null } } }, { $group: { _id: '$university', students: { $sum: 1 } } }, { $sort: { students: -1 } }, { $limit: 8 }, { $project: { _id: 0, university: '$_id', students: 1 } }]).toArray(),
  ]);
  cache = { at: Date.now(), data: { roles, topSkills, trustHistogram, topEndorsers, universities } };
  res.json(cache.data);
}));

r.get('/admin/audit', wrap(async (req, res) => {
  const limit = Math.min(200, Number(req.query.limit) || 50);
  const rows = await H().audit.find().sort({ $natural: -1 }).limit(limit).toArray();           // capped collection: natural order = insertion order
  res.json(rows.map((a) => ({ audit_id: a._id, at: a.at, actor: a.actor, action: a.action, entity: a.entity, entity_id: String(a.entity_id).slice(-6), detail: a.detail })));
}));

export default r;
