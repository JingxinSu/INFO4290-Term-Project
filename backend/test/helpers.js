// backend/test/helpers.js
// Test helper: starts a seeded API on a random port.
import { createApp } from '../src/app.js';
import { createAuthVerifier } from '../src/lib/auth.js';
import { seedDemoData } from '../src/seed/demoData.js';
import { createMemoryStore } from '../src/store/memoryStore.js';

/** Boots a fresh seeded API on a random port. */
export async function startTestServer() {
  const store = createMemoryStore();
  await seedDemoData(store);
  const app = createApp({ store, verifyToken: createAuthVerifier('dev'), authMode: 'dev' });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;

  // Sends one request as uid (no uid = no token).
  const call = async (uid, method, path, body) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(uid ? { authorization: `Bearer dev:${uid}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json };
  };
  // Shortcuts: as('maya').get(path) and so on.
  const as = (uid) => ({
    get: (p) => call(uid, 'GET', p),
    post: (p, b) => call(uid, 'POST', p, b ?? {}),
    patch: (p, b) => call(uid, 'PATCH', p, b),
    put: (p, b) => call(uid, 'PUT', p, b),
    del: (p) => call(uid, 'DELETE', p),
  });
  return { store, as, call, close: () => new Promise((r) => server.close(r)) };
}

// Sorted activity ids from a feed response.
export const ids = (res) => res.body.activities.map((a) => a.id).sort();
