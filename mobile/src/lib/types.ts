// mobile/src/lib/types.ts
// Types for data from the API.
// Small shared types.
export type Visibility = 'friends_only' | 'public';
export type Via = 'owner' | 'friend' | 'stranger' | 'participant' | 'admin';
export type JoinPolicy = 'open' | 'approval';
// Computed by the server.
export type JoinState = 'open' | 'ask' | 'full' | 'closed' | 'cancelled' | 'ended';
export type LatLng = { lat: number; lng: number };

// Info anyone may see about a user.
export type PublicProfile = { uid: string; nickname: string; avatar: string; interests: string[]; bio: string };

// Open to New People state.
export type DiscoveryState = {
  friendCount: number;
  threshold: number;
  remaining: number;
  eligible: boolean;
  enabled: boolean;
  active: boolean;
};

// The signed-in user.
export type Me = {
  uid: string;
  profile: PublicProfile & { restricted: boolean };
  privacy: {
    email: string | null;
    availability: string;
    openToNewPeople: boolean;
    locationSharingEnabled: boolean;
    onboarded: boolean;
    strangerSuspendedAt: string | null;
  };
  discovery: DiscoveryState;
  isAdmin: boolean;
  location: (LatLng & { updatedAt: string }) | null;
};

// Activity in lists and on the map.
export type ActivitySummary = {
  id: string;
  title: string;
  category: string;
  description: string;
  startTime: string;
  durationMinutes: number;
  approxLocation: LatLng;
  areaName: string;
  radiusKm: number;
  capacity: number;
  participantCount: number;
  spotsLeft: number;
  visibility: Visibility;
  status: 'open' | 'full' | 'cancelled';
  joinPolicy: JoinPolicy;
  closed: boolean;
  joinState: JoinState;
  pendingRequestCount?: number;
  hidden: boolean;
  owner: PublicProfile;
  isOwner: boolean;
  joined: boolean;
  via: Via;
  distanceKm: number | null;
};

// Activity details page.
export type ActivityDetail = ActivitySummary & {
  participants: PublicProfile[];
  exactLocation: LatLng | null;
  meetingPoint: string | null;
  canJoin: boolean;
  joinMode: 'join' | 'request' | null;
  joinBlockedReason: string | null;
  requestStatus: 'pending' | 'declined' | null;
  canLeave: boolean;
  pendingRequests: { user: PublicProfile; createdAt: string }[];
  reachNote: string | null;
};

// Map and list feed.
export type Feed = { mode: 'friends' | 'explore'; discovery: DiscoveryState; exploreLocked: boolean; activities: ActivitySummary[] };

// Where a friend is and since when.
export type Presence = { category: string; placeName: string; since: string };
// Friend shown on the map.
export type FriendLocation = PublicProfile & LatLng & { updatedAt: string; presence: Presence | null };

// Friends tab data.
export type FriendsPayload = {
  discovery: DiscoveryState;
  friends: (PublicProfile & { sharingMyLocation: boolean })[];
  incoming: { requestId: string; createdAt: string; user: PublicProfile }[];
  outgoing: { requestId: string; createdAt: string; user: PublicProfile }[];
};

// User search result.
export type SearchResult = PublicProfile & { relation: 'friend' | 'requested' | 'incoming' | 'none' };

// Report in the moderation queue.
export type Report = {
  id: string;
  targetType: 'activity' | 'user';
  targetId: string;
  reason: string;
  details: string;
  status: string;
  createdAt: string;
  reporter: PublicProfile | null;
  targetUser: (PublicProfile & { restricted: boolean }) | null;
  targetActivity: { id: string; title: string; hidden: boolean; status: string } | null;
};

// Account on the demo login screen.
export type DemoAccount = { uid: string; nickname: string; avatar: string; email: string; demoNote: string; isAdmin: boolean };
