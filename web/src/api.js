const BASE = import.meta.env.VITE_API || '/api';

export const session = {
  get token() { return localStorage.getItem('sl_token'); },
  get user() { try { return JSON.parse(localStorage.getItem('sl_user')); } catch { return null; } },
  save(token, user) { localStorage.setItem('sl_token', token); localStorage.setItem('sl_user', JSON.stringify(user)); },
  clear() { localStorage.removeItem('sl_token'); localStorage.removeItem('sl_user'); },
};

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (session.token) headers.authorization = 'Bearer ' + session.token;
  let res;
  try {
    res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    const e = new Error('Cannot reach the server. Is the API running on port 4001?'); e.status = 0; throw e;
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) { const e = new Error(data?.error || `Request failed (${res.status})`); e.status = res.status; throw e; }
  return data;
}
