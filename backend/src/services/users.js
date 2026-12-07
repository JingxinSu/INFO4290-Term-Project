// backend/src/services/users.js
// Profiles, privacy settings and user search.
import { C } from '../domain/constants.js';
import { HttpError, badRequest, forbidden, notFound } from '../lib/errors.js';
import { optionalString, requireString, stringArray } from '../lib/validate.js';
import { discoveryStateFor, getBlockedSet, getFriendIds, isAdmin, loadUser, publicProfile } from './social.js';

// Animal emoji avatars.
const AVATARS = [0x1f98a, 0x1f43c, 0x1f428, 0x1f42f, 0x1f981, 0x1f438, 0x1f435, 0x1f427, 0x1f989, 0x1f419, 0x1f433, 0x1f984]
  .map((cp) => String.fromCodePoint(cp));

// The two documents of a new user: public profile and private settings.
function newProfileDocs({ nickname, email, avatar, interests }, now) {
  return {
    user: {
      nickname: requireString(nickname, 'nickname', { max: 30 }),
      avatar: avatar ?? AVATARS[Math.floor(Math.random() * AVATARS.length)],
      interests: stringArray(interests, 'interests') ?? [],
      bio: '',
      restricted: false,
      createdAt: now,
    },
    priv: {
      email: email ?? null,
      availability: '',
      openToNewPeople: false,
      locationSharingEnabled: false,
      onboarded: false,
      strangerSuspendedAt: null,
      createdAt: now,
    },
  };
}

// Saves a new profile (seed data and demo login).
export async function createProfile(store, uid, fields) {
  const { user, priv } = newProfileDocs(fields, new Date().toISOString());
  await store.set(C.users, uid, user);
  await store.set(C.privateProfiles, uid, priv);
}

// Firestore errors where nothing was saved (quota, key, bad data...).
// Others (timeout, lost connection) are unsure: the save may have happened.
const REFUSED = [3, 7, 8, 9, 10, 16];

// Makes my profile on first sign-in. Safe to repeat: adds only missing documents.
// On failure that surely saved nothing, sets err.profileWritten = false.
export async function bootstrap(store, uid, email, body) {
  let created;
  try {
    const nickname = body.nickname == null ? defaultNickname(email) : body.nickname;
    const docs = newProfileDocs({ nickname, email }, new Date().toISOString());
    created = await store.runTransaction(async (tx) => {
      const user = await tx.get(C.users, uid);
      const priv = await tx.get(C.privateProfiles, uid);
      if (!user) tx.set(C.users, uid, docs.user);
      if (!priv) tx.set(C.privateProfiles, uid, docs.priv);
      return !user;
    });
  } catch (e) {
    if (e instanceof HttpError || REFUSED.includes(e?.code)) e.profileWritten = false;
    throw e;
  }
  return { ...(await getMe(store, uid)), created };
}

// Nickname from the email: the part before @, max 30 characters.
function defaultNickname(email) {
  return (email?.split('@')[0] || 'Orby user').slice(0, 30);
}

// Everything the app needs about the signed-in user.
export async function getMe(store, uid) {
  const loaded = await loadUser(store, uid);
  const [discovery, admin, location] = await Promise.all([discoveryStateFor(store, uid, loaded), isAdmin(store, uid), store.get(C.locations, uid)]);
  const { user, priv } = loaded;
  return {
    uid,
    profile: { ...publicProfile(user), restricted: !!user.restricted },
    privacy: {
      email: priv.email ?? null,
      availability: priv.availability ?? '',
      openToNewPeople: discovery.enabled,
      locationSharingEnabled: !!priv.locationSharingEnabled,
      onboarded: !!priv.onboarded,
      strangerSuspendedAt: priv.strangerSuspendedAt ?? null,
    },
    discovery,
    isAdmin: admin,
    location: location ? { lat: location.lat, lng: location.lng, updatedAt: location.updatedAt } : null,
  };
}

// Updates the public profile fields that were sent.
export async function updateProfile(store, uid, body) {
  await loadUser(store, uid);
  const patch = {};
  if (body.nickname !== undefined) patch.nickname = requireString(body.nickname, 'nickname', { max: 30 });
  if (body.avatar !== undefined) patch.avatar = requireString(body.avatar, 'avatar', { max: 8 });
  if (body.bio !== undefined) patch.bio = optionalString(body.bio, 'bio', { max: 200 }) ?? '';
  if (body.interests !== undefined) patch.interests = stringArray(body.interests, 'interests');
  if (Object.keys(patch).length) await store.update(C.users, uid, patch);
  return getMe(store, uid);
}

// Updates private settings.
export async function updatePrivacy(store, uid, body) {
  const loaded = await loadUser(store, uid);
  const patch = {};
  if (body.availability !== undefined) patch.availability = optionalString(body.availability, 'availability', { max: 200 }) ?? '';
  if (body.locationSharingEnabled !== undefined) patch.locationSharingEnabled = !!body.locationSharingEnabled;
  if (body.onboarded !== undefined) patch.onboarded = !!body.onboarded;
  // Turning it on needs 5+ friends and no restriction.
  if (body.openToNewPeople !== undefined) {
    const wantOn = !!body.openToNewPeople;
    if (wantOn) {
      if (loaded.user.restricted) throw forbidden('account_restricted', 'Your account is restricted by moderation');
      const state = await discoveryStateFor(store, uid, loaded);
      if (!state.eligible) {
        throw forbidden('friend_threshold_not_met', `You need ${state.threshold} confirmed friends to open up to new people (${state.friendCount}/${state.threshold})`);
      }
      patch.strangerSuspendedAt = null;
    }
    patch.openToNewPeople = wantOn;
  }
  if (Object.keys(patch).length) await store.update(C.privateProfiles, uid, patch);
  return getMe(store, uid);
}

// Finds users by part of a nickname or an exact email.
export async function searchUsers(store, uid, q) {
  const term = (q ?? '').trim().toLowerCase();
  if (term.length < 2) throw badRequest('query_too_short', 'Type at least 2 characters');
  const [all, privs, friendIds, blocked, outgoing, incoming] = await Promise.all([
    store.query(C.users, []),
    store.query(C.privateProfiles, [['email', '==', term]]),
    getFriendIds(store, uid),
    getBlockedSet(store, uid),
    store.query(C.friendRequests, [['fromUid', '==', uid], ['status', '==', 'pending']]),
    store.query(C.friendRequests, [['toUid', '==', uid], ['status', '==', 'pending']]),
  ]);
  const emailMatches = new Set(privs.map((p) => p.id));
  // Later entries win: friend > requested > incoming.
  const relation = new Map([
    ...incoming.map((r) => [r.fromUid, 'incoming']),
    ...outgoing.map((r) => [r.toUid, 'requested']),
    ...friendIds.map((id) => [id, 'friend']),
  ]);
  // Exact email, or part of the nickname.
  const matches = (u) => emailMatches.has(u.id) || u.nickname.toLowerCase().includes(term);
  return all
    .filter((u) => u.id !== uid && !blocked.has(u.id) && matches(u))
    .slice(0, 20)
    .map((u) => ({ ...publicProfile(u), relation: relation.get(u.id) ?? 'none' }));
}

// Public profile of another user (404 if blocked).
export async function getUserProfile(store, viewerId, uid) {
  const [blocked, user, friendIds] = await Promise.all([getBlockedSet(store, viewerId), store.get(C.users, uid), getFriendIds(store, viewerId)]);
  if (!user || blocked.has(uid)) throw notFound('User not found');
  return { ...publicProfile(user), isFriend: friendIds.includes(uid) };
}
