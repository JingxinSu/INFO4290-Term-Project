# Demo guide

All data shown is **fixed demonstration data** from `backend/src/seed/demoData.js`. In Cloud
Firebase it is stored in Firestore; in the Memory Store it is recreated on every restart.

1. **Login** - start the backend (`npm start` in backend/) and the app (`npm start` in mobile/).
   Sign in as `maya@orby.demo` with the team's demonstration password.
   Backup without Firebase: `npm run start:demo` in backend/ **and** in mobile/, then pick
   **Maya** from the list of demonstration accounts.
2. **Map Home (Friends)** - friend markers (Ava, Ben, Leo share location with Maya;
   Chloe has sharing OFF, Dev's location is stale, so they are not shown) and friends'
   activities. Tap a marker -> preview card -> details.
3. **Explore** - switch to Explore: Nora's *Sunset walk* appears (coral = new people).
   Omar's Public activity (Open OFF) and Jin's (3 friends) do not. Nora's Friends Only
   board game night never appears.
4. **Join / Leave** - open Nora's walk: no exact meeting point yet. Join -> participant
   count updates, meeting point appears. Leave -> count restored.
5. **Last spot** - Chloe's coffee has capacity 2. Join as Maya; then sign in as Leo:
   the activity is Full. (Concurrent race is covered by `npm test`.)
6. **Create** - press +, pick a place on the map, choose Friends Only or Public.
   Sign in as **Jin** and create a Public activity to show the
   "Marked Public, but not yet open to new people (3/5)" note.
7. **5-friend gate** - sign in as **Leo**: Profile shows Open to New People locked at 4/5;
   Friends shows Zoe's pending request (not counted). Accept it -> 5/5 -> toggle unlocks
   but stays OFF until Leo turns it on.
8. **Drop below 5** - sign in as **Nora**, remove a friend on the Friends tab: Open switches
   OFF automatically; as Maya, the walk disappears from Explore.
9. **Report / Block** - on an activity, Report or Block the organizer.
10. **Moderation** - sign in as **Orby Admin** -> Profile -> Open moderation queue ->
    hide the reported activity or restrict the account.

## Map update: organizers, statuses and presence

Sign in as **Maya**, Friends mode:

- Each organizer appears **once**, as their avatar with a ring. Ring colour = status
  (green Open to Join, amber Ask to Join, red Full, grey Closed); the filled arc = spots taken.
  The small badge shows the category; **+N** means they organize N more activities.
- Zoomed out: avatars only. Mid zoom: a pill (`1/5 - need 4`, `Ask - 2/4`, `Full - 3/3`).
  Zoomed in: a small card (title, status, count, Friends Only / Public, organizer, time).
  Labels that would overlap flip sides or collapse to the avatar.
- Friends without activities show what they are doing from the place they are at:
  Ava `Working out - 45m` (KPU gym), Leo `At a cafe - 25m`.
- Tap an avatar: sheet with full info and **Join / Ask to join / Leave** in place. Eli has two
  activities (Full bouldering now + open run) - switch between them in the sheet.
- Statuses to show: Ben's study (Open), Ben's movie night (Ask), Eli's bouldering (Full),
  Dev's ramen dinner (Closed), Maya's badminton (Ask, with Ava's pending request).
- **Explore** shows only strangers' Public activities (Nora's walk). Sign in as Leo to show the
  locked state with 4/5 progress.
- Approve Ava's request from My Activities -> Badminton: the count changes on the map too.
  Other signed-in users see the change through live updates, without reloading.

## Maintaining the demonstration data (Cloud Firebase)

Activity times in the demonstration data are relative to when it was written, so they slowly go
out of date. Run these commands only when the team agrees, from `backend/`, with `backend/.env`
and the service account key in place. They use the real project and its daily quota, so they
refuse to run without `-- --use-cloud-quota`.

**Refresh (no deletion):**

```bash
npm run seed:firestore -- --use-cloud-quota
```

Writes the demonstration documents again (a few hundred writes) and updates the matching
`<name>@orby.demo` Firebase accounts with `DEMO_PASSWORD`. Changes made to the demonstration
users and activities are overwritten. Other users' data is not deleted.

**Full reset (deletes data):**

```bash
npm run seed:firestore -- --reset --use-cloud-quota
```

> **Warning:** `--reset` deletes **every document in every Orby collection** of the project
> before writing the demonstration data again. This includes the profiles, activities,
> friendships, reports and audit log of **real users who registered themselves**, not only the
> demonstration data. Firebase Authentication accounts are not deleted, so those users can still
> sign in, but they start with an empty profile. It cannot be undone, and the deletes and reads
> count toward the daily quota. Use it only when the project holds demonstration data alone, and
> never as part of normal setup.

Test collections with the `test_` and `perf_` prefixes are not affected by either command.
