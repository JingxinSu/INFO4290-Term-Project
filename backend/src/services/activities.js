// backend/src/services/activities.js
// Activities: feed, details, create, edit, join, leave and join requests.
import { ACTIVITY_STATUS, C, CATEGORIES, JOIN_POLICY, VISIBILITY, participantId } from '../domain/constants.js';
import { canSeeExactLocation, detailDecision, discoveryDecision, joinDecision, joinState, publicReachNote, strangerDiscoveryState } from '../domain/policy.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { approximate, distanceKm, isValidLatLng } from '../lib/geo.js';
import { optionalString, requireEnum, requireInt, requireString } from '../lib/validate.js';
import { getBlockedSet, getFriendCount, getFriendIds, isAdmin, isBlockedEither, loadUser, publicProfile } from './social.js';

// Statuses that can still appear in the feed.
const LIVE_STATUSES = [ACTIVITY_STATUS.OPEN, ACTIVITY_STATUS.FULL];

// Longest allowed activity, in minutes (also checked in createActivity).
const MAX_DURATION_MIN = 720;

// Map of docs by id (missing docs are skipped).
const byId = (docs) => new Map(docs.filter(Boolean).map((d) => [d.id, d]));

// Full when the count reaches capacity, otherwise open.
const statusFor = (count, capacity) => (count >= capacity ? ACTIVITY_STATUS.FULL : ACTIVITY_STATUS.OPEN);

// Facts about the viewer, loaded once per request (also used by the real-time hub).
export async function viewerContext(store, uid) {
  const { user, priv } = await loadUser(store, uid);
  const [friendIds, blocked, joined, admin, location] = await Promise.all([
    getFriendIds(store, uid),
    getBlockedSet(store, uid),
    store.query(C.participants, [['userId', '==', uid]]),
    isAdmin(store, uid),
    store.get(C.locations, uid),
  ]);
  return {
    uid,
    user,
    admin,
    blocked,
    location,
    friends: new Set(friendIds),
    joined: new Set(joined.map((p) => p.activityId)),
    state: strangerDiscoveryState({ friendCount: friendIds.length, openToNewPeople: priv.openToNewPeople, restricted: !!user.restricted }),
    ownerStates: new Map(), // cache: ownerId -> discovery state
  };
}

// The organizer's Open to New People state matters only for a stranger's Public activity.
const needsOwnerState = (vc, activity) =>
  activity.visibility === VISIBILITY.PUBLIC && activity.ownerId !== vc.uid
  && !vc.friends.has(activity.ownerId) && !vc.blocked.has(activity.ownerId);

// Starts loading the Open to New People state of these organizers, all at once.
// owners: user docs already loaded by the caller (saves reading them again).
function loadOwnerStates(store, vc, ownerIds, owners) {
  const ids = [...ownerIds].filter((id) => !vc.ownerStates.has(id));
  if (ids.length === 0) return;
  // Load the missing owners once; other callers share it.
  const batch = (async () => {
    const [privs, counts, users] = await Promise.all([
      store.getMany(C.privateProfiles, ids),
      Promise.all(ids.map((id) => getFriendCount(store, id))),
      owners ? ids.map((id) => owners.get(id)) : store.getMany(C.users, ids),
    ]);
    return new Map(ids.map((id, i) => [id, strangerDiscoveryState({
      // A missing organizer counts as having no friends (never discoverable).
      friendCount: users[i] ? counts[i] : 0,
      openToNewPeople: privs[i]?.openToNewPeople,
      restricted: !!users[i]?.restricted,
    })]));
  })().catch(() => new Map());
  for (const id of ids) vc.ownerStates.set(id, batch.then((m) => m.get(id) ?? strangerDiscoveryState({ friendCount: 0 })));
}

// Everything the rules need to decide about one activity.
export async function decisionCtx(store, vc, activity, origin) {
  const { ownerId } = activity;
  const needed = needsOwnerState(vc, activity);
  if (needed) loadOwnerStates(store, vc, [ownerId]);
  return {
    viewerId: vc.uid,
    isAdmin: vc.admin,
    isFriend: vc.friends.has(ownerId),
    isBlocked: vc.blocked.has(ownerId),
    isParticipant: vc.joined.has(activity.id),
    viewerState: vc.state,
    viewerRestricted: !!vc.user.restricted,
    // Not needed (own, friend or Friends Only activity): the rules never read it.
    ownerState: ownerId === vc.uid ? vc.state : needed ? await vc.ownerStates.get(ownerId) : null,
    distanceKm: origin ? distanceKm(origin, activity.approxLocation) : null,
  };
}

// Activity fields sent to the app.
function summarize(activity, owner, ctx, via) {
  return {
    id: activity.id,
    title: activity.title,
    category: activity.category,
    description: activity.description,
    startTime: activity.startTime,
    durationMinutes: activity.durationMinutes,
    approxLocation: activity.approxLocation,
    areaName: activity.areaName,
    radiusKm: activity.radiusKm,
    capacity: activity.capacity,
    participantCount: activity.participantCount,
    spotsLeft: Math.max(0, activity.capacity - activity.participantCount),
    visibility: activity.visibility,
    status: activity.status,
    joinPolicy: activity.joinPolicy ?? JOIN_POLICY.OPEN,
    closed: !!activity.closed,
    joinState: joinState(activity),
    hidden: !!activity.hidden,
    owner: publicProfile(owner),
    isOwner: activity.ownerId === ctx.viewerId,
    joined: ctx.isParticipant,
    via,
    distanceKm: ctx.distanceKm == null ? null : Math.round(ctx.distanceKm * 10) / 10,
  };
}

// Ranking penalty by status: joinable first, Full and Closed last.
const STATE_PENALTY = { open: 0, ask: 0.5, full: 3, closed: 3 };

// Simple ranking score (higher first): interests, friends, distance, start time, status.
export function rankScore(summary, interests) {
  const hours = (new Date(summary.startTime).getTime() - Date.now()) / 3_600_000;
  return (interests.includes(summary.category) ? 2 : 0)
    + (summary.via === 'friend' ? 1.5 : 0)
    - (summary.distanceKm ?? 2) * 0.3
    - Math.max(0, hours) * 0.02
    - (STATE_PENALTY[summary.joinState] ?? 0);
}

// Map and list feed, filtered on the server.
// friends: own and friends' activities. explore: strangers' Public activities only.
export async function listActivities(store, uid, { mode = 'friends', category, lat, lng } = {}) {
  requireEnum(mode, 'mode', ['friends', 'explore']);
  if (category) requireEnum(category, 'category', CATEGORIES);
  const explore = mode === 'explore';
  const vc = await viewerContext(store, uid);
  const point = { lat: Number(lat), lng: Number(lng) };
  const origin = isValidLatLng(point) ? point : vc.location;

  // Only activities that can still be running: started at most 12 h ago (the longest duration).
  // Old ones are never read again, so the cost does not grow as past activities pile up.
  const since = new Date(Date.now() - MAX_DURATION_MIN * 60_000).toISOString();
  const candidates = (await store.query(C.activities, [['startTime', '>=', since]]))
    .filter((a) => LIVE_STATUSES.includes(a.status) && (!category || a.category === category));
  const owners = byId(await store.getMany(C.users, [...new Set(candidates.map((a) => a.ownerId))]));
  // Load every organizer state the rules will need in parallel, not one by one.
  loadOwnerStates(store, vc, new Set(candidates.filter((a) => needsOwnerState(vc, a)).map((a) => a.ownerId)), owners);

  const results = [];
  for (const activity of candidates) {
    // Skip activities whose organizer no longer exists.
    const owner = owners.get(activity.ownerId);
    if (!owner) continue;
    const ctx = await decisionCtx(store, vc, activity, origin);
    const d = discoveryDecision(activity, ctx);
    // Explore shows only strangers; Friends shows everything else.
    if (d.visible && (d.via === 'stranger') === explore) results.push(summarize(activity, owner, ctx, d.via));
  }

  const interests = vc.user.interests ?? [];
  if (explore) results.sort((a, b) => rankScore(b, interests) - rankScore(a, interests));
  else results.sort((a, b) => a.startTime.localeCompare(b.startTime));

  return { mode, discovery: vc.state, exploreLocked: explore && !vc.state.active, activities: results };
}

// Activities I created or joined.
export async function myActivities(store, uid) {
  const vc = await viewerContext(store, uid);
  const created = await store.query(C.activities, [['ownerId', '==', uid]]);
  const createdIds = new Set(created.map((a) => a.id));
  // Activities I joined (not my own), without hidden ones.
  const joined = (await store.getMany(C.activities, [...vc.joined].filter((id) => !createdIds.has(id))))
    .filter((a) => a && !a.hidden);
  const owners = byId(await store.getMany(C.users, [...new Set([...created, ...joined].map((a) => a.ownerId))]));
  const pending = await store.query(C.joinRequests, [['ownerId', '==', uid], ['status', '==', 'pending']]);

  // One card, with my pending requests count.
  const view = async (a) => ({
    ...summarize(a, owners.get(a.ownerId), await decisionCtx(store, vc, a, null), a.ownerId === uid ? 'owner' : 'participant'),
    pendingRequestCount: pending.filter((r) => r.activityId === a.id).length,
  });
  // Sort: latest start first.
  const newestFirst = (a, b) => b.startTime.localeCompare(a.startTime);
  return {
    created: (await Promise.all(created.map(view))).sort(newestFirst),
    joined: (await Promise.all(joined.map(view))).sort(newestFirst),
  };
}

// Pending join requests, for the organizer.
async function pendingRequestsFor(store, activityId) {
  const reqs = await store.query(C.joinRequests, [['activityId', '==', activityId], ['status', '==', 'pending']]);
  const users = await store.getMany(C.users, reqs.map((r) => r.userId));
  return reqs.map((r, i) => ({ user: publicProfile(users[i]), createdAt: r.createdAt })).filter((r) => r.user);
}

// Full details of one activity, if the viewer may see it.
export async function getActivity(store, uid, activityId) {
  const activity = await store.get(C.activities, activityId);
  if (!activity) throw notFound('Activity not found');
  const vc = await viewerContext(store, uid);
  const ctx = await decisionCtx(store, vc, activity, vc.location);
  const d = detailDecision(activity, ctx);
  // Same 404 for "missing" and "not allowed".
  if (!d.visible) throw notFound('Activity not found');

  const isOwner = activity.ownerId === uid;
  const [owner, priv, participants, myRequest, pendingRequests] = await Promise.all([
    store.get(C.users, activity.ownerId),
    canSeeExactLocation(activity, ctx) ? store.get(C.activityPrivate, activityId) : null,
    store.query(C.participants, [['activityId', '==', activityId]]),
    isOwner ? null : store.get(C.joinRequests, participantId(activityId, uid)),
    isOwner ? pendingRequestsFor(store, activityId) : [],
  ]);
  // Participants, without blocked users.
  const people = (await store.getMany(C.users, participants.map((p) => p.userId)))
    .filter((u) => u && !vc.blocked.has(u.id))
    .map(publicProfile);
  const join = joinDecision(activity, ctx);
  // My own join request, if it is still waiting.
  const requestPending = myRequest?.status === 'pending' && !ctx.isParticipant;

  return {
    ...summarize(activity, owner, ctx, d.via),
    participants: people,
    exactLocation: priv?.exactLocation ?? null,
    meetingPoint: priv?.meetingPoint ?? null,
    canJoin: join.allowed && !requestPending,
    joinMode: join.allowed ? join.mode : null,
    joinBlockedReason: join.allowed ? null : join.reason,
    requestStatus: requestPending ? 'pending' : myRequest?.status === 'declined' ? 'declined' : null,
    canLeave: ctx.isParticipant && !isOwner,
    pendingRequests,
    reachNote: isOwner ? publicReachNote(activity, vc.state) : null,
  };
}

// Start time must be a valid date, not in the past, within 60 days.
function parseStart(value) {
  const t = new Date(value).getTime();
  if (!Number.isFinite(t)) throw badRequest('invalid_field', 'startTime must be an ISO date');
  const now = Date.now();
  if (t < now - 10 * 60_000) throw badRequest('invalid_field', 'startTime must be in the future');
  if (t > now + 60 * 24 * 3_600_000) throw badRequest('invalid_field', 'startTime must be within 60 days');
  return new Date(t).toISOString();
}

// Creates an activity. The organizer is the first participant.
export async function createActivity(store, uid, body) {
  const { user } = await loadUser(store, uid);
  if (user.restricted) throw forbidden('account_restricted', 'Your account is restricted by moderation');
  const location = { lat: Number(body.location?.lat), lng: Number(body.location?.lng) };
  if (!isValidLatLng(location)) throw badRequest('invalid_field', 'location is required');

  const now = new Date().toISOString();
  const activity = {
    ownerId: uid,
    title: requireString(body.title, 'title', { min: 3, max: 60 }),
    category: requireEnum(body.category, 'category', CATEGORIES),
    description: optionalString(body.description, 'description', { max: 500 }) ?? '',
    startTime: parseStart(body.startTime),
    durationMinutes: requireInt(body.durationMinutes ?? 60, 'durationMinutes', { min: 15, max: MAX_DURATION_MIN }),
    approxLocation: approximate(location),
    areaName: requireString(body.areaName, 'areaName', { min: 2, max: 60 }),
    radiusKm: requireInt(body.radiusKm ?? 5, 'radiusKm', { min: 1, max: 50 }),
    capacity: requireInt(body.capacity, 'capacity', { min: 2, max: 50 }),
    participantCount: 1, // the organizer takes one spot
    visibility: requireEnum(body.visibility, 'visibility', Object.values(VISIBILITY)),
    joinPolicy: requireEnum(body.joinPolicy ?? JOIN_POLICY.OPEN, 'joinPolicy', Object.values(JOIN_POLICY)),
    closed: false,
    status: ACTIVITY_STATUS.OPEN,
    hidden: false,
    createdAt: now,
    updatedAt: now,
  };
  // Exact location and meeting point are stored apart from the public activity.
  const meetingPoint = optionalString(body.meetingPoint, 'meetingPoint', { max: 120 }) ?? '';
  const id = store.newId();
  await store.runTransaction(async (tx) => {
    tx.set(C.activities, id, activity);
    tx.set(C.activityPrivate, id, { ownerId: uid, exactLocation: location, meetingPoint });
    tx.set(C.participants, participantId(id, uid), { activityId: id, userId: uid, joinedAt: now, role: 'owner' });
  });
  return getActivity(store, uid, id);
}

// The activity, if uid is its organizer.
async function getOwned(store, uid, activityId) {
  const activity = await store.get(C.activities, activityId);
  if (!activity || activity.ownerId !== uid) throw notFound('Activity not found');
  return activity;
}

// Organizer edits an activity.
export async function updateActivity(store, uid, activityId, body) {
  const activity = await getOwned(store, uid, activityId);
  if (activity.status === ACTIVITY_STATUS.CANCELLED) throw conflict('activity_cancelled', 'Activity is cancelled');
  const patch = { updatedAt: new Date().toISOString() };
  if (body.title !== undefined) patch.title = requireString(body.title, 'title', { min: 3, max: 60 });
  if (body.description !== undefined) patch.description = optionalString(body.description, 'description', { max: 500 }) ?? '';
  if (body.visibility !== undefined) patch.visibility = requireEnum(body.visibility, 'visibility', Object.values(VISIBILITY));
  if (body.joinPolicy !== undefined) patch.joinPolicy = requireEnum(body.joinPolicy, 'joinPolicy', Object.values(JOIN_POLICY));
  // closed: no new people; current ones stay.
  if (body.closed !== undefined) patch.closed = !!body.closed;
  if (body.capacity !== undefined) {
    patch.capacity = requireInt(body.capacity, 'capacity', { min: 2, max: 50 });
    if (patch.capacity < activity.participantCount) throw badRequest('capacity_below_participants', 'Capacity cannot be lower than current participants');
    patch.status = statusFor(activity.participantCount, patch.capacity);
  }
  await store.update(C.activities, activityId, patch);
  return getActivity(store, uid, activityId);
}

// Organizer cancels an activity.
export async function cancelActivity(store, uid, activityId) {
  await getOwned(store, uid, activityId);
  await store.update(C.activities, activityId, { status: ACTIVITY_STATUS.CANCELLED, updatedAt: new Date().toISOString() });
  return { id: activityId, status: ACTIVITY_STATUS.CANCELLED };
}

// Adds one member inside a transaction and returns the new count.
function addParticipant(tx, activity, userId, now) {
  const participantCount = activity.participantCount + 1;
  tx.set(C.participants, participantId(activity.id, userId), { activityId: activity.id, userId, joinedAt: now, role: 'member' });
  tx.update(C.activities, activity.id, { participantCount, status: statusFor(participantCount, activity.capacity) });
  return participantCount;
}

// Error for each reason a join is refused.
const JOIN_ERRORS = {
  full: () => conflict('activity_full', 'This activity is already full'),
  closed: () => conflict('activity_closed', 'The organizer is no longer accepting participants'),
  viewer_restricted: () => forbidden('account_restricted', 'Your account is restricted by moderation'),
};

// Join in a transaction. The participant id is fixed, so double taps do nothing,
// and capacity is read again so two people cannot both take the last spot.
export async function joinActivity(store, uid, activityId) {
  const vc = await viewerContext(store, uid);
  return store.runTransaction(async (tx) => {
    const activity = await tx.get(C.activities, activityId);
    if (!activity) throw notFound('Activity not found');
    const pid = participantId(activityId, uid);
    if (await tx.get(C.participants, pid)) return { joined: true, alreadyJoined: true, participantCount: activity.participantCount };

    const ctx = await decisionCtx(store, vc, activity, null);
    const d = joinDecision(activity, { ...ctx, isParticipant: false });
    // Other reasons (e.g. not visible) look like 'not found'.
    if (!d.allowed) throw JOIN_ERRORS[d.reason]?.() ?? notFound('Activity not found');

    if (d.mode === 'request') {
      // Ask to Join: save a request for the organizer.
      const request = await tx.get(C.joinRequests, pid);
      if (request?.status !== 'pending') {
        tx.set(C.joinRequests, pid, { activityId, userId: uid, ownerId: activity.ownerId, status: 'pending', createdAt: new Date().toISOString() });
      }
      return { joined: false, requested: true, participantCount: activity.participantCount };
    }
    const participantCount = addParticipant(tx, activity, uid, new Date().toISOString());
    return { joined: true, alreadyJoined: false, participantCount };
  });
}

// Leave an activity, or cancel a pending join request.
export async function leaveActivity(store, uid, activityId) {
  return store.runTransaction(async (tx) => {
    const activity = await tx.get(C.activities, activityId);
    if (!activity) throw notFound('Activity not found');
    if (activity.ownerId === uid) throw badRequest('owner_cannot_leave', 'Organizers cancel the activity instead of leaving');
    const pid = participantId(activityId, uid);

    if (!(await tx.get(C.participants, pid))) {
      // Not a member: just cancel a pending request, if any.
      const request = await tx.get(C.joinRequests, pid);
      if (request?.status === 'pending') tx.update(C.joinRequests, pid, { status: 'cancelled' });
      return { joined: false, requested: false, participantCount: activity.participantCount };
    }
    const participantCount = Math.max(1, activity.participantCount - 1);
    const cancelled = activity.status === ACTIVITY_STATUS.CANCELLED;
    tx.delete(C.participants, pid);
    tx.update(C.activities, activityId, { participantCount, status: cancelled ? activity.status : ACTIVITY_STATUS.OPEN });
    return { joined: false, participantCount };
  });
}

// Error for each state that blocks approval.
const APPROVE_ERRORS = {
  full: () => conflict('activity_full', 'This activity is already full'),
  closed: () => conflict('activity_closed', 'Reopen the activity before approving'),
  cancelled: () => conflict('activity_inactive', 'Activity is no longer active'),
  ended: () => conflict('activity_inactive', 'Activity is no longer active'),
};

// Organizer approves or declines a join request.
export async function respondJoinRequest(store, uid, activityId, userId, action) {
  requireEnum(action, 'action', ['approve', 'decline']);
  // Never approve a blocked user.
  if (action === 'approve' && (await isBlockedEither(store, uid, userId))) throw notFound('Request not found');
  return store.runTransaction(async (tx) => {
    const activity = await tx.get(C.activities, activityId);
    if (!activity || activity.ownerId !== uid) throw notFound('Activity not found');
    const pid = participantId(activityId, userId);
    const request = await tx.get(C.joinRequests, pid);
    const alreadyIn = await tx.get(C.participants, pid);
    if (request?.status !== 'pending') throw notFound('Request not found');
    const now = new Date().toISOString();

    // Decline, or close a request for someone who is already in.
    if (action === 'decline' || alreadyIn) {
      const status = alreadyIn ? 'approved' : 'declined';
      tx.update(C.joinRequests, pid, { status, respondedAt: now });
      return { status, participantCount: activity.participantCount };
    }
    const error = APPROVE_ERRORS[joinState(activity)];
    if (error) throw error();
    tx.update(C.joinRequests, pid, { status: 'approved', respondedAt: now });
    return { status: 'approved', participantCount: addParticipant(tx, activity, userId, now) };
  });
}
