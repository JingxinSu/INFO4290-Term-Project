// backend/src/domain/constants.js
// Shared constants: limits, enums and collection names.
// Confirmed friends needed for Open to New People.
export const FRIEND_THRESHOLD = 5;

// Activity categories.
export const CATEGORIES = ['sports', 'study', 'coffee', 'outdoors', 'food', 'games', 'music', 'other'];
// Who can see an activity.
export const VISIBILITY = { FRIENDS_ONLY: 'friends_only', PUBLIC: 'public' };
// Stored activity status.
export const ACTIVITY_STATUS = { OPEN: 'open', FULL: 'full', CANCELLED: 'cancelled' };
// open: join right away. approval: the organizer accepts each request.
export const JOIN_POLICY = { OPEN: 'open', APPROVAL: 'approval' };
// Status shown to users.
export const JOIN_STATE = { OPEN: 'open', ASK: 'ask', FULL: 'full', CLOSED: 'closed', CANCELLED: 'cancelled', ENDED: 'ended' };

// Friend locations older than this are hidden.
export const LOCATION_TTL_MS = 2 * 60 * 60 * 1000;

// Collection names.
export const C = {
  users: 'users',
  privateProfiles: 'privateProfiles',
  friendRequests: 'friendRequests',
  friendships: 'friendships',
  blocks: 'blocks',
  activities: 'activities',
  activityPrivate: 'activityPrivate',
  participants: 'participants',
  joinRequests: 'joinRequests',
  places: 'places',
  locations: 'locations',
  locationShares: 'locationShares',
  reports: 'reports',
  adminRoles: 'adminRoles',
  audit: 'audit',
};

// Same id for (a, b) and (b, a).
export const pairId = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
// One participant doc per user per activity.
export const participantId = (activityId, uid) => `${activityId}_${uid}`;
