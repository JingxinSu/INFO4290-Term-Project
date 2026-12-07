# Feature status

Full audit with test evidence: [RTM.md](RTM.md).

Legend: **Done** = implemented and covered by backend tests (Memory Store and Firebase Emulator);
**Partial** = works, but part of it is not verified; **Planned** = not built yet.

The app runs on Firebase project `orby-11ed3` (Spark plan): Cloud Firestore and Firebase
Authentication (`npm start`). The Memory Store (`npm run start:demo`) and the Firebase Emulator
Suite (`npm run start:emulator`) are for development, testing and an offline backup only.

Devices: core features tested on a real iPhone (Expo Go). Android not yet tested on a real device.

| ID | Requirement | Status |
|---|---|---|
| FR-01 | Register, login, session | Done: Firebase Auth email/password; login kept between app starts. Sign-up finishes only when the account and the profile both exist, and an unfinished sign-up can be resumed (tested on the emulator and web; not yet on a phone) |
| FR-02 | Interests, availability, privacy settings | Done |
| FR-03 | Map-first discovery with Friends / Explore | Done (web: Leaflet/OSM, native: react-native-maps); the device position is sent with each feed request for distance and the Explore radius |
| FR-04 | Create activity with Friends Only / Public | Done |
| FR-05 | Join / leave without duplicates | Done (transaction + deterministic participant id) |
| FR-06 | Participant count and status updates | Done; other users see changes live (Server-Sent Events, polling fallback). Measured about 0.6 s on web with a local Memory Store backend; not verified on phones. See [REALTIME.md](REALTIME.md) |
| FR-07 | Report activity, report user, block / unblock, discovery filtering | Done |
| FR-08/09 | Admin report review, hide activity, restrict account | Done (audit log) |
| FR-10 | Friend requests, accept/reject/cancel, unfriend | Done |
| FR-11 | 5 confirmed friends to enable Open to New People | Done (server enforced, auto-OFF below 5) |
| FR-12 | Two-way stranger discovery for Public activities | Done |
| - | Live friend location with per-friend sharing | Done (manual/foreground update, 2 h expiry) |
| - | Organizer avatars with status ring (Open / Ask / Full / Closed) and +N for multiple activities | Done (web and iPhone) |
| - | Zoom-dependent labels with overlap avoidance | Done |
| - | Ask to Join: requests, organizer approve / decline, Close / Reopen | Done (tested) |
| - | Friend presence by place category with duration ("Working out - 45m") | Done with a seeded places table; production needs a places API |
| NFR-02 | Protected fields not exposed | Done (exact location only to participants; rules file) |
| NFR-03 | No overbooking under concurrent joins | Done (12 parallel requests for 2 spots on Cloud Firestore, 5 repeated runs pass) |
| - | Persistent storage | Done: Cloud Firestore; data verified after a backend restart |
| - | Demonstration users linked to Auth accounts | Done: `npm run seed:firestore` creates `<uid>@orby.demo` accounts with the same uid (see [DEMO.md](DEMO.md) before running it) |
| - | Password-less demo login cannot reach real data | Done: only allowed with the Memory Store |
| NFR-01 | First results < 2 s with 50 activities | Partial: API median 353 ms / p95 436 ms on Cloud Firestore from a development computer; not measured on a phone |
| - | Recommendation tuning | Basic score: interest, friend, distance, time, status (availability not used) |
| - | Firestore Security Rules | Deployed; 16/16 checks pass on the emulator and on the deployed rules |
| - | Map SDK licensing / API keys for production | Planned |

Open product decisions from the design doc (section 14) are implemented with the
document's suggested defaults: Public allowed below 5 friends with a note; re-enable is
manual after dropping below 5; existing participants keep access; friends-of-friends do
not see Friends Only activities.

Map placement rule: an organizer's avatar is drawn at the approximate area of their main
activity (happening now first, then the soonest joinable one), never at their live location,
so Public activities do not reveal anyone's real-time position. A friend who is organizing is
shown only as an organizer, not twice.
