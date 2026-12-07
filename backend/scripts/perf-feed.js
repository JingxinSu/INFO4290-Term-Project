// backend/scripts/perf-feed.js
// NFR-01 check: time the first map load with 50 active activities on real Firestore.
// Uses separate "perf_" collections, so the demo data is not touched.
// Needs "-- --use-cloud-quota": the NFR-01 numbers only mean something on the real project.
// Run: npm run perf:firestore            (seeds perf_ data, then measures)
//      npm run perf:firestore -- --keep  (measures again without re-seeding)
// The ID token comes from a custom token, so no password is needed.
import { createApp } from '../src/app.js';
import { ACTIVITY_STATUS, C, VISIBILITY, pairId, participantId } from '../src/domain/constants.js';
import { createAuthVerifier } from '../src/lib/auth.js';
import { exitUnlessCloudAllowed, loadSettings } from '../src/lib/settings.js';
import { seedDemoData } from '../src/seed/demoData.js';
import { createFirestoreStore } from '../src/store/firestoreStore.js';
import { idTokenFor } from './idToken.js';

const TARGET = 50; // active activities, as in NFR-01
// Each run costs about 400 Firestore reads (Spark plan: 50,000 per day), so keep this small.
const RUNS = 10;
const VIEWER = 'maya';

loadSettings();
exitUnlessCloudAllowed('npm run perf:firestore');
const store = await createFirestoreStore({ prefix: 'perf_' });

// Demo data plus TARGET live activities: half from Maya's friends, half from
// new strangers (many different organizers: the slow case).
async function seed() {
  await store.clear(Object.values(C));
  const { activities } = await seedDemoData(store);
  const now = new Date().toISOString();
  const friends = ['ava', 'ben', 'chloe', 'dev', 'eli', 'leo'];
  for (let i = 0; i < TARGET - activities; i++) {
    const stranger = i % 2 === 1;
    const owner = stranger ? `perf_user_${i}` : friends[i % friends.length];
    if (stranger) {
      await store.set(C.users, owner, { nickname: `Perf ${i}`, avatar: '\u{1F600}', interests: ['sports'], bio: '', restricted: false, createdAt: now });
      await store.set(C.privateProfiles, owner, { email: null, availability: '', openToNewPeople: true, locationSharingEnabled: false, onboarded: true, createdAt: now });
      // 5 friends each, so the stranger is open to new people.
      for (const f of ['ava', 'ben', 'chloe', 'dev', 'eli']) {
        await store.set(C.friendships, pairId(owner, f), { users: [owner, f].sort(), status: 'accepted', confirmedAt: now });
      }
    }
    const id = `perf_act_${i}`;
    const spot = { lat: 49.13 + (i % 10) * 0.004, lng: -122.87 + Math.floor(i / 10) * 0.006 };
    await store.set(C.activities, id, {
      ownerId: owner, title: `Perf activity ${i}`, category: i % 3 ? 'sports' : 'study', description: '',
      startTime: new Date(Date.now() + (2 + i) * 3_600_000).toISOString(), durationMinutes: 60,
      approxLocation: spot, areaName: 'KPU Surrey', radiusKm: 20, capacity: 6, participantCount: 1,
      visibility: stranger ? VISIBILITY.PUBLIC : VISIBILITY.FRIENDS_ONLY, joinPolicy: 'open', closed: false,
      status: ACTIVITY_STATUS.OPEN, hidden: false, createdAt: now, updatedAt: now,
    });
    await store.set(C.activityPrivate, id, { ownerId: owner, exactLocation: spot, meetingPoint: '' });
    await store.set(C.participants, participantId(id, owner), { activityId: id, userId: owner, joinedAt: now, role: 'owner' });
  }
}

// Median, 95th percentile and max of a list of ms values.
function stats(ms) {
  const s = [...ms].sort((a, b) => a - b);
  // Percentile p of the sorted times.
  const pick = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  return { median: Math.round(pick(0.5)), p95: Math.round(pick(0.95)), max: Math.round(s[s.length - 1]) };
}

if (!process.argv.includes('--keep')) {
  console.log('Seeding perf_ collections...');
  await seed();
}
const live = await store.query(C.activities, [['status', 'in', ['open', 'full']]]);
const app = createApp({ store, verifyToken: createAuthVerifier('firebase'), authMode: 'firebase' });
const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const headers = { authorization: `Bearer ${await idTokenFor(VIEWER)}` };
// Timed GET request.
const get = async (path) => {
  const r = await fetch(base + path, { headers });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
// The first map screen: the app loads the feed and friend locations together.
const firstScreen = (mode) => Promise.all([get(`/api/activities?mode=${mode}&lat=49.1326&lng=-122.8711`), get('/api/friends/locations')]);

const results = {};
for (const mode of ['friends', 'explore']) {
  const times = [];
  let count = 0;
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now();
    const [feed] = await firstScreen(mode);
    times.push(performance.now() - t0);
    count = feed.activities.length;
  }
  results[mode] = { activitiesReturned: count, firstRequestMs: Math.round(times[0]), ...stats(times) };
}
console.log(JSON.stringify({ date: new Date().toISOString(), liveActivities: live.length, runs: RUNS, results }, null, 2));
const ok = Object.values(results).every((r) => r.p95 < 2000);
console.log(ok ? 'NFR-01 API check: PASS (p95 under 2000 ms)' : 'NFR-01 API check: FAIL (p95 2000 ms or more)');
server.close();
await store.close();
process.exit(ok ? 0 : 1);
