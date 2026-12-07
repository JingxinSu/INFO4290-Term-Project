// backend/test/policy.test.js
// Unit tests for the permission rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSeeLiveLocation, discoveryDecision, joinDecision, publicReachNote, strangerDiscoveryState } from '../src/domain/policy.js';

// Test data builders.
const future = new Date(Date.now() + 3_600_000).toISOString();
const activity = (over = {}) => ({
  id: 'a1', ownerId: 'owner', visibility: 'public', status: 'open', hidden: false,
  startTime: future, durationMinutes: 60, capacity: 4, participantCount: 1, radiusKm: 5, ...over,
});
const open = strangerDiscoveryState({ friendCount: 5, openToNewPeople: true });
const ctx = (over = {}) => ({
  viewerId: 'viewer', isFriend: false, isBlocked: false, viewerState: open, ownerState: open,
  viewerRestricted: false, distanceKm: 1, ...over,
});

test('friend threshold: 4 locked, 5 and 6 eligible; toggle defaults OFF', () => {
  assert.equal(strangerDiscoveryState({ friendCount: 4, openToNewPeople: true }).eligible, false);
  assert.equal(strangerDiscoveryState({ friendCount: 4, openToNewPeople: true }).active, false);
  assert.equal(strangerDiscoveryState({ friendCount: 4 }).remaining, 1);
  const five = strangerDiscoveryState({ friendCount: 5 });
  assert.equal(five.eligible, true);
  assert.equal(five.active, false, 'eligible but still OFF by default');
  assert.equal(strangerDiscoveryState({ friendCount: 6, openToNewPeople: true }).active, true);
  assert.equal(strangerDiscoveryState({ friendCount: 6, openToNewPeople: true, restricted: true }).active, false);
});

test('Public + both open (>=5 friends) is discoverable by strangers', () => {
  assert.deepEqual(discoveryDecision(activity(), ctx()), { visible: true, via: 'stranger', reason: null });
});

test('Friends Only is never shown to strangers even when both are open', () => {
  assert.equal(discoveryDecision(activity({ visibility: 'friends_only' }), ctx()).visible, false);
});

test('Friends Only is visible to confirmed friends regardless of stranger toggles', () => {
  const closed = strangerDiscoveryState({ friendCount: 1 });
  const d = discoveryDecision(activity({ visibility: 'friends_only' }), ctx({ isFriend: true, viewerState: closed, ownerState: closed }));
  assert.equal(d.via, 'friend');
});

test('Public is hidden from strangers if either side lacks 5 friends or has Open OFF', () => {
  const four = strangerDiscoveryState({ friendCount: 4, openToNewPeople: true });
  const off = strangerDiscoveryState({ friendCount: 5, openToNewPeople: false });
  assert.equal(discoveryDecision(activity(), ctx({ viewerState: four })).reason, 'viewer_not_open');
  assert.equal(discoveryDecision(activity(), ctx({ ownerState: four })).reason, 'owner_not_open');
  assert.equal(discoveryDecision(activity(), ctx({ viewerState: off })).reason, 'viewer_not_open');
  assert.equal(discoveryDecision(activity(), ctx({ ownerState: off })).reason, 'owner_not_open');
});

test('blocked, hidden, cancelled and ended activities are not discoverable', () => {
  assert.equal(discoveryDecision(activity(), ctx({ isFriend: true, isBlocked: true })).reason, 'blocked');
  assert.equal(discoveryDecision(activity({ hidden: true }), ctx({ isFriend: true })).reason, 'hidden_by_moderation');
  assert.equal(discoveryDecision(activity({ status: 'cancelled' }), ctx({ isFriend: true })).reason, 'cancelled');
  const past = new Date(Date.now() - 3 * 3_600_000).toISOString();
  assert.equal(discoveryDecision(activity({ startTime: past }), ctx({ isFriend: true })).reason, 'ended');
});

test('stranger discovery respects the activity visibility radius', () => {
  assert.equal(discoveryDecision(activity({ radiusKm: 2 }), ctx({ distanceKm: 3 })).reason, 'out_of_radius');
});

test('join requires visibility and a free spot', () => {
  assert.equal(joinDecision(activity({ participantCount: 4 }), ctx()).reason, 'full');
  assert.equal(joinDecision(activity({ visibility: 'friends_only' }), ctx()).allowed, false);
  assert.equal(joinDecision(activity(), ctx({ isParticipant: true })).reason, 'already_joined');
  assert.equal(joinDecision(activity(), ctx()).allowed, true);
});

test('live location needs friendship, global sharing, per-friend share and fresh data', () => {
  const base = { isFriend: true, isBlocked: false, ownerSharingEnabled: true, shareEnabled: true, location: { updatedAt: new Date().toISOString() }, ttlMs: 60_000 };
  assert.equal(canSeeLiveLocation(base), true);
  assert.equal(canSeeLiveLocation({ ...base, isFriend: false }), false);
  assert.equal(canSeeLiveLocation({ ...base, ownerSharingEnabled: false }), false);
  assert.equal(canSeeLiveLocation({ ...base, shareEnabled: false }), false);
  assert.equal(canSeeLiveLocation({ ...base, location: { updatedAt: new Date(Date.now() - 120_000).toISOString() } }), false);
});

test('creators get a note when Public is not yet reachable by strangers', () => {
  assert.match(publicReachNote(activity(), strangerDiscoveryState({ friendCount: 3 })), /3\/5/);
  assert.match(publicReachNote(activity(), strangerDiscoveryState({ friendCount: 5 })), /Open to New People/);
  assert.equal(publicReachNote(activity(), open), null);
  assert.equal(publicReachNote(activity({ visibility: 'friends_only' }), strangerDiscoveryState({ friendCount: 0 })), null);
});
