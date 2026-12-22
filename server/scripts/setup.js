// One-time (re)build of the whole MongoDB side of SkillLedger.
//   node scripts/setup.js            create everything and load the data
//   node scripts/setup.js --reset    drop the skillledger database first
// Steps: replica set -> root user -> custom roles + users -> collections with $jsonSchema validators
//        -> catalogue -> demo accounts -> bulk students -> indexes (after loading, it is faster) -> views.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient, ObjectId } from 'mongodb';
import bcrypt from 'bcryptjs';
import { recompute, nameTokens } from '../src/lib/scoring.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const catalog = JSON.parse(fs.readFileSync(path.join(here, '../../db/catalog.json'), 'utf8'));
const PORT = process.env.MONGO_PORT || '27017';
const DB = process.env.MONGO_DB || 'skillledger';
const N = Number(process.env.SEED_STUDENTS || 100000);
const TEACHERS = Math.max(5, Math.min(300, Math.floor(N / 500)));
const PW = { root: 'skillledger_root', app: 'skillledger_app', reader: 'skillledger_reader', auditor: 'skillledger_auditor' };
const reset = process.argv.includes('--reset');
const log = (m) => console.log(`[setup] ${m}`);
const direct = `directConnection=true`;

// ---------------------------------------------------------------- 1. replica set + root user
async function bootstrap() {
  let c = new MongoClient(`mongodb://127.0.0.1:${PORT}/?${direct}`, { serverSelectionTimeoutMS: 8000 });
  await c.connect();
  try { await c.db('admin').command({ replSetGetStatus: 1 }); }
  catch (e) {
    if (e.code === 94 || e.codeName === 'NotYetInitialized' || e.code === 13) {
      try { await c.db('admin').command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: `127.0.0.1:${PORT}` }] } }); log('replica set rs0 initiated'); }
      catch (e2) { if (e2.code !== 23 && e2.code !== 13) throw e2; }
    } else throw e;
  }
  for (let i = 0; i < 60; i++) { const h = await c.db('admin').command({ hello: 1 }); if (h.isWritablePrimary) break; await new Promise((r) => setTimeout(r, 500)); }
  try { await c.db('admin').command({ createUser: 'sl_root', pwd: PW.root, roles: [{ role: 'root', db: 'admin' }] }); log('root user created (localhost exception)'); }
  catch (e) { if (e.code !== 51003 && e.code !== 13) throw e; }
  await c.close();
  c = new MongoClient(`mongodb://sl_root:${PW.root}@127.0.0.1:${PORT}/?authSource=admin&${direct}&replicaSet=rs0`, { writeConcern: { w: 1 } });
  await c.connect();
  return c;
}

// ---------------------------------------------------------------- 2. roles and users
const APP_COLLS = ['users', 'profiles', 'profile_history', 'skills', 'categories', 'skill_aliases', 'shortlists', 'lab_ledger', 'counters'];
async function roles(admin) {
  const upsertRole = async (role, privileges) => {
    try { await admin.command({ createRole: role, privileges, roles: [] }); }
    catch (e) { if (e.code === 51002) await admin.command({ updateRole: role, privileges, roles: [] }); else throw e; }
  };
  const upsertUser = async (user, pwd, role) => {
    try { await admin.command({ createUser: user, pwd, roles: [{ role, db: 'admin' }] }); }
    catch (e) { if (e.code === 51003) await admin.command({ updateUser: user, pwd, roles: [{ role, db: 'admin' }] }); else throw e; }
  };
  await upsertRole('sl_app_role', [
    ...APP_COLLS.map((c) => ({ resource: { db: DB, collection: c }, actions: ['find', 'insert', 'update', 'remove', 'createIndex', 'collStats', 'indexStats', 'listIndexes', 'changeStream'] })),
    { resource: { db: DB, collection: 'audit_log' }, actions: ['find', 'insert', 'collStats'] },               // append only
    { resource: { db: DB, collection: 'public_profiles' }, actions: ['find'] },
    { resource: { db: DB, collection: '' }, actions: ['listCollections', 'dbStats'] },
    { resource: { db: 'local', collection: 'oplog.rs' }, actions: ['find'] },
    { resource: { cluster: true }, actions: ['serverStatus', 'replSetGetStatus'] },
  ]);
  await upsertRole('sl_reader_role', [{ resource: { db: DB, collection: 'public_profiles' }, actions: ['find'] }]);
  await upsertRole('sl_auditor_role', [{ resource: { db: DB, collection: 'audit_log' }, actions: ['find'] }]);
  await upsertUser('sl_app', PW.app, 'sl_app_role');
  await upsertUser('sl_reader', PW.reader, 'sl_reader_role');
  await upsertUser('sl_auditor', PW.auditor, 'sl_auditor_role');
  log('custom roles and users ready (sl_app, sl_reader, sl_auditor)');
}

// ---------------------------------------------------------------- 3. collections + validators
const str = { bsonType: 'string' };
const num = { bsonType: ['int', 'long', 'double', 'decimal'] };
const profileSchema = {
  bsonType: 'object', required: ['username', 'full_name', 'is_public', 'skills', 'projects', 'items', 'rev'],
  properties: {
    username: { bsonType: 'string', pattern: '^[a-z0-9._-]{3,60}$' },
    is_public: { bsonType: 'bool' },
    rev: num,
    skills: { bsonType: 'array', items: { bsonType: 'object', required: ['claim_id', 'skill_id', 'skill', 'category_id', 'level', 'trust', 'evidence', 'endorsements'], properties: {
      level: { ...num, minimum: 1, maximum: 5 },
      trust: { ...num, minimum: 0, maximum: 100 },
      category_id: { ...num, minimum: 1, maximum: 16 },
      evidence: { bsonType: 'array', items: { bsonType: 'object', required: ['evidence_id', 'type', 'title'], properties: { type: { enum: ['certificate', 'github', 'project', 'article', 'video', 'other'] } } } },
      endorsements: { bsonType: 'array', items: { bsonType: 'object', required: ['endorsement_id', 'by_id', 'by'] } },
    } } },
    items: { bsonType: 'array', items: { bsonType: 'object', properties: { kind: { enum: ['education', 'experience'] } } } },
  },
};
const userSchema = { bsonType: 'object', required: ['email', 'password_hash', 'full_name', 'role'], properties: { email: str, role: { enum: ['student', 'endorser', 'recruiter', 'admin'] } } };

async function collections(db) {
  const mk = async (name, opts) => { try { await db.createCollection(name, opts); } catch (e) { if (e.code !== 48) throw e; } };
  await mk('users', { validator: { $jsonSchema: userSchema }, validationLevel: 'strict', validationAction: 'error' });
  await mk('profiles', { validator: { $jsonSchema: profileSchema }, validationLevel: 'strict', validationAction: 'error' });
  for (const c of ['profile_history', 'skills', 'categories', 'skill_aliases', 'shortlists', 'counters']) await mk(c, {});
  await mk('lab_ledger', { validator: { $jsonSchema: { bsonType: 'object', required: ['label', 'balance'], properties: { balance: { ...num, minimum: 0 } } } } });
  await mk('audit_log', { capped: true, size: 8 * 1024 * 1024, max: 20000 });          // fixed-size, insertion-ordered, cannot be edited
  log('collections + $jsonSchema validators created');
}

// ---------------------------------------------------------------- 4. data
let seed = 12345;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const daysAgo = (d) => new Date(Date.now() - d * 86400000);

const skillByName = new Map(catalog.skills.map((s) => [s.name, s]));
const catName = new Map(catalog.categories.map((c) => [c.category_id, c.name]));
const skillsByCat = new Map();
for (const s of catalog.skills) { if (!skillsByCat.has(s.category_id)) skillsByCat.set(s.category_id, []); skillsByCat.get(s.category_id).push(s); }

const claim = (name, level, evidence = [], endorsements = []) => {
  const s = skillByName.get(name);
  return { claim_id: new ObjectId(), skill_id: s.skill_id, skill: s.name, category_id: s.category_id, category: catName.get(s.category_id), level, trust: 0,
           evidence: evidence.map(([type, title, url]) => ({ evidence_id: new ObjectId(), type, title, url })), endorsements };
};

async function loadCatalogue(db) {
  await db.collection('categories').insertMany(catalog.categories.map((c) => ({ _id: c.category_id, name: c.name })));
  await db.collection('skills').insertMany(catalog.skills.map((s) => ({ _id: s.skill_id, name: s.name, name_lc: s.name.toLowerCase(), category_id: s.category_id, category: catName.get(s.category_id) })));
  await db.collection('counters').insertOne({ _id: 'skill_id', seq: catalog.skills.length });
  const seen = new Set(); const rows = [];
  const add = (alias, category_id, skill_id, weight) => { const k = `${alias}|${category_id}`; if (seen.has(k)) return; seen.add(k); rows.push({ alias, category_id, skill_id, weight }); };
  for (const s of catalog.skills) add(s.name.toLowerCase(), s.category_id, s.skill_id, 2);
  for (const a of catalog.skillAliases) { const s = skillByName.get(a.skill); add(a.alias, s.category_id, s.skill_id, 2); }
  for (const w of catalog.categoryWords) add(w.alias, w.category_id, null, 1);
  await db.collection('skill_aliases').insertMany(rows);
  log(`catalogue: ${catalog.categories.length} categories, ${catalog.skills.length} skills, ${rows.length} search words`);
}

function profileDoc(userId, fullName, f) {
  return recompute({ _id: userId, username: f.username, full_name: fullName, name_lc: fullName.toLowerCase(), name_tokens: nameTokens(fullName),
    headline: f.headline ?? null, bio: f.bio ?? null, university: f.university ?? null, location: f.location ?? { city: null, country: null },
    is_public: f.is_public ?? true, theme: f.theme ?? 'aurora', settings: f.settings ?? {}, skills: f.skills ?? [], projects: f.projects ?? [], items: f.items ?? [],
    rev: 1, updated_at: new Date(), last_change: { actor: userId, reason: 'seed' } });
}
const stripForSnapshot = (p) => { const { _id, name_lc, name_tokens, embedding, concepts, strength, rev, last_change, ...rest } = p; return { user_id: _id, ...rest }; };

async function demo(db, hash) {
  const U = (email, full_name, role) => ({ _id: new ObjectId(), email, password_hash: hash, full_name, role, created_at: new Date() });
  const admin = U('admin@skillledger.dev', 'System Admin', 'admin');
  const recruiter = U('recruiter@skillledger.dev', 'Rina Recruiter', 'recruiter');
  const t1 = U('teacher@skillledger.dev', 'Dr. Ayesha Khan', 'endorser');
  const t2 = U('teacher2@skillledger.dev', 'Prof. Daniel Cho', 'endorser');
  const alex = U('student@skillledger.dev', 'Alex Rivera', 'student');
  const maya = U('student2@skillledger.dev', 'Maya Chen', 'student');
  await db.collection('users').insertMany([admin, recruiter, t1, t2, alex, maya]);
  const en = (u, comment) => ({ endorsement_id: new ObjectId(), by_id: u._id, by: u.full_name, comment, at: new Date() });
  const alexSkills = [
    claim('MongoDB', 5, [['certificate', 'Advanced MongoDB course certificate', 'https://example.com/certs/advanced-mongodb'], ['project', 'Indexing benchmark on 1M documents', 'https://github.com/alex-demo/mongo-index-bench']],
      [en(t1, 'Best database project in my Advanced DBMS class.'), en(t2, 'Understands indexing and transactions beyond the syllabus.'), en(maya, 'Helped me debug a slow query in minutes.')]),
    claim('Query Optimization', 4, [['article', 'Blog: reading explain() plans', 'https://alex.example.dev/explain']], [en(t1, 'Explains execution plans clearly.')]),
    claim('Node.js', 4, [['github', 'REST API for a booking system', 'https://github.com/alex-demo/booking-api']], [en(t2, 'Clean, well-tested API code.')]),
    claim('React', 4, [['github', 'Portfolio UI repository', 'https://github.com/alex-demo/portfolio-ui'], ['video', 'Conference lightning talk', 'https://example.com/talks/react']], [en(maya, 'Great component design.')]),
    claim('Python', 4, [['certificate', 'Python for Data certificate', 'https://example.com/certs/python']]),
    claim('Docker', 3, [['project', 'Containerised the booking API', 'https://github.com/alex-demo/booking-api']]),
    claim('Three.js', 3, [['github', '3D skill galaxy experiment', 'https://github.com/alex-demo/galaxy']]),
    claim('Kubernetes', 2), claim('TypeScript', 4), claim('Communication', 3),
  ];
  const mk = (title, description, url, tech) => ({ project_id: new ObjectId(), title, description, url, tech });
  const alexDoc = profileDoc(alex._id, alex.full_name, {
    username: 'alex', headline: 'Full-stack developer who loves databases and 3D on the web',
    bio: 'Final-year CS student. I build data-heavy web apps, tune slow queries for fun, and ship side projects every semester.',
    university: 'National Institute of Technology', location: { city: 'Karachi', country: 'Pakistan' }, theme: 'cyberpunk',
    settings: { portfolio: 'neon', cv: 'modern', links: { github: 'https://github.com/alex-demo', linkedin: 'https://linkedin.com/in/alex-demo', website: 'https://alex.example.dev' } },
    skills: alexSkills,
    projects: [
      mk('SkillLedger', 'A verified student profile platform with AI search and time travel, built on MongoDB.', 'https://github.com/alex-demo/skillledger', ['MongoDB', 'Node.js', 'React', 'Three.js']),
      mk('Booking API', 'Seat reservation service that uses transactions to prevent double bookings.', 'https://github.com/alex-demo/booking-api', ['Node.js', 'MongoDB', 'Docker']),
      mk('Galaxy', "A 3D visualisation of a developer's skills.", 'https://github.com/alex-demo/galaxy', ['Three.js', 'React'])],
    items: [
      { item_id: new ObjectId(), kind: 'education', title: 'BS Computer Science', organization: 'National Institute of Technology', start_date: '2022-09-01', end_date: null, details: 'Focus on databases and distributed systems.' },
      { item_id: new ObjectId(), kind: 'experience', title: 'Backend Intern', organization: 'Northwind Labs', start_date: '2025-06-01', end_date: '2025-09-01', details: 'Cut report query time from 4s to 200ms by adding the right indexes.' },
      { item_id: new ObjectId(), kind: 'experience', title: 'Teaching Assistant, Databases', organization: 'National Institute of Technology', start_date: '2025-01-01', end_date: '2025-05-30', details: 'Ran weekly database labs for 60 students.' }],
  });
  // Maya endorsed Alex, so Maya's id had to exist first: she is built from the same user object.
  const mayaDoc = profileDoc(maya._id, maya.full_name, {
    username: 'maya', headline: 'Machine learning student and open-source contributor', bio: 'Researching vision models and writing clean Python.',
    university: 'National Institute of Technology', location: { city: 'Lahore', country: 'Pakistan' }, theme: 'aurora', settings: { portfolio: 'glass', cv: 'minimal' },
    skills: [claim('Python', 5, [['project', 'Open-source data tools', 'https://github.com/maya-demo/tools']]), claim('Machine Learning', 4, [['github', 'Image classifier repo', 'https://github.com/maya-demo/vision']]),
             claim('PyTorch', 4, [['certificate', 'Deep learning specialization', 'https://example.com/certs/dl']]), claim('Computer Vision', 3), claim('Pandas', 4)],
    items: [{ item_id: new ObjectId(), kind: 'education', title: 'BS Computer Science', organization: 'National Institute of Technology', start_date: '2022-09-01', end_date: null, details: 'Research assistant in the vision lab.' }],
  });
  await db.collection('profiles').insertMany([alexDoc, mayaDoc]);
  // hand-made version history for Alex (time-travel demo): 60 -> 30 -> 7 days ago -> now
  const cur = stripForSnapshot(alexDoc);
  const lowest = (n) => [...cur.skills].sort((a, b) => a.level - b.level || a.skill.localeCompare(b.skill)).slice(0, n);
  await db.collection('profile_history').insertMany([
    { user_id: alex._id, snapshot: { ...cur, headline: 'Computer science student', skills: lowest(2), completeness: 35 }, valid_from: daysAgo(60), valid_to: daysAgo(30), reason: 'registered' },
    { user_id: alex._id, snapshot: { ...cur, headline: 'Web developer learning databases', skills: lowest(6), completeness: 70 }, valid_from: daysAgo(30), valid_to: daysAgo(7), reason: 'skills updated' },
    { user_id: alex._id, snapshot: cur, valid_from: daysAgo(7), valid_to: null, reason: 'endorsement added' },
  ]);
  await db.collection('shortlists').insertOne({ recruiter_id: recruiter._id, student_id: maya._id, note: 'Strong ML profile', created_at: new Date() });
  await db.collection('lab_ledger').insertMany([{ _id: 1, label: 'Alice', balance: 1000, v: 1 }, { _id: 2, label: 'Bob', balance: 500, v: 1 }]);
  log('demo accounts ready');
}

const FIRST = ['Ayesha','Ali','Fatima','Hassan','Zainab','Omar','Sara','Bilal','Hira','Usman','Maryam','Ahmed','Noor','Hamza','Iqra','Zain','Amna','Daniyal','Laiba','Saad','Emma','Liam','Olivia','Noah','Sophia','Lucas','Mia','Ethan','Ava','Mason','Chen','Wei','Yuki','Kenji','Priya','Arjun','Ananya','Rohan','Lucia','Mateo'];
const LAST = ['Khan','Malik','Ahmed','Hussain','Raza','Sheikh','Siddiqui','Qureshi','Butt','Iqbal','Smith','Johnson','Garcia','Martinez','Lee','Kim','Nguyen','Patel','Sharma','Singh','Chen','Wang','Tanaka','Silva','Costa','Rossi','Muller','Novak','Ivanov','Haddad'];
const HEAD = ['Aspiring full-stack developer','Cloud and DevOps enthusiast','Data science student','Machine learning researcher','Mobile app builder','Cybersecurity learner','Backend engineer in training','UI/UX and creative coder','Embedded systems tinkerer','Game developer'];
const UNIS = ['National Institute of Technology','City University','Westbridge University','Northern Polytechnic','Lakeside College','Riverside Institute','Metro Tech University','Capital University','Coastal University','Highland Institute','Summit University','Unity College'];
const CITY = ['Karachi','Lahore','Islamabad','London','Toronto','Berlin','Dubai','Singapore','San Francisco','Austin'];
const CTRY = ['Pakistan','Pakistan','Pakistan','UK','Canada','Germany','UAE','Singapore','USA','USA'];
const THEMES = ['aurora','cyberpunk','sunset','forest','ocean','gold','sakura','terminal','paper','vaporwave'];
const PRIMARY = [2,5,6,7,3,9,1,10,11,12], SECOND = [1,4,7,6,2,15,8,2,15,10];
const ETYPES = ['github','certificate','project','article','video','other'];
const ECOMM = ['Strong grasp of the fundamentals.','Delivered excellent work in my class.','Reliable and quick learner.','Great project, well documented.'];
const PTITLE = ['Campus Marketplace','Weather Dashboard','Chat Application','Expense Tracker','Portfolio Website','Study Planner','Recipe Finder','Fitness Tracker','Library System','Quiz Platform'];
const PKIND = ['course project','hackathon entry','personal project','team project'];
const PTECH = ['React','Node.js','Python','MongoDB','Docker','Flutter','Django','Go'];

async function bulk(db, hash) {
  const t0 = Date.now();
  const users = []; const teachers = [];
  const TF = ['Ayesha','Hassan','Maria','Imran','Sofia','Kamran','Elena','Raj','Lena','Tariq'], TL = ['Khan','Malik','Rossi','Singh','Novak','Haddad','Lee','Silva','Muller','Raza'];
  for (let g = 1; g <= TEACHERS; g++) {
    const t = { _id: new ObjectId(), email: `teacher${g}@campus.dev`, password_hash: hash, full_name: `${['Dr.', 'Prof.'][g % 2]} ${TF[g % 10]} ${TL[Math.floor(g / 10) % 10]}`, role: 'endorser', created_at: new Date() };
    teachers.push(t); users.push(t);
  }
  for (let g = 1; g <= 20; g++) users.push({ _id: new ObjectId(), email: `recruiter${g}@hiring.dev`, password_hash: hash, full_name: `Recruiter ${g}`, role: 'recruiter', created_at: new Date() });
  await db.collection('users').insertMany(users, { ordered: false });

  let cid = 0, userBatch = [], profBatch = [];
  const flush = async () => {
    if (!userBatch.length) return;
    await Promise.all([db.collection('users').insertMany(userBatch, { ordered: false }), db.collection('profiles').insertMany(profBatch, { ordered: false })]);
    userBatch = []; profBatch = [];
  };
  for (let g = 1; g <= N; g++) {
    const first = FIRST[(g * 7 + Math.floor(g / 3)) % 40], last = LAST[(g * 11 + Math.floor(g / 5)) % 30];
    const fullName = `${first} ${last}`; const id = new ObjectId();
    userBatch.push({ _id: id, email: `student${g}@campus.dev`, password_hash: hash, full_name: fullName, role: 'student', created_at: new Date() });
    // skills: 4 persona skills (primary/secondary categories alternating) + 0-3 random ones, no duplicates
    const have = new Map();
    for (let k = 1; k <= 4 + (g % 4); k++) {
      const cat = k <= 4 ? (k % 2 === 1 ? PRIMARY[g % 10] : SECOND[g % 10]) : 1 + Math.floor(rnd() * 16);
      const s = pick(skillsByCat.get(cat));
      if (have.has(s.skill_id)) continue;
      cid++;
      const evidence = [];
      if (cid % 20 < 9) for (let e = 1; e <= 1 + (cid % 3); e++) evidence.push({ evidence_id: new ObjectId(), type: ETYPES[(cid + e) % 6], title: `Evidence for ${s.name}`, url: `https://example.com/evidence/${cid}/${e}` });
      const endorsements = [];
      if (cid % 5 === 0) { const t = teachers[cid % TEACHERS]; endorsements.push({ endorsement_id: new ObjectId(), by_id: t._id, by: t.full_name, comment: ECOMM[cid % 4], at: new Date() }); }
      if (cid % 15 === 0) { const t = teachers[(cid * 7 + 3) % TEACHERS]; if (!endorsements.some((x) => x.by_id.equals(t._id))) endorsements.push({ endorsement_id: new ObjectId(), by_id: t._id, by: t.full_name, comment: 'Would recommend without hesitation.', at: new Date() }); }
      have.set(s.skill_id, { claim_id: new ObjectId(), skill_id: s.skill_id, skill: s.name, category_id: s.category_id, category: catName.get(s.category_id), level: 1 + Math.floor(rnd() * 5), trust: 0, evidence, endorsements });
    }
    const uni = UNIS[Math.floor(g / 10) % 12];
    const projects = [];
    if (g % 5 !== 4) for (let k = 1; k <= (g % 5 === 0 ? 2 : 1); k++) projects.push({ project_id: new ObjectId(), title: PTITLE[(g + k) % 10], description: `Built as a ${PKIND[(g + k) % 4]}.`, url: `https://github.com/example/project-${g}-${k}`, tech: [PTECH[(g + k) % 8]] });
    const items = [{ item_id: new ObjectId(), kind: 'education', title: `BS ${['Computer Science', 'Software Engineering', 'Information Technology', 'Data Science'][g % 4]}`, organization: uni, start_date: `${2022 + (g % 4)}-09-01`, end_date: null, details: `Expected graduation in ${2026 + (g % 3)}.` }];
    if (g % 10 < 3) items.push({ item_id: new ObjectId(), kind: 'experience', title: ['Software Intern', 'Junior Developer', 'Research Assistant', 'Freelance Developer'][g % 4], organization: ['Northwind Labs', 'Acme Software', 'Blue Harbor', 'Orbit Systems', 'Pixel Foundry'][g % 5], start_date: '2025-06-01', end_date: '2025-09-01', details: 'Worked on real features with a small team.' });
    profBatch.push(profileDoc(id, fullName, { username: `${first.toLowerCase()}.${last.toLowerCase()}${g}`, headline: HEAD[g % 10], bio: 'Student who enjoys building real projects and learning in public.',
      university: uni, location: { city: CITY[g % 10], country: CTRY[g % 10] }, is_public: g % 20 !== 0, theme: THEMES[g % 10], skills: [...have.values()], projects, items }));
    if (userBatch.length >= 4000) { await flush(); if (g % 20000 === 0) log(`  ${g.toLocaleString()} students loaded`); }
  }
  await flush();
  log(`bulk load finished: ${N.toLocaleString()} students, ${cid.toLocaleString()} skill claims in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

// ---------------------------------------------------------------- 5. indexes + views
async function indexes(db) {
  const t0 = Date.now();
  await db.collection('users').createIndexes([{ key: { email: 1 }, name: 'uq_email', unique: true }, { key: { role: 1 }, name: 'ix_role' }]);
  await db.collection('profiles').createIndexes([
    { key: { username: 1 }, name: 'uq_username', unique: true },                                             // B-tree, unique
    { key: { 'skills.skill_id': 1, 'skills.trust': -1 }, name: 'ix_skill_trust' },                           // compound MULTIKEY (one entry per array element)
    { key: { concepts: 1 }, name: 'ix_concepts' },                                                           // multikey: replaces the GIN index
    { key: { name_tokens: 1 }, name: 'ix_name_tokens' },                                                     // multikey: word-prefix name search
    { key: { 'skills.claim_id': 1 }, name: 'ix_claim_id' },
    { key: { 'skills.endorsements.endorsement_id': 1 }, name: 'ix_endorsement_id' },
    { key: { is_public: 1, university: 1 }, name: 'ix_public_university', partialFilterExpression: { is_public: true } },   // partial index
    { key: { _id: 'hashed' }, name: 'hx_id_demo' },                                                          // hashed index (equality only)
  ]);
  await db.collection('profile_history').createIndexes([
    { key: { user_id: 1, valid_from: -1 }, name: 'ix_user_time' },
    { key: { user_id: 1 }, name: 'uq_one_open_version', unique: true, partialFilterExpression: { valid_to: { $type: 'null' } } },   // replaces the GiST EXCLUDE constraint
  ]);
  await db.collection('skills').createIndexes([{ key: { name_lc: 1 }, name: 'uq_skill_name', unique: true }, { key: { category_id: 1 }, name: 'ix_category' }]);
  await db.collection('skill_aliases').createIndexes([{ key: { alias: 1 }, name: 'ix_alias' }]);
  await db.collection('shortlists').createIndexes([{ key: { recruiter_id: 1, student_id: 1 }, name: 'uq_shortlist', unique: true }]);
  log(`indexes built in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

async function views(db) {
  for (const v of ['public_profiles']) { try { await db.dropCollection(v); } catch { /* not there */ } }
  await db.createCollection('public_profiles', {
    viewOn: 'profiles',
    pipeline: [{ $match: { is_public: true } }, { $project: { embedding: 0, concepts: 0, name_tokens: 0, name_lc: 0, rev: 0, last_change: 0, settings: 0, 'skills.endorsements.by_id': 0 } }],
  });
  log('read-only view public_profiles created (hides private profiles and internal fields)');
}

// ---------------------------------------------------------------- run
const root = await bootstrap();
const admin = root.db('admin');
await roles(admin);
if (reset) { await root.db(DB).dropDatabase(); log('database dropped'); }
const db = root.db(DB);
if ((await db.listCollections({ name: 'users' }).toArray()).length) { console.log('Database already exists. Run with --reset to rebuild it.'); await root.close(); process.exit(0); }
const hash = await bcrypt.hash('demo1234', 10);
await collections(db);
await loadCatalogue(db);
await demo(db, hash);
await bulk(db, hash);
await indexes(db);
await views(db);
const counts = { users: await db.collection('users').countDocuments(), profiles: await db.collection('profiles').estimatedDocumentCount() };
log(`done: ${counts.users.toLocaleString()} users, ${counts.profiles.toLocaleString()} profiles`);
await root.close();
