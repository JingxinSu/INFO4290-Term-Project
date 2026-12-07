// backend/test/helpers.js
// Test helper: starts a seeded API on a random port.
import { createApp } from '../src/app.js';
import { C } from '../src/domain/constants.js';
import { createAuthVerifier } from '../src/lib/auth.js';
import { seedDemoData } from '../src/seed/demoData.js';
import { loadSettings, requireCloudPermission } from '../src/lib/settings.js';
import { createMemoryStore } from '../src/store/memoryStore.js';

// TEST_STORE=firestore: use real Firestore, in "test_" collections that are emptied first.
async function makeStore() {
  if (process.env.TEST_STORE !== 'firestore') return createMemoryStore();
  loadSettings();
  // Real Firestore only through test:firestore (which asks first); the emulator is always fine.
  requireCloudPermission('TEST_STORE=firestore');
  const { createFirestoreStore } = await import('../src/store/firestoreStore.js');
  const store = await createFirestoreStore({ prefix: 'test_' });
  await store.clear(Object.values(C));
  return store;
}

/** Boots a fresh seeded API on a random port. verifyToken: optional custom token check.
 *  wrapStore: optional function that wraps the store (to make it fail in tests).
 *  checkAuth: optional readiness check for sign-ins. */
export async function startTestServer({ verifyToken = createAuthVerifier('dev'), wrapStore, checkAuth } = {}) {
  const store = await makeStore();
  await seedDemoData(store);
  const app = createApp({ store: wrapStore ? wrapStore(store) : store, verifyToken, authMode: 'dev', checkAuth });
  const realtime = app.locals.realtime;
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
  // Opens a real-time stream as uid (or with a raw token). See openStream below.
  const listen = (uid, opts) => openStream(base, uid, opts);
  // Stops the server.
  const close = () => { realtime?.close(); return new Promise((r) => server.close(r)); };
  return { store, as, call, listen, realtime, base, close };
}

// Sorted activity ids from a feed response.
export const ids = (res) => res.body.activities.map((a) => a.id).sort();

// Minimal Server-Sent Events client for tests.
// Returns { status, events, next(name, ms), isEnded(), close() }.
export async function openStream(base, uid, { token } = {}) {
  const controller = new AbortController();
  const auth = token ?? (uid ? `dev:${uid}` : null);
  const res = await fetch(`${base}/api/events`, {
    headers: { accept: 'text/event-stream', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    signal: controller.signal,
  });
  const events = [];
  const waiters = new Set();
  let ended = !res.ok;
  if (res.ok) {
    (async () => {
      const decoder = new TextDecoder();
      let buf = '';
      try {
        for await (const chunk of res.body) {
          buf += decoder.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const name = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (name) { events.push({ name, data: data ? JSON.parse(data) : null }); for (const w of [...waiters]) w(); }
          }
        }
      } catch { /* aborted */ }
      ended = true;
      for (const w of [...waiters]) w();
    })();
  } else {
    await res.body?.cancel();
  }
  let read = 0;
  // Waits for the next event called name (skipping others); null on timeout or end.
  const next = (name, ms = 2000) => new Promise((resolve) => {
    let timer;
    const done = (v) => { clearTimeout(timer); waiters.delete(check); resolve(v); };
    function check() {
      while (read < events.length) {
        const e = events[read++];
        if (e.name === name) { done(e.data); return true; }
      }
      if (ended) { done(null); return true; }
      return false;
    }
    timer = setTimeout(() => done(null), ms);
    if (!check()) waiters.add(check);
  });
  return { status: res.status, events, next, isEnded: () => ended, close: () => controller.abort() };
}
