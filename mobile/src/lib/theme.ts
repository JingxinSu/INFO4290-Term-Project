// mobile/src/lib/theme.ts
// Colours, categories, status labels and other UI constants.
// App colours.
export const colors = {
  bg: '#F5F3FF',
  card: '#FFFFFF',
  ink: '#1C1936',
  muted: '#6E6A8A',
  line: '#E6E2F5',
  primary: '#6A4CF6',
  primarySoft: '#ECE7FF',
  friend: '#14B89A',
  friendSoft: '#DDF6F0',
  stranger: '#FF6B57',
  strangerSoft: '#FFE7E3',
  warn: '#F2A93B',
  warnSoft: '#FFF3DF',
  danger: '#E5484D',
};

// Corner sizes.
export const radius = { sm: 10, md: 16, lg: 24, pill: 999 };

// Activity categories with labels and icons.
export const CATEGORIES: { key: string; label: string; icon: string }[] = [
  { key: 'sports', label: 'Sports', icon: '\u{1F3C3}' },
  { key: 'study', label: 'Study', icon: '\u{1F4DA}' },
  { key: 'coffee', label: 'Coffee', icon: '\u{2615}' },
  { key: 'outdoors', label: 'Outdoors', icon: '\u{1F332}' },
  { key: 'food', label: 'Food', icon: '\u{1F35C}' },
  { key: 'games', label: 'Games', icon: '\u{1F3B2}' },
  { key: 'music', label: 'Music', icon: '\u{1F3B5}' },
  { key: 'other', label: 'Other', icon: '\u{2728}' },
];

// Icon and label for a category key.
export const categoryIcon = (key: string) => CATEGORIES.find((c) => c.key === key)?.icon ?? '\u{2728}';
// Category name for a key.
export const categoryLabel = (key: string) => CATEGORIES.find((c) => c.key === key)?.label ?? key;

// Colour by relation: own violet, friend mint, stranger coral.
export const viaColor = (via: string) => (via === 'owner' ? colors.primary : via === 'stranger' ? colors.stranger : colors.friend);

// Default map centre: KPU Surrey campus.
export const DEFAULT_CENTER = { lat: 49.1326, lng: -122.8711 };

// Avatar choices (animal emoji).
export const AVATARS = [0x1f98a, 0x1f43c, 0x1f428, 0x1f42f, 0x1f981, 0x1f438, 0x1f435, 0x1f427, 0x1f989, 0x1f419, 0x1f433, 0x1f984]
  .map((cp) => String.fromCodePoint(cp));

// Join status labels and colours.
export const JOIN_STATES: Record<string, { label: string; short: string; color: string; soft: string; hint: string }> = {
  open: { label: 'Open to Join', short: 'Open', color: '#16A34A', soft: '#DCFCE7', hint: 'Anyone who can see it can join right away.' },
  ask: { label: 'Ask to Join', short: 'Ask', color: '#D97706', soft: '#FEF3C7', hint: 'The organizer confirms each request.' },
  full: { label: 'Full', short: 'Full', color: '#DC2626', soft: '#FEE2E2', hint: 'All spots are taken.' },
  closed: { label: 'Closed', short: 'Closed', color: '#6B7280', soft: '#F3F4F6', hint: 'The organizer stopped accepting new people.' },
  cancelled: { label: 'Cancelled', short: 'Cancelled', color: '#6B7280', soft: '#F3F4F6', hint: 'This activity was cancelled.' },
  ended: { label: 'Ended', short: 'Ended', color: '#6B7280', soft: '#F3F4F6', hint: 'This activity has ended.' },
};
// Status info, with Closed as the fallback.
export const joinStateMeta = (s: string) => JOIN_STATES[s] ?? JOIN_STATES.closed;

// What a friend is doing, by place type (gym -> Working out).
export const PRESENCE: Record<string, { icon: string; label: string }> = {
  gym: { icon: '\u{1F3CB}\u{FE0F}', label: 'Working out' },
  library: { icon: '\u{1F4DA}', label: 'Studying' },
  cafe: { icon: '\u{2615}', label: 'At a cafe' },
  campus: { icon: '\u{1F393}', label: 'On campus' },
  park: { icon: '\u{1F333}', label: 'At the park' },
  restaurant: { icon: '\u{1F35C}', label: 'Eating out' },
};
// Presence info, with a default.
export const presenceMeta = (category: string) => PRESENCE[category] ?? { icon: '\u{1F4CD}', label: 'Out and about' };
