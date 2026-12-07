// mobile/src/components/markerContent.ts
// Marker text shared by the web and native maps.
import { durationSince, shortWhen } from '../lib/format';
import type { HostItem, PresenceItem } from '../lib/mapModel';
import { categoryIcon, joinStateMeta, presenceMeta } from '../lib/theme';

// Short label, e.g. "Ask · 2/4".
export function hostPill(item: HostItem) {
  const a = item.primary;
  const count = `${a.participantCount}/${a.capacity}`;
  switch (a.joinState) {
    case 'open': return `${categoryIcon(a.category)} ${count} \u00B7 need ${a.spotsLeft}`;
    case 'ask': return `${categoryIcon(a.category)} Ask \u00B7 ${count}`;
    case 'full': return `${categoryIcon(a.category)} Full \u00B7 ${count}`;
    default: return `${categoryIcon(a.category)} Closed \u00B7 ${count}`;
  }
}

// Text for the bigger card label.
export function hostCard(item: HostItem) {
  const a = item.primary;
  const st = joinStateMeta(a.joinState);
  const need = a.joinState === 'open' || a.joinState === 'ask' ? ` \u00B7 need ${a.spotsLeft}` : '';
  return {
    title: a.title,
    status: st.label,
    color: st.color,
    counts: `${a.participantCount}/${a.capacity}${need}`,
    meta: `${a.visibility === 'public' ? '\u{1F310} Public' : '\u{1F465} Friends Only'} \u00B7 ${item.isMe ? 'You' : a.owner.nickname} \u00B7 ${shortWhen(a.startTime, a.durationMinutes)}`,
  };
}

// Text for a friend's presence label.
export function presenceText(item: PresenceItem) {
  const p = 'presence' in item.user ? item.user.presence : null;
  const name = item.isMe ? 'You' : item.user.nickname;
  if (!p) return { name, line: name, icon: '' };
  const m = presenceMeta(p.category);
  return { name, line: `${m.icon} ${m.label} \u00B7 ${durationSince(p.since)}`, icon: m.icon, place: p.placeName };
}
