// Change stream -> capped (fixed-size, rolling) audit log. This is MongoDB's answer to "AFTER INSERT/UPDATE/DELETE triggers":
// the database announces every change, and this listener writes one row per change into a capped collection.
import { H } from './db.js';

let streams = [];
export async function startAudit() {
  const { db, audit, users } = H();
  const names = new Map();
  const nameOf = async (id) => { if (!id) return null; const k = String(id); if (!names.has(k)) names.set(k, (await users.findOne({ _id: id }, { projection: { full_name: 1 } }))?.full_name ?? null); return names.get(k); };
  const handle = async (coll, ch) => {
    const d = ch.fullDocument;
    const actorId = coll === 'shortlists' ? d?.recruiter_id : d?.last_change?.actor;
    await audit.insertOne({ at: new Date(), actor: await nameOf(actorId), action: coll === 'shortlists' ? `shortlist ${ch.operationType}` : (d?.last_change?.reason || ch.operationType),
      entity: coll, entity_id: ch.documentKey._id, detail: { op: ch.operationType, rev: d?.rev ?? null, skills: d?.skills?.length ?? null, completeness: d?.completeness ?? null } });
  };
  streams = ['profiles', 'shortlists'].map((coll) => {
    const s = db.collection(coll).watch([], { fullDocument: 'updateLookup' });
    (async () => { try { for await (const ch of s) await handle(coll, ch); } catch (e) { if (!/closed|interrupted/i.test(e.message)) console.error(`audit stream (${coll}) stopped:`, e.message); } })();
    return s;
  });
  return streams;
}
export const stopAudit = () => Promise.all(streams.map((s) => s.close().catch(() => {})));
