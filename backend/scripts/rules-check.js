// backend/scripts/rules-check.js
// NFR-02 check of the Firestore Security Rules, signed in as a normal user (maya).
// It calls the Firestore REST API the same way a modified app could, with maya's ID token.
// Only reads, plus one write that the rules must refuse.
// Run: npm run rules:emulator  (local emulator, firestore.rules from this repo; seeds demo data first)
//      npm run rules:check -- --use-cloud-quota  (the DEPLOYED rules; needs the seeded demo data)
import { exitUnlessCloudAllowed, loadSettings, usingEmulator } from '../src/lib/settings.js';
import { idTokenFor } from './idToken.js';

loadSettings();
exitUnlessCloudAllowed('npm run rules:check');
const project = process.env.FIREBASE_PROJECT_ID;
const host = usingEmulator() ? `http://${process.env.FIRESTORE_EMULATOR_HOST}` : 'https://firestore.googleapis.com';
const base = `${host}/v1/projects/${project}/databases/(default)/documents`;
if (usingEmulator()) {
  // The emulator starts empty: add the demo data (the Admin SDK is not limited by the rules).
  const { createFirestoreStore } = await import('../src/store/firestoreStore.js');
  const { seedDemoData } = await import('../src/seed/demoData.js');
  await seedDemoData(await createFirestoreStore());
}
console.log(`Checking rules on ${usingEmulator() ? 'the local EMULATOR' : 'the REAL project'}`);
const token = await idTokenFor('maya');

// [what, method, path, expected HTTP status, signed in?]
const CASES = [
  ['public profile of another user', 'GET', '/users/ava', 200, true],
  ['own private profile', 'GET', '/privateProfiles/maya', 200, true],
  ["another user's private profile (email, availability)", 'GET', '/privateProfiles/ava', 403, true],
  ["another user's live location", 'GET', '/locations/ava', 403, true],
  ['own live location (API only)', 'GET', '/locations/maya', 403, true],
  ['own activity', 'GET', '/activities/act_badminton', 200, true],
  ["a stranger's activity (backend decides)", 'GET', '/activities/act_hike', 403, true],
  ["a stranger's exact location / meeting point", 'GET', '/activityPrivate/act_hike', 403, true],
  ['own exact location / meeting point', 'GET', '/activityPrivate/act_badminton', 200, true],
  ['list all reports', 'GET', '/reports', 403, true],
  ['list all blocks', 'GET', '/blocks', 403, true],
  ['admin roles', 'GET', '/adminRoles/admin', 403, true],
  ['audit log', 'GET', '/audit', 403, true],
  ['list all private profiles', 'GET', '/privateProfiles', 403, true],
  ['write own profile directly (e.g. clear "restricted")', 'PATCH', '/users/maya?updateMask.fieldPaths=restricted', 403, true],
  ['public profile without signing in', 'GET', '/users/ava', 403, false],
];

let fails = 0;
for (const [what, method, path, expected, signedIn] of CASES) {
  const r = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(signedIn ? { authorization: `Bearer ${token}` } : {}) },
    body: method === 'PATCH' ? JSON.stringify({ fields: { restricted: { booleanValue: false } } }) : undefined,
  });
  const ok = r.status === expected;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${method} ${path} -> ${r.status} (expected ${expected})  ${what}`);
}
console.log(fails ? `\n${fails} FAILED` : `\nALL ${CASES.length} PASSED`);
process.exit(fails ? 1 : 0);
