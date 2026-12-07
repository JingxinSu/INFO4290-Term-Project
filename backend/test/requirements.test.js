// backend/test/requirements.test.js
// Acceptance tests for FR-02, FR-03, FR-07, NFR-02 and NFR-03 (see docs/RTM.md).
import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { rankScore } from '../src/services/activities.js';
import { ids, startTestServer } from './helpers.js';

// A fresh seeded server for each test.
let t;
beforeEach(async () => { if (t) await t.close(); t = await startTestServer(); });
after(() => t?.close());

// Points used for the distance checks.
const KPU = { lat: 49.1326, lng: -122.8711 };
const DOWNTOWN_VANCOUVER = { lat: 49.2827, lng: -123.1207 };

test('FR-02: interests and availability are saved; availability stays private', async () => {
  const me = await t.as('maya').patch('/api/me/profile', { interests: ['music', 'study'] });
  assert.deepEqual(me.body.profile.interests, ['music', 'study']);
  const priv = await t.as('maya').patch('/api/me/privacy', { availability: 'Sunday mornings', locationSharingEnabled: false });
  assert.equal(priv.body.privacy.availability, 'Sunday mornings');
  assert.equal(priv.body.privacy.locationSharingEnabled, false);
  // A friend sees the interests, never the availability or the email.
  const seen = await t.as('ava').get('/api/users/maya');
  assert.deepEqual(seen.body.interests, ['music', 'study']);
  assert.ok(!JSON.stringify(seen.body).includes('Sunday mornings'));
  assert.ok(!JSON.stringify(seen.body).includes('@orby.demo'));
  // Bad input is refused.
  assert.equal((await t.as('maya').patch('/api/me/privacy', { availability: 'x'.repeat(201) })).status, 400);
});

test('FR-03: Explore uses the viewer position against the activity radius', async () => {
  // Nora's walk (Redwood Park, radius 15 km) is about 7 km from KPU.
  const near = await t.as('maya').get(`/api/activities?mode=explore&lat=${KPU.lat}&lng=${KPU.lng}`);
  assert.ok(ids(near).includes('act_hike'));
  assert.ok(near.body.activities.find((a) => a.id === 'act_hike').distanceKm > 0);
  // From downtown Vancouver (about 30 km away) it is out of range.
  const far = await t.as('maya').get(`/api/activities?mode=explore&lat=${DOWNTOWN_VANCOUVER.lat}&lng=${DOWNTOWN_VANCOUVER.lng}`);
  assert.ok(!ids(far).includes('act_hike'));
});

test('FR-03: blocked organizers and hidden activities are filtered from both modes', async () => {
  await t.as('maya').post('/api/blocks/nora');
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=explore')).includes('act_hike'));
  await t.as('admin').post('/api/admin/activities/act_run/hidden', { hidden: true });
  assert.ok(!ids(await t.as('maya').get('/api/activities?mode=friends')).includes('act_run'));
});

test('FR-03: ranking puts matching, close, joinable activities first', () => {
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const base = { startTime: soon, via: 'stranger', distanceKm: 1, joinState: 'open', category: 'sports' };
  const interests = ['sports'];
  assert.ok(rankScore(base, interests) > rankScore({ ...base, category: 'music' }, interests), 'interest match');
  assert.ok(rankScore(base, interests) > rankScore({ ...base, distanceKm: 12 }, interests), 'closer first');
  assert.ok(rankScore(base, interests) > rankScore({ ...base, joinState: 'full' }, interests), 'Full goes last');
  assert.ok(rankScore({ ...base, joinState: 'ask' }, interests) > rankScore({ ...base, joinState: 'closed' }, interests));
});

test('FR-07: report an activity, report a user, block and unblock', async () => {
  assert.equal((await t.as('maya').post('/api/reports', { targetType: 'activity', targetId: 'act_hike', reason: 'unsafe' })).status, 201);
  assert.equal((await t.as('maya').post('/api/reports', { targetType: 'user', targetId: 'omar', reason: 'harassment', details: 'Rude messages' })).status, 201);
  assert.equal((await t.as('maya').post('/api/reports', { targetType: 'user', targetId: 'maya', reason: 'spam' })).status, 400, 'no self report');
  assert.equal((await t.as('maya').post('/api/reports', { targetType: 'user', targetId: 'omar', reason: 'bored' })).status, 400, 'reason must be on the list');
  assert.equal((await t.as('maya').post('/api/reports', { targetType: 'user', targetId: 'nobody', reason: 'spam' })).status, 404);
  const open = await t.as('admin').get('/api/admin/reports?status=open');
  assert.ok(open.body.some((r) => r.targetType === 'user' && r.targetId === 'omar'));

  await t.as('maya').post('/api/blocks/omar');
  assert.deepEqual((await t.as('maya').get('/api/blocks')).body.map((u) => u.uid), ['omar']);
  assert.equal((await t.as('omar').get('/api/users/maya')).status, 404, 'a blocked user cannot open the profile');
  await t.as('maya').del('/api/blocks/omar');
  assert.deepEqual((await t.as('maya').get('/api/blocks')).body, []);
});

test('NFR-02: feeds, profiles and search never expose private fields', async () => {
  // Maya is not in Nora's walk: no meeting point or exact location anywhere.
  const feed = JSON.stringify((await t.as('maya').get('/api/activities?mode=explore')).body);
  assert.ok(!feed.includes('meetingPoint') && !feed.includes('exactLocation') && !feed.includes('Treehouse'));
  const detail = (await t.as('maya').get('/api/activities/act_hike')).body;
  assert.equal(detail.exactLocation, null);
  assert.equal(detail.meetingPoint, null);
  // Other people's email, availability and settings stay private.
  for (const res of [await t.as('maya').get('/api/users/search?q=nora'), await t.as('maya').get('/api/friends'), await t.as('maya').get('/api/users/ava')]) {
    const text = JSON.stringify(res.body);
    assert.ok(!text.includes('@orby.demo') && !text.includes('Weekday evenings') && !text.includes('openToNewPeople'), text);
  }
  // A blocked user cannot tell who blocked them, and only admins read reports.
  await t.as('maya').post('/api/blocks/ben');
  assert.deepEqual((await t.as('ben').get('/api/blocks')).body, []);
  assert.equal((await t.as('ben').get('/api/admin/reports')).status, 403);
});

test('NFR-03: many parallel joins never exceed capacity or duplicate a participant', async () => {
  // Eli creates an activity with 2 free spots; 4 friends tap Join 3 times each, all at once.
  const created = await t.as('eli').post('/api/activities', {
    title: 'Race test', category: 'sports', startTime: new Date(Date.now() + 7_200_000).toISOString(),
    areaName: 'KPU Surrey', capacity: 3, visibility: 'friends_only', location: KPU,
  });
  assert.equal(created.status, 201);
  const id = created.body.id;
  const joiners = ['maya', 'sam', 'nora', 'omar'];
  const results = await Promise.all(joiners.flatMap((uid) => [1, 2, 3].map(() => t.as(uid).post(`/api/activities/${id}/join`))));
  assert.ok(results.every((r) => r.status === 200 || r.status === 409), results.map((r) => r.status).join(','));

  const activity = await t.store.get('activities', id);
  const participants = await t.store.query('participants', [['activityId', '==', id]]);
  assert.equal(activity.participantCount, 3);
  assert.equal(activity.status, 'full');
  assert.equal(participants.length, 3);
  assert.equal(new Set(participants.map((p) => p.userId)).size, 3, 'no duplicate participant');
});
