// mobile/src/lib/format.ts
// Date and time formatting, and join messages.
// "Today 6:30 PM", "Tomorrow ..." or a date.
export function formatWhen(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((new Date(d.toDateString()).getTime() - new Date(now.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return `Tomorrow ${time}`;
  return `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
}

// Time since a date, like "45m" or "1h 20m".
export function durationSince(iso: string, now = Date.now()) {
  const mins = Math.max(1, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  return mins % 60 ? `${h}h ${mins % 60}m` : `${h}h`;
}

// True while the activity is running.
export function isHappeningNow(startIso: string, durationMinutes: number, now = Date.now()) {
  const start = new Date(startIso).getTime();
  return start <= now && now <= start + durationMinutes * 60_000;
}

// Short time for map labels: "Now", "in 40m", or the date.
export function shortWhen(iso: string, durationMinutes: number, now = Date.now()) {
  if (isHappeningNow(iso, durationMinutes, now)) return 'Now';
  const mins = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (mins > 0 && mins < 60) return `in ${mins}m`;
  return formatWhen(iso);
}

// Why a user cannot join, in plain words.
export const JOIN_REASON_TEXT: Record<string, string> = {
  full: 'This activity is full.',
  closed: 'The organizer stopped accepting new people.',
  already_joined: 'You have joined this activity.',
  viewer_restricted: 'Your account is restricted by moderation.',
  ended: 'This activity has ended.',
  cancelled: 'This activity was cancelled.',
  hidden_by_moderation: 'This activity was hidden by moderators.',
  blocked: 'Not available.',
};
