// backend/scripts/read-cost.js
// Counts how many Firestore document reads each API request would cost, WITHOUT using Firebase:
// it runs the real routes on the memory store and counts reads the way Firestore bills them
// (a get = 1 read, even if the doc is missing; a query = 1 read per returned doc, at least 1;
// a count query = 1 read per 1,000 matches).
// Run: npm run read-cost
import { createApp } from '../src/app.js';
import { ACTIVITY_STATUS, C, VISIBILITY, pairId, participantId } from '../src/domain/constants.js';
import { createAuthVerifier } from '../src/lib/auth.js';
import { seedDemoData } from '../src/seed/demoData.js';
import { createMemoryStore } from '../src/store/memoryStore.js';
import { openStream } from '../test/helpers.js';

// Wraps a store and counts billed reads per collection.
function countingStore(store) {
  const counts = new Map();
  // Adds n reads to a counter.
  const add = (name, n) => counts.set(name, (counts.get(name) ?? 0) + n);
  const wrapped = {
    ...store,
    async get(name, id) { add(name, 1); return store.get(name, id); },
    async getMany(name, ids) { add(name, ids.length); return store.getMany(name, ids); },
    async query(name, cond) { const r = await store.query(name, cond); add(name, Math.max(1, r.length)); return r; },
    // A count query is billed 1 read per 1,000 matches.
    async count(name, cond) { const n = await store.count(name, cond); add(name, Math.max(1, Math.ceil(n / 1000))); return n; },
    async runTransaction(fn) {
      return store.runTransaction((tx) => fn({
        ...tx,
        get: async (name, id) => { add(name, 1); return tx.get(name, id); },
        query: async (name, cond) => { const r = await tx.query(name, cond); add(name, Math.max(1, r.length)); return r; },
      }));
    },
  };
  return { store: wrapped, counts, reset: () => counts.clear(), total: () => [...counts.values()].reduce((a, b) => a + b, 0) };
}

// Adds activities until there are `target` live ones (half from strangers), like perf-feed.js.
async function addActivities(store, target) {
  const live = await store.query(C.activities, [['status', 'in', ['open', 'full']]]);
  const now = new Date().toISOString();
  const friends = ['ava', 'ben', 'chloe', 'dev', 'eli', 'leo'];
  for (let i = 0; i < target - live.length; i++) {
    const stranger = i % 2 === 1;
    const owner = stranger ? `x_user_${i}` : friends[i % friends.length];
    if (stranger) {
      await store.set(C.users, owner, { nickname: `X ${i}`, avatar: 'x', interests: [], bio: '', restricted: false, createdAt: now });
      await store.set(C.privateProfiles, owner, { openToNewPeople: true, locationSharingEnabled: false, onboarded: true });
      for (const f of ['ava', 'ben', 'chloe', 'dev', 'eli']) await store.set(C.friendships, pairId(owner, f), { users: [owner, f].sort(), status: 'accepted' });
    }
    const id = `x_act_${i}`;
    await store.set(C.activities, id, {
      ownerId: owner, title: `X ${i}`, category: 'sports', description: '', startTime: new Date(Date.now() + (2 + i) * 3_600_000).toISOString(),
      durationMinutes: 60, approxLocation: { lat: 49.13, lng: -122.87 }, areaName: 'KPU', radiusKm: 20, capacity: 6, participantCount: 1,
      visibility: stranger ? VISIBILITY.PUBLIC : VISIBILITY.FRIENDS_ONLY, joinPolicy: 'open', closed: false, status: ACTIVITY_STATUS.OPEN, hidden: false,
    });
    await store.set(C.participants, participantId(id, owner), { activityId: id, userId: owner, role: 'owner' });
  }
}

// [label, uid, method, path]
const REQUESTS = [
  ['GET /api/me', 'maya', 'GET', '/api/me'],
  ['Map: feed (Friends)', 'maya', 'GET', '/api/activities?mode=friends&lat=49.13&lng=-122.87'],
  ['Map: feed (Explore)', 'maya', 'GET', '/api/activities?mode=explore&lat=49.13&lng=-122.87'],
  ['Map: friend locations', 'maya', 'GET', '/api/friends/locations'],
  ['Activity details', 'maya', 'GET', '/api/activities/act_hike'],
  ['Join', 'maya', 'POST', '/api/activities/act_hike/join'],
  ['Leave', 'maya', 'POST', '/api/activities/act_hike/leave'],
  ['My Activities tab', 'maya', 'GET', '/api/activities/mine'],
  ['Friends tab', 'maya', 'GET', '/api/friends'],
  ['Profile: blocked list', 'maya', 'GET', '/api/blocks'],
  ['Search users', 'maya', 'GET', '/api/users/search?q=no'],
  ['Admin: open reports', 'admin', 'GET', '/api/admin/reports?status=open'],
];

// Runs every request once and returns { label: reads }.
async function measure(extra) {
  const c = countingStore(createMemoryStore());
  await seedDemoData(c.store);
  if (extra) await addActivities(c.store, extra);
  const app = createApp({ store: c.store, verifyToken: createAuthVerifier('dev'), authMode: 'dev' });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const out = {};
  for (const [label, uid, method, path] of REQUESTS) {
    c.reset();
    const res = await fetch(base + path, { method, headers: { authorization: `Bearer dev:${uid}` } });
    if (!res.ok) throw new Error(`${label}: HTTP ${res.status}`);
    out[label] = { reads: c.total(), byCollection: Object.fromEntries(c.counts) };
  }
  // Live updates: reads the hub spends deciding who to tell about one join, with 3 or 6 users connected.
  for (const users of [['ben', 'leo', 'ava'], ['ben', 'leo', 'ava', 'sam', 'chloe', 'zoe']]) {
    const streams = await Promise.all(users.map((u) => openStream(base, u)));
    await Promise.all(streams.map((s) => s.next('ready')));
    // Users usually have their map open: load each feed once (so the hub knows what they were shown).
    for (const u of users) await fetch(`${base}/api/activities?mode=friends`, { headers: { authorization: `Bearer dev:${u}` } });
    for (const [label, path] of [['first', 'join'], ['next', 'leave']]) {
      const res = await fetch(`${base}/api/activities/act_study/${path}`, { method: 'POST', headers: { authorization: 'Bearer dev:maya' } });
      if (!res.ok) throw new Error(`live ${path}: HTTP ${res.status}`);
      c.reset();
      await app.locals.realtime.flush();
      out[`Live hint, ${users.length} online (${label})`] = { reads: c.total(), byCollection: Object.fromEntries(c.counts) };
    }
    for (const s of streams) s.close();
    await new Promise((r) => setTimeout(r, 50));
  }
  app.locals.realtime.close();
  server.close();
  return out;
}

const demo = await measure(0);
const big = await measure(50);
// Reads of one map refresh.
const mapRefresh = (r) => r['Map: feed (Friends)'].reads + r['Map: friend locations'].reads;
console.log('Reads per request (demo data = 11 activities | 50 live activities):');
for (const label of Object.keys(demo)) console.log(`  ${label.padEnd(30)} ${String(demo[label].reads).padStart(4)} | ${String(big[label].reads).padStart(4)}`);
console.log(`  ${'One map refresh'.padEnd(30)} ${String(mapRefresh(demo)).padStart(4)} | ${String(mapRefresh(big)).padStart(4)}`);
console.log('With live updates connected, the map refreshes every 5 min plus once per hint; the hub spends the "Live hint" reads per change.');
console.log(`\nWithout live updates, an open map refreshes once a minute: about ${mapRefresh(demo) * 60} reads per hour with demo data, ${mapRefresh(big) * 60} with 50 activities.`);
if (process.argv.includes('--detail')) console.log(JSON.stringify({ demo, big }, null, 2));
