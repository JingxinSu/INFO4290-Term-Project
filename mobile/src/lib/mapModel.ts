// mobile/src/lib/mapModel.ts
// Builds map items from the feed and places them for the current zoom.
// One marker per organizer. Friends with no activity show where they are.
import { isHappeningNow } from './format';
import type { ActivitySummary, FriendLocation, LatLng, Me, PublicProfile } from './types';

// Map item kinds: organizer, presence (friend or me), my dot, simple pin.
export type HostItem = {
  kind: 'host'; key: string; lat: number; lng: number;
  owner: PublicProfile; isMe: boolean;
  primary: ActivitySummary; activities: ActivitySummary[];
};
export type PresenceItem = { kind: 'presence'; key: string; lat: number; lng: number; user: FriendLocation | (PublicProfile & { presence: null }); isMe: boolean };
export type MeItem = { kind: 'me'; key: string; lat: number; lng: number };
export type PinItem = { kind: 'pin'; key: string; lat: number; lng: number; emoji: string; color: string };
export type MapItem = HostItem | PresenceItem | MeItem | PinItem;

// Label size: avatar only, pill, or card.
export type DetailLevel = 'dot' | 'pill' | 'card';
// Label side. Flips left when the right side is crowded.
export type LabelSide = 'right' | 'left';
export type PlacedItem = { item: MapItem; lat: number; lng: number; level: DetailLevel; side: LabelSide };

// States that can still be joined.
const JOINABLE = new Set(['open', 'ask']);

// Sorts an organizer's activities: happening now, then joinable, then soonest.
export function pickPrimary(activities: ActivitySummary[], now = Date.now()) {
  // Lower rank first: live counts more than joinable.
  const rank = (a: ActivitySummary) =>
    (isHappeningNow(a.startTime, a.durationMinutes, now) ? 0 : 2) + (JOINABLE.has(a.joinState) ? 0 : 1);
  // Start time in ms.
  const start = (a: ActivitySummary) => new Date(a.startTime).getTime();
  return [...activities].sort((x, y) => rank(x) - rank(y) || start(x) - start(y));
}

// Turns activities and friends into map markers.
export function buildMapItems({ activities, friends, me, mode }: {
  activities: ActivitySummary[]; friends: FriendLocation[]; me: Me | null; mode: 'friends' | 'explore';
}): MapItem[] {
  // Group by organizer, skipping cancelled and ended activities.
  const byOwner = new Map<string, ActivitySummary[]>();
  for (const a of activities) {
    if (a.joinState === 'cancelled' || a.joinState === 'ended') continue;
    byOwner.set(a.owner.uid, [...(byOwner.get(a.owner.uid) ?? []), a]);
  }

  // One avatar per organizer, at the main activity's area (not their live location).
  const items: MapItem[] = [...byOwner].map(([uid, list]) => {
    const sorted = pickPrimary(list);
    const primary = sorted[0];
    return {
      kind: 'host', key: `host-${uid}`, lat: primary.approxLocation.lat, lng: primary.approxLocation.lng,
      owner: primary.owner, isMe: uid === me?.uid, primary, activities: sorted,
    };
  });

  // Friends who are not organizing show where they are.
  if (mode === 'friends') {
    for (const f of friends) {
      if (!byOwner.has(f.uid)) items.push({ kind: 'presence', key: `presence-${f.uid}`, lat: f.lat, lng: f.lng, user: f, isMe: false });
    }
  }

  // Me: a small dot if I am organizing, otherwise my avatar.
  if (me?.location) {
    const { lat, lng } = me.location;
    items.push(byOwner.has(me.uid)
      ? { kind: 'me', key: 'me', lat, lng }
      : { kind: 'presence', key: 'presence-me', lat, lng, user: { ...me.profile, presence: null }, isMe: true });
  }
  return items;
}

// Layout

// Lat/lng <-> pixels at a zoom level (Web Mercator).
const TILE = 256;
const project = (p: LatLng, zoom: number) => {
  const scale = TILE * 2 ** zoom;
  const sin = Math.sin((p.lat * Math.PI) / 180);
  return { x: ((p.lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
};
const unproject = (x: number, y: number, zoom: number): LatLng => {
  const scale = TILE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  return { lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng: (x / scale) * 360 - 180 };
};

const AVATAR_R = 28; // avatar radius in px
// Label sizes in px.
const LABEL = { pill: { w: 150, h: 26 }, card: { w: 196, h: 70 } };

// Who gets a label first: joinable hosts, other hosts, friends, me.
function priority(item: MapItem) {
  if (item.kind === 'host') return JOINABLE.has(item.primary.joinState) ? 0 : 1;
  if (item.kind === 'presence') return item.isMe ? 3 : 2;
  return 4;
}

// Default label size for a zoom level.
export function baseLevel(zoom: number): DetailLevel {
  if (zoom < 12) return 'dot';
  if (zoom < 14.5) return 'pill';
  return 'card';
}

// Pushes overlapping avatars apart, then gives each item the biggest label that fits.
export function layoutItems(items: MapItem[], zoom: number): PlacedItem[] {
  // Pixel positions. 'me' and pins never move.
  const pts = items.map((item) => ({ item, ...project(item, zoom), fixed: item.kind === 'me' || item.kind === 'pin' }));

  // Push overlapping avatars apart.
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i]; const b = pts[j];
        if (a.fixed || b.fixed) continue;
        let dx = b.x - a.x; let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        const min = AVATAR_R * 2 + 4;
        if (d >= min) continue;
        if (d < 0.01) { dx = Math.cos(i + j); dy = Math.sin(i + j); d = 1; }
        const push = (min - d) / 2;
        a.x -= (dx / d) * push; a.y -= (dy / d) * push;
        b.x += (dx / d) * push; b.y += (dy / d) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }

  // Boxes already used: every avatar, then each label as it is placed.
  type Rect = { x: number; y: number; w: number; h: number };
  type Label = { level: DetailLevel; side: LabelSide };
  // True if two boxes overlap.
  const hit = (r: Rect, s: Rect) => r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h;
  const taken: Rect[] = pts.filter((p) => p.item.kind !== 'pin').map((p) => ({ x: p.x - AVATAR_R, y: p.y - AVATAR_R, w: AVATAR_R * 2, h: AVATAR_R * 2 }));
  const base = baseLevel(zoom);
  const sizes: ('card' | 'pill')[] = base === 'card' ? ['card', 'pill'] : ['pill'];
  const NO_LABEL: Label = { level: 'dot', side: 'right' };

  // First label that fits: biggest size first, right side first.
  const placeLabel = (p: (typeof pts)[number]): Label => {
    if (p.item.kind === 'me' || p.item.kind === 'pin' || base === 'dot') return NO_LABEL;
    // True for this marker's own avatar box.
    const isOwnAvatar = (t: Rect) => t.x === p.x - AVATAR_R && t.y === p.y - AVATAR_R;
    for (const level of sizes) {
      const { w, h } = LABEL[level];
      for (const side of ['right', 'left'] as const) {
        const rect = { x: side === 'right' ? p.x + AVATAR_R - 2 : p.x - AVATAR_R + 2 - w, y: p.y - h / 2, w, h };
        if (!taken.some((t) => !isOwnAvatar(t) && hit(rect, t))) {
          taken.push(rect);
          return { level, side };
        }
      }
    }
    return NO_LABEL;
  };

  // Higher-priority items choose their labels first.
  const labels = new Map<MapItem, Label>();
  for (const p of [...pts].sort((a, b) => priority(a.item) - priority(b.item))) labels.set(p.item, placeLabel(p));

  return pts.map((p) => ({ item: p.item, ...unproject(p.x, p.y, zoom), ...(labels.get(p.item) ?? NO_LABEL) }));
}
