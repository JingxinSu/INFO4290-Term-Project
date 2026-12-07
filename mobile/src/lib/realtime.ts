// mobile/src/lib/realtime.ts
// Live updates: one Server-Sent Events stream to the backend while the app is on screen.
// It uses XMLHttpRequest (built into React Native and browsers), so no native module or
// custom Expo build is needed. The stream only says what changed; screens reload through the API.
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { API_URL, getAuthToken } from './api';
import { createRealtimeClient, singleFlight, type SyncEvent, type Transport } from './realtimeCore';

export { shouldPoll, type SyncEvent } from './realtimeCore';

// Streams the response with XMLHttpRequest. The token goes in a header, never in the URL.
const xhrTransport: Transport = (url, token, { onOpen, onChunk, onClose }) => {
  const xhr = new XMLHttpRequest();
  let read = 0;
  let opened = false;
  let closed = false;
  // Passes new text from the request to the parser.
  const pump = () => {
    if (!opened && xhr.readyState >= 2) { opened = true; onOpen(xhr.status); }
    const text = xhr.responseText ?? '';
    if (text.length > read) { const chunk = text.slice(read); read = text.length; onChunk(chunk); }
  };
  // Calls onClose once.
  const finish = () => { if (!closed) { closed = true; onClose(); } };
  // Both handlers must be set before send(): React Native only streams progress if one is set.
  xhr.onreadystatechange = () => {
    if (xhr.readyState >= 2) pump();
    if (xhr.readyState === 4) finish();
  };
  xhr.onprogress = pump;
  xhr.onerror = finish;
  xhr.open('GET', url);
  xhr.setRequestHeader('Accept', 'text/event-stream');
  xhr.setRequestHeader('Cache-Control', 'no-cache');
  xhr.setRequestHeader('Authorization', `Bearer ${token}`);
  xhr.send();
  return { abort: () => { closed = true; xhr.abort(); } };
};

// One connection for the whole app (started and stopped by the session).
export const realtime = createRealtimeClient({ url: `${API_URL}/api/events`, getToken: getAuthToken, transport: xhrTransport });

// True while the live stream is connected. Screens poll every 60 s when it is false.
export function useRealtimeConnected() {
  return useSyncExternalStore(realtime.onStatus, realtime.isConnected, realtime.isConnected);
}

// Calls handler for live hints while this screen is focused. Hidden tabs ignore hints:
// they reload anyway when they are shown again.
export function useRealtime(handler: (e: SyncEvent) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useFocusEffect(useCallback(() => realtime.subscribe((e) => latest.current(e)), []));
}

// Reloads with `load` when a live hint matches `when` (or after a reconnect), while this
// screen is focused. Never two reloads at once. Returns the reload, for the screen's own use.
export function useLiveReload(load: () => Promise<unknown>, when: (e: SyncEvent) => boolean) {
  const refresh = useMemo(() => singleFlight(load), [load]);
  useRealtime((e) => { if (e.resync || when(e)) refresh(); });
  return refresh;
}
