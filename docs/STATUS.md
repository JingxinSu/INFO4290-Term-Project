# Feature status

Legend: **Done** = implemented and covered by backend tests; **Demo** = works against the
in-memory demo store; **Planned** = not built yet.

| ID | Requirement | Status |
|---|---|---|
| FR-01 | Register, login, session | Done (demo login); Firebase Auth wiring in place, needs a project |
| FR-02 | Interests, availability, privacy settings | Done |
| FR-03 | Map-first discovery with Friends / Explore | Done (web: Leaflet/OSM, native: react-native-maps) |
| FR-04 | Create activity with Friends Only / Public | Done |
| FR-05 | Join / leave without duplicates | Done (transaction + deterministic participant id) |
| FR-06 | Participant count and status updates | Done |
| FR-07 | Report and block, discovery filtering | Done |
| FR-08/09 | Admin report review, hide activity, restrict account | Done (audit log) |
| FR-10 | Friend requests, accept/reject/cancel, unfriend | Done |
| FR-11 | 5 confirmed friends to enable Open to New People | Done (server enforced, auto-OFF below 5) |
| FR-12 | Two-way stranger discovery for Public activities | Done |
| - | Live friend location with per-friend sharing | Done (manual/foreground update, 2 h expiry) |
| - | Organizer avatars with status ring (Open / Ask / Full / Closed) and +N for multiple activities | Done (web verified; native renderer typechecked only) |
| - | Zoom-dependent labels with overlap avoidance | Done |
| - | Ask to Join: requests, organizer approve / decline, Close / Reopen | Done (tested) |
| - | Friend presence by place category with duration ("Working out - 45m") | Done with a seeded places table; production needs a places API |
| NFR-02 | Protected fields not exposed | Done (exact location only to participants; rules file) |
| NFR-03 | No overbooking under concurrent joins | Done (tested on memory store; Firestore uses transactions) |
| NFR-01 | First results < 2 s with 50 activities | Planned: measure on Firestore |
| - | Background location, update cadence, battery policy | Planned (open product decision) |
| - | Recommendation tuning | Basic score only (interest, friend, distance, time) |
| - | Firestore rules emulator tests | Planned |
| - | Map SDK licensing / API keys for production | Planned |

Open product decisions from the design doc (section 14) are implemented with the
document's suggested defaults: Public allowed below 5 friends with a note; re-enable is
manual after dropping below 5; existing participants keep access; friends-of-friends do
not see Friends Only activities.

Map placement rule: an organizer's avatar is drawn at the approximate area of their main
activity (happening now first, then the soonest joinable one), never at their live location,
so Public activities do not reveal anyone's real-time position. A friend who is organizing is
shown only as an organizer, not twice.
