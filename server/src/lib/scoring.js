// Pure functions: trust score, profile completeness, 16-dimension "meaning" vectors.
// No database code in here, so the seed script and the API share exactly the same rules.

export const EVIDENCE_WEIGHT = { certificate: 25, github: 15, project: 15, article: 8, video: 8, other: 5 };
export const EVIDENCE_TYPES = Object.keys(EVIDENCE_WEIGHT);
export const DIMS = 16;

/** trust = min(60, sum of evidence weights) + min(40, 12 x endorsements)   (0..100) */
export function trustOf(skill) {
  const ev = (skill.evidence || []).reduce((s, e) => s + (EVIDENCE_WEIGHT[e.type] ?? 5), 0);
  return Math.min(60, ev) + Math.min(40, 12 * (skill.endorsements || []).length);
}

export function completenessOf(p) {
  const skills = p.skills || [];
  return (p.headline ? 10 : 0) + (p.bio ? 10 : 0) + (p.university ? 5 : 0)
    + (skills.length >= 3 ? 20 : 0)
    + (skills.some((s) => s.evidence?.length) ? 15 : 0)
    + (skills.some((s) => s.endorsements?.length) ? 15 : 0)
    + ((p.projects || []).length ? 15 : 0)
    + ((p.items || []).length ? 10 : 0);
}

export function normalize(v) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n === 0 ? v : v.map((x) => x / n);
}

/** Each skill adds (level x (1 + trust/50)) to its category; the result is scaled to unit length. */
export function embeddingOf(skills) {
  const raw = new Array(DIMS).fill(0);
  for (const s of skills || []) raw[s.category_id - 1] += s.level * (1 + (s.trust || 0) / 50);
  const strength = Math.sqrt(raw.reduce((a, x) => a + x * x, 0));
  if (!strength) return { embedding: null, strength: 0, concepts: [] };
  const embedding = raw.map((x) => x / strength);
  const concepts = [];
  embedding.forEach((x, i) => { if (x >= 0.3) concepts.push(i + 1); });
  return { embedding, strength, concepts };
}

export const tokens = (text) => [...new Set((String(text).toLowerCase().match(/[a-z0-9#+.]+/g) || []))];

export const nameTokens = (fullName) => [...new Set(String(fullName).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))];

/** Recompute everything that is derived from the skills (what PostgreSQL did with triggers). */
export function recompute(p) {
  for (const s of p.skills) s.trust = trustOf(s);
  Object.assign(p, embeddingOf(p.skills));
  p.completeness = completenessOf(p);
  return p;
}
