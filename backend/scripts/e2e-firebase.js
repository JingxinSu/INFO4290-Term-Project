// backend/scripts/e2e-firebase.js
// End-to-end check on the real Firebase project: starts the backend in firestore + firebase
// mode, signs in with real ID tokens, runs the main flows, restarts the backend and checks
// the data is still there. It removes what it creates. Needs backend/.env and the key file.
// Uses roughly 1,000 Firestore reads (Spark plan: 50,000 per day).
// Run: npm run e2e:emulator                      (local emulators, free; seeds demo data first)
//      npm run e2e:firebase -- --use-cloud-quota  (real project)
import { spawn } from 'node:child_process';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getFirebaseApp } from '../src/lib/firebaseAdmin.js';
import { BACKEND_DIR, exitUnlessCloudAllowed, loadSettings, usingEmulator } from '../src/lib/settings.js';
import { idTokenFor } from './idToken.js';

loadSettings();
exitUnlessCloudAllowed('npm run e2e:firebase');
const adminAuth = getAuth(await getFirebaseApp());
if (usingEmulator()) {
  // The emulator starts empty: add the demo data first.
  const { createFirestoreStore } = await import('../src/store/firestoreStore.js');
  const { seedDemoData } = await import('../src/seed/demoData.js');
  await seedDemoData(await createFirestoreStore());
}

const BASE = 'http://127.0.0.1:4100';
let fails = 0;
// Prints PASS or FAIL.
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); if (!ok) fails++; };

// Real Firebase ID token per uid, cached (no password involved).
const tokens = {};
const idToken = async (uid) => (tokens[uid] ??= await idTokenFor(uid));
// Sends one request as a user.
async function call(who, method, path, body, rawToken) {
  const token = rawToken ?? (who ? await idToken(who) : null);
  const r = await fetch(BASE + path, {
    method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

// Starts the backend and waits until it listens.
function startServer() {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ['src/index.js'], { cwd: BACKEND_DIR, env: { ...process.env, PORT: '4100' } });
    let out = '';
    p.stdout.on('data', (d) => { out += d; if (out.includes('Orby API on')) resolve(p); });
    p.stderr.on('data', (d) => { out += d; });
    p.on('exit', (c) => reject(new Error(`server exited ${c}: ${out}`)));
  });
}
// Stops the backend.
const stop = (p) => new Promise((r) => { p.removeAllListeners('exit'); p.on('exit', r); p.kill(); });

let server = await startServer();
const health = (await (await fetch(`${BASE}/health`)).json());
check('health: firestore + firebase', health.store === 'firestore' && health.authMode === 'firebase', JSON.stringify(health));

// B04: no token and demo tokens are refused; demo login route is gone.
check('no token -> 401', (await call(null, 'GET', '/api/me')).status === 401);
check('dev:admin token -> 401', (await call(null, 'GET', '/api/admin/reports', undefined, 'dev:admin')).status === 401);
check('/dev-auth not available', (await fetch(`${BASE}/dev-auth/accounts`)).status === 404);

// Demo users line up with their Auth accounts.
const me = await call('maya', 'GET', '/api/me');
check('maya signs in with a Firebase token', me.status === 200 && me.body.uid === 'maya', `friends ${me.body?.discovery?.friendCount}`);
const leo = await call('leo', 'GET', '/api/me');
check('leo: Explore locked (4 friends)', leo.status === 200 && leo.body.discovery.eligible === false);

// Feeds.
const friendsFeed = await call('maya', 'GET', '/api/activities?mode=friends');
check('friends feed', friendsFeed.status === 200 && friendsFeed.body.activities.length > 0, `${friendsFeed.body?.activities?.length} activities`);
const explore = await call('maya', 'GET', '/api/activities?mode=explore');
check('explore feed', explore.status === 200, `${explore.body?.activities?.length ?? explore.body?.error?.code} activities`);
const locs = await call('maya', 'GET', '/api/friends/locations');
check('friend locations', locs.status === 200, `${locs.body?.length ?? locs.body?.error?.code}`);
const friends = await call('maya', 'GET', '/api/friends');
check('friends list', friends.status === 200, `${friends.body?.friends?.length} friends`);

// Create, join, leave.
const start = new Date(Date.now() + 3 * 3600e3).toISOString();
const created = await call('maya', 'POST', '/api/activities', {
  title: 'E2E persistence check', category: 'coffee', description: 'created by the e2e script', startTime: start, durationMinutes: 60,
  areaName: 'KPU Surrey', radiusKm: 5, capacity: 3, visibility: 'friends_only', joinPolicy: 'open',
  location: { lat: 49.1325, lng: -122.8714 }, meetingPoint: 'Main door',
});
check('create activity', created.status === 201, created.body?.error?.code ?? created.body?.id);
const actId = created.body?.id;
const join = await call('ben', 'POST', `/api/activities/${actId}/join`);
check('ben joins (transaction)', join.status === 200, join.body?.error?.code ?? `count ${join.body?.participantCount}`);
const twice = await Promise.all([1, 2, 3].map(() => call('ava', 'POST', `/api/activities/${actId}/join`)));
const detail = await call('maya', 'GET', `/api/activities/${actId}`);
check('3 parallel joins by ava count once', detail.body?.participantCount === 3, `count ${detail.body?.participantCount}; ${twice.map((r) => r.status).join(',')}`);
const full = await call('leo', 'POST', `/api/activities/${actId}/join`);
check('join when full -> 409 (or hidden 404)', [409, 404].includes(full.status), `${full.status} ${full.body?.error?.code}`);
const leave = await call('ben', 'POST', `/api/activities/${actId}/leave`);
check('ben leaves', leave.status === 200);

// Friends and moderation.
const search = await call('zoe', 'GET', '/api/users/search?q=maya');
check('search users', search.status === 200 && search.body.length > 0);
const adminQ = await call('admin', 'GET', '/api/admin/reports?status=open');
check('admin sees reports', adminQ.status === 200, `${adminQ.body?.length} open`);
check('maya cannot use admin routes', (await call('maya', 'GET', '/api/admin/reports')).status === 403);

// New account: sign up -> bootstrap creates the profile.
const newUid = `e2e_${Date.now()}`;
await adminAuth.createUser({ uid: newUid, email: `${newUid}@example.test` });
const boot = await call(newUid, 'POST', '/api/me/bootstrap', { nickname: 'E2E New' });
check('new account gets a profile', boot.status === 200 && boot.body.profile.nickname === 'E2E New');

// Restart the backend and read the data again.
await stop(server);
server = await startServer();
const after = await call('maya', 'GET', `/api/activities/${actId}`);
check('after restart: activity still there', after.status === 200 && after.body.title === 'E2E persistence check', `count ${after.body?.participantCount}`);
const bootAfter = await call(newUid, 'GET', '/api/me');
check('after restart: new profile still there', bootAfter.status === 200 && bootAfter.body.profile.nickname === 'E2E New');

// Clean up what this script made.
await call('maya', 'POST', `/api/activities/${actId}/cancel`);
await adminAuth.deleteUser(newUid);
const db = getFirestore(await getFirebaseApp());
await Promise.all([db.doc(`users/${newUid}`).delete(), db.doc(`privateProfiles/${newUid}`).delete()]);
for (const name of ['activities', 'activityPrivate']) await db.doc(`${name}/${actId}`).delete();
const parts = await db.collection('participants').where('activityId', '==', actId).get();
await Promise.all(parts.docs.map((d) => d.ref.delete()));
await stop(server);
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
