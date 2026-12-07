// backend/src/services/social.js
// Shared lookups for the permission checks. Friend counts come from the database only.
import { C, pairId } from '../domain/constants.js';
import { strangerDiscoveryState } from '../domain/policy.js';
import { notFound } from '../lib/errors.js';

// Ids of confirmed friends.
export async function getFriendIds(store, uid) {
  const rows = await store.query(C.friendships, [['users', 'array-contains', uid], ['status', '==', 'accepted']]);
  return [...new Set(rows.map((f) => f.users.find((u) => u !== uid)).filter(Boolean))];
}

// Number of confirmed friends (a count query: about 1 read instead of 1 per friend).
export async function getFriendCount(store, uid) {
  return store.count(C.friendships, [['users', 'array-contains', uid], ['status', '==', 'accepted']]);
}

// True if a and b are confirmed friends.
export async function areFriends(store, a, b) {
  const f = await store.get(C.friendships, pairId(a, b));
  return !!f && f.status === 'accepted';
}

// Users that uid blocked, or that blocked uid.
export async function getBlockedSet(store, uid) {
  const [mine, theirs] = await Promise.all([
    store.query(C.blocks, [['blockerId', '==', uid]]),
    store.query(C.blocks, [['blockedId', '==', uid]]),
  ]);
  return new Set([...mine.map((b) => b.blockedId), ...theirs.map((b) => b.blockerId)]);
}

// True if either user blocked the other.
export async function isBlockedEither(store, a, b) {
  const [x, y] = await Promise.all([store.get(C.blocks, `${a}_${b}`), store.get(C.blocks, `${b}_${a}`)]);
  return !!(x || y);
}

// True if uid has the admin role.
export async function isAdmin(store, uid) {
  const role = await store.get(C.adminRoles, uid);
  return role?.role === 'admin';
}

// Public profile and private settings. 404 if the user is missing.
export async function loadUser(store, uid) {
  const [user, priv] = await Promise.all([store.get(C.users, uid), store.get(C.privateProfiles, uid)]);
  if (!user) throw notFound('User profile not found');
  return { user, priv: priv ?? {} };
}

// Open to New People state for one user.
export async function discoveryStateFor(store, uid, loaded) {
  const { user, priv } = loaded ?? (await loadUser(store, uid));
  return strangerDiscoveryState({
    friendCount: await getFriendCount(store, uid),
    openToNewPeople: priv.openToNewPeople,
    restricted: !!user.restricted,
  });
}

// Turns Open to New People OFF when friends drop below 5. The user turns it back on.
export async function enforceFriendThreshold(store, uid) {
  const priv = await store.get(C.privateProfiles, uid);
  if (!priv?.openToNewPeople) return;
  const state = await discoveryStateFor(store, uid);
  if (!state.eligible) {
    await store.update(C.privateProfiles, uid, { openToNewPeople: false, strangerSuspendedAt: new Date().toISOString() });
  }
}

// Fields any signed-in user may see.
export const publicProfile = (u) =>
  u && { uid: u.id, nickname: u.nickname, avatar: u.avatar, interests: u.interests ?? [], bio: u.bio ?? '' };

// Adds an entry to the audit log.
export async function audit(store, actorId, action, details) {
  await store.add(C.audit, { actorId, action, details, at: new Date().toISOString() });
}
