// MongoDB connection, collection handles, transactions, and error mapping.
import 'dotenv/config';
import { MongoClient, ObjectId } from 'mongodb';

export const DB_NAME = process.env.MONGO_DB || 'skillledger';
export const URI = process.env.MONGODB_URI
  || `mongodb://sl_app:skillledger_app@127.0.0.1:27017/${DB_NAME}?authSource=admin&replicaSet=rs0&directConnection=true`;

export const client = new MongoClient(URI, { maxPoolSize: 30, retryWrites: true, writeConcern: { w: 'majority', journal: true } });
let handles;
export async function connect() {
  if (handles) return handles;
  await client.connect();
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
      const k = Object.keys(e.keyPattern || {})[0] || '';
      return { status: 409, message: k === 'email' ? 'That email is already registered.' : k === 'username' ? 'That username is taken.' : 'That already exists.', code: 'duplicate' };
    }
    case 121: return { status: 400, message: 'Document validation failed: a value is outside the allowed range or type.', code: 'validation' };
    case 112: return { status: 409, message: 'Someone changed this at the same moment. Please try again.', code: 'write-conflict' };
    case 13: case 8000: return { status: 403, message: 'The database refused this operation (not authorized).', code: 'unauthorized' };
    default: return { status: 500, message: 'Something went wrong on the server.', code: e.code };
  }
}
