# Orby: Final audit and Requirements Traceability Matrix

Audit date: 7 Dec 2026. Scope: the 11 requirements in *Technology Stack Tool Selection and
Implementation Plan* (FR-01 to FR-08, NFR-01 to NFR-03), checked against the source code,
the Firebase project `orby-11ed3`, the web app and the automated tests.

**Rule for this document:** a result is written only if it was actually run. Anything not run
is marked **Not measured** or **Not verified**. No usability test, stakeholder feedback or
device result is invented here.

---

## 1. Acceptance table (11 original requirements)

Status: **Done** = implemented and passed automated tests on real Firestore;
**Partial** = works, but part of the requirement is not verified or not built;
**Not done** = not implemented.

| ID | Requirement (original) | Where in the code | Test evidence (run 7 Dec 2026) | Status | Remaining work |
|---|---|---|---|---|---|
| FR-01 | Registration, login, authenticated sessions | `mobile/src/lib/firebase.ts`, `mobile/src/lib/session.tsx`, `mobile/src/app/login.tsx`, `backend/src/lib/auth.js` (`createAuthVerifier`, `authMiddleware`), `POST /api/me/bootstrap` | E2E script: real Firebase ID tokens accepted, no token and `dev:` tokens rejected (401), a new Auth account gets a profile, data still there after a backend restart (21/21). Test `requests without a token are rejected`. Web: reloading any page keeps the session or sends a signed-out user to Login. Sign-up workflow: 13 app tests and 8 end-to-end tests on the emulators. Web: sign-up through the login screen on the emulators reaches onboarding. | Done | The improved sign-up workflow is not yet tested on a phone. |
| FR-02 | Manage interests, availability, privacy settings | `backend/src/services/users.js` (`updateProfile`, `updatePrivacy`); `mobile/src/app/onboarding.tsx`, `mobile/src/app/(tabs)/profile.tsx` | `FR-02: interests and availability are saved; availability stays private`; `Open to New People cannot be enabled below 5 friends`; `friend locations require explicit, fresh sharing` | Done | Availability is free text. It is stored privately but not used to rank activities. |
| FR-03 | Nearby activities with location, status, blocking, moderation and ranking rules | `backend/src/services/activities.js` (`listActivities`, `rankScore`, `decisionCtx`), `backend/src/domain/policy.js` (`discoveryDecision`); `mobile/src/app/(tabs)/map.tsx` | `FR-03: Explore uses the viewer position against the activity radius`; `FR-03: blocked organizers and hidden activities are filtered`; `FR-03: ranking puts matching, close, joinable activities first`; 10 discovery tests | Done (fixed in this audit) | Friends mode is not filtered by distance (a design choice: friends' activities are always shown). Explore is filtered only when the viewer's position is known. |
| FR-04 | Create activities with required details and visibility | `createActivity` in `activities.js`, `mobile/src/app/create.tsx` | `creating an activity validates input and shows the Public reach note`; E2E `create activity` | Done | None |
| FR-05 | Join / leave without duplicate participant records | `joinActivity`, `leaveActivity` (Firestore transactions, participant id = `activityId_uid`) | `repeated Join taps do not double count`; `NFR-03: many parallel joins...`; E2E `3 parallel joins by ava count once` | Done | None |
| FR-06 | Participant count and status update after join/leave | `addParticipant`, `statusFor`, `joinState` | `joining the last spot turns the activity Full...`; `feed reports Open / Ask / Full / Closed consistently`; E2E `ben joins`, `ben leaves` | Done | Live updates for other users were added later (see [REALTIME.md](REALTIME.md)); not yet verified on phones. |
| FR-07 | Report activities or users; block users | `backend/src/services/safety.js`; `mobile/src/app/activity/[id].tsx` (Report activity, Report organizer, Block), `mobile/src/app/(tabs)/friends.tsx` (Block a friend), `profile.tsx` (Unblock) | `FR-07: report an activity, report a user, block and unblock`; `blocking removes friendship, hides activities and prevents joining`. Web check: "Report Nora" sent a report that appeared in the admin queue. | Done (fixed in this audit) | None |
| FR-08 | Admin review of reports, basic moderation | `backend/src/services/admin.js`, `mobile/src/app/admin.tsx` | `reports are admin-only; hiding an activity removes it everywhere`; `restricted users cannot create, join or open up`; E2E `admin sees reports`, `maya cannot use admin routes` | Done | None |
| NFR-01 | First results within 2 s on stable Wi-Fi with up to 50 active activities | `listActivities` (organizer states now loaded in parallel); `backend/scripts/perf-feed.js`; `[perf] first feed` log in dev builds (`map.tsx`) | API timing on real Firestore, 50 live activities: **before the fix** median 1961 ms, p95 2151 ms (FAIL). **After the fix** median 353 ms, p95 436 ms (Friends) and 343 / 391 ms (Explore). | Partial | Only the API round trip from a development PC was measured. The time until the first card appears on a phone over stable Wi-Fi is **Not measured**. |
| NFR-02 | No unauthorized access to exact location, availability, reports, block lists | `policy.js` (`canSeeExactLocation`, `canSeeLiveLocation`), `publicProfile` in `social.js`, `firestore.rules`, `backend/scripts/rules-check.js` | `NFR-02: feeds, profiles and search never expose private fields`; `exact meeting point is only revealed after joining`; deployed rules checked with a real user token: **16/16 PASS** | Done | Known limitations are listed in section 3. The rules were later also checked on the emulator (16/16). |
| NFR-03 | Simultaneous joins never exceed capacity or duplicate | `joinActivity` transaction | On real Firestore: `NFR-03: many parallel joins` (12 requests for 2 spots) and `two users racing for the last spot`, **5 repeated runs, 15/15 PASS** | Done | None |

---

## 2. Done, partial and not done

**Done (passed automated tests on real Firestore):** FR-02, FR-03, FR-04, FR-05, FR-06,
FR-07, FR-08, NFR-02, NFR-03. FR-01 is also done: real Firebase ID tokens were tested on the
real project (earlier version), and the later sign-up workflow on the Firebase Emulator Suite. Also done, beyond the 11 requirements: the five-friend rule,
two-way stranger discovery, Ask to Join, Close/Reopen, per-friend live location with 2 h expiry,
and map avatars with status rings.

**Partial:**
- NFR-01: the API is well under 2 s; the time on a real phone over Wi-Fi is not measured.
- Devices: core features were tested by the team on a real iPhone (Expo Go). Android has not been tested on a real device.

**Not done:**
- Deployment to Cloud Run (see section 6).
- EAS builds.
- Using availability in ranking.

---

## 3. Problems found in this audit

| # | Problem | Requirement | Code location | Fix | How it was tested |
|---|---|---|---|---|---|
| 1 | The feed loaded each organizer's state one after another, about 2 s with 50 activities | NFR-01 | `activities.js`: `needsOwnerState`, `loadOwnerStates`, `listActivities` | Fixed: loaded in parallel, and only for strangers' Public activities | `npm run perf:firestore`: median 1961 to 353 ms. All 45 tests pass. |
| 2 | The map never sent the phone's position, so distance and the Explore radius worked only if live sharing was ON | FR-03 | `map.tsx`: `origin`, `load` | Fixed: the position is sent with each feed request and is not stored | `FR-03: Explore uses the viewer position...` (near shown, 30 km away hidden) |
| 3 | No way in the app to report a user (the API supported it) | FR-07 | `activity/[id].tsx` | Fixed: "Report <organizer>" button | API test plus a web check: the report reached the admin queue |
| 4 | A friend could be blocked only from one of their activities | FR-07 | `friends.tsx` | Fixed: Block button on each friend | Block API tests; the button itself is not yet checked by hand (section 5, step 11) |
| 5 | Ranking ignored status: Full and Closed could rank above joinable activities | FR-03 | `activities.js`: `rankScore`, `STATE_PENALTY` | Fixed | `FR-03: ranking puts matching, close, joinable activities first` |
| 6 | Reloading a web page opened "Authentication required" before the saved login was restored | FR-01 | `session.tsx` (`useAsync`), `map.tsx`, `profile.tsx`, `_layout.tsx` (`SignedOutRedirect`) | Fixed: data loads wait for the session; signed-out users go to Login | Web: reloaded `/activity/act_hike` and `/profile` while signed in, and `/activities` while signed out |
| 7 | On the profile page, a reload left Availability empty, and leaving the field then saved the empty value | FR-02 | `profile.tsx` | Fixed: the field follows the loaded profile | Web: after a reload the field shows "Weekday evenings" |
| 8 | **Spark quota:** the map refreshed every 20 s (about 95 reads per refresh), so one open map could use up the 50,000 reads/day in a few hours. During this audit the read quota did run out (reads fail until midnight Pacific; writes kept working) | Demo risk | `map.tsx` `POLL_MS`; `locations.js` `knownPlaces` | Fixed: refresh every 60 s and only while the app is on screen; known places cached for 10 min | 45 tests pass. Read cost of a refresh: estimated, not measured. |
| 9 | `npm run test:firestore` and the perf script use many reads | Demo risk | `perf-feed.js` (`RUNS = 10`) | Reduced; documented | Rule: do not run Firestore-heavy checks on demo day |

**Known limitations (not changed):**
- Any signed-in user can read `users/*` directly. This is the public profile (nickname, avatar, interests), but it also includes the `restricted` moderation flag.
- Existing activities of a restricted user stay visible to their friends.
- Search by exact email tells the searcher that an account with that email exists.
- The CORS policy allows any origin. This is acceptable because every request needs a Bearer token.
- There is no rate limit on reports.

---

## 4. Code locations and how to test each open item

| Item | Code | How to test |
|---|---|---|
| Firebase login | `login.tsx`, `session.tsx`, `firebase.ts` | Manual: sign in as `maya@orby.demo` with `DEMO_PASSWORD` from `backend/.env`, close the app, open it again: you should still be signed in. |
| First results time (NFR-01) | `map.tsx` (`[perf] first feed` log), `perf-feed.js` | Phone on stable Wi-Fi, Firebase mode, 50 activities: either seed the `perf_` data and point the backend at it, or use the demo data and note the real count. Open the Map 5 times and record the `[perf]` line from the Expo terminal, or time it with a stopwatch from tapping the app icon to the first marker. |
| Device maps | `OrbyMap.tsx` (react-native-maps) | Use the checklist in section 5 on one iPhone and one Android phone. |
| Rules | `firestore.rules`, `scripts/rules-check.js` | `npm run rules:check` (16 checks, read-only plus one write that must be refused) |
| Concurrency | `joinActivity` | `TEST_STORE=firestore node --test --test-concurrency=1 --test-name-pattern="NFR-03\|racing" test/*.test.js` |
| Whole backend | all services | `npm test` (memory store), `npm run test:firestore` (real Firestore, about 2 min, uses many reads) |
| End to end | everything | `npm run e2e:firebase` (needs Firestore reads to be available) |

---

## 5. Final manual device acceptance checklist

Fill in one copy per device. Record exactly what you saw; leave a box empty if you did not test it.

Device: ______ OS version: ______ Expo Go version: ______ Network: ______ Date: ______ Tester: ______

| # | Step | Expected result | Pass / Fail / Notes |
|---|---|---|---|
| 1 | Start the backend (`npm start` in `backend`) and the app (`npm start` in `mobile`), then scan the QR code | Login screen with email/password only (no demo accounts) | |
| 2 | Sign in as `maya@orby.demo` | Map opens with friend avatars | |
| 3 | Close Expo Go completely and open it again | Still signed in | |
| 4 | Allow location when the app asks | A distance in km is shown on cards | |
| 5 | Measure: tap Map until the first marker appears (repeat 5 times) | Every time under 2 s; write down the times | |
| 6 | Switch to Explore | Nora's "Sunset walk" appears | |
| 7 | Open the walk, tap Join | Count goes up by 1, the meeting point appears | |
| 8 | Tap Leave | Count goes back, the meeting point is hidden again | |
| 9 | Create an activity (pick a spot on the map, Friends Only) | It appears on the map and in My Activities | |
| 10 | Report the walk, then report Nora | "Report sent" message both times | |
| 11 | Block a friend from the Friends tab, then unblock them in Profile | They disappear, then appear in the Blocked list, then the list is empty | |
| 12 | Sign out, sign in as `admin@orby.demo`, then Profile > moderation queue | The reports from step 10 are listed; hiding the walk works | |
| 13 | Sign in as `leo@orby.demo`, open Explore | Locked, 4/5 friends | |
| 14 | Zoom the map in and out | Labels change between avatar, pill and card without overlapping | |
| 15 | Put the app in the background for 2 minutes, then reopen it | No error; data refreshes | |

---

## 6. Original technical plan compared with the final implementation

| Plan (tool selection document) | Final implementation | Reason |
|---|---|---|
| Express backend hosted on **Google Cloud Run** | Express runs **locally** on the presenter's computer; phones connect over the LAN. A `Dockerfile` is ready. | Cloud Run needs a billing account. The project must stay on the free Spark plan, with no Blaze and no credit card. |
| **Expo EAS Build** for mobile builds | **Expo Go** with the development server; no EAS builds | An EAS build needs an Expo account. Installing an iOS build needs an Apple developer account. Expo Go is enough for the demo. |
| **GitHub Actions** for automated testing | Workflow `.github/workflows/test.yml` added (backend tests on the memory store, TypeScript check of the app). It has **not run yet** because it was not pushed. | Firestore tests stay manual because they need the private key file. |
| GitHub Projects for task tracking | Not checked in this audit | Nothing in the repository shows it |
| App reads the public feed and real-time updates through the **Firebase SDK**; rules protect direct reads | The app reads **everything through the Express API**; the rules deny all client writes and allow limited reads. Live updates use Server-Sent Events from the backend, with polling as a fallback ([REALTIME.md](REALTIME.md)). | The two-way five-friend rule cannot be expressed safely in rules, so every feed read goes through the backend. Real-time listeners would also use extra Spark reads. |
| Firestore **emulator** tests of the rules | Emulator Suite configured (`firebase.json`, project `demo-orby`): `npm run test:emulator`, `rules:emulator`, `e2e:emulator`, `start:emulator`. The deployed rules were also checked once with a real user token (16/16). | Java 21 (Temurin) installed on 7 Dec; emulator runs pass (section 8) |
| Recommendations by distance, category, interests, availability, status, capacity | Score uses interests, friend, distance, start time and status (`rankScore`) | Availability is free text, so it cannot be compared |
| Firebase Authentication | Email and password | FR-01 only needs registration and login |
| Not in the plan | Memory store and password-less demo mode (`npm run start:demo` in backend and mobile), refused unless `STORE=memory` and not production | Development and offline backup for the demo |

---

## 7. Final system architecture

```mermaid
flowchart LR
  U[User<br/>student / young adult] --> APP
  subgraph Client [Untrusted client]
    APP[Expo app: React Native + Expo Router<br/>iOS / Android in Expo Go, web<br/>Leaflet on web, react-native-maps on phones]
  end
  APP -- "email + password" --> AUTH[Firebase Authentication]
  AUTH -- "ID token" --> APP
  APP -- "HTTPS REST + Bearer ID token<br/>feed, join/leave, reports, admin" --> API
  subgraph Server [Trusted: Node.js + Express, runs on the presenter's computer]
    API[routes/api.js] --> SVC[services: activities, friends, safety, admin, locations]
    SVC --> POL[domain/policy.js<br/>visibility, 5-friend rule, join rules]
    API -. "verifyIdToken (revocation checked)" .-> AUTH
  end
  SVC -- "Admin SDK, transactions" --> FS[(Cloud Firestore<br/>orby-11ed3, Spark plan)]
  RULES[firestore.rules<br/>no client writes, narrow own-data reads] --- FS
  SVC -. "STORE=memory, demo mode" .-> MEM[(Memory store<br/>offline backup)]
```

Trust boundary: the app only displays data. The backend verifies the token, applies every
visibility, capacity and moderation rule, and writes through the Admin SDK. Exact locations,
availability, reports, blocks, admin roles and the audit log are stored in separate collections
that the rules never allow a client to read.

---

## 8. Test results for the Final Report (all run on 7 Dec 2026)

| Test | Environment | Result |
|---|---|---|
| Backend automated tests (`npm test`) | Memory store, Node 24 | **45 / 45 pass** |
| Same 45 tests (`npm run test:firestore`) | Real Cloud Firestore (`test_` collections), Firebase project `orby-11ed3` | **45 / 45 pass** (111.5 s) |
| Concurrency tests repeated (last spot; 4 users × 3 taps for 2 spots; repeated taps) | Real Firestore, 5 runs | **15 / 15 pass**: never over capacity, no duplicate participant |
| End-to-end check with real Firebase ID tokens, including a backend restart | Firestore + Firebase Auth, local backend | **21 / 21 pass**; created data was still there after the restart |
| Deployed Security Rules, signed in as a normal user | Live project, Firestore REST API | **16 / 16 pass** (no access to other users' private profiles, locations, reports, blocks, admin roles or audit log; no direct writes) |
| Feed response time, 50 active activities, 20 timed runs per mode | API on a development PC, real Firestore and real token verification | Before the fix: median 1961 ms, p95 2151 ms (failed). After the fix: Friends median 353 ms, p95 436 ms; Explore median 343 ms, p95 391 ms |
| Same 45 tests after the quota changes (`npm run test:emulator`) | Firebase Emulator Suite (Firestore + Auth, project `demo-orby`, Java 21) | **45 / 45 pass** (24 s) |
| Security Rules from `firestore.rules` (`npm run rules:emulator`) | Firestore emulator, emulator user token | **16 / 16 pass** |
| End-to-end check (`npm run e2e:emulator`) | Emulators, local backend, emulator ID tokens, backend restart | **21 / 21 pass** |
| TypeScript check of the app | `tsc --noEmit` | 0 errors |
| Native bundles | `expo export` for Android and iOS | Both build |
| Web UI checks | Web app in a desktop browser, memory demo backend | Login, page reload keeps the session, Report user reaches the admin queue, Profile reload keeps Availability, a signed-out user is sent to Login |

**Later results (after live updates and the new sign-up workflow were added):**

| Test | Environment | Result |
|---|---|---|
| Backend tests (`npm test`) | Memory Store | **75 pass** (8 sign-up tests run only on the emulator) |
| Backend tests (`npm run test:emulator`) | Firebase Emulator Suite | **83 / 83 pass** |
| Security Rules (`npm run rules:emulator`) | Firestore emulator | **16 / 16 pass** |
| End-to-end check (`npm run e2e:emulator`) | Firebase Emulator Suite | **21 / 21 pass** |
| App tests (`cd mobile && npm test`) and TypeScript check | Node.js | **24 / 24 pass**, 0 errors |
| Devices | Real iPhone, Expo Go | Core features tested by the team |

The 45-test results above are for the earlier version and were not repeated on Cloud Firestore.

**Not measured / not verified (do not report as done):**
- The time to first activity on a phone over stable Wi-Fi.
- Any run on a physical Android phone.
- Live updates and the new sign-up workflow on a phone.
- Usability testing and stakeholder feedback. These must come from the team's previously submitted validation and usability reports. This repository has no such results.

The Cloud end-to-end result (21/21) was produced with an earlier copy of the same checks that are now in
`backend/scripts/e2e-firebase.js`. That script has been run only on the emulators (21/21).

---

## 9. Course deliverables (from *INFO 4290 Final Submission and Demo*)

| Deliverable | Where / status |
|---|---|
| Final Project Report (PDF) | To write. Use sections 1, 3, 6, 7 and 8 of this document for architecture, testing, challenges and limitations. |
| Report: title, team, problem, objectives | README and the midterm report |
| Report: final architecture and technologies | Section 7 of this document, README "Technology Stack" |
| Report: implementation, key functions, screenshots | Screenshots still to take (web and phone) |
| Report: integration, testing and validation results | Section 8 of this document |
| Report: usability testing and stakeholder feedback summary | From the team's earlier validation and usability reports (not in this repository) |
| Report: challenges and solutions | Section 3 of this document (the NFR-01 fix, the quota issue, the reload race), plus the midterm challenges |
| Report: individual contributions | To write per member |
| Report: limitations, future work, conclusion, references | Sections 2, 3 and 6 of this document |
| Complete source code and GitHub link | https://github.com/JingxinSu/INFO4290-Term-Project |
| Technical documentation | README, `docs/STATUS.md`, this document, `firestore.rules` |
| Installation instructions and user guide | README "Getting Started". `docs/DEMO.md` is a demo script; a short user guide is still to write. |
| Individual contribution summary | To write per member |
| Demo video (optional) | Not recorded |
| Live demo, 9 Dec, 10 min plus 2 min Q&A | See the demo-day list below |

### Must be done before the demo

1. **Firestore read quota:** it ran out on 7 Dec and resets at midnight Pacific time. Cloud scripts now refuse to run without `-- --use-cloud-quota`; on 8–9 Dec use only the memory store or the emulators for tests.
2. Sign in manually in Firebase mode on web and in Expo Go (section 5, steps 1–3).
3. Run the device checklist (section 5) on at least one phone, and record the results.
4. If activity times are out of date, refresh the demonstration data as described in [DEMO.md](DEMO.md). Do not use `--reset` once real users have registered: it deletes all app data in the project.
5. Check the network: phone and laptop on the same Wi-Fi, Windows firewall allows port 4000, and a phone hotspot ready as a fallback.
6. Fallback if Firebase fails: `npm run start:demo` in backend **and** in mobile (memory mode, demo-account list). The normal app does not switch by itself.

---

## 10. Definition of Done

A requirement is **Done** only when all of these are true:

1. It is implemented on the server (rules in `domain/policy.js` or a service), not only in the app.
2. The app has a screen or control for it (if users interact with it).
3. At least one automated test covers the rule, and the test passes on both the memory store and **real Firestore**.
4. Private data it touches is checked: not in API responses for other users, and not readable through the deployed rules.
5. The behaviour was checked once by hand in the running app.
6. `README.md`, `docs/STATUS.md` and this document show the same status.
7. No secrets are in Git (`.env`, `serviceAccount*.json` are ignored).

The project is **ready for submission** when:
- Every row in section 1 is Done, or Partial with the reason written down.
- The section 5 checklist is filled in for at least one iPhone or Android phone.
- NFR-01 has a real measurement on a phone over Wi-Fi, or is reported as not measured.
- The final code is pushed and the GitHub workflow is green.
- Every item in section 9 is delivered.

---

## 11. Firestore quota protection

Usage reported by the team on 7 Dec from the Firebase console: reads 49,000 / 50,000,
writes 8,500 / 20,000, deletes 7,800 / 20,000. Nothing in this section used the cloud project.

**Guards:**
- `npm start` runs Cloud Firebase, as the final runtime. Daily development uses `npm run start:demo` / `npm run dev` (memory) or `npm run start:emulator`. Tests and CI never use the real project.
- `test:firestore`, `perf:firestore`, `rules:check`, `e2e:firebase` and `seed:firestore` refuse to run without `-- --use-cloud-quota`, and always refuse in CI (`requireCloudPermission` in `backend/src/lib/settings.js`). On the emulators they run without the flag, and the project id is forced to `demo-orby` with no key file, so the emulators cannot reach the cloud.
- GitHub Actions: memory store only, no secrets, read-only token.
- The real project's data (users, activities, friendships) was not touched. The leftover `test_` and `perf_` collections from 7 Dec were also left in place, because deleting them would need reads.

**Reads per API request** (`npm run read-cost`: real routes on the memory store, counted the way
Firestore bills them; columns are the demo data with 11 activities / 50 live activities):

| Request | Before | After |
|---|---|---|
| `GET /api/me` | 10 / 10 | 5 / 5 |
| Map feed (Friends or Explore) | 51 / 243 | 38 / 135 |
| Map friend locations | 40 / 40 | 40 / 40 (32 once the places cache is warm) |
| One map refresh (feed + locations) | 91 / 283 | 78 / 175 |
| Activity details | 29 | 25 |
| Join | 22 | 18 |
| Friends tab | 25 | 20 |
| Search users | 24 / 43 | 24 / 43 (reads every user; acceptable at demo size) |

Changes:
1. The organizer's friend count uses a **count query**: about 1 read instead of 1 read per friendship.
2. The organizer's user document is **reused** instead of being read again.
3. The feed reads only activities that **started in the last 12 h or later**, so ended activities are never read again.
4. The map refreshes **every 60 s, only while the app is on screen** (it was every 20 s, even in the background).
5. The map's first load **no longer runs twice** when the position arrives.
6. The Activities, Friends and Profile tabs load **once** when shown (they loaded twice on first open).
7. Known places are **cached** for 10 min.

Estimate for an open map with demo data: about 78 reads per minute, so about 4,700 reads per hour.
A 10-minute demo with two devices therefore needs about 2,000 reads.

**Verified on the emulator:** the count query and the `startTime >=` query run through the
Firestore code path. On the Firebase Emulator Suite: 45/45 tests, 16/16 rules checks and 21/21
end-to-end steps pass. They have not been run on the real project after the change (its quota is
reserved). The first manual sign-in in Firebase mode will confirm it there.
