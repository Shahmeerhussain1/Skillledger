// "Is my cloud database ready?" Run:  npm run db:check
// Tests the connection, the replica set, transactions, change streams and the data, and says what to fix.
import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { explainConnectError } from '../src/db.js';

const URI = process.env.MONGODB_URI;
const uriDb = (() => { try { return decodeURIComponent(new URL(URI.replace(/^mongodb(\+srv)?:/, 'http:')).pathname.slice(1)); } catch { return ''; } })();
const DB = process.env.MONGO_DB || uriDb || 'skillledger';
const say = (ok, msg) => console.log(`${ok === true ? '  OK  ' : ok === false ? ' FAIL ' : ' note '} ${msg}`);
let bad = 0;
const c = new MongoClient(URI, { serverSelectionTimeoutMS: 20000 });
try { await c.connect(); await c.db(DB).command({ ping: 1 }); say(true, 'connected to the cluster'); }
catch (e) { say(false, explainConnectError(e)); process.exit(1); }
const db = c.db(DB);
const hello = await c.db('admin').command({ hello: 1 });
say(!!hello.setName, hello.setName ? `replica set "${hello.setName}" (needed for transactions and change streams)` : 'NOT a replica set: use an Atlas URI'); if (!hello.setName) bad++;
const build = await c.db('admin').command({ buildInfo: 1 }).catch(() => null);
if (build) say(null, `MongoDB ${build.version}`);

// transaction
try {
  const s = c.startSession();
  await s.withTransaction(async () => { await db.collection('_check').insertOne({ t: new Date() }, { session: s }); throw new Error('rollback on purpose'); }).catch((e) => { if (e.message !== 'rollback on purpose') throw e; });
  await s.endSession();
  say(true, 'multi-document transaction works (and rolls back)');
} catch (e) { say(false, `transaction failed: ${e.message}`); bad++; }
// change stream
try { const cs = db.collection('users').watch(); await cs.tryNext(); await cs.close(); say(true, 'change streams work'); }
catch (e) { say(false, `change stream failed: ${e.message}`); bad++; }
// write permission
try { await db.collection('_check').insertOne({ ok: 1 }); await db.collection('_check').drop(); say(true, 'this user can write'); }
catch (e) { say(false, `this database user cannot write (${e.message.slice(0, 80)}). In Atlas > Database Access give it "Read and write to any database".`); bad++; }
// data
const names = (await db.listCollections().toArray()).map((x) => x.name);
if (names.includes('profiles')) {
  say(true, `data found: ${(await db.collection('profiles').estimatedDocumentCount()).toLocaleString()} profiles, ${(await db.collection('users').estimatedDocumentCount()).toLocaleString()} users`);
  const st = await db.stats().catch(() => null);
  if (st) say(null, `storage used: ${(st.dataSize / 1048576).toFixed(0)} MB data + ${(st.indexSize / 1048576).toFixed(0)} MB indexes (free M0 allows 512 MB)`);
} else say(null, 'no SkillLedger data yet: run  npm run db:setup');
// optional commands
const ss = await c.db('admin').command({ serverStatus: 1 }).then(() => true, () => false);
say(null, ss ? 'serverStatus available (Recovery lab shows journal bytes)' : 'serverStatus not available on this tier or user (Recovery lab falls back to the cluster timestamp)');
await c.close();
console.log(bad ? `\n${bad} problem(s) above.` : '\nAll good. Next: npm start');
process.exit(bad ? 1 : 0);
