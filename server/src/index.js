import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { authOptional } from './auth.js';
import { httpError, pool } from './db.js';
import account from './routes/account.js';
import me from './routes/me.js';
import pub from './routes/public.js';
import admin from './routes/admin.js';
import lab from './routes/lab.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '200kb' }));
app.use(authOptional);

app.get('/api/health', async (_req, res) => {
  const { rows } = await pool.query('SELECT now() AS now, current_setting($1) AS version', ['server_version']);
  res.json({ ok: true, ...rows[0] });
});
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

const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`SkillLedger API listening on http://localhost:${port}`));
