// backend/src/services/locations.js
// Live locations, known places and per-friend sharing.
import { C, LOCATION_TTL_MS } from '../domain/constants.js';
import { canSeeLiveLocation } from '../domain/policy.js';
import { badRequest, forbidden } from '../lib/errors.js';
import { distanceKm, isValidLatLng } from '../lib/geo.js';
import { areFriends, getBlockedSet, getFriendIds, publicProfile } from './social.js';

// Known places rarely change, so they are read from the database at most every 10 minutes.
const PLACES_TTL_MS = 10 * 60_000;
const placesCache = new WeakMap(); // store -> { at, places }

// All known places, from the cache when fresh.
async function knownPlaces(store) {
  const hit = placesCache.get(store);
  if (hit && Date.now() - hit.at < PLACES_TTL_MS) return hit.places;
  const places = await store.query(C.places, []);
  placesCache.set(store, { at: Date.now(), places });
  return places;
}

// Closest known place (gym, library, cafe...) within its radius, or null.
export function nearestPlace(places, point) {
  let best = null;
  let bestMeters = Infinity;
  for (const place of places) {
    const meters = distanceKm(point, place) * 1000;
    if (meters <= (place.radiusM ?? 150) && meters < bestMeters) {
      best = place;
      bestMeters = meters;
    }
  }
  return best;
}

// Saves my location and the place I am at.
export async function updateMyLocation(store, uid, body) {
  const point = { lat: Number(body.lat), lng: Number(body.lng) };
  if (!isValidLatLng(point)) throw badRequest('invalid_location', 'lat/lng are invalid');
  const [previous, places] = await Promise.all([store.get(C.locations, uid), knownPlaces(store)]);
  const now = new Date().toISOString();
  const place = nearestPlace(places, point);
  // Keep the arrival time while the user stays at the same place.
  const placeSince = !place ? null : previous?.placeId === place.id ? previous.placeSince : now;
  const doc = { ...point, updatedAt: now, placeId: place?.id ?? null, placeSince };
  await store.set(C.locations, uid, doc);
  return doc;
}

// Deletes my saved location.
export async function clearMyLocation(store, uid) {
  await store.delete(C.locations, uid);
  return { cleared: true };
}

// Friends whose live location the caller may see.
export async function friendLocations(store, uid) {
  const [friendIds, blocked] = await Promise.all([getFriendIds(store, uid), getBlockedSet(store, uid)]);
  // Skip blocked users.
  const ids = friendIds.filter((id) => !blocked.has(id));
  const [users, privs, locs, shares, places] = await Promise.all([
    store.getMany(C.users, ids),
    store.getMany(C.privateProfiles, ids),
    store.getMany(C.locations, ids),
    store.getMany(C.locationShares, ids.map((id) => `${id}_${uid}`)),
    knownPlaces(store),
  ]);
  const placeById = new Map(places.map((p) => [p.id, p]));
  const now = Date.now();

  return ids.flatMap((_id, i) => {
    const user = users[i];
    const loc = locs[i];
    const visible = user && canSeeLiveLocation({
      isFriend: true,
      isBlocked: false,
      ownerSharingEnabled: !!privs[i]?.locationSharingEnabled,
      shareEnabled: !!shares[i]?.enabled,
      location: loc,
      now,
      ttlMs: LOCATION_TTL_MS,
    });
    if (!visible) return [];
    const place = placeById.get(loc.placeId);
    return [{
      ...publicProfile(user),
      lat: loc.lat,
      lng: loc.lng,
      updatedAt: loc.updatedAt,
      presence: place ? { category: place.category, placeName: place.name, since: loc.placeSince } : null,
    }];
  });
}

// Turns location sharing with one friend on or off.
export async function setLocationShare(store, uid, friendUid, enabled) {
  if (!(await areFriends(store, uid, friendUid))) throw forbidden('not_friends', 'Location can only be shared with confirmed friends');
  const doc = { ownerId: uid, viewerId: friendUid, enabled: !!enabled, updatedAt: new Date().toISOString() };
  await store.set(C.locationShares, `${uid}_${friendUid}`, doc);
  return doc;
}
