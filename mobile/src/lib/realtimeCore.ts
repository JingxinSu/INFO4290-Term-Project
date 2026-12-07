// mobile/src/lib/realtimeCore.ts
// Real-time client logic with no React Native imports, so it can be tested in Node.
// The server sends small hints over Server-Sent Events; screens then reload through the REST API.

// What a screen is told. resync: the connection was restored, reload everything shown.
export type SyncEvent = { activities: string[]; feed: boolean; friends: boolean; resync: boolean };

// One HTTP stream. The app uses XMLHttpRequest (realtime.ts); tests use a fake.
export type StreamHandlers = {
  onOpen: (status: number) => void;
  onChunk: (text: string) => void;
  onClose: () => void;
};
export type Transport = (url: string, token: string, handlers: StreamHandlers) => { abort: () => void };

export type RealtimeOptions = {
  url: string;
  // force: get a new ID token (the old one expired or was refused).
  getToken: (force: boolean) => Promise<string | null>;
  transport: Transport;
  // Hints arriving within this window are merged into one event per screen.
  batchMs?: number;
  // No bytes for this long (the server pings every 25 s): treat the stream as dead.
  watchdogMs?: number;
  // Reconnect delays: 1 s, 2 s, 4 s ... up to maxBackoffMs, with jitter.
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  // Reconnect after this many bytes, so the response text does not grow forever.
  maxBytes?: number;
  random?: () => number;
};

// Splits a text stream into SSE events: calls onEvent(name, data) for each one.
export function createSseParser(onEvent: (name: string, data: string) => void) {
  let buf = '';
  return (chunk: string) => {
    buf += chunk.replace(/\r\n?/g, '\n');
    let i: number;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      let name = 'message';
      const data: string[] = [];
      for (const line of block.split('\n')) {
        if (line.startsWith(':')) continue; // comment / keep-alive
        if (line.startsWith('event:')) name = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
      }
      if (data.length > 0 || name !== 'message') onEvent(name, data.join('\n'));
    }
  };
}

// Runs fn, but never twice at the same time: a call during a run schedules one more run after it.
// Many hints in a row therefore cause at most one extra reload, never overlapping requests.
export function singleFlight(fn: () => Promise<unknown>) {
  let running: Promise<void> | null = null;
  let again = false;
  const run = (): Promise<void> => {
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        do { again = false; await fn().catch(() => {}); } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  };
  return run;
}

// Polling fallback: on each 60 s tick, refresh if live updates are down, or if the last
// refresh is older than safetyMs (things the stream does not announce, like activities ending).
export function shouldPoll({ connected, lastLoadedAt, now, safetyMs }: { connected: boolean; lastLoadedAt: number; now: number; safetyMs: number }) {
  return !connected || now - lastLoadedAt >= safetyMs;
}

// The connection manager. start() when the app is on screen and signed in; stop() otherwise.
export function createRealtimeClient(opts: RealtimeOptions) {
  const batchMs = opts.batchMs ?? 300;
  const watchdogMs = opts.watchdogMs ?? 70_000;
  const baseBackoff = opts.baseBackoffMs ?? 1_000;
  const maxBackoff = opts.maxBackoffMs ?? 30_000;
  const maxBytes = opts.maxBytes ?? 512_000;
  const random = opts.random ?? Math.random;

  const listeners = new Set<(e: SyncEvent) => void>();
  const statusListeners = new Set<(connected: boolean) => void>();
  let running = false;
  let connected = false;
  let everConnected = false; // a later 'ready' means we may have missed hints: resync
  let attempt = 0;
  let forceToken = false;
  let generation = 0; // ignores callbacks from an old stream
  let stream: { abort: () => void } | null = null;
  let connecting = false; // waiting for a token: never open a second stream meanwhile
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let watchdog: ReturnType<typeof setTimeout> | null = null;
  let batchTimer: ReturnType<typeof setTimeout> | null = null;
  let batch: SyncEvent | null = null;

  // Saves the connected state and tells listeners.
  const setConnected = (v: boolean) => {
    if (connected === v) return;
    connected = v;
    for (const l of [...statusListeners]) l(v);
  };

  // Merges hints and hands them to screens after batchMs.
  const emit = (e: SyncEvent) => {
    if (!batch) batch = { activities: [], feed: false, friends: false, resync: false };
    for (const id of e.activities) if (!batch.activities.includes(id)) batch.activities.push(id);
    batch.feed ||= e.feed;
    batch.friends ||= e.friends;
    batch.resync ||= e.resync;
    if (!batchTimer) {
      batchTimer = setTimeout(() => {
        batchTimer = null;
        const out = batch!;
        batch = null;
        for (const l of [...listeners]) l(out);
      }, batchMs);
    }
  };

  // Stops the retry and watchdog timers.
  const clearTimers = () => {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (watchdog) { clearTimeout(watchdog); watchdog = null; }
  };

  // Ends the current stream (if any) without scheduling anything.
  const drop = () => {
    generation++;
    connecting = false;
    clearTimers();
    const s = stream;
    stream = null;
    s?.abort();
    setConnected(false);
  };

  // Stream ended or failed: try again later, with growing delays.
  const scheduleRetry = (delay?: number) => {
    drop();
    if (!running) return;
    const wait = delay ?? Math.min(maxBackoff, baseBackoff * 2 ** attempt) * (0.5 + random() * 0.5);
    attempt++;
    retryTimer = setTimeout(connect, wait);
  };

  // Reconnects if the stream is silent too long.
  const armWatchdog = (gen: number) => {
    if (watchdog) clearTimeout(watchdog);
    watchdog = setTimeout(() => { if (gen === generation) scheduleRetry(); }, watchdogMs);
  };

  // Opens the stream (one at a time).
  async function connect() {
    retryTimer = null;
    if (!running || stream || connecting) return;
    const gen = ++generation;
    connecting = true;
    let token: string | null = null;
    try { token = await opts.getToken(forceToken); } catch { token = null; }
    if (gen !== generation || !running) return;
    connecting = false;
    if (!token) { scheduleRetry(); return; }
    forceToken = false;
    let bytes = 0;
    const parse = createSseParser((name, data) => {
      if (gen !== generation) return;
      if (name === 'ready') {
        attempt = 0;
        setConnected(true);
        // Reconnected (after a drop, the background or a new token): hints may have been missed.
        if (everConnected) emit({ activities: [], feed: true, friends: true, resync: true });
        everConnected = true;
      } else if (name === 'sync') {
        try {
          const d = JSON.parse(data) as Partial<SyncEvent>;
          emit({ activities: Array.isArray(d.activities) ? d.activities.map(String) : [], feed: !!d.feed, friends: !!d.friends, resync: false });
        } catch { /* ignore a malformed hint */ }
      } else if (name === 'reauth') {
        // The server closes streams before the ID token expires: reconnect now with a new token.
        forceToken = true;
        scheduleRetry(0);
      }
    });
    stream = opts.transport(opts.url, token, {
      onOpen: (status) => {
        if (gen !== generation) return;
        if (status === 401 || status === 403) { forceToken = true; scheduleRetry(); return; }
        if (status !== 200) { scheduleRetry(); return; }
        armWatchdog(gen);
      },
      onChunk: (text) => {
        if (gen !== generation) return;
        armWatchdog(gen);
        bytes += text.length;
        parse(text);
        if (gen === generation && bytes > maxBytes) scheduleRetry(0);
      },
      onClose: () => { if (gen === generation) scheduleRetry(); },
    });
  }

  return {
    // Connects (or reconnects at once if waiting to retry). Safe to call repeatedly.
    start() {
      running = true;
      if (stream || connecting) return;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      attempt = 0;
      connect();
    },
    // Disconnects. forget: signed out, so the next start is a fresh session (no resync).
    stop({ forget = false }: { forget?: boolean } = {}) {
      running = false;
      drop();
      if (forget) {
        everConnected = false;
        batch = null;
        if (batchTimer) { clearTimeout(batchTimer); batchTimer = null; }
      }
    },
    subscribe(fn: (e: SyncEvent) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    onStatus(fn: (connected: boolean) => void) { statusListeners.add(fn); return () => { statusListeners.delete(fn); }; },
    isConnected: () => connected,
  };
}

export type RealtimeClient = ReturnType<typeof createRealtimeClient>;
