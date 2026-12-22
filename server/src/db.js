// MongoDB connection, collection handles, transactions, and error mapping.
import 'dotenv/config';
import { MongoClient, ObjectId } from 'mongodb';

// The database is a cloud MongoDB (Atlas). Nothing runs locally: put your connection string in server/.env as MONGODB_URI.
export const URI = process.env.MONGODB_URI;
if (!URI || !/^mongodb(\+srv)?:\/\//.test(URI)) {
  console.error('\nMONGODB_URI is missing or not a MongoDB connection string.\n' +
    'Copy server/.env.example to server/.env and paste your Atlas URI (mongodb+srv://user:password@cluster.xxxxx.mongodb.net/).\n');
  process.exit(1);
}
const uriDb = (() => { try { return decodeURIComponent(new URL(URI.replace(/^mongodb(\+srv)?:/, 'http:')).pathname.slice(1)); } catch { return ''; } })();
export const DB_NAME = process.env.MONGO_DB || uriDb || 'skillledger';

export const client = new MongoClient(URI, { maxPoolSize: 20, retryWrites: true, serverSelectionTimeoutMS: 20000, writeConcern: { w: 'majority' } });
let handles;
export async function connect() {
  if (handles) return handles;
  try { await client.connect(); await client.db(DB_NAME).command({ ping: 1 }); }
  catch (e) { throw new Error(explainConnectError(e)); }
  const db = client.db(DB_NAME);
  handles = {
    db, users: db.collection('users'), profiles: db.collection('profiles'), history: db.collection('profile_history'),
    skills: db.collection('skills'), categories: db.collection('categories'), aliases: db.collection('skill_aliases'),
    shortlists: db.collection('shortlists'), audit: db.collection('audit_log'), ledger: db.collection('lab_ledger'),
    counters: db.collection('counters'),
  };
  return handles;
}
export const H = () => handles;

/** Transaction with automatic retry on transient errors (this is what ACID costs in MongoDB: a replica set + a session). */
export async function withTxn(fn, opts = {}) {
  const session = client.startSession();
  try {
    return await session.withTransaction(() => fn(session), {
      readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary', ...opts,
    });
  } finally { await session.endSession(); }
}

export const oid = (v) => { try { return v && ObjectId.isValid(String(v)) && String(v).length === 24 ? new ObjectId(String(v)) : null; } catch { return null; } };
export const httpErr = (status, message) => Object.assign(new Error(message), { status });

/** Maps MongoDB error codes to HTTP answers (the equivalent of the old PostgreSQL SQLSTATE table). */
export function httpError(e) {
  switch (e.code) {
    case 11000: {
      const k = Object.keys(e.keyPattern || {})[0] || (/email/.test(e.message) ? 'email' : /username/.test(e.message) ? 'username' : '');
      return { status: 409, message: k === 'email' ? 'That email is already registered.' : k === 'username' ? 'That username is taken.' : 'That already exists.', code: 'duplicate' };
    }
    case 121: return { status: 400, message: 'Document validation failed: a value is outside the allowed range or type.', code: 'validation' };
    case 112: return { status: 409, message: 'Someone changed this at the same moment. Please try again.', code: 'write-conflict' };
    case 13: case 8000: return { status: 403, message: 'The database refused this operation (not authorized).', code: 'unauthorized' };
    default: return { status: 500, message: 'Something went wrong on the server.', code: e.code };
  }
}

/** Turns the usual Atlas connection failures into a sentence that says what to fix. */
export function explainConnectError(e) {
  const m = String(e.message || e);
  if (/bad auth|Authentication failed|AuthenticationFailed/i.test(m)) return 'Atlas refused the username or password in MONGODB_URI. Check Database Access in Atlas (special characters in the password must be URL-encoded).';
  if (/ENOTFOUND|querySrv|ECONNREFUSED.*srv/i.test(m)) return 'The cluster address in MONGODB_URI could not be found. Copy the connection string again from Atlas (Connect > Drivers).';
  if (/Server selection timed out|ReplicaSetNoPrimary|MongoServerSelectionError|ETIMEDOUT/i.test(m)) return 'Could not reach the cluster. In Atlas open Network Access and add your current IP address (or 0.0.0.0/0 for a course demo), then try again.';
  return `Could not connect to MongoDB: ${m}`;
}
