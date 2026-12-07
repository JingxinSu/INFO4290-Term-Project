// backend/test/discovery.test.js
// API tests: friends feed, Explore rules and locations.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { ids, startTestServer } from './helpers.js';

// One seeded server for all tests in this file.
let t;
before(async () => { t = await startTestServer(); });
after(() => t?.close());

test('requests without a token are rejected', async () => {
  assert.equal((await t.call(null, 'GET', '/api/me')).status, 401);
  assert.equal((await t.call(null, 'GET', '/api/me', undefined)).status, 401);
});

test('discovery state reflects confirmed friends only (pending not counted)', async () => {
  const leo = await t.as('leo').get('/api/me');
  assert.equal(leo.body.discovery.friendCount, 4, 'zoe pending request must not count');
  assert.equal(leo.body.discovery.eligible, false);
  const maya = await t.as('maya').get('/api/me');
  assert.equal(maya.body.discovery.friendCount, 6);
  assert.equal(maya.body.discovery.active, true);
});

test('Open to New People cannot be enabled below 5 friends, even by a forged request', async () => {
  const res = await t.as('leo').patch('/api/me/privacy', { openToNewPeople: true, friendCount: 99 });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'friend_threshold_not_met');
});

test('Friends mode only returns own and friends activities', async () => {
  const res = await t.as('maya').get('/api/activities?mode=friends');
  assert.deepEqual(ids(res), ['act_badminton', 'act_climb', 'act_coffee', 'act_dinner', 'act_movie', 'act_run', 'act_study']);
});

test('Explore adds only strangers who meet the two-way rule', async () => {
  const res = await t.as('maya').get('/api/activities?mode=explore');
  const list = ids(res);
  assert.ok(list.includes('act_hike'), 'nora: Public, 5 friends, Open ON');
  assert.ok(!list.includes('act_boardgames'), 'Friends Only never reaches strangers');
  assert.ok(!list.includes('act_omar'), 'omar has Open OFF');
  assert.ok(!list.includes('act_jin'), 'jin has only 3 friends');
  assert.equal(res.body.activities.find((a) => a.id === 'act_hike').via, 'stranger');
});

test('viewer with 4 friends gets Explore locked and cannot open stranger details directly', async () => {
  const res = await t.as('leo').get('/api/activities?mode=explore');
  assert.equal(res.body.exploreLocked, true);
  assert.ok(!ids(res).includes('act_hike'));
  assert.equal((await t.as('leo').get('/api/activities/act_hike')).status, 404);
  assert.equal((await t.as('leo').post('/api/activities/act_hike/join')).status, 404);
});

test('eligible viewer with Open OFF cannot reach stranger activities', async () => {
  const res = await t.as('sam').get('/api/activities?mode=explore');
  assert.ok(!ids(res).includes('act_hike'));
  assert.equal((await t.as('sam').get('/api/activities/act_hike')).status, 404);
});

test('exact meeting point is only revealed after joining', async () => {
  const before = await t.as('maya').get('/api/activities/act_hike');
  assert.equal(before.status, 200);
  assert.equal(before.body.exactLocation, null);
  assert.equal(before.body.canJoin, true);
  const join = await t.as('maya').post('/api/activities/act_hike/join');
  assert.equal(join.status, 200);
  const afterJoin = await t.as('maya').get('/api/activities/act_hike');
  assert.ok(afterJoin.body.exactLocation);
  assert.ok(afterJoin.body.meetingPoint);
});

test('public marker uses an approximate location', async () => {
  const res = await t.as('maya').get('/api/activities/act_study');
  const { lat, lng } = res.body.approxLocation;
  assert.equal(Math.round(lat * 1000) / 1000, lat);
  assert.equal(Math.round(lng * 1000) / 1000, lng);
});

test('friend locations require explicit, fresh sharing', async () => {
  const res = await t.as('maya').get('/api/friends/locations');
  const visible = res.body.map((f) => f.uid).sort();
  assert.deepEqual(visible, ['ava', 'ben', 'eli', 'leo'], 'chloe sharing OFF, dev location stale');
  const strangers = await t.as('nora').get('/api/friends/locations');
  assert.ok(!strangers.body.some((f) => f.uid === 'maya'));
});
