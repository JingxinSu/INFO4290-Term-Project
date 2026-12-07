// mobile/src/lib/api.ts
// API client: one function per backend route.
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import type {
  ActivityDetail, ActivitySummary, DemoAccount, Feed, FriendLocation, FriendsPayload, LatLng, Me, PublicProfile, Report, SearchResult,
} from './types';

// API address: EXPO_PUBLIC_API_URL, or port 4000 on the dev machine.
function resolveBaseUrl() {
  const env = process.env.EXPO_PUBLIC_API_URL;
  if (env) return env.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') return `${window.location.protocol}//${window.location.hostname}:4000`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host) return `http://${host}:4000`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
}

export const API_URL = resolveBaseUrl();

// Error with the HTTP status and the server's error code.
export class ApiError extends Error {
  // false = the failed sign-up saved nothing.
  profileWritten?: boolean;
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

// How to get the current token (set by the session). force: get a fresh one (Firebase only).
let tokenProvider: (force?: boolean) => Promise<string | null> = async () => null;
// Sets it.
export const setTokenProvider = (fn: (force?: boolean) => Promise<string | null>) => { tokenProvider = fn; };
// Current token, for the live-update stream (realtime.ts).
export const getAuthToken = (force = false) => tokenProvider(force);

// Sends a request with the token. Throws ApiError on failure.
async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await tokenProvider();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', `Cannot reach the Orby server at ${API_URL}. Is the backend running?`);
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? `Request failed (${res.status})`);
    if (json?.error?.profileWritten === false) err.profileWritten = false;
    throw err;
  }
  return json as T;
}

// Builds a query string, skipping empty values.
const qs = (params: Record<string, string | number | undefined | null>) => {
  const s = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  return s ? `?${s}` : '';
};

// Body for creating an activity.
export type CreateActivityInput = {
  title: string; category: string; description: string; startTime: string; durationMinutes: number;
  areaName: string; radiusKm: number; capacity: number; visibility: 'friends_only' | 'public';
  joinPolicy: 'open' | 'approval'; location: LatLng; meetingPoint: string;
};

// One function per API route.
export const api = {
  // Which store and login the backend uses
  health: () => request<{ ok: boolean; store: string; authMode: 'dev' | 'firebase' }>('GET', '/health'),
  // Can the server create profiles now? (503 with the reason if not)
  ready: () => request<{ ok: boolean; ready: boolean }>('GET', '/health/ready'),
  // Demo login (backend AUTH_MODE=dev)
  demoAccounts: () => request<DemoAccount[]>('GET', '/dev-auth/accounts'),
  devLogin: (email: string, nickname?: string) => request<{ uid: string; token: string; created: boolean }>('POST', '/dev-auth/login', { email, nickname }),

  // Profile and privacy
  // Makes my profile if missing (safe to repeat).
  bootstrap: (nickname?: string) => request<Me & { created?: boolean }>('POST', '/api/me/bootstrap', { nickname }),
  me: () => request<Me>('GET', '/api/me'),
  updateProfile: (patch: Partial<{ nickname: string; avatar: string; bio: string; interests: string[] }>) => request<Me>('PATCH', '/api/me/profile', patch),
  updatePrivacy: (patch: Partial<{ availability: string; openToNewPeople: boolean; locationSharingEnabled: boolean; onboarded: boolean }>) =>
    request<Me>('PATCH', '/api/me/privacy', patch),
  updateLocation: (p: LatLng) => request('PUT', '/api/me/location', p),
  clearLocation: () => request('DELETE', '/api/me/location'),

  // Users and friends
  searchUsers: (q: string) => request<SearchResult[]>('GET', `/api/users/search${qs({ q })}`),
  friends: () => request<FriendsPayload>('GET', '/api/friends'),
  friendLocations: () => request<FriendLocation[]>('GET', '/api/friends/locations'),
  sendFriendRequest: (toUid: string) => request<{ status: string }>('POST', '/api/friends/requests', { toUid }),
  respondFriendRequest: (id: string, action: 'accept' | 'reject' | 'cancel') => request('POST', `/api/friends/requests/${encodeURIComponent(id)}/${action}`),
  unfriend: (uid: string) => request('DELETE', `/api/friends/${uid}`),
  setLocationShare: (uid: string, enabled: boolean) => request('PUT', `/api/location-shares/${uid}`, { enabled }),

  // Activities
  feed: (mode: 'friends' | 'explore', opts: { category?: string; lat?: number; lng?: number } = {}) =>
    request<Feed>('GET', `/api/activities${qs({ mode, ...opts })}`),
  myActivities: () => request<{ created: ActivitySummary[]; joined: ActivitySummary[] }>('GET', '/api/activities/mine'),
  activity: (id: string) => request<ActivityDetail>('GET', `/api/activities/${id}`),
  createActivity: (input: CreateActivityInput) => request<ActivityDetail>('POST', '/api/activities', input),
  updateActivity: (id: string, patch: Partial<{ visibility: string; capacity: number; title: string; description: string; joinPolicy: string; closed: boolean }>) =>
    request<ActivityDetail>('PATCH', `/api/activities/${id}`, patch),
  cancelActivity: (id: string) => request('POST', `/api/activities/${id}/cancel`),
  join: (id: string) => request<{ joined: boolean; requested?: boolean; participantCount: number }>('POST', `/api/activities/${id}/join`),
  respondJoinRequest: (id: string, uid: string, action: 'approve' | 'decline') =>
    request<{ status: string; participantCount: number }>('POST', `/api/activities/${id}/requests/${uid}/${action}`),
  leave: (id: string) => request<{ joined: boolean; participantCount: number }>('POST', `/api/activities/${id}/leave`),

  // Safety
  report: (targetType: 'activity' | 'user', targetId: string, reason: string, details?: string) =>
    request('POST', '/api/reports', { targetType, targetId, reason, details }),
  blocks: () => request<PublicProfile[]>('GET', '/api/blocks'),
  block: (uid: string) => request('POST', `/api/blocks/${uid}`),
  unblock: (uid: string) => request('DELETE', `/api/blocks/${uid}`),

  // Moderation
  adminReports: (status: 'open' | 'resolved' | 'dismissed' = 'open') => request<Report[]>('GET', `/api/admin/reports${qs({ status })}`),
  resolveReport: (id: string, action: 'dismiss' | 'hide_activity' | 'restrict_user', note?: string) =>
    request('POST', `/api/admin/reports/${id}/resolve`, { action, note }),
};
