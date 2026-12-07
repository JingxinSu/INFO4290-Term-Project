// mobile/test/registration.test.ts
// Sign-up tests with a fake Firebase and a fake server.
// The emulator version is backend/test/registration.emulator.test.js.
// Run: npm test
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { RegistrationError, register, validateRegistration, type RegistrationDeps } from '../src/lib/registration.ts';

type Me = { uid: string; nickname: string; privacy: { onboarded: boolean } };
type Fail = { status: number; message: string; profileWritten?: boolean; savedFirst?: boolean };

// The fake world.
let accounts: Map<string, { uid: string; password: string }>; // Firebase accounts by email
let profiles: Map<string, Me>; // Orby profiles by uid
let current: string | null; // signed-in uid
let calls: string[]; // what was called, in order
let healthDown: boolean;
let notReady: boolean;
let createError: string | null;
let bootstrapFails: Fail[]; // one failure per bootstrap call, then it works
let deleteFails: boolean;

beforeEach(() => {
  accounts = new Map(); profiles = new Map(); current = null; calls = [];
  healthDown = false; notReady = false; createError = null; bootstrapFails = []; deleteFails = false;
});

// Makes an error like the real ones.
const apiError = (f: Fail) => Object.assign(new Error(f.message), { status: f.status, profileWritten: f.profileWritten });
const authError = (code: string) => Object.assign(new Error(code), { code });

// Fake app functions.
const deps: RegistrationDeps<Me> = {
  health: async () => {
    calls.push('health');
    if (healthDown) throw apiError({ status: 0, message: 'Cannot reach the Orby server.' });
    return { authMode: 'firebase' };
  },
  ready: async () => {
    calls.push('ready');
    if (notReady) throw apiError({ status: 503, message: 'The daily quota is used up.' });
  },
  createAccount: async (email, password) => {
    calls.push('create');
    if (createError) throw authError(createError);
    if (accounts.has(email)) throw authError('auth/email-already-in-use');
    current = `u${accounts.size + 1}`;
    accounts.set(email, { uid: current, password });
    return { uid: current };
  },
  signIn: async (email, password) => {
    calls.push('signIn');
    const a = accounts.get(email);
    if (!a || a.password !== password) throw authError('auth/invalid-credential');
    current = a.uid;
    return { uid: a.uid };
  },
  signOut: async () => { calls.push('signOut'); current = null; },
  deleteAccount: async (uid) => {
    calls.push('delete');
    if (deleteFails || current !== uid) throw new Error('cannot delete');
    for (const [email, a] of accounts) if (a.uid === uid) accounts.delete(email);
    current = null;
  },
  bootstrap: async (nickname) => {
    calls.push('bootstrap');
    const uid = current!;
    const save = () => { if (!profiles.has(uid)) profiles.set(uid, { uid, nickname: nickname ?? 'default', privacy: { onboarded: false } }); };
    const fail = bootstrapFails.shift();
    if (fail?.savedFirst) save(); // saved, then the answer was lost
    if (fail) throw apiError(fail);
    save();
    return structuredClone(profiles.get(uid)!);
  },
  sleep: async () => {},
};

const input = { email: 'jing@test.com', password: 'secret-pw', nickname: 'Jing' };

// Checks that sign-up fails with this reason.
const failsWith = (reason: string, data = input) =>
  assert.rejects(register(data, deps), (e: RegistrationError) => { assert.equal(e.reason, reason, e.message); return true; });

test('success: account and profile both made', async () => {
  const r = await register(input, deps);
  assert.equal(r.outcome, 'created');
  assert.equal(r.me.nickname, 'Jing');
  assert.deepEqual(calls, ['health', 'ready', 'create', 'bootstrap']);
});

test('bad input: nothing is sent', async () => {
  await failsWith('invalid_input', { ...input, email: 'jing@test' });
  await failsWith('invalid_input', { ...input, password: '123' });
  await failsWith('invalid_input', { ...input, nickname: 'x'.repeat(31) });
  assert.deepEqual(calls, []);
  assert.equal(validateRegistration(input), null);
});

test('server down: no account made', async () => {
  healthDown = true;
  await failsWith('server_unreachable');
  assert.equal(accounts.size, 0);
});

test('server not ready (quota used up): no account made', async () => {
  notReady = true;
  await failsWith('server_not_ready');
  assert.equal(accounts.size, 0);
});

test('Firebase cannot make the account: no profile', async () => {
  createError = 'auth/network-request-failed';
  await failsWith('account_creation_failed');
  assert.ok(!calls.includes('bootstrap'));
});

test('profile refused (nothing saved): new account deleted, email free again', async () => {
  bootstrapFails = [{ status: 503, message: 'Quota used up.', profileWritten: false }];
  await failsWith('rolled_back');
  assert.equal(accounts.size, 0);
  assert.equal((await register(input, deps)).outcome, 'created');
});

test('delete fails during rollback: signed out, can finish later', async () => {
  bootstrapFails = [{ status: 400, message: 'Bad nickname.', profileWritten: false }];
  deleteFails = true;
  await failsWith('rolled_back');
  assert.equal(current, null);
  assert.equal((await register(input, deps)).outcome, 'resumed');
});

test('network cut after the profile was saved: retry finds it, one profile', async () => {
  bootstrapFails = [{ status: 0, message: 'Cannot reach the Orby server.', savedFirst: true }];
  assert.equal((await register(input, deps)).outcome, 'created');
  assert.equal(profiles.size, 1);
  assert.ok(!calls.includes('delete'));
});

test('still unsure after retries: never deleted, can finish later', async () => {
  const down = { status: 500, message: 'Server error.' };
  bootstrapFails = [{ ...down, savedFirst: true }, down, down];
  await failsWith('profile_unconfirmed');
  assert.ok(!calls.includes('delete'));
  assert.equal(accounts.size, 1);
  assert.equal((await register(input, deps)).outcome, 'resumed');
  assert.equal(profiles.size, 1);
});

test('recovery: account without a profile is finished with the right password', async () => {
  accounts.set(input.email, { uid: 'old', password: input.password });
  const r = await register(input, deps);
  assert.equal(r.outcome, 'resumed');
  assert.equal(r.me.uid, 'old');
});

test('recovery with the wrong password: refused, nothing changed', async () => {
  accounts.set(input.email, { uid: 'old', password: 'other' });
  await failsWith('wrong_password');
  assert.ok(accounts.has(input.email));
  assert.ok(!calls.includes('delete'));
});

test('email of a finished account: told to sign in, nothing changed', async () => {
  accounts.set(input.email, { uid: 'done', password: input.password });
  profiles.set('done', { uid: 'done', nickname: 'Original', privacy: { onboarded: true } });
  await failsWith('already_registered');
  assert.equal(current, null);
  assert.equal(profiles.get('done')!.nickname, 'Original');
  assert.ok(!calls.includes('delete'));
});

test('profile fails while finishing an old account: never deleted', async () => {
  accounts.set(input.email, { uid: 'old', password: input.password });
  bootstrapFails = [{ status: 503, message: 'Quota used up.', profileWritten: false }];
  await failsWith('profile_unconfirmed');
  assert.ok(accounts.has(input.email));
  assert.ok(!calls.includes('delete'));
});
