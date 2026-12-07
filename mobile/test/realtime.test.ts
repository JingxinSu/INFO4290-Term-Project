// mobile/test/realtime.test.ts
// Tests for the live-update client (src/lib/realtimeCore.ts) with a fake stream and fake timers.
// Run: npm test (in mobile; Node 22.18+ runs TypeScript directly)
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { createRealtimeClient, createSseParser, shouldPoll, singleFlight, type StreamHandlers, type SyncEvent } from '../src/lib/realtimeCore.ts';

type Fake = { token: string; h: StreamHandlers; aborted: boolean };
let streams: Fake[];
let tokens: boolean[];

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout'] });
  streams = [];
  tokens = [];
});

// A client whose streams are recorded in `streams`.
function makeClient(getToken?: (force: boolean) => Promise<string | null>) {
  return createRealtimeClient({
    url: 'http://api/api/events',
    getToken: getToken ?? (async (force) => { tokens.push(force); return `t${tokens.length}`; }),
    transport: (_url, token, h) => {
      const s: Fake = { token, h, aborted: false };
      streams.push(s);
      return { abort: () => { s.aborted = true; } };
    },
    random: () => 1, // no jitter: delays are exactly 1 s, 2 s, 4 s ...
  });
}
// Waits one turn of the event loop.
const tick = () => new Promise<void>((r) => setImmediate(r));
// Opens the latest stream and sends 'ready'.
async function ready() {
  await tick();
  const i = streams.length - 1;
  streams[i].h.onOpen(200);
  streams[i].h.onChunk(`:${' '.repeat(10)}\n\nretry: 3000\n\nevent: ready\ndata: {}\n\n`);
}
// Sends a sync event on stream i.
const sync = (i: number, data: object) => streams[i].h.onChunk(`event: sync\ndata: ${JSON.stringify(data)}\n\n`);

test('parser: events split across chunks, comments ignored', () => {
  const got: [string, string][] = [];
  const parse = createSseParser((n, d) => got.push([n, d]));
  parse(': ping\n\nevent: sy');
  parse('nc\ndata: {"a":1}\n');
  parse('\nevent: ready\r\ndata: {}\r\n\r\n');
  assert.deepEqual(got, [['sync', '{"a":1}'], ['ready', '{}']]);
});

test('connects once, reports status, and merges hints into one event per batch', async () => {
  const c = makeClient();
  const status: boolean[] = [];
  c.onStatus((v) => status.push(v));
  const events: SyncEvent[] = [];
  c.subscribe((e) => events.push(e));
  c.start();
  c.start(); // a second start while connecting must not open a second stream
  await ready();
  assert.equal(streams.length, 1);
  assert.equal(streams[0].token, 't1');
  assert.deepEqual(status, [true]);
  sync(0, { activities: ['a'], feed: false, friends: false });
  sync(0, { activities: ['a', 'b'], feed: false, friends: true });
  assert.equal(events.length, 0, 'held for the batch window');
  mock.timers.tick(300);
  assert.deepEqual(events, [{ activities: ['a', 'b'], feed: false, friends: true, resync: false }]);
  assert.equal(c.isConnected(), true);
});

test('reconnects with growing delays after drops, then asks screens to resync', async () => {
  const c = makeClient();
  const events: SyncEvent[] = [];
  c.subscribe((e) => events.push(e));
  c.start();
  await ready();
  streams[0].h.onClose(); // backend restarted
  assert.equal(c.isConnected(), false);
  mock.timers.tick(999);
  await tick();
  assert.equal(streams.length, 1, 'waits 1 s');
  mock.timers.tick(1);
  await tick();
  assert.equal(streams.length, 2);
  streams[1].h.onClose(); // still down
  mock.timers.tick(1999);
  await tick();
  assert.equal(streams.length, 2, 'then 2 s');
  mock.timers.tick(1);
  await ready();
  assert.equal(streams.length, 3);
  mock.timers.tick(300);
  assert.deepEqual(events, [{ activities: [], feed: true, friends: true, resync: true }], 'missed hints: reload everything once');
});

test('401 and "reauth" get a fresh token', async () => {
  const c = makeClient();
  c.start();
  await tick();
  streams[0].h.onOpen(401);
  mock.timers.tick(1000);
  await tick();
  assert.deepEqual(tokens, [false, true]);
  await ready();
  streams[1].h.onChunk('event: reauth\ndata: {}\n\n');
  mock.timers.tick(0);
  await tick();
  assert.equal(streams[1].aborted, true);
  assert.deepEqual(tokens, [false, true, true]);
  assert.equal(streams.length, 3);
});

test('no bytes for 70 s (dead network): drops the stream and reconnects', async () => {
  const c = makeClient();
  c.start();
  await ready();
  mock.timers.tick(69_000);
  streams[0].h.onChunk(': ping\n\n'); // keep-alive resets the watchdog
  mock.timers.tick(69_000);
  assert.equal(streams[0].aborted, false);
  mock.timers.tick(1_000);
  assert.equal(streams[0].aborted, true);
  assert.equal(c.isConnected(), false);
  mock.timers.tick(1_000);
  await tick();
  assert.equal(streams.length, 2);
});

test('stop() closes the stream and cancels retries; old streams are ignored', async () => {
  const c = makeClient();
  const events: SyncEvent[] = [];
  c.subscribe((e) => events.push(e));
  c.start();
  await ready();
  c.stop();
  assert.equal(streams[0].aborted, true);
  assert.equal(c.isConnected(), false);
  sync(0, { activities: ['late'] }); // arrives after stop: ignored
  streams[0].h.onClose();
  mock.timers.tick(60_000);
  await tick();
  assert.equal(streams.length, 1, 'no reconnect while stopped (app in background)');
  assert.deepEqual(events, []);
});

test('back to the foreground resyncs; after sign-out the next session does not', async () => {
  const c = makeClient();
  const events: SyncEvent[] = [];
  c.subscribe((e) => events.push(e));
  c.start();
  await ready();
  c.stop(); // background
  c.start(); // foreground
  await ready();
  mock.timers.tick(300);
  assert.equal(events.length, 1);
  assert.equal(events[0].resync, true);
  c.stop({ forget: true }); // sign out
  c.start(); // next user signs in
  await ready();
  mock.timers.tick(300);
  assert.equal(events.length, 1, 'a fresh sign-in loads screens normally; no extra resync');
});

test('no token (signed out): retries later instead of connecting', async () => {
  const c = makeClient(async () => null);
  c.start();
  await tick();
  assert.equal(streams.length, 0);
  assert.equal(c.isConnected(), false);
});

test('unsubscribe stops hints reaching a screen', async () => {
  const c = makeClient();
  const events: SyncEvent[] = [];
  const off = c.subscribe((e) => events.push(e));
  c.start();
  await ready();
  off();
  sync(0, { activities: ['x'] });
  mock.timers.tick(300);
  assert.deepEqual(events, []);
});

test('singleFlight: never overlapping, at most one extra run', async () => {
  mock.timers.reset();
  let runs = 0;
  let active = 0;
  let maxActive = 0;
  const run = singleFlight(async () => {
    runs++;
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 20));
    active--;
  });
  await Promise.all([run(), run(), run(), run()]);
  assert.equal(maxActive, 1);
  assert.equal(runs, 2, 'first run plus one catch-up run for the three calls made during it');
});

test('polling fallback: every tick while disconnected; every 5 min while connected', () => {
  const safetyMs = 300_000;
  assert.equal(shouldPoll({ connected: false, lastLoadedAt: 1_000, now: 1_001, safetyMs }), true);
  assert.equal(shouldPoll({ connected: true, lastLoadedAt: 0, now: 60_000, safetyMs }), false);
  assert.equal(shouldPoll({ connected: true, lastLoadedAt: 0, now: 300_000, safetyMs }), true);
});
