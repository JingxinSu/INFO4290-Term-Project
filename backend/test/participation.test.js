// backend/test/participation.test.js
// API tests: joining, friends, blocking and moderation.
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { ids, startTestServer } from './helpers.js';

// A fresh seeded server for each test.
let t;
beforeEach(async () => { if (t) await t.close(); t = await startTestServer(); });
after(() => t?.close());

test('two users racing for the last spot: exactly one succeeds', async () => {
  // act_coffee: capacity 2, chloe already in. Maya and Leo are both chloe friends.
  const [a, b] = await Promise.all([t.as('maya').post('/api/activities/act_coffee/join'), t.as('leo').post('/api/activities/act_coffee/join')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const activity = await t.store.get('activities', 'act_coffee');
  assert.equal(activity.participantCount, 2);
  assert.equal(activity.status, 'full');
  const participants = await t.store.query('participants', [['activityId', '==', 'act_coffee']]);
  assert.equal(participants.length, 2);
});

test('repeated Join taps do not double count; Leave restores the count', async () => {
  const results = await Promise.all([1, 2, 3].map(() => t.as('maya').post('/api/activities/act_study/join')));
  assert.ok(results.every((r) => r.status === 200));
  assert.equal((await t.store.get('activities', 'act_study')).participantCount, 2);
  const leave = await t.as('maya').post('/api/activities/act_study/leave');
  assert.equal(leave.body.participantCount, 1);
  const again = await t.as('maya').post('/api/activities/act_study/leave');
  assert.equal(again.body.participantCount, 1, 'leave is idempotent');
});

test('Friends Only activity cannot be joined by a non-friend', async () => {
  const res = await t.as('maya').post('/api/activities/act_boardgames/join');
  assert.equal(res.status, 404);
});

test('creating an activity validates input and shows the Public reach note', async () => {
  const bad = await t.as('jin').post('/api/activities', { title: 'x' });
  assert.equal(bad.status, 400);
  const res = await t.as('jin').post('/api/activities', {
    title: 'Evening shootaround', category: 'sports', visibility: 'public', capacity: 6,
    startTime: new Date(Date.now() + 86_400_000).toISOString(), areaName: 'Fleetwood',
    location: { lat: 49.15, lng: -122.78 }, meetingPoint: 'Court 1',
  });
  assert.equal(res.status, 201);
  assert.match(res.body.reachNote, /3\/5/);
  assert.equal(res.body.participantCount, 1);
  const friendView = await t.as('ava').get('/api/activities?mode=friends');
  assert.ok(ids(friendView).includes(res.body.id), 'friends see it on the map immediately');
});

test('dropping from 5 to 4 friends switches Open OFF and hides Public activities from strangers', async () => {
  assert.ok(ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));
  const res = await t.as('nora').del('/api/friends/eli');
  assert.equal(res.status, 200);
  assert.equal(res.body.discovery.friendCount, 4);
  assert.equal(res.body.discovery.enabled, false);
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));
  assert.equal((await t.as('maya').get('/api/activities/act_hike')).status, 404);

  // Back to 5: still OFF until Nora turns it on again manually.
  await t.as('nora').post('/api/friends/requests', { toUid: 'eli' });
  await t.as('eli').post('/api/friends/requests/nora_eli/accept');
  const me = await t.as('nora').get('/api/me');
  assert.equal(me.body.discovery.friendCount, 5);
  assert.equal(me.body.discovery.enabled, false);
  assert.ok(me.body.privacy.strangerSuspendedAt);
  assert.equal((await t.as('nora').patch('/api/me/privacy', { openToNewPeople: true })).status, 200);
  assert.ok(ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));
});

test('friend request lifecycle: send, accept, counts, unlock at 5', async () => {
  const send = await t.as('zoe').post('/api/friends/requests', { toUid: 'ava' });
  assert.equal(send.status, 201);
  assert.equal((await t.as('ben').post('/api/friends/requests/zoe_ava/accept')).status, 403, 'only the recipient can accept');
  await t.as('ava').post('/api/friends/requests/zoe_ava/accept');
  await t.as('leo').post('/api/friends/requests/zoe_leo/accept');
  const leo = await t.as('leo').get('/api/me');
  assert.equal(leo.body.discovery.friendCount, 5);
  assert.equal(leo.body.discovery.eligible, true);
  assert.equal(leo.body.discovery.enabled, false, 'still OFF by default');
});

test('blocking removes friendship, hides activities and prevents joining', async () => {
  await t.as('maya').post('/api/blocks/ben');
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=friends')).includes('act_study'));
  assert.equal((await t.as('maya').get('/api/activities/act_study')).status, 404);
  assert.ok(!ids(await t.as('ben').get('/api/activities?mode=friends')).includes('act_badminton'));
  assert.equal((await t.as('ben').post('/api/friends/requests', { toUid: 'maya' })).status, 403);
  assert.equal((await t.as('maya').get('/api/me')).body.discovery.friendCount, 5);
});

test('reports are admin-only; hiding an activity removes it everywhere', async () => {
  const report = await t.as('maya').post('/api/reports', { targetType: 'activity', targetId: 'act_study', reason: 'spam' });
  assert.equal(report.status, 201);
  assert.equal((await t.as('maya').get('/api/admin/reports')).status, 403);
  const list = await t.as('admin').get('/api/admin/reports');
  assert.ok(list.body.some((r) => r.id === report.body.id));
  const resolved = await t.as('admin').post(`/api/admin/reports/${report.body.id}/resolve`, { action: 'hide_activity' });
  assert.equal(resolved.body.status, 'resolved');
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=friends')).includes('act_study'));
  assert.equal((await t.as('maya').post('/api/activities/act_study/join')).status, 404);
});

test('restricted users cannot create, join or open up', async () => {
  const report = await t.as('ava').post('/api/reports', { targetType: 'user', targetId: 'maya', reason: 'harassment' });
  await t.as('admin').post(`/api/admin/reports/${report.body.id}/resolve`, { action: 'restrict_user' });
  assert.equal((await t.as('maya').post('/api/activities/act_study/join')).status, 403);
  assert.equal((await t.as('maya').patch('/api/me/privacy', { openToNewPeople: true })).status, 403);
  assert.equal((await t.as('maya').post('/api/activities', {})).status, 403);
});

test('dev login creates a new account with default OFF settings', async () => {
  const res = await t.call(null, 'POST', '/dev-auth/login', { email: 'newbie@example.com', nickname: 'Newbie' });
  assert.equal(res.body.created, true);
  const me = await t.as(res.body.uid).get('/api/me');
  assert.equal(me.body.discovery.friendCount, 0);
  assert.equal(me.body.privacy.openToNewPeople, false);
  assert.equal(me.body.privacy.locationSharingEnabled, false);
});
