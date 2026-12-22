// End-to-end API test.  Start the server first, then:  npm test
const BASE = process.env.API || 'http://localhost:7000/api';
let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? '  ✔' : '  ✘ FAIL'}  ${name}${cond ? '' : '  ' + extra}`); };

async function call(method, path, body, token) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null; try { json = await r.json(); } catch { /* empty */ }
  return { status: r.status, json };
}
const login = async (email) => (await call('POST', '/auth/login', { email, password: 'demo1234' })).json.token;

console.log('\nAccounts');
const student = await login('student@skillledger.dev'), teacher = await login('teacher@skillledger.dev');
const recruiter = await login('recruiter@skillledger.dev'), adminT = await login('admin@skillledger.dev');
ok(student && teacher && recruiter && adminT, 'all four demo roles can log in');
ok((await call('POST', '/auth/login', { email: 'student@skillledger.dev', password: 'nope' })).status === 401, 'wrong password is rejected');

console.log('\nStudent profile');
let p = (await call('GET', '/me/profile', null, student)).json;
ok(p.username === 'alex' && p.skills.length >= 8, 'own profile loads with skills', JSON.stringify(p).slice(0, 80));
ok(p.completeness === 100, 'completeness calculated by the service = 100');
const before = p.skills.find((s) => s.skill === 'Kubernetes');
const ev = await call('POST', `/me/claims/${before.claim_id}/evidence`, { type: 'certificate', title: 'CKA study cert', url: 'https://example.com/cka' }, student);
ok(ev.status === 200 && ev.json.trust > before.trust, `evidence raises trust ${before.trust} -> ${ev.json.trust}`);
ok((await call('POST', '/me/claims', { skill_name: 'Prometheus', category_id: 5, level: 2 }, student)).status === 200, 'student can add a skill claim');
p = (await call('GET', '/me/profile', null, student)).json;
const prom = p.skills.find((s) => s.skill === 'Prometheus');
ok(!!prom && prom.trust === 0, 'new claim starts with trust 0 (computed by the service)');
ok((await call('PATCH', '/me/profile', { headline: 'Smoke-test headline', settings: { cv: 'bold' } }, student)).json.headline === 'Smoke-test headline', 'profile update works');
ok((await call('GET', '/me/profile', null, student)).json.settings.portfolio === 'neon', 'settings are merged, not replaced');

console.log('\nRole-based access');
ok((await call('PATCH', '/me/profile', { headline: 'x' }, recruiter)).status === 403, 'recruiter cannot edit a profile (API role check)');
ok((await call('GET', '/me/profile')).status === 401, 'anonymous cannot open /me');
ok((await call('GET', '/admin/overview', null, student)).status === 403, 'student cannot open admin');
const claimId = p.skills.find((s) => s.skill === 'Python').claim_id;

console.log('\nEndorsements');
const e1 = await call('POST', `/claims/${prom.claim_id}/endorse`, { comment: 'Good dashboards' }, teacher);
ok(e1.status === 200 && e1.json.trust === 12, `teacher endorsement raises trust to ${e1.json.trust}`);
ok((await call('POST', `/claims/${prom.claim_id}/endorse`, {}, teacher)).status === 409, 'same teacher cannot endorse twice');
ok((await call('POST', `/claims/${claimId}/endorse`, {}, student)).status === 403, 'student cannot endorse own skill');
ok((await call('POST', `/claims/${claimId}/endorse`, {}, recruiter)).status === 403, 'recruiter cannot endorse');

console.log('\nSearch');
let s = (await call('GET', '/search?mode=ai&q=' + encodeURIComponent('cloud deployment pipelines'), null, recruiter)).json;
ok(s.results.length > 5 && s.interpreted.includes('DevOps'), `AI search understood "${s.interpreted}" and found ${s.results.length} in ${s.ms.toFixed(0)}ms`);
s = (await call('GET', '/search?mode=skill&q=React&min_trust=60')).json;
ok(s.results.length > 0 && s.results.every((x) => x.trust_score >= 60), `skill search (anonymous) ${s.results.length} results in ${s.ms.toFixed(0)}ms`);
s = (await call('GET', '/search?mode=name&q=alex')).json;
ok(s.results.some((x) => x.username === 'alex'), 'name search finds Alex');
const target = (await call('GET', '/search?mode=skill&q=Python')).json.results[0];
ok((await call('POST', '/shortlist', { student_id: target.user_id, note: 'interview' }, recruiter)).status === 200, 'recruiter can shortlist');
ok((await call('GET', '/shortlist', null, recruiter)).json.length >= 1, 'shortlist is readable');
ok((await call('GET', '/shortlist', null, student)).status === 403, 'student cannot read a shortlist');
await call('DELETE', `/shortlist/${target.user_id}`, null, recruiter);

console.log('\nPublic profile + privacy');
ok((await call('GET', '/profiles/alex')).json.skills.length >= 8, 'anonymous can view a public portfolio');
await call('PATCH', '/me/profile', { is_public: false }, student);
ok((await call('GET', '/profiles/alex')).status === 404, 'private profile is hidden from anonymous visitors');
ok((await call('GET', '/profiles/alex', null, student)).status === 200, 'owner still sees their private profile');
await call('PATCH', '/me/profile', { is_public: true }, student);

console.log('\nTime travel');
const hist = (await call('GET', '/me/history', null, student)).json;
ok(hist.length >= 4, `history has ${hist.length} versions`);
const old = hist[hist.length - 1];
const asOf = await call('GET', `/profiles/alex/as-of?at=${encodeURIComponent(new Date(Date.now() - 20 * 864e5).toISOString())}`, null, recruiter);
ok(asOf.status === 200 && asOf.json.snapshot.skills.length < p.skills.length, `profile as it was 20 days ago had ${asOf.json?.snapshot?.skills?.length} skills (now ${p.skills.length})`);
const rest = await call('POST', `/me/history/${old.history_id}/restore`, null, student);
ok(rest.status === 200 && rest.json.headline === 'Computer science student', 'restore brings back an old version');
ok((await call('POST', `/me/history/${old.history_id}/restore`, null, recruiter)).status === 403, 'recruiter cannot restore');

console.log('\nJob match');
const jm = await call('POST', '/me/job-match', { text: 'Backend engineer: Node.js, MongoDB, Docker, AWS and Terraform.' }, student);
ok(jm.status === 200 && jm.json.required >= 4 && jm.json.percent > 0 && jm.json.percent < 100, `match ${jm.json.percent}% (${jm.json.matched}/${jm.json.required})`);

console.log('\nRegistration');
const uname = 'smoke' + Date.now().toString(36);
const reg = await call('POST', '/auth/register', { email: uname + '@test.dev', password: 'secret12', full_name: 'Smoke Tester', role: 'student', username: uname });
ok(reg.status === 200 && reg.json.token, 'new student can register');
const reg2 = await call('POST', '/auth/register', { email: uname + 'b@other.dev', password: 'secret12', full_name: 'Smoke Twin', role: 'student' });
const reg3 = await call('POST', '/auth/register', { email: uname + 'c@other.dev', password: 'secret12', full_name: 'Smoke Twin', role: 'student', username: uname });
ok(reg2.status === 200 && reg3.status === 200 && reg3.json.user.username !== uname, `more students can register, and a taken username gets a number (${reg3.json.user?.username})`);
ok((await call('POST', '/auth/register', { email: uname + '@test.dev', password: 'secret12', full_name: 'Dup', username: uname + '2' })).status === 409, 'duplicate e-mail rejected');
ok((await call('POST', '/auth/register', { email: 'a@b.dev', password: 'secret12', full_name: 'Admin?', role: 'admin' })).status === 400, 'cannot self-register as admin');
const newProfile = (await call('GET', '/me/profile', null, reg.json.token)).json;
ok(newProfile.completeness === 0 && newProfile.skills.length === 0, 'new profile starts empty');

console.log('\nAdmin');
const ov = await call('GET', '/admin/overview', null, adminT);
ok(ov.status === 200 && ov.json.topSkills.length === 10, 'admin overview runs aggregation pipelines');
const au = await call('GET', '/admin/audit?limit=5', null, adminT);
ok(au.status === 200 && au.json.length > 0, 'audit log is readable by admin');

console.log('\nADBMS Lab');
const ex = await call('GET', '/lab/explain?exp=profile', null, student);
ok(ex.status === 200 && ex.json.withIndex.docsExamined === 1 && ex.json.withoutIndex.docsExamined > 1000 && ex.json.speedup > 1.5, `EXPLAIN profile: ${ex.json.withoutIndex?.executionMs}ms without index vs ${ex.json.withIndex?.executionMs}ms with (x${ex.json.speedup})`);
for (const k of ['skill', 'name']) { const e = await call('GET', `/lab/explain?exp=${k}`, null, student); ok(e.status === 200 && e.json.speedup > 2, `EXPLAIN ${k}: x${e.json.speedup} (${e.json.withIndex.docsExamined} docs examined with index vs ${e.json.withoutIndex.docsExamined} without)`); }
const tx = await call('POST', '/lab/transaction', { mode: 'naive', crash: true, amount: 200 }, student);
ok(tx.json.consistent === false && tx.json.totalAfter === 1300, 'without a transaction a crash LOSES money (1500 -> 1300)');
const tx2 = await call('POST', '/lab/transaction', { mode: 'transaction', crash: true, amount: 200 }, student);
ok(tx2.json.consistent === true && tx2.json.totalAfter === 1500, 'with a transaction the crash is rolled back (1500 stays 1500)');
const tx3 = await call('POST', '/lab/transaction', { mode: 'transaction', crash: false, amount: 5000 }, student);
ok(tx3.json.consistent === true && tx3.json.steps.some((x) => x.code === 121), '$jsonSchema validator blocks the overdraft and the transaction rolls back');
const lk = await call('POST', '/lab/locking', {}, student);
ok(lk.status === 200 && lk.json.results.length === 5 && lk.json.results.every((x) => x.expected), 'different docs ok, same doc conflicts, readers never block, writers wait, stale version detected');
const mv = await call('POST', '/lab/mvcc', {}, student);
ok(mv.status === 200 && /500/.test(mv.json['SNAPSHOT (inside a transaction)'][3].result) && /600/.test(mv.json['PLAIN READS (no transaction)'][3].result), 'a snapshot keeps the old value, plain reads see the new one');
const wal = await call('POST', '/lab/wal', {}, student);
ok(wal.status === 200 && wal.json.acknowledged && (wal.json.bytes === null || wal.json.bytes > 0), `a journaled majority write was acknowledged (${wal.json.bytes === null ? 'journal bytes hidden on this tier' : wal.json.bytes + ' journal bytes'})`);
const sec = await call('POST', '/lab/security', {}, student);
ok(sec.status === 200 && sec.json.length === 8 && sec.json.every((x) => x.ok), `database-level rules behave as designed (${sec.json.filter((x) => x.blocked).length} operations refused by MongoDB itself)`, JSON.stringify(sec.json.filter((x) => !x.ok)));
await call('POST', '/lab/reset', {}, student);

console.log('\nConcurrency');
const jest = await call('POST', '/me/claims', { skill_name: 'Jest', category_id: 13, level: 3 }, student);
const tTokens = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((i) => login(`teacher${i}@campus.dev`)));
const race = await Promise.all(tTokens.map((t, i) => call('POST', `/claims/${jest.json.claim_id}/endorse`, { comment: 'parallel ' + i }, t)));
ok(race.every((x) => x.status === 200), `7 teachers endorse the SAME claim at the same instant, all succeed (${race.map((x) => x.status).join(',')})`);
const after = (await call('GET', '/me/profile', null, student)).json.skills.find((x) => x.skill === 'Jest');
ok(after.endorsements.length === 7 && after.trust === 40, `no lost update: ${after.endorsements.length} endorsements stored, trust capped at ${after.trust}`);
await new Promise((r) => setTimeout(r, 800));
const au2 = (await call('GET', '/admin/audit?limit=100', null, adminT)).json;
ok(au2.some((a) => a.action === 'endorsement added') && au2.some((a) => a.action.startsWith('skill added')), 'change stream wrote audit rows for those changes');

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
