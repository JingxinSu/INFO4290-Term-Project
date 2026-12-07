// backend/test/mapStatus.test.js
// API tests: map statuses, Ask to Join and presence.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { ids, startTestServer } from './helpers.js';

// A fresh seeded server for each test.
let t;
beforeEach(async () => { if (t) await t.close(); t = await startTestServer(); });
after(() => t?.close());

// Finds one activity in a feed response.
const find = (res, id) => res.body.activities.find((a) => a.id === id);

test('feed reports Open / Ask / Full / Closed consistently with the data', async () => {
  const res = await t.as('maya').get('/api/activities?mode=friends');
  assert.equal(find(res, 'act_study').joinState, 'open');
  assert.equal(find(res, 'act_movie').joinState, 'ask');
  assert.equal(find(res, 'act_climb').joinState, 'full');
  assert.equal(find(res, 'act_dinner').joinState, 'closed');
  assert.equal(find(res, 'act_climb').spotsLeft, 0);
});

test('Explore only contains strangers Public activities (no friends, no own)', async () => {
  const res = await t.as('maya').get('/api/activities?mode=explore');
  assert.deepEqual(ids(res), ['act_hike']);
  assert.ok(res.body.activities.every((a) => a.via === 'stranger'));
  const locked = await t.as('leo').get('/api/activities?mode=explore');
  assert.equal(locked.body.exploreLocked, true);
  assert.deepEqual(locked.body.activities, []);
});

test('Ask to Join: request, organizer approves, counts update everywhere', async () => {
  const join = await t.as('maya').post('/api/activities/act_movie/join');
  assert.equal(join.body.requested, true);
  assert.equal(join.body.participantCount, 2, 'a request does not take a spot');
  const again = await t.as('maya').post('/api/activities/act_movie/join');
  assert.equal(again.body.requested, true, 'idempotent');

  const mine = await t.as('maya').get('/api/activities/act_movie');
  assert.equal(mine.body.requestStatus, 'pending');
  assert.equal(mine.body.canJoin, false);
  assert.equal(mine.body.exactLocation, null, 'no meeting point before approval');

  const owner = await t.as('ben').get('/api/activities/act_movie');
  assert.deepEqual(owner.body.pendingRequests.map((r) => r.user.uid), ['maya']);
  const created = await t.as('ben').get('/api/activities/mine');
  assert.equal(created.body.created.find((a) => a.id === 'act_movie').pendingRequestCount, 1);

  assert.equal((await t.as('maya').post('/api/activities/act_movie/requests/maya/approve')).status, 404, 'only the organizer decides');
  const ok = await t.as('ben').post('/api/activities/act_movie/requests/maya/approve');
  assert.equal(ok.body.participantCount, 3);
  const feed = await t.as('maya').get('/api/activities?mode=friends');
  assert.equal(find(feed, 'act_movie').participantCount, 3);
  assert.equal(find(feed, 'act_movie').joined, true);
  assert.ok((await t.as('maya').get('/api/activities/act_movie')).body.exactLocation);
});

test('Ask to Join: declined and cancelled requests', async () => {
  await t.as('maya').post('/api/activities/act_movie/join');
  await t.as('maya').post('/api/activities/act_movie/leave');
  assert.equal((await t.as('maya').get('/api/activities/act_movie')).body.requestStatus, null, 'cancelled');
  await t.as('leo').post('/api/activities/act_movie/join');
  await t.as('ben').post('/api/activities/act_movie/requests/leo/decline');
  const leo = await t.as('leo').get('/api/activities/act_movie');
  assert.equal(leo.body.requestStatus, 'declined');
  assert.equal(leo.body.participantCount, 2);
});

test('Closed activities reject joins; reopening restores Open', async () => {
  const res = await t.as('maya').post('/api/activities/act_dinner/join');
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'activity_closed');
  const reopened = await t.as('dev').patch('/api/activities/act_dinner', { closed: false });
  assert.equal(reopened.body.joinState, 'open');
  assert.equal((await t.as('maya').post('/api/activities/act_dinner/join')).status, 200);
});

test('joining the last spot turns the activity Full on the map; leaving reopens it', async () => {
  await t.as('maya').post('/api/activities/act_coffee/join');
  assert.equal(find(await t.as('leo').get('/api/activities?mode=friends'), 'act_coffee').joinState, 'full');
  await t.as('maya').post('/api/activities/act_coffee/leave');
  assert.equal(find(await t.as('leo').get('/api/activities?mode=friends'), 'act_coffee').joinState, 'open');
});

test('cancelled activities leave the map but stay in My Activities', async () => {
  await t.as('chloe').post('/api/activities/act_coffee/cancel');
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=friends')).includes('act_coffee'));
  const mine = await t.as('chloe').get('/api/activities/mine');
  assert.equal(mine.body.created.find((a) => a.id === 'act_coffee').joinState, 'cancelled');
});

test('friend presence shows the place category and arrival time', async () => {
  const res = await t.as('maya').get('/api/friends/locations');
  const ava = res.body.find((f) => f.uid === 'ava');
  assert.equal(ava.presence.category, 'gym');
  assert.ok(Date.now() - new Date(ava.presence.since).getTime() >= 44 * 60_000);
  // Moving keeps the arrival time while at the same place, resets it at a new place.
  const same = await t.as('ava').put('/api/me/location', { lat: 49.1318, lng: -122.8725 });
  assert.equal(same.body.placeId, 'pl_kpu_gym');
  assert.ok(Date.now() - new Date(same.body.placeSince).getTime() >= 44 * 60_000);
  const moved = await t.as('ava').put('/api/me/location', { lat: 49.13301, lng: -122.87194 });
  assert.equal(moved.body.placeId, 'pl_kpu_library');
  assert.ok(Date.now() - new Date(moved.body.placeSince).getTime() < 5_000);
});
