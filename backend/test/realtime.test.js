// backend/test/realtime.test.js
// Real-time sync (Server-Sent Events): who is told about which change.
// Demo data: maya's friends are ava, ben, chloe, dev, eli and leo. Zoe has no friends.
// Nora is a stranger to Maya; both have Open to New People ON, so Maya sees Nora's Public walk (act_hike) in Explore.
import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createAuthVerifier } from '../src/lib/auth.js';
import { createMemoryStore } from '../src/store/memoryStore.js';
import { ids, openStream, startTestServer } from './helpers.js';

let t;
const open = [];
beforeEach(async () => { if (t) await t.close(); t = await startTestServer(); });
afterEach(() => { for (const s of open.splice(0)) s.close(); });
after(() => t?.close());

// Opens a stream and waits until the server says it is ready.
async function listen(uid) {
  const s = await t.listen(uid);
  open.push(s);
  assert.equal(s.status, 200);
  assert.deepEqual(await s.next('ready'), {});
  return s;
}
// Sends the queued notices now, then returns the next 'sync' event for each stream (null = none).
async function syncs(...streams) {
  await t.realtime.flush();
  return Promise.all(streams.map((s) => s.next('sync', 400)));
}
const future = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const newActivity = (visibility) => ({
  title: 'Realtime test', category: 'sports', visibility, capacity: 4, startTime: future(5),
  areaName: 'KPU', location: { lat: 49.13, lng: -122.87 }, meetingPoint: 'Gym',
});

test('the stream needs a valid token', async () => {
  const none = await openStream(t.base, null);
  assert.equal(none.status, 401);
  const bad = await openStream(t.base, null, { token: 'not-a-token' });
  assert.equal(bad.status, 401);
  await listen('maya');
  assert.deepEqual(t.realtime.stats(), { users: 1, streams: 1 });
});

test('a new Friends Only activity reaches friends only, never the creator or strangers', async () => {
  const [maya, zoe, ava] = await Promise.all([listen('maya'), listen('zoe'), listen('ava')]);
  const created = await t.as('ava').post('/api/activities', newActivity('friends_only'));
  assert.equal(created.status, 201);
  const [m, z, a] = await syncs(maya, zoe, ava);
  assert.deepEqual(m.activities, [created.body.id]);
  assert.equal(z, null, 'Zoe is not Ava’s friend');
  assert.equal(a, null, 'the creator’s own screen already reloads');
});

test('a Public activity from someone who cannot reach new people is not announced to strangers', async () => {
  // Jin has only 3 friends; Maya is open to new people but is not Jin's friend.
  const [maya, zoe, ava] = await Promise.all([listen('maya'), listen('zoe'), listen('ava')]);
  const created = await t.as('jin').post('/api/activities', newActivity('public'));
  const [m, z, a] = await syncs(maya, zoe, ava);
  assert.equal(m, null);
  assert.equal(z, null);
  assert.deepEqual(a.activities, [created.body.id], 'Ava is Jin’s friend');
});

test('join and leave update the organizer and friends who can see the activity', async () => {
  // Leo is Ben's friend. Ava is not (and is not open to new people), so she cannot see Ben's study session.
  const [ben, leo, ava] = await Promise.all([listen('ben'), listen('leo'), listen('ava')]);
  assert.equal((await t.as('maya').post('/api/activities/act_study/join')).status, 200);
  let [b, l, a] = await syncs(ben, leo, ava);
  assert.deepEqual(b.activities, ['act_study']);
  assert.deepEqual(l.activities, ['act_study']);
  assert.equal(a, null);
  // What Ben reloads after the notice shows the new count.
  assert.equal((await t.as('ben').get('/api/activities/act_study')).body.participantCount, 2);

  await t.as('maya').post('/api/activities/act_study/leave');
  [b, l] = await syncs(ben, leo);
  assert.deepEqual(b.activities, ['act_study']);
  assert.deepEqual(l.activities, ['act_study']);
});

test('join requests: the organizer hears about a request; the requester hears about approve and decline', async () => {
  const [maya, ava, ben] = await Promise.all([listen('maya'), listen('ava'), listen('ben')]);
  // Ava already has a pending request for Maya's badminton (Ask to Join).
  assert.equal((await t.as('maya').post('/api/activities/act_badminton/requests/ava/approve')).status, 200);
  const [, a] = await syncs(maya, ava);
  assert.deepEqual(a.activities, ['act_badminton']);

  // Ben asks; Maya (organizer) is told; then Maya declines and Ben is told.
  assert.equal((await t.as('ben').post('/api/activities/act_badminton/join')).body.requested, true);
  const [m] = await syncs(maya);
  assert.deepEqual(m.activities, ['act_badminton']);
  assert.equal((await t.as('maya').post('/api/activities/act_badminton/requests/ben/decline')).status, 200);
  const [b] = await syncs(ben);
  assert.deepEqual(b.activities, ['act_badminton']);
  assert.equal((await t.as('ben').get('/api/activities/act_badminton')).body.requestStatus, 'declined');
});

test('taking the last spot: friends are told and then see Full', async () => {
  const leo = await listen('leo');
  // act_coffee: Chloe's, capacity 2. Leo is Chloe's friend.
  assert.equal((await t.as('maya').post('/api/activities/act_coffee/join')).status, 200);
  const [l] = await syncs(leo);
  assert.deepEqual(l.activities, ['act_coffee']);
  const feed = await t.as('leo').get('/api/activities?mode=friends');
  assert.equal(feed.body.activities.find((a) => a.id === 'act_coffee').joinState, 'full');
});

test('close and reopen reach participants and friends', async () => {
  const [leo, ava, zoe] = await Promise.all([listen('leo'), listen('ava'), listen('zoe')]);
  for (const closed of [true, false]) {
    assert.equal((await t.as('maya').patch('/api/activities/act_badminton', { closed })).status, 200);
    const [l, a, z] = await syncs(leo, ava, zoe);
    assert.deepEqual(l.activities, ['act_badminton']);
    assert.deepEqual(a.activities, ['act_badminton']);
    assert.equal(z, null);
  }
});

test('an admin hiding an activity tells people who were shown it, and nobody else', async () => {
  const [maya, zoe] = await Promise.all([listen('maya'), listen('zoe')]);
  // Maya loads Explore, so she has been shown Nora's walk.
  assert.ok(ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));
  assert.equal((await t.as('admin').post('/api/admin/activities/act_hike/hidden', { hidden: true })).status, 200);
  const [m, z] = await syncs(maya, zoe);
  assert.deepEqual(m.activities, ['act_hike']);
  assert.equal(z, null);
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));
  // A later change to the hidden activity is not sent to Maya again.
  await t.as('nora').patch('/api/activities/act_hike', { title: 'Renamed walk' });
  const [again] = await syncs(maya);
  assert.equal(again, null);
});

test('blocking: both users are told; later changes to the blocked user’s activities stop reaching the blocker', async () => {
  const [maya, eli, sam] = await Promise.all([listen('maya'), listen('eli'), listen('sam')]);
  await t.as('maya').get('/api/activities?mode=friends'); // shows Eli's run to Maya
  await t.as('sam').get('/api/activities?mode=friends'); // Sam is Eli's friend, not Maya's
  assert.equal((await t.as('maya').post('/api/blocks/eli')).status, 200);
  const [m, e, s] = await syncs(maya, eli, sam);
  assert.equal(m, null, 'the blocker’s own screen reloads');
  assert.equal(e.feed, true);
  assert.equal(e.friends, true);
  assert.equal(s, null, 'nothing changed for Sam');

  await t.as('eli').patch('/api/activities/act_run', { title: 'New run title' });
  const [m2, s2] = await syncs(maya, sam);
  assert.equal(m2, null, 'Maya must not hear about Eli’s activity after blocking him');
  assert.deepEqual(s2.activities, ['act_run']);
});

test('Open to New People OFF and ON: strangers who were shown the Public activity lose it, then get it back', async () => {
  const maya = await listen('maya');
  await t.as('maya').get('/api/activities?mode=explore');
  await t.as('nora').patch('/api/me/privacy', { openToNewPeople: false });
  let [m] = await syncs(maya);
  assert.deepEqual(m.activities, ['act_hike']);
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));

  await t.as('nora').patch('/api/me/privacy', { openToNewPeople: true });
  [m] = await syncs(maya);
  assert.deepEqual(m.activities, ['act_hike']);
});

test('restricting a user through a report removes their Public activity from strangers', async () => {
  const maya = await listen('maya');
  await t.as('maya').get('/api/activities?mode=explore');
  const report = await t.as('maya').post('/api/reports', { targetType: 'user', targetId: 'nora', reason: 'spam' });
  assert.equal((await t.as('admin').post(`/api/admin/reports/${report.body.id}/resolve`, { action: 'restrict_user' })).status, 200);
  const [m] = await syncs(maya);
  assert.deepEqual(m.activities, ['act_hike']);
});

test('friend requests update the Friends list; accepting also refreshes both feeds', async () => {
  const [maya, zoe] = await Promise.all([listen('maya'), listen('zoe')]);
  assert.equal((await t.as('zoe').post('/api/friends/requests', { toUid: 'maya' })).status, 201);
  const [m, z] = await syncs(maya, zoe);
  assert.deepEqual(m, { activities: [], feed: false, friends: true });
  assert.equal(z, null);
  assert.equal((await t.as('maya').post('/api/friends/requests/zoe_maya/accept')).status, 200);
  const [, z2] = await syncs(maya, zoe);
  assert.equal(z2.feed, true);
  assert.equal(z2.friends, true);
});

test('changes close together are sent as one notice per user', async () => {
  const ben = await listen('ben');
  await Promise.all(['maya', 'ava', 'chloe'].map((u) => t.as(u).post('/api/activities/act_study/join')));
  await t.realtime.flush();
  await new Promise((r) => setTimeout(r, 300));
  const notices = ben.events.filter((e) => e.name === 'sync');
  assert.equal(notices.length, 1);
  assert.deepEqual(notices[0].data.activities, ['act_study']);
});

test('the batch timer sends notices without a manual flush, well under 2 s', async () => {
  const ben = await listen('ben');
  const started = Date.now();
  await t.as('maya').post('/api/activities/act_study/join');
  const b = await ben.next('sync', 2000);
  assert.deepEqual(b.activities, ['act_study']);
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
});

test('closed streams are cleaned up; a user may reconnect', async () => {
  const maya = await listen('maya');
  assert.equal(t.realtime.stats().streams, 1);
  maya.close();
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(t.realtime.stats(), { users: 0, streams: 0 });
  const again = await listen('maya');
  await t.as('ava').post('/api/activities', newActivity('friends_only'));
  const [m] = await syncs(again);
  assert.equal(m.activities.length, 1);
});

test('one account keeps at most 5 streams', async () => {
  const streams = [];
  for (let i = 0; i < 6; i++) streams.push(await listen('maya'));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(t.realtime.stats().streams, 5);
  assert.equal(streams[0].isEnded(), true, 'the oldest stream was closed');
});

test('a stream closes with "reauth" when the ID token expires', async () => {
  await t.close();
  // Tokens that expire 300 ms after they are checked.
  const dev = createAuthVerifier('dev');
  t = await startTestServer({ verifyToken: async (token) => ({ ...(await dev(token)), expiresAt: Date.now() + 300 }) });
  const maya = await listen('maya');
  assert.deepEqual(await maya.next('reauth', 2000), {});
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(maya.isEnded(), true);
  assert.equal(t.realtime.stats().streams, 0);
});

test('with real-time turned off the route does not exist (the app keeps polling)', async () => {
  const app = createApp({ store: createMemoryStore(), verifyToken: createAuthVerifier('dev'), authMode: 'dev', realtime: false });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/events`, { headers: { authorization: 'Bearer dev:maya' } });
  assert.equal(res.status, 404);
  server.close();
});
