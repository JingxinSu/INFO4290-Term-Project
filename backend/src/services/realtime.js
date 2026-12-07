// backend/src/services/realtime.js
// Real-time sync over Server-Sent Events (SSE).
// The stream carries only small "something changed" hints (activity ids, or "your feed/friends
// changed"). The app then reloads through the normal REST routes, so every privacy rule still
// applies to the data itself. A hint is sent only to users who may see that activity now, or who
// were already shown it (so they can drop it); the check uses the same rules as the details page.
import { ACTIVITY_STATUS, C } from '../domain/constants.js';
import { detailDecision, isActivityEnded } from '../domain/policy.js';
import { decisionCtx, viewerContext } from './activities.js';

// Changes that arrive within this window are sent together (one hint per user).
const BATCH_MS = 250;
// Keep-alive comment, so proxies and phones do not drop an idle stream.
const HEARTBEAT_MS = 25_000;
// Streams are closed after this long (or when the ID token expires) and the app reconnects
// with a fresh token, so a revoked or expired login cannot keep a stream open.
const MAX_STREAM_MS = 55 * 60_000;
// Viewer facts (friends, blocks, joined activities) are reused for this long between batches.
const VIEWER_TTL_MS = 60_000;
// Limits, so one account cannot hold many streams.
const MAX_STREAMS_PER_USER = 5;
const MAX_SEEN_PER_USER = 500;

const LIVE = [ACTIVITY_STATUS.OPEN, ACTIVITY_STATUS.FULL];

// Adds a notice for one user to a map (uid -> { activities, feed, friends }).
function notice(map, uid, { activity, feed, friends }) {
  const cur = map.get(uid) ?? { activities: new Set(), feed: false, friends: false };
  if (activity) cur.activities.add(activity);
  if (feed) cur.feed = true;
  if (friends) cur.friends = true;
  map.set(uid, cur);
}

// Creates the hub. One per backend process.
export function createRealtimeHub(store, { batchMs = BATCH_MS, heartbeatMs = HEARTBEAT_MS, maxStreamMs = MAX_STREAM_MS, log = console } = {}) {
  const streams = new Map(); // uid -> Set of open streams
  const seen = new Map(); // uid -> Set of activity ids the API has returned to that user
  const viewers = new Map(); // uid -> { at, promise } cached viewer facts
  let pending = null;
  let timer = null;
  let work = Promise.resolve();

  // ---------- streams ----------

  // Writes one SSE event. Returns false if the stream is gone.
  const write = (s, event, data) => {
    if (s.res.writableEnded || s.res.destroyed) return false;
    s.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    return true;
  };

  // Opens a stream for a signed-in user (req.auth was already checked by authMiddleware).
  function connect(uid, req, res, { expiresAt } = {}) {
    const mine = streams.get(uid) ?? new Set();
    // Too many streams for one account: close the oldest.
    if (mine.size >= MAX_STREAMS_PER_USER) [...mine][0].end();
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    req.socket?.setTimeout?.(0);
    // 2 KB of padding: some phone networking stacks buffer the first bytes of a response.
    res.write(`:${' '.repeat(2048)}\n\nretry: 3000\n\n`);

    const s = { uid, res, end: null };
    const lifetime = Math.min(maxStreamMs, expiresAt ? expiresAt - Date.now() : maxStreamMs);
    const heartbeat = setInterval(() => { if (!s.res.writableEnded) s.res.write(': ping\n\n'); }, heartbeatMs);
    // Token about to expire: tell the app to reconnect with a new one, then close.
    const expiry = setTimeout(() => s.end('reauth'), Math.max(0, lifetime));
    // Timers never keep the process alive on their own.
    heartbeat.unref?.();
    expiry.unref?.();
    let closed = false;
    // Stop timers and forget this stream (once).
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(expiry);
      const set = streams.get(uid);
      set?.delete(s);
      // Last stream gone: forget this user (the app reloads everything when it reconnects).
      if (set && set.size === 0) { streams.delete(uid); viewers.delete(uid); seen.delete(uid); }
    };
    // reauth: tell the app to reconnect at once with a fresh token.
    s.end = (reason) => {
      if (reason === 'reauth') write(s, 'reauth', {});
      cleanup();
      if (!res.writableEnded) res.end();
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    mine.add(s);
    streams.set(uid, mine);
    write(s, 'ready', {});
  }

  // Records activity ids the API returned to a user (feed, details, My Activities).
  function remember(uid, ids) {
    if (!streams.has(uid)) return;
    const set = seen.get(uid) ?? new Set();
    for (const id of ids) { set.delete(id); set.add(id); }
    // Keep the newest ids only.
    while (set.size > MAX_SEEN_PER_USER) set.delete(set.values().next().value);
    seen.set(uid, set);
  }

  // ---------- change notices from the routes ----------

  // Adds a change to the current batch and starts the timer.
  function queue(fn) {
    if (!pending) pending = { activities: new Map(), owners: new Map(), notices: new Map(), touched: new Set(), relations: false };
    fn(pending);
    if (!timer) { timer = setTimeout(flushSoon, batchMs); timer.unref?.(); }
  }

  // An activity changed (created, edited, joined, left, closed, hidden...).
  // involved: other users directly affected (e.g. the person whose join request was answered).
  function activityChanged(activityId, { actor, involved = [] } = {}) {
    if (!activityId) return;
    queue((b) => {
      const actors = b.activities.get(activityId) ?? new Set();
      if (actor) { actors.add(actor); b.touched.add(actor); }
      b.activities.set(activityId, actors);
      for (const uid of involved) {
        b.touched.add(uid);
        if (uid !== actor) notice(b.notices, uid, { activity: activityId });
      }
    });
  }

  // Friendships, blocks, privacy or moderation changed for these users. Their own feeds may change,
  // and so may who can see their activities.
  function usersChanged(uids, { actor } = {}) {
    queue((b) => {
      b.relations = true;
      for (const uid of uids) {
        if (!uid) continue;
        const actors = b.owners.get(uid) ?? new Set();
        if (actor) actors.add(actor);
        b.owners.set(uid, actors);
        if (uid !== actor) notice(b.notices, uid, { feed: true, friends: true });
      }
    });
  }

  // Only the friends list changed (a request was sent, rejected or cancelled).
  function friendsChanged(uids, { actor } = {}) {
    queue((b) => { for (const uid of uids) if (uid && uid !== actor) notice(b.notices, uid, { friends: true }); });
  }

  // ---------- batch processing ----------

  // Sends the waiting batch.
  function flushSoon() {
    timer = null;
    const b = pending;
    pending = null;
    if (b) work = work.then(() => processBatch(b)).catch((e) => log.error?.('[realtime] batch failed:', e));
    return work;
  }

  // Sends everything queued now (tests use this instead of waiting for the timer).
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    return flushSoon();
  }

  // Viewer facts for uid, reused for VIEWER_TTL_MS.
  function viewerFor(uid) {
    const hit = viewers.get(uid);
    if (hit && Date.now() - hit.at < VIEWER_TTL_MS) return hit.promise;
    const promise = viewerContext(store, uid).catch(() => null);
    viewers.set(uid, { at: Date.now(), promise });
    return promise;
  }

  // Same rule as GET /api/activities/:id: may this user see the activity now?
  async function canView(uid, activity) {
    const vc = await viewerFor(uid);
    if (!vc) return false;
    return detailDecision(activity, await decisionCtx(store, vc, activity, null)).visible;
  }

  // Should uid hear about this activity? Also forgets it for users who lost access.
  // onlyIfFlipped: tell only if visibility changed (for friendship/block changes).
  async function shouldTell(uid, activity, actors, onlyIfFlipped) {
    const shown = seen.get(uid);
    const wasShown = !!shown?.has(activity.id);
    const visible = await canView(uid, activity);
    if (!visible) shown?.delete(activity.id);
    if (actors.has(uid)) return false; // the actor's own screen already reloads
    return onlyIfFlipped ? wasShown !== visible : visible || wasShown;
  }

  // Works out who to tell about a batch of changes, and tells them.
  async function processBatch(b) {
    // Forget cached facts: all after friend/block/privacy changes, else only for the people involved.
    if (b.relations) viewers.clear();
    else for (const uid of b.touched) viewers.delete(uid);

    const out = b.notices; // uid -> { activities, feed, friends }; starts with the direct notices
    const online = [...streams.keys()];
    if (online.length > 0) {
      // 1) Changed activities: tell everyone who can see them now, and once those who lost access.
      const changed = (await store.getMany(C.activities, [...b.activities.keys()])).filter(Boolean);
      for (const activity of changed) {
        for (const uid of online) {
          if (await shouldTell(uid, activity, b.activities.get(activity.id), false)) notice(out, uid, { activity: activity.id });
        }
      }
      // 2) Changed friendships/blocks: tell users whose view of these live activities flipped.
      // Users who have not loaded a feed since connecting are skipped (they load fresh data anyway).
      const done = new Set(changed.map((a) => a.id));
      for (const [ownerId, actors] of b.owners) {
        const live = (await store.query(C.activities, [['ownerId', '==', ownerId]]))
          .filter((a) => !done.has(a.id) && LIVE.includes(a.status) && !isActivityEnded(a));
        for (const activity of live) {
          for (const uid of online) {
            if (uid === ownerId || !seen.has(uid)) continue;
            if (await shouldTell(uid, activity, actors, true)) notice(out, uid, { activity: activity.id });
          }
        }
      }
    }

    // One message per user, to each of their open streams.
    for (const [uid, f] of out) {
      const data = { activities: [...f.activities], feed: f.feed, friends: f.friends };
      for (const s of streams.get(uid) ?? []) write(s, 'sync', data);
    }
  }

  // Closes every stream (shutdown and tests).
  function close() {
    if (timer) { clearTimeout(timer); timer = null; }
    pending = null;
    for (const set of streams.values()) for (const s of [...set]) s.end();
    streams.clear();
    seen.clear();
    viewers.clear();
  }

  // Numbers for tests and the health check.
  const stats = () => ({ users: streams.size, streams: [...streams.values()].reduce((n, s) => n + s.size, 0) });

  return { connect, remember, activityChanged, usersChanged, friendsChanged, flush, close, stats };
}
