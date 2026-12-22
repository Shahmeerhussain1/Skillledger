import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authOptional, wrap } from './auth.js';
import { connect, client, httpError, DB_NAME } from './db.js';
import { startAudit, stopAudit } from './audit.js';
import account from './routes/account.js';
import me from './routes/me.js';
import pub from './routes/public.js';
import admin from './routes/admin.js';
import lab from './routes/lab.js';

await connect();
const app = express();
app.use(cors());
app.use(express.json({ limit: '200kb' }));
app.use(authOptional);

app.get('/api/health', wrap(async (_req, res) => {
  const info = await client.db('admin').command({ buildInfo: 1 }).catch(() => null);
  const ping = await client.db(DB_NAME).command({ ping: 1 });
  res.json({ ok: ping.ok === 1, now: new Date(), version: info?.version ?? 'unknown', database: DB_NAME });
}));
app.use('/api', account, me, pub, admin, lab);
app.use('/api', (_req, res) => res.status(404).json({ error: 'No such endpoint.' }));

// In production the React build is served by the same process
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  const { status, message, code } = httpError(err);
  if (status === 500) console.error(err);
  res.status(status).json({ error: message, code });
});

await startAudit();
const port = process.env.PORT || 7000;
const server = app.listen(port, () => console.log(`SkillLedger API (MongoDB) listening on http://localhost:${port}`));
const bye = async () => { server.close(); await stopAudit(); await client.close(); process.exit(0); };
process.on('SIGINT', bye); process.on('SIGTERM', bye);
