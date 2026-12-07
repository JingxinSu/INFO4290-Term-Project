# Real-time activity sync

Branch `feature/realtime-activity-sync`. When one user changes something, other users who may see
it get the update on screen without reloading (about 0.6 s in the web test in section 7).
Polling remains as the fallback.

## 1. Approach: Server-Sent Events with "hint, then reload"

| Option | Verdict |
|---|---|
| **Server-Sent Events (chosen)** | One-way server-to-app stream over plain HTTP. Runs in the existing Express backend with **no new dependency**. The app reads it with `XMLHttpRequest`, which React Native (Expo Go) and browsers already have, so **no native module or custom build**. The ID token goes in the `Authorization` header, as for every other route. |
| WebSocket | Two-way, which Orby does not need. The Express server would need the `ws` package, plus its own authentication and reconnection handling. |
| Firestore listeners in the app | The five-friend rule, two-way discovery and blocking cannot be written safely in Security Rules. Listeners would mean opening private collections to the app (forbidden) or a new public mirror collection with rules for it. They also add reads for every listener, and do not work with the memory store. |

The stream sends **hints only**: an activity id, or "your feed/friends changed". The app then
reloads through the existing REST routes. All privacy rules keep running on the server for the
data itself. The stream never carries activity fields, locations or user data.

## 2. Architecture changes

```
User A ── REST (change) ──> Express route ──> service (unchanged rules, transactions)
                                  │ after success
                                  ▼
                     realtime hub (in the backend process)
          batch 250 ms → who may see it now? (same detailDecision rule)
                                  │ SSE "sync" {activities:[id], feed, friends}
                                  ▼
User B app ── merge 300 ms ── single-flight reload ── REST (authorized) ──> screen
```

- **Backend:** `services/realtime.js` (hub); `GET /api/events` (SSE, behind the normal
  `authMiddleware`); every mutating route calls the hub after it succeeds; the hub is created in
  `createApp` (`realtime: false` turns it off).
- **App:** `lib/realtimeCore.ts` (stream parser, reconnection, batching; no React Native imports,
  tested in Node); `lib/realtime.ts` (XHR transport, `useRealtime`, `useRealtimeConnected`). The
  session starts the stream when signed in and the app is on screen, and stops it otherwise.
- **Unchanged:** business rules, services' logic, transactions, Firestore Security Rules, data
  model, REST responses (except `resolveReport` now also returns its target, admin-only).

## 3. Event flow

| Change (route) | Who is told |
|---|---|
| Create, edit, close/reopen, cancel (`/activities`, `PATCH`, `/cancel`) | Everyone online who may see the activity now, plus anyone who was shown it before and may not see it any more (told once, then forgotten) |
| Join, leave (`/join`, `/leave`), incl. reaching capacity (Full) | Same: organizer, participants, friends who see it, Explore viewers |
| Ask to Join request (`/join` on an approval activity) | Organizer (and others who see the count) |
| Approve / decline (`/requests/:uid/approve|decline`) | The same, plus the requester directly |
| Admin hide (`/admin/activities/:id/hidden`, report "hide activity") | Users who were shown it (it disappears); nobody else |
| Friend request sent / rejected / cancelled | The other user: `friends` hint only |
| Friend accepted, unfriend, block, unblock | Both users: `feed` + `friends`. Third parties only if their view of these users' live activities flipped (shown before and not visible now, or the other way round) |
| Open to New People on/off (`PATCH /me/privacy`) | Strangers whose view of that user's Public activities flipped |
| Admin restrict (`/admin/users/:uid/restricted`, report "restrict user") | The user; strangers whose view flipped |

Rules applied by the hub:
- "May see it now" is `detailDecision` from `domain/policy.js`, the same rule as `GET /api/activities/:id`.
- "Was shown it" is the set of activity ids the API returned to that user (feed, details, My
  Activities) while their stream was open. It is cleared when their last stream closes.
- The user who made the change is not told (their screen already reloads after the request).
- Changes within 250 ms are merged into one message per user. The app merges again for 300 ms,
  and each screen reloads through `singleFlight`: one request at a time, at most one catch-up
  request after it, never overlapping.
- Only **focused** screens react. Hidden tabs reload when they are shown, as before.
- After a reconnect (network drop, backend restart, app back in the foreground, new token),
  the app sends a `resync` to the focused screens, because hints may have been missed.

## 4. Security and privacy

- **Authentication:** `/api/events` is behind the same `authMiddleware` as every route. Firebase
  ID tokens are verified with revocation checking. No token, or an invalid one, gets 401. The
  token is sent in a header, never in the URL.
- **Token expiry:** the stream closes before the token expires (Firebase: when `exp` is reached;
  at most 55 min). The server sends `reauth`, and the app reconnects with a fresh token
  (`getIdToken(true)`). A 401 also makes the app get a fresh token.
- **Logout:** the stream is closed, and nothing carries over to the next user (`stop({ forget: true })`).
- **No leaks through hints:** a hint is only an id, sent only to users who may open that activity
  now (same rule as the details route), or who already received it. After a user is told that an
  activity went away (hidden, blocked, unfriended), they are never told about it again.
  Restricted, Friends Only and other people's hidden activities are never announced to anyone
  who could not load them.
- **Abuse limits:** at most 5 streams per account (the oldest is closed); 25 s keep-alives; the
  hub never throws into a request (errors are logged).
- **Not changed:** Firestore Security Rules (still no client reads of private collections),
  transaction-based joins, the five-friend rule, blocking, Open to New People, moderation.

## 5. Firestore read usage (Spark plan)

Measured offline with `npm run read-cost` (memory store, counted the way Firestore bills):

| Item | Demo data | 50 live activities |
|---|---|---|
| One map refresh (feed + friend locations) | 78 | 175 |
| Hub, one change, 3 users online: first change in a minute | 51 | 96 |
| Hub, same, 6 users online | 87 | 158 |
| Hub, next changes within a minute (viewer facts cached 60 s) | 1 | 1 |

- **Nobody connected: 0 extra reads.**
- **Polling:** with live updates connected, the map refreshes every **5 min** instead of every
  60 s (so time-based changes, such as activities ending, and friends' live locations still
  update). An idle open map: about 78 × 12 ≈ **940 reads/hour** instead of about 4,700.
- **Per change:** hub reads (above), plus one reload by each notified, focused screen
  (feed ≈ 38 reads; details ≈ 25). In a busy demo with two phones, each change costs about
  100–200 reads in total.

## 6. Test results

Latest full run (all tests of the project, including the 18 backend and 11 app live-update tests):

| Test | Environment | Result |
|---|---|---|
| Backend tests (`npm test`) | Memory Store | **75 pass** (8 sign-up tests run only on the emulator) |
| Backend tests (`npm run test:emulator`) | Firebase Emulator Suite | **83 / 83 pass** |
| Security Rules (`npm run rules:emulator`) | Firestore emulator | **16 / 16 pass** |
| End-to-end (`npm run e2e:emulator`) | Firebase Emulator Suite | **21 / 21 pass** |
| Concurrency tests (last spot, parallel joins, repeated taps), 5 runs | Memory Store | **15 / 15 pass** |
| App tests (`cd mobile && npm test`) | Node.js | **24 / 24 pass** (11 live-update, 13 sign-up) |
| TypeScript check of the app (`npx tsc --noEmit`) | | 0 errors |

Real-time tests (`backend/test/realtime.test.js`): stream needs a valid token (401 without/with a
bad token); create reaches friends only, never the creator or strangers; a Public activity from
someone who cannot reach new people is not announced to strangers; join and leave; join request,
approve and decline; last spot to Full; close and reopen; admin hide (only users who were shown it,
and nothing after); blocking (both users told; the blocker hears nothing later about the blocked
user's activities); Open to New People off and on; restricting through a report; friend request and
accept; batching (three joins give one notice); delivery under 2 s without a manual flush; cleanup
and reconnection; 5-stream limit; `reauth` at token expiry; real-time off gives 404 (polling only).

App tests (`mobile/test/realtime.test.ts`): SSE parsing across chunks; one connection even if
started twice; merging hints; reconnect delays 1 s, 2 s ...; `resync` after reconnecting; a fresh
token after 401 and `reauth`; the 70 s watchdog; `stop()` cancels retries and ignores late data;
foreground resync but none after sign-out; no token means no stream; unsubscribe; `singleFlight`
never overlaps; the polling fallback rule.

Real Firestore was **not** used for any of this.

## 7. Latency (measured)

All measurements were made on one development computer, with the backend running locally.

| Measurement | Environment | Result |
|---|---|---|
| Hint delivered after the request returned (`npm run realtime:latency`, 20 runs) | Memory Store | median 262 ms, p95 264 ms |
| Same (`npm run realtime:latency:emulator`) | Firestore emulator | median 278 ms, p95 292 ms |
| Maya takes the last spot (API) until Leo's map shows "Full · 2/2" without a reload | Web app in a desktop browser, Memory Store backend | **581 ms**, one feed request |
| After a backend restart: the stream reconnects by itself; the next change appears | Same | about 630 ms |
| Zoe creates a Friends Only activity Leo may not see | Same | **no hint, 0 requests** on Leo's screen |

These are results for this setup only, not a guarantee for other platforms or networks.
Not measured: phones (iOS/Android in Expo Go) and Cloud Firestore.

## 8. Manual cross-device checklist

Backend and app: `npm start` (Cloud Firebase), or `npm run start:emulator` / `npm run start:demo` to avoid
using the daily quota (the steps use the demonstration accounts). Phones and laptop on the same Wi-Fi.
Record pass/fail and time.

| # | Steps (A and B on different devices) | Expected | iOS | Android | Web |
|---|---|---|---|---|---|
| 1 | B signs in as Leo and stays on the Map; A signs in as Maya | Map loads normally | | | |
| 2 | A joins Chloe's "Coffee break" | B's map turns **Full 2/2** within about 2 s, no pull-to-refresh | | | |
| 3 | A leaves it | B sees 1/2 again within about 2 s | | | |
| 4 | A (Maya) creates a Friends Only activity | B (Leo, Maya's friend) sees it appear | | | |
| 5 | B opens the details of Maya's Badminton; A closes it, then reopens it | B's details page changes to Closed, then back | | | |
| 6 | Sign B in as Ava (pending request for Badminton); A approves | B's details show Ava as a participant | | | |
| 7 | B as Maya on **Explore**; Nora (A) turns Open to New People OFF in Profile | The Sunset walk disappears from B | | | |
| 8 | Admin (A) hides the Sunset walk while B (Maya) views its details | B sees "This activity is no longer available" | | | |
| 9 | A (Maya) blocks Eli from the Friends tab; B is Eli on the Map | B's map and Friends list update | | | |
| 10 | Zoe (A) creates a Friends Only activity; B is Leo | Nothing changes on B | | | |
| 11 | Turn Wi-Fi off on B for 30 s, make a change on A, turn Wi-Fi on | B catches up by itself within about 30 s | | | |
| 12 | Put B in the background for 2 min, change something on A, reopen B | B shows the change at once (resync) | | | |
| 13 | Stop and restart the backend | Both apps reconnect by themselves; no error left on screen | | | |
| 14 | Stop the backend for 2 min | The app stays usable with its last data and polls every 60 s; it recovers when the backend is back | | | |
| 15 | Sign out on B, sign in as another user | No hints for the previous user | | | |

## 9. Limitations and unverified items

- **Not run on phones yet.** XHR streaming is supported by React Native, but iOS and Android in
  Expo Go have not been tested. If a device buffers the stream, the app still works through
  polling (the watchdog drops a silent stream after 70 s).
- **One backend process.** The hub lives in memory. Several backend instances (for example
  Cloud Run scaling) would need a shared channel. Not needed for the local demo.
- **Not announced:** profile edits (nickname/avatar), friends' live-location movement and
  location-share switches, activities ending with time, new reports for admins. These still update
  on the 5-minute safety refresh or when a screen is opened.
- A user's other devices are not told about their own changes (the actor is skipped).
- Explore hints use the details rule, which ignores the Explore radius: a stranger outside the
  radius may get a hint and reload, but nothing new appears. Not a leak, because the same user may
  open that activity by id.
- Not run against the real Firebase project (quota reserved).
- Running only part of the test suite with `--test-name-pattern` across all files can hang on
  `discovery.test.js`: its `before` starts a server even when all its tests are filtered out. This
  was already the case before this branch; full runs are not affected.
