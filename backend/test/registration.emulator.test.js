// backend/test/registration.emulator.test.js
// End-to-end sign-up on the Firebase Emulator Suite: the app's own workflow
// (mobile/src/lib/registration.ts) with real Firebase Authentication (Auth emulator, REST API
// as the app's Firebase SDK would call it) and this backend on the Firestore emulator.
// Runs only on the emulators (npm run test:emulator); skipped otherwise. Never the real project.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { getAuth } from 'firebase-admin/auth';
import { createAuthProbe, createAuthVerifier } from '../src/lib/auth.js';
import { getFirebaseApp } from '../src/lib/firebaseAdmin.js';
import { C } from '../src/domain/constants.js';
import { startTestServer } from './helpers.js';
import { RegistrationError, register } from '../../mobile/src/lib/registration.ts';

const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const skip = !AUTH_HOST || !process.env.FIRESTORE_EMULATOR_HOST ? 'needs the Firebase emulators (npm run test:emulator)' : false;

// Failure switches (see wrapStore).
const fault = { transaction: null };
const grpc = (code, message) => Object.assign(new Error(message), { code });
// Store that can refuse transactions (like a used-up quota).
function wrapStore(store) {
  return {
    ...store,
    kind: store.kind,
    async runTransaction(fn) {
      if (fault.transaction === 'refused') throw grpc(8, 'Quota exceeded.');
      return store.runTransaction(fn);
    },
  };
}

let t;
let adminAuth;
before(async () => {
  if (skip) return;
  t = await startTestServer({ verifyToken: createAuthVerifier('firebase'), wrapStore, checkAuth: createAuthProbe('firebase') });
  adminAuth = getAuth(await getFirebaseApp());
});
after(() => t?.close());
beforeEach(() => { fault.transaction = null; });

// Firebase Authentication through the Auth emulator's REST API (what the Firebase SDK calls).
const AUTH_ERRORS = { EMAIL_EXISTS: 'auth/email-already-in-use', INVALID_PASSWORD: 'auth/invalid-credential', INVALID_LOGIN_CREDENTIALS: 'auth/invalid-credential', EMAIL_NOT_FOUND: 'auth/user-not-found' };
// Calls the Auth emulator; errors get Firebase codes.
async function identity(method, body) {
  const r = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=emulator-key`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const j = await r.json();
  if (j.error) {
    const key = String(j.error.message).split(' ')[0];
    throw Object.assign(new Error(j.error.message), { code: AUTH_ERRORS[key] ?? (key.startsWith('WEAK_PASSWORD') ? 'auth/weak-password' : `auth/${key.toLowerCase()}`) });
  }
  return j;
}

// The app side: a signed-in Firebase user plus API calls with its ID token.
// options.dropNextBootstrapAnswer: the request reaches the server, the answer is lost.
function appClient(options = {}) {
  let user = null;
  // Calls our API as the signed-in user.
  const api = async (method, path, body) => {
    let r;
    try {
      r = await fetch(`${t.base}${path}`, {
        method, headers: { 'content-type': 'application/json', ...(user ? { authorization: `Bearer ${user.idToken}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw Object.assign(new Error('Cannot reach the Orby server.'), { status: 0 });
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(j?.error?.message ?? `HTTP ${r.status}`), { status: r.status, profileWritten: j?.error?.profileWritten });
    return j;
  };
  const calls = [];
  const deps = {
    health: () => api('GET', '/health').then((h) => ({ ...h, authMode: 'firebase' })), // test server reports 'dev'; the token check is Firebase
    ready: () => api('GET', '/health/ready'),
    createAccount: async (email, password) => {
      calls.push('create');
      const j = await identity('signUp', { email, password, returnSecureToken: true });
      user = { uid: j.localId, idToken: j.idToken };
      return { uid: j.localId };
    },
    signIn: async (email, password) => {
      calls.push('signIn');
      const j = await identity('signInWithPassword', { email, password, returnSecureToken: true });
      user = { uid: j.localId, idToken: j.idToken };
      return { uid: j.localId };
    },
    signOut: async () => { calls.push('signOut'); user = null; },
    deleteAccount: async (uid) => {
      calls.push(`delete:${uid}`);
      if (!user || user.uid !== uid) throw new Error('not the new account');
      await identity('delete', { idToken: user.idToken });
      user = null;
    },
    bootstrap: async (nickname) => {
      calls.push('bootstrap');
      const result = await api('POST', '/api/me/bootstrap', { nickname });
      if (options.dropNextBootstrapAnswer) {
        options.dropNextBootstrapAnswer = false;
        throw Object.assign(new Error('Cannot reach the Orby server.'), { status: 0 });
      }
      return result;
    },
    sleep: async () => {},
  };
  return { deps, calls, user: () => user, api };
}

let n = 0;
// New test user data.
const fresh = () => ({ email: `reg${Date.now()}_${++n}@orby.test`, password: 'emulator-pw-1', nickname: `Reg ${n}` });
// Firebase account by email, or null.
const firebaseUser = (email) => adminAuth.getUserByEmail(email).catch(() => null);
// Orby profile, or null.
const profile = (uid) => t.store.get(C.users, uid);

test('successful registration: Firebase account and Firestore profile both exist', { skip }, async () => {
  const input = fresh();
  const c = appClient();
  const r = await register(input, c.deps);
  assert.equal(r.outcome, 'created');
  const fb = await firebaseUser(input.email);
  assert.ok(fb, 'Firebase account exists');
  assert.equal((await profile(fb.uid)).nickname, input.nickname);
  assert.ok(await t.store.get(C.privateProfiles, fb.uid));
  // The new user can use the API right away.
  assert.equal((await c.api('GET', '/api/me')).uid, fb.uid);
});

test('Firebase account creation fails (weak password at Firebase): no profile', { skip }, async () => {
  const input = { ...fresh(), password: 'abcdef' };
  const c = appClient();
  // Firebase itself rejects it here (the emulator accepts 6+, so force a server-side refusal).
  c.deps.createAccount = async () => { throw Object.assign(new Error('weak'), { code: 'auth/weak-password' }); };
  await assert.rejects(register(input, c.deps), (e) => e instanceof RegistrationError && e.reason === 'account_creation_failed');
  assert.equal(await firebaseUser(input.email), null);
});

test('profile setup refused (quota): the new Firebase account is rolled back', { skip }, async () => {
  const input = fresh();
  fault.transaction = 'refused';
  const c = appClient();
  await assert.rejects(register(input, c.deps), (e) => e instanceof RegistrationError && e.reason === 'rolled_back');
  assert.equal(await firebaseUser(input.email), null, 'Firebase account removed');
  // Later, with the database back, the same email registers normally.
  fault.transaction = null;
  const r = await register(input, appClient().deps);
  assert.equal(r.outcome, 'created');
});

test('network interruption: answer lost after the profile was written -> retry, one profile', { skip }, async () => {
  const input = fresh();
  const c = appClient({ dropNextBootstrapAnswer: true });
  const r = await register(input, c.deps);
  assert.equal(r.outcome, 'created');
  assert.equal(c.calls.filter((x) => x === 'bootstrap').length, 2);
  assert.ok(!c.calls.some((x) => x.startsWith('delete')));
  const fb = await firebaseUser(input.email);
  assert.equal((await profile(fb.uid)).nickname, input.nickname);
});

test('recovery: Firebase account without a profile is finished with the same password', { skip }, async () => {
  const input = fresh();
  // An earlier attempt created the Firebase account and then stopped.
  const created = await identity('signUp', { email: input.email, password: input.password, returnSecureToken: true });
  assert.equal(await profile(created.localId), null);
  const c = appClient();
  const r = await register(input, c.deps);
  assert.equal(r.outcome, 'resumed');
  assert.equal(r.me.uid, created.localId);
  assert.equal((await profile(created.localId)).nickname, input.nickname);
});

test('recovery with a wrong password: refused, account kept', { skip }, async () => {
  const input = fresh();
  await identity('signUp', { email: input.email, password: input.password, returnSecureToken: true });
  await assert.rejects(register({ ...input, password: 'another-password' }, appClient().deps),
    (e) => e instanceof RegistrationError && e.reason === 'wrong_password');
  assert.ok(await firebaseUser(input.email));
});

test('duplicate registration of a complete account: refused, nothing changed or deleted', { skip }, async () => {
  const input = fresh();
  const first = appClient();
  const r = await register(input, first.deps);
  await first.api('PATCH', '/api/me/privacy', { onboarded: true });
  const c = appClient();
  await assert.rejects(register({ ...input, nickname: 'Someone else' }, c.deps),
    (e) => e instanceof RegistrationError && e.reason === 'already_registered');
  assert.equal(c.user(), null, 'signed out');
  assert.ok(!c.calls.some((x) => x.startsWith('delete')));
  assert.equal((await profile(r.me.uid)).nickname, input.nickname);
  assert.ok(await firebaseUser(input.email));
});

test('backend unavailable: no Firebase account is created', { skip }, async () => {
  const input = fresh();
  const c = appClient();
  c.deps.health = async () => { throw Object.assign(new Error('Cannot reach the Orby server.'), { status: 0 }); };
  await assert.rejects(register(input, c.deps), (e) => e instanceof RegistrationError && e.reason === 'server_unreachable');
  assert.equal(await firebaseUser(input.email), null);
  assert.deepEqual(c.calls, []);
});
