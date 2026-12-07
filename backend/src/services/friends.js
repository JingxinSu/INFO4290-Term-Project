// backend/src/services/friends.js
// Friend requests and friendships.
import { C, pairId } from '../domain/constants.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { requireString } from '../lib/validate.js';
import { discoveryStateFor, enforceFriendThreshold, getFriendIds, isBlockedEither, loadUser, publicProfile } from './social.js';

// Friends plus incoming and outgoing requests.
export async function listFriends(store, uid) {
  const [friendIds, incoming, outgoing, sharesOut] = await Promise.all([
    getFriendIds(store, uid),
    store.query(C.friendRequests, [['toUid', '==', uid], ['status', '==', 'pending']]),
    store.query(C.friendRequests, [['fromUid', '==', uid], ['status', '==', 'pending']]),
    store.query(C.locationShares, [['ownerId', '==', uid]]),
  ]);
  // Friends I share my location with.
  const sharing = new Set(sharesOut.filter((s) => s.enabled).map((s) => s.viewerId));
  const ids = [...new Set([...friendIds, ...incoming.map((r) => r.fromUid), ...outgoing.map((r) => r.toUid)])];
  const users = new Map((await store.getMany(C.users, ids)).filter(Boolean).map((u) => [u.id, u]));
  const discovery = await discoveryStateFor(store, uid);

  return {
    discovery,
    friends: friendIds
      .map((id) => users.get(id))
      .filter(Boolean)
      .map((u) => ({ ...publicProfile(u), sharingMyLocation: sharing.has(u.id) }))
      .sort((a, b) => a.nickname.localeCompare(b.nickname)),
    incoming: incoming.map((r) => ({ requestId: r.id, createdAt: r.createdAt, user: publicProfile(users.get(r.fromUid)) })).filter((r) => r.user),
    outgoing: outgoing.map((r) => ({ requestId: r.id, createdAt: r.createdAt, user: publicProfile(users.get(r.toUid)) })).filter((r) => r.user),
  };
}

// Creates the friendship and marks the request accepted.
function acceptInTx(tx, request, now) {
  const fid = pairId(request.fromUid, request.toUid);
  tx.set(C.friendships, fid, { users: [request.fromUid, request.toUid].sort(), status: 'accepted', confirmedAt: now });
  tx.update(C.friendRequests, request.id, { status: 'accepted', respondedAt: now });
}

// Sends a friend request, or accepts theirs if they already asked.
export async function sendRequest(store, uid, body) {
  const toUid = requireString(body.toUid, 'toUid', { max: 128 });
  if (toUid === uid) throw badRequest('self_request', 'You cannot add yourself');
  const { user } = await loadUser(store, uid);
  if (user.restricted) throw forbidden('account_restricted', 'Your account is restricted by moderation');
  if (!(await store.get(C.users, toUid))) throw notFound('User not found');
  // Do not reveal whether the other side blocked us; report a generic failure.
  if (await isBlockedEither(store, uid, toUid)) throw forbidden('request_not_allowed', 'Friend request not allowed');

  const now = new Date().toISOString();
  return store.runTransaction(async (tx) => {
    const friendship = await tx.get(C.friendships, pairId(uid, toUid));
    if (friendship?.status === 'accepted') throw conflict('already_friends', 'You are already friends');
    const reverse = await tx.get(C.friendRequests, `${toUid}_${uid}`);
    const existing = await tx.get(C.friendRequests, `${uid}_${toUid}`);
    if (reverse?.status === 'pending') {
      // They already asked us, so accept.
      acceptInTx(tx, reverse, now);
      return { status: 'accepted' };
    }
    if (existing?.status === 'pending') return { status: 'pending', requestId: existing.id };
    tx.set(C.friendRequests, `${uid}_${toUid}`, { fromUid: uid, toUid, status: 'pending', createdAt: now });
    return { status: 'pending', requestId: `${uid}_${toUid}` };
  });
}

// Accept or reject (recipient), or cancel (sender).
export async function respondToRequest(store, uid, requestId, action) {
  const now = new Date().toISOString();
  return store.runTransaction(async (tx) => {
    const req = await tx.get(C.friendRequests, requestId);
    if (!req || req.status !== 'pending') throw notFound('Request not found');
    if (action === 'cancel') {
      if (req.fromUid !== uid) throw forbidden('not_your_request', 'Only the sender can cancel');
      tx.update(C.friendRequests, requestId, { status: 'cancelled', respondedAt: now });
      return { status: 'cancelled' };
    }
    if (req.toUid !== uid) throw forbidden('not_your_request', 'Only the recipient can respond');
    if (action === 'accept') {
      acceptInTx(tx, req, now);
      return { status: 'accepted' };
    }
    tx.update(C.friendRequests, requestId, { status: 'rejected', respondedAt: now });
    return { status: 'rejected' };
  });
}

// Removes the friendship and location shares, then re-checks the 5-friend rule.
export async function removeFriendship(store, a, b) {
  const fid = pairId(a, b);
  await store.runTransaction(async (tx) => {
    const f = await tx.get(C.friendships, fid);
    const ids = [`${a}_${b}`, `${b}_${a}`];
    const shares = await Promise.all(ids.map((id) => tx.get(C.locationShares, id)));
    const requests = await Promise.all(ids.map((id) => tx.get(C.friendRequests, id)));
    if (f) tx.delete(C.friendships, fid);
    ids.forEach((id, i) => {
      if (shares[i]) tx.delete(C.locationShares, id);
      if (requests[i]?.status === 'pending') tx.update(C.friendRequests, id, { status: 'cancelled' });
    });
  });
  await Promise.all([enforceFriendThreshold(store, a), enforceFriendThreshold(store, b)]);
}

// Removes a friend.
export async function unfriend(store, uid, friendUid) {
  const f = await store.get(C.friendships, pairId(uid, friendUid));
  if (!f) throw notFound('Friendship not found');
  await removeFriendship(store, uid, friendUid);
  return { removed: true, discovery: await discoveryStateFor(store, uid) };
}
