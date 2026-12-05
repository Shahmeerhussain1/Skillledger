// Creates the database, runs every SQL file in /db in order, and loads sample data.
//   npm run db:setup            -> create + load
//   npm run db:reset            -> drop the database first
// Environment (all optional):
//   ADMIN_URL      superuser connection string   (default postgres://postgres:postgres@localhost:5432/postgres)
//   DB_NAME        database name                 (default skillledger)
//   APP_PASSWORD   password for the sl_app role  (default skillledger_app)
//   SEED_STUDENTS  how many students to generate (default 100000)
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const dbDir = path.resolve(here, '../../db');
const ADMIN_URL = process.env.ADMIN_URL || 'postgres://postgres:postgres@localhost:5432/postgres';
const DB_NAME = process.env.DB_NAME || 'skillledger';
const APP_PASSWORD = process.env.APP_PASSWORD || 'skillledger_app';
const N = parseInt(process.env.SEED_STUDENTS || '100000', 10);
const TEACHERS = Math.max(5, Math.min(300, Math.floor(N / 500)));
const reset = process.argv.includes('--reset');

const withDb = (url, db) => { const u = new URL(url); u.pathname = '/' + db; return u.toString(); };
const hash = bcrypt.hashSync('demo1234', 8);
const fill = (sql) => sql
  .replaceAll('{{APP_PASSWORD}}', APP_PASSWORD).replaceAll('{{HASH}}', hash)
  .replaceAll('{{N}}', String(N)).replaceAll('{{TEACHERS}}', String(TEACHERS));

const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
if (reset) {
  console.log(`Dropping database ${DB_NAME} ...`);
  await admin.query(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
}
const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB_NAME]);
if (!exists.rowCount) { console.log(`Creating database ${DB_NAME} ...`); await admin.query(`CREATE DATABASE ${DB_NAME}`); }
else if (!reset) { console.log(`Database ${DB_NAME} already exists. Run "npm run db:reset" to rebuild it.`); await admin.end(); process.exit(0); }
await admin.end();

const db = new pg.Client({ connectionString: withDb(ADMIN_URL, DB_NAME) });
await db.connect();
const files = fs.readdirSync(dbDir).filter((f) => /^\d\d_.*\.sql$/.test(f)).sort();
for (const f of files) {
  const t0 = Date.now();
  process.stdout.write(`Running ${f} ... `);
  await db.query(fill(fs.readFileSync(path.join(dbDir, f), 'utf8')));
  console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
await db.query(`GRANT CONNECT ON DATABASE ${DB_NAME} TO sl_app`);
const { rows } = await db.query(`SELECT public_stats() AS s`);
console.log('\nDone. Loaded:', rows[0].s);
console.log('Demo logins (password demo1234): student@skillledger.dev, teacher@skillledger.dev, recruiter@skillledger.dev, admin@skillledger.dev');
await db.end();
