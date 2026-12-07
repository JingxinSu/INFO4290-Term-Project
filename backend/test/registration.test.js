// backend/test/registration.test.js
// Server side of sign-up: profile setup is idempotent (retries and parallel calls make one
// profile, never overwrite one, repair a half-made one), says when a failure wrote nothing
// (profileWritten: false, so the app may undo the Firebase account), the readiness check,
// and 401 (bad token) versus 503 (server problem).
// Runs on the memory store (npm test) and on the Firestore emulator (npm run test:emulator).
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { C } from '../src/domain/constants.js';
import { HttpError } from '../src/lib/errors.js';
import { startTestServer } from './helpers.js';

// Switches the tests flip to make the store fail like Firestore does.
const fault = { transaction: null, read: null };
// gRPC status codes, as firebase-admin reports them.
const grpc = (code, message) => Object.assign(new Error(message), { code });

// Store that can fail on demand: 'refused' = nothing saved (quota used up),
// 'lost' = saved, then the connection dropped.
function wrapStore(store) {
  return {
    ...store,
    kind: store.kind,
    async get(name, id) {
      if (fault.read) throw fault.read;
      return store.get(name, id);
    },
    async runTransaction(fn) {
      if (fault.transaction === 'refused') throw grpc(8, 'Quota exceeded.');
      const result = await store.runTransaction(fn);
      if (fault.transaction === 'lost') throw grpc(4, 'Deadline exceeded');
      return result;
    },
  };
}

// Token check that knows a few fake tokens:
//   "user:<uid>:<email>" is valid; "expired" is a bad token; "outage" means Firebase is unreachable.
async function verifyToken(token) {
  if (token === 'outage') throw new HttpError(503, 'auth_unavailable', 'The server cannot check sign-ins right now.');
  const [kind, uid, email] = token.split(':');
  if (kind !== 'user' || !uid) throw new Error('bad token');
  return { uid, email: email ?? null };
}

let authDown = false;
let t;
before(async () => {
  t = await startTestServer({
    verifyToken, wrapStore,
    checkAuth: async () => { if (authDown) throw new HttpError(503, 'auth_unavailable', 'The server cannot check sign-ins right now.'); },
  });
});
after(() => t?.close());
beforeEach(() => { fault.transaction = null; fault.read = null; authDown = false; });

let n = 0;
// A new user id and email for each test.
const fresh = () => { n++; const uid = `reg_${Date.now()}_${n}`; return { uid, email: `${uid}@example.test`, token: `user:${uid}:${uid}@example.test` }; };
// Sends one request with a token.
async function call(token, method, path, body) {
  const r = await fetch(`${t.base}${path}`, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
// Makes the profile for user u.
const bootstrap = (u, body = {}) => call(u.token, 'POST', '/api/me/bootstrap', body);

test('new account: bootstrap creates the profile once (created: true), not onboarded', async () => {
  const u = fresh();
  const r = await bootstrap(u, { nickname: 'Jing' });
  assert.equal(r.status, 200);
  assert.equal(r.body.created, true);
  assert.equal(r.body.profile.nickname, 'Jing');
  assert.equal(r.body.privacy.onboarded, false);
  assert.equal(r.body.privacy.email, u.email);
});

test('retry is idempotent: same profile, created: false, nothing overwritten', async () => {
  const u = fresh();
  const first = await bootstrap(u, { nickname: 'First' });
  const again = await bootstrap(u, { nickname: 'Second' });
  assert.equal(again.status, 200);
  assert.equal(again.body.created, false);
  assert.equal(again.body.profile.nickname, 'First');
  assert.equal(again.body.profile.avatar, first.body.profile.avatar);
  // Onboarding progress is kept too.
  await call(u.token, 'PATCH', '/api/me/privacy', { onboarded: true });
  const later = await bootstrap(u, { nickname: 'Third' });
  assert.equal(later.body.privacy.onboarded, true);
  assert.equal(later.body.profile.nickname, 'First');
});

test('parallel bootstraps (double tap, retry racing the first call): exactly one profile', async () => {
  const u = fresh();
  const results = await Promise.all([1, 2, 3, 4].map((i) => bootstrap(u, { nickname: `Tap ${i}` })));
  assert.ok(results.every((r) => r.status === 200), JSON.stringify(results.map((r) => r.status)));
  assert.equal(results.filter((r) => r.body.created).length, 1, 'only one call created it');
  assert.equal(new Set(results.map((r) => r.body.profile.nickname)).size, 1, 'everyone sees the same profile');
  const docs = await t.store.query(C.users, [['nickname', '==', results[0].body.profile.nickname]]);
  assert.equal(docs.filter((d) => d.id === u.uid).length, 1);
});

test('half-made profile (public part only) is repaired, not replaced', async () => {
  const u = fresh();
  await t.store.set(C.users, u.uid, { nickname: 'Half', avatar: 'X', interests: [], bio: '', restricted: false, createdAt: new Date().toISOString() });
  const r = await bootstrap(u, { nickname: 'New' });
  assert.equal(r.status, 200);
  assert.equal(r.body.created, false);
  assert.equal(r.body.profile.nickname, 'Half');
  assert.equal(r.body.privacy.onboarded, false);
  assert.ok(await t.store.get(C.privateProfiles, u.uid), 'private settings created');
});

test('invalid nickname: 400 with profileWritten: false, nothing written', async () => {
  const u = fresh();
  const r = await bootstrap(u, { nickname: 'x'.repeat(31) });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.profileWritten, false);
  assert.equal(await t.store.get(C.users, u.uid), null);
});

test('no nickname and a long email: default nickname fits (at most 30 characters)', async () => {
  const uid = `reg_long_${Date.now()}`;
  const local = 'a'.repeat(40);
  const r = await call(`user:${uid}:${local}@example.test`, 'POST', '/api/me/bootstrap', {});
  assert.equal(r.status, 200);
  assert.equal(r.body.profile.nickname, 'a'.repeat(30));
});

test('Firestore refuses (quota used up): 503 quota_exceeded, profileWritten: false, nothing written', async () => {
  const u = fresh();
  fault.transaction = 'refused';
  const r = await bootstrap(u, { nickname: 'Q' });
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'quota_exceeded');
  assert.equal(r.body.error.profileWritten, false);
  fault.transaction = null;
  assert.equal(await t.store.get(C.users, u.uid), null);
});

test('connection lost after the commit: no profileWritten mark (ambiguous), and a retry succeeds', async () => {
  const u = fresh();
  fault.transaction = 'lost';
  const r = await bootstrap(u, { nickname: 'Lost' });
  assert.ok(r.status >= 500);
  assert.equal(r.body.error.profileWritten, undefined, 'the app must not delete this account');
  fault.transaction = null;
  const retry = await bootstrap(u, { nickname: 'Lost' });
  assert.equal(retry.status, 200);
  assert.equal(retry.body.created, false, 'the first call had written it');
  assert.equal(retry.body.profile.nickname, 'Lost');
});

test('readiness: 200 when the database and sign-ins work', async () => {
  const r = await call(null, 'GET', '/health/ready');
  assert.equal(r.status, 200);
  assert.equal(r.body.ready, true);
});

test('readiness: 503 with the reason when sign-ins cannot be checked', async () => {
  // A fresh server, so no earlier good result is cached.
  const s = await startTestServer({ verifyToken, checkAuth: async () => { throw new HttpError(503, 'auth_unavailable', 'The server cannot check sign-ins right now.'); } });
  try {
    const r = await fetch(`${s.base}/health/ready`);
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error.code, 'auth_unavailable');
  } finally { await s.close(); }
});

test('readiness: 503 quota_exceeded when the database refuses reads', async () => {
  const s = await startTestServer({ verifyToken, wrapStore: (store) => ({ ...store, kind: store.kind, get: async () => { throw grpc(8, 'Quota exceeded.'); } }) });
  try {
    const r = await fetch(`${s.base}/health/ready`);
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error.code, 'quota_exceeded');
  } finally { await s.close(); }
});

test('bad token: 401; Firebase not reachable: 503 (not "invalid or expired token")', async () => {
  assert.equal((await call('expired', 'POST', '/api/me/bootstrap', {})).status, 401);
  const r = await call('outage', 'POST', '/api/me/bootstrap', {});
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'auth_unavailable');
});
