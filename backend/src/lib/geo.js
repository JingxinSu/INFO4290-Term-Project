// backend/src/lib/geo.js
// Small geo helpers.
const EARTH_RADIUS_KM = 6371;

// Distance in km between two points (haversine formula).
export function distanceKm(a, b) {
  if (!a || !b) return null;
  // Degrees to radians.
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

// Rounds to 3 decimals (about 110 m) to hide the exact spot.
export function approximate({ lat, lng }) {
  return { lat: Math.round(lat * 1000) / 1000, lng: Math.round(lng * 1000) / 1000 };
}

// True if p has a valid lat and lng.
export function isValidLatLng(p) {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
}
