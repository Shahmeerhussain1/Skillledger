// Starts a local MongoDB: single-node REPLICA SET (needed for transactions and change streams) with AUTH on.
// Stop it with Ctrl+C.  Use MONGOD_BIN=/path/to/mongod if "mongod" is not on your PATH.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.mongo-data');
const keyFile = path.join(root, '.mongo-keyfile');
fs.mkdirSync(path.join(dir, 'db'), { recursive: true });
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.randomBytes(48).toString('base64'), { mode: 0o400 });
const port = process.env.MONGO_PORT || '27017';

const args = ['--dbpath', path.join(dir, 'db'), '--port', port, '--bind_ip', '127.0.0.1',
  '--replSet', 'rs0', '--auth', '--keyFile', keyFile, '--wiredTigerCacheSizeGB', '1',
  '--logpath', path.join(dir, 'mongod.log'), '--logappend'];
const child = spawn(process.env.MONGOD_BIN || 'mongod', args, { stdio: 'inherit' });
child.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => child.kill('SIGINT'));
process.on('SIGTERM', () => child.kill('SIGTERM'));
console.log(`mongod starting on 127.0.0.1:${port} (replica set rs0, auth on). Data: ${dir}`);
