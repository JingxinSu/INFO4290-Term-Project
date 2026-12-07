// backend/src/domain/policy.js
// Permission rules. No I/O here, so each rule is easy to test.
import { ACTIVITY_STATUS, FRIEND_THRESHOLD, JOIN_POLICY, JOIN_STATE, VISIBILITY } from './constants.js';

// Open to New People: needs 5+ confirmed friends, the toggle ON, and no restriction.
export function strangerDiscoveryState({ friendCount, openToNewPeople, restricted = false }) {
  const eligible = friendCount >= FRIEND_THRESHOLD;
  const enabled = eligible && !!openToNewPeople;
  return {
    friendCount,
    threshold: FRIEND_THRESHOLD,
    remaining: Math.max(0, FRIEND_THRESHOLD - friendCount),
    eligible,
    enabled,
    active: enabled && !restricted,
  };
}

// True once start time + duration has passed.
export function isActivityEnded(activity, now = Date.now()) {
  const end = new Date(activity.startTime).getTime() + (activity.durationMinutes ?? 60) * 60_000;
  return end < now;
}

// Status shown everywhere. Closed wins over Full.
export function joinState(activity, now = Date.now()) {
  if (activity.status === ACTIVITY_STATUS.CANCELLED) return JOIN_STATE.CANCELLED;
  if (isActivityEnded(activity, now)) return JOIN_STATE.ENDED;
  if (activity.closed) return JOIN_STATE.CLOSED;
  if (activity.participantCount >= activity.capacity) return JOIN_STATE.FULL;
  return activity.joinPolicy === JOIN_POLICY.APPROVAL ? JOIN_STATE.ASK : JOIN_STATE.OPEN;
}

// Can the viewer see this activity in the feed?
// Returns { visible, via, reason }; via is 'owner', 'friend' or 'stranger'.
export function discoveryDecision(activity, ctx, now = Date.now()) {
  // Shortcut for a 'not visible' answer.
  const deny = (reason) => ({ visible: false, via: null, reason });

  if (activity.ownerId === ctx.viewerId) return { visible: true, via: 'owner', reason: null };
  if (activity.hidden) return deny('hidden_by_moderation');
  if (activity.status === ACTIVITY_STATUS.CANCELLED) return deny('cancelled');
  if (isActivityEnded(activity, now)) return deny('ended');
  if (ctx.isBlocked) return deny('blocked');

  // Friends see everything that got this far.
  if (ctx.isFriend) return { visible: true, via: 'friend', reason: null };

  // Strangers: Public only, and both sides must be open.
  if (activity.visibility !== VISIBILITY.PUBLIC) return deny('friends_only');
  if (ctx.viewerRestricted) return deny('viewer_restricted');
  if (!ctx.viewerState.active) return deny('viewer_not_open');
  if (!ctx.ownerState?.active) return deny('owner_not_open');
  if (ctx.distanceKm != null && ctx.distanceKm > (activity.radiusKm ?? 5)) return deny('out_of_radius');
  return { visible: true, via: 'stranger', reason: null };
}

// Details page: anything in the feed, plus participants and admins.
export function detailDecision(activity, ctx, now = Date.now()) {
  if (ctx.isAdmin) return { visible: true, via: 'admin', reason: null };
  const d = discoveryDecision(activity, { ...ctx, distanceKm: null }, now);
  if (d.visible) return d;
  if (ctx.isParticipant && !activity.hidden && !ctx.isBlocked) return { visible: true, via: 'participant', reason: null };
  return d;
}

// Can the viewer join (or ask to join) now? The join transaction checks again.
export function joinDecision(activity, ctx, now = Date.now()) {
  if (ctx.isParticipant) return { allowed: false, reason: 'already_joined' };
  if (ctx.viewerRestricted) return { allowed: false, reason: 'viewer_restricted' };
  const d = discoveryDecision(activity, { ...ctx, distanceKm: null }, now);
  if (!d.visible) return { allowed: false, reason: d.reason };
  const state = joinState(activity, now);
  if (state === JOIN_STATE.CLOSED) return { allowed: false, reason: 'closed' };
  if (state === JOIN_STATE.FULL) return { allowed: false, reason: 'full' };
  return { allowed: true, reason: null, mode: state === JOIN_STATE.ASK ? 'request' : 'join' };
}

// Exact meeting point: owner, participants and admins only.
export function canSeeExactLocation(activity, ctx) {
  return activity.ownerId === ctx.viewerId || !!ctx.isParticipant || !!ctx.isAdmin;
}

// A friend's live location needs: sharing ON, a share to this viewer, and a fresh update.
export function canSeeLiveLocation({ isFriend, isBlocked, ownerSharingEnabled, shareEnabled, location, now = Date.now(), ttlMs }) {
  if (!isFriend || isBlocked) return false;
  if (!ownerSharingEnabled || !shareEnabled || !location) return false;
  return now - new Date(location.updatedAt).getTime() <= ttlMs;
}

// Note for an organizer whose Public activity cannot reach new people yet.
export function publicReachNote(activity, ownerState) {
  if (activity.visibility !== VISIBILITY.PUBLIC) return null;
  if (!ownerState.eligible) return `Marked Public, but not discoverable by new people until you have ${ownerState.threshold} confirmed friends (${ownerState.friendCount}/${ownerState.threshold}).`;
  if (!ownerState.enabled) return 'Marked Public, but not discoverable by new people until you turn on Open to New People.';
  return null;
}
