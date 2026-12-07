// backend/scripts/realtime-latency.js
// Measures real-time delivery: from the moment Maya's join/leave request returns to the moment
// Ben (the organizer, on another connection) receives the live hint. Never uses the real project:
// it runs on the memory store, or on the Firestore emulator when FIRESTORE_EMULATOR_HOST is set.
// Run: npm run realtime:latency            (memory store)
//      npm run realtime:latency:emulator   (Firestore emulator)
import { createApp } from '../src/app.js';
import { C } from '../src/domain/constants.js';
import { createAuthVerifier } from '../src/lib/auth.js';
import { loadSettings, usingEmulator } from '../src/lib/settings.js';
import { seedDemoData } from '../src/seed/demoData.js';
import { createMemoryStore } from '../src/store/memoryStore.js';
import { openStream } from '../test/helpers.js';

const RUNS = 20;
loadSettings();
let store;
if (usingEmulator()) {
  const { createFirestoreStore } = await import('../src/store/firestoreStore.js');
  store = await createFirestoreStore({ prefix: 'rt_' });
  await store.clear(Object.values(C));
} else {
  store = createMemoryStore();
}
await seedDemoData(store);
const app = createApp({ store, verifyToken: createAuthVerifier('dev'), authMode: 'dev' });
const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const ben = await openStream(base, 'ben');
await ben.next('ready');

const times = [];
for (let i = 0; i < RUNS; i++) {
  const path = `/api/activities/act_study/${i % 2 === 0 ? 'join' : 'leave'}`;
  const res = await fetch(base + path, { method: 'POST', headers: { authorization: 'Bearer dev:maya' } });
  const done = Date.now();
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const hint = await ben.next('sync', 5000);
  if (!hint?.activities.includes('act_study')) throw new Error('no hint received');
  times.push(Date.now() - done);
  await new Promise((r) => setTimeout(r, 400)); // keep runs in separate batches
}
times.sort((a, b) => a - b);
// Percentile p of the times.
const pick = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))];
console.log(`Store: ${usingEmulator() ? 'Firestore EMULATOR' : 'memory'}; ${RUNS} join/leave runs`);
console.log(`Hint delivered after the request returned: median ${pick(0.5)} ms, p95 ${pick(0.95)} ms, max ${times.at(-1)} ms`);
console.log('(Includes the 250 ms server batch window. The app adds a 300 ms merge window, then one REST reload.)');
ben.close();
app.locals.realtime.close();
server.close();
process.exit(0);
