import 'dotenv/config';
import pg from 'pg';

const { Pool, types } = pg;
types.setTypeParser(1700, (v) => parseFloat(v));   // numeric  -> number
types.setTypeParser(20, (v) => Number(v));          // bigint   -> number (ids and counts fit comfortably)
types.setTypeParser(1082, (v) => v);                // date     -> 'YYYY-MM-DD' string

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://sl_app:skillledger_app@localhost:5432/skillledger',
  max: 14,
});

// Which database role each kind of visitor runs as.  Whitelisted: SET ROLE cannot take a parameter.
const ROLE_SQL = { student: 'sl_student', endorser: 'sl_endorser', recruiter: 'sl_recruiter', admin: 'sl_admin' };

/**
 * Runs fn(client) inside ONE transaction, as the PostgreSQL role that matches the logged-in user.
 * Row-level security reads app.user_id to know who is asking.
 * Anonymous visitors (user = null) run as sl_public.
 */
export async function asUser(user, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE ${user ? ROLE_SQL[user.role] : 'sl_public'}`);
    await client.query(`SELECT set_config('app.user_id', $1, true)`, [user ? String(user.id) : '']);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Plain query as the login role (used only for register / login helper functions). */
export const query = (text, params) => pool.query(text, params);

/** Converts PostgreSQL errors into friendly HTTP errors. */
export function httpError(e) {
  const map = {
    '42501': [403, 'You are not allowed to do that.'],
    '23505': [409, 'That already exists.'],
    '23514': [400, 'That value is not allowed.'],
    '23503': [400, 'That refers to something that does not exist.'],
    '22P02': [400, 'Invalid input.'],
    'P0002': [404, 'Not found.'],
    '55P03': [409, 'That row is locked by another transaction.'],
  };
  const [status, fallback] = map[e.code] || [500, 'Something went wrong.'];
  const message = ['42501', 'P0002', '23514'].includes(e.code) && e.message && !/^permission denied|row-level security/.test(e.message) ? e.message : fallback;
  return { status, message, code: e.code };
}
