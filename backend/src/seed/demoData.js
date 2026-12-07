// backend/src/seed/demoData.js
// Fixed demo data. Each account shows one rule (see the README table).
import { ACTIVITY_STATUS, C, VISIBILITY, pairId, participantId } from '../domain/constants.js';
import { approximate } from '../lib/geo.js';

// Emoji from a code point.
const e = (cp) => String.fromCodePoint(cp);

// [uid, nickname, avatar, interests, openToNewPeople, sharesLocation, note]
const USERS = [
  ['maya', 'Maya', 0x1f98a, ['sports', 'coffee', 'outdoors'], true, true, 'Main demo: 6 friends, Open to New People ON'],
  ['leo', 'Leo', 0x1f981, ['sports', 'games'], false, true, '4 confirmed friends + 1 pending: stranger discovery locked'],
  ['sam', 'Sam', 0x1f438, ['study', 'music'], false, false, '5 friends, Open OFF (eligible but opted out)'],
  ['nora', 'Nora', 0x1f989, ['outdoors', 'food'], true, true, 'Stranger to Maya: 5 friends, Open ON'],
  ['omar', 'Omar', 0x1f42f, ['coffee'], false, false, 'Stranger to Maya: 5 friends, Open OFF'],
  ['jin', 'Jin', 0x1f43c, ['sports'], false, false, 'Only 3 friends: Public activity not discoverable'],
  ['zoe', 'Zoe', 0x1f984, ['music'], false, false, 'New user with 0 friends; has pending requests out'],
  ['ava', 'Ava', 0x1f428, ['sports', 'study'], false, true, null],
  ['ben', 'Ben', 0x1f435, ['study', 'games'], false, true, null],
  ['chloe', 'Chloe', 0x1f427, ['coffee', 'food'], false, false, null],
  ['dev', 'Dev', 0x1f433, ['outdoors'], false, true, null],
  ['eli', 'Eli', 0x1f419, ['music', 'sports'], false, true, null],
  ['admin', 'Orby Admin', 0x1f6e1, [], false, false, 'Administrator: review reports'],
];

// Confirmed friendships. Each pair is listed once.
const FRIENDS = {
  maya: ['ava', 'ben', 'chloe', 'dev', 'eli', 'leo'],
  leo: ['ava', 'ben', 'chloe'],
  sam: ['ava', 'ben', 'chloe', 'dev', 'eli'],
  nora: ['ava', 'ben', 'chloe', 'dev', 'eli'],
  omar: ['ava', 'ben', 'chloe', 'dev', 'eli'],
  jin: ['ava', 'ben', 'chloe'],
};

// KPU Surrey campus and nearby spots.
const P = {
  kpu: { lat: 49.13262, lng: -122.87108 },
  library: { lat: 49.13301, lng: -122.87194 },
  centralCity: { lat: 49.18655, lng: -122.84898 },
  bearCreek: { lat: 49.15563, lng: -122.84113 },
  redwood: { lat: 49.10512, lng: -122.79302 },
  holland: { lat: 49.18682, lng: -122.84411 },
  newton: { lat: 49.13342, lng: -122.84253 },
  fleetwood: { lat: 49.15372, lng: -122.77816 },
  guildford: { lat: 49.18890, lng: -122.80301 },
  whalley: { lat: 49.19132, lng: -122.84610 },
  kpuGym: { lat: 49.13170, lng: -122.87260 },
  newtonCafe: { lat: 49.13880, lng: -122.86110 },
};

// Demo times are relative to now.
const hoursFromNow = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
// Time m minutes ago.
const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();

// Known places, used for labels like "Working out - 45m".
const PLACES = [
  ['pl_kpu_gym', 'KPU Surrey Gym', 'gym', 'kpuGym', 90],
  ['pl_kpu_library', 'KPU Surrey Library', 'library', 'library', 60],
  ['pl_kpu', 'KPU Surrey campus', 'campus', 'kpu', 250],
  ['pl_newton_cafe', 'Newton Cafe', 'cafe', 'newtonCafe', 80],
  ['pl_central_city', 'Central City', 'cafe', 'centralCity', 150],
  ['pl_bear_creek', 'Bear Creek Park', 'park', 'bearCreek', 400],
  ['pl_redwood', 'Redwood Park', 'park', 'redwood', 400],
  ['pl_guildford_climb', 'Guildford Climbing Gym', 'gym', 'guildford', 120],
];

// [id, owner, title, category, visibility, startInHours, place, areaName, capacity, members, radiusKm, description, meetingPoint, options]
// options: joinPolicy, closed, duration
const ACTIVITIES = [
  ['act_run', 'eli', 'Morning run at Bear Creek', 'sports', VISIBILITY.FRIENDS_ONLY, 18, 'bearCreek', 'Bear Creek Park', 6, ['ben'], 5,
    'Easy 5 km loop, all paces welcome.', 'Parking lot by the garden entrance', {}],
  ['act_climb', 'eli', 'Bouldering session', 'sports', VISIBILITY.PUBLIC, -0.5, 'guildford', 'Guildford', 3, ['ava', 'dev'], 10,
    'Happening now - we are full today, next one soon!', 'Front desk, Guildford Climbing Gym', { duration: 120 }],
  ['act_study', 'ben', 'INFO 4290 study session', 'study', VISIBILITY.PUBLIC, 3, 'library', 'KPU Surrey Library', 5, [], 3,
    'Midterm prep: bring your progress report questions.', 'Library 2nd floor, room 2240', {}],
  ['act_movie', 'ben', 'Movie night at mine', 'games', VISIBILITY.FRIENDS_ONLY, 28, 'whalley', 'Whalley', 6, ['ava'], 5,
    'Small group, so I confirm each request.', 'Text me when you arrive', { joinPolicy: 'approval' }],
  ['act_coffee', 'chloe', 'Coffee break - last spot!', 'coffee', VISIBILITY.FRIENDS_ONLY, 5, 'centralCity', 'Central City', 2, [], 5,
    'Quick coffee between classes.', 'Starbucks at Central City plaza', {}],
  ['act_dinner', 'dev', 'Ramen dinner', 'food', VISIBILITY.FRIENDS_ONLY, 7, 'fleetwood', 'Fleetwood', 6, ['chloe', 'leo'], 5,
    'Table is booked, no more spots being added.', 'Ramen bar on Fraser Hwy', { closed: true }],
  ['act_hike', 'nora', 'Sunset walk in Redwood Park', 'outdoors', VISIBILITY.PUBLIC, 26, 'redwood', 'Redwood Park area', 8, ['ava', 'dev'], 15,
    'Relaxed walk, around 90 minutes. Open to new people!', 'Treehouse trailhead, 176 St entrance', {}],
  ['act_boardgames', 'nora', 'Board game night', 'games', VISIBILITY.FRIENDS_ONLY, 50, 'newton', 'Newton', 6, ['eli'], 5,
    'Catan and snacks. Friends only.', 'Newton Rec Centre lobby', { joinPolicy: 'approval' }],
  ['act_omar', 'omar', 'Latte art practice', 'coffee', VISIBILITY.PUBLIC, 30, 'holland', 'Holland Park', 4, [], 10,
    'Public, but Omar has not turned on Open to New People.', 'Cafe on the park side', {}],
  ['act_jin', 'jin', 'Pickup basketball', 'sports', VISIBILITY.PUBLIC, 8, 'fleetwood', 'Fleetwood', 10, ['ava'], 10,
    'Jin has only 3 friends so strangers cannot discover this yet.', 'Fleetwood Park courts', {}],
  ['act_badminton', 'maya', 'Badminton doubles', 'sports', VISIBILITY.PUBLIC, 44, 'kpu', 'KPU Surrey', 4, ['leo'], 5,
    'Need two more players. Rackets available.', 'KPU gym, court 2', { joinPolicy: 'approval' }],
];

// Writes all demo data into the store.
export async function seedDemoData(store) {
  const now = new Date().toISOString();
  // Users and their private settings.
  for (const [uid, nickname, avatar, interests, open, sharing, note] of USERS) {
    await store.set(C.users, uid, {
      nickname, avatar: e(avatar), interests, bio: '', restricted: false, createdAt: now,
      demoAccount: true, demoNote: note,
    });
    await store.set(C.privateProfiles, uid, {
      email: `${uid}@orby.demo`, availability: 'Weekday evenings', openToNewPeople: open,
      locationSharingEnabled: sharing, onboarded: true, strangerSuspendedAt: null, createdAt: now,
    });
  }
  // Admin role and known places.
  await store.set(C.adminRoles, 'admin', { role: 'admin' });
  for (const [id, name, category, place, radiusM] of PLACES) {
    await store.set(C.places, id, { name, category, ...P[place], radiusM });
  }

  // Friendships and pending friend requests.
  for (const [a, list] of Object.entries(FRIENDS)) {
    for (const b of list) {
      await store.set(C.friendships, pairId(a, b), { users: [a, b].sort(), status: 'accepted', confirmedAt: now });
    }
  }
  for (const [from, to] of [['zoe', 'leo'], ['zoe', 'maya']]) {
    await store.set(C.friendRequests, `${from}_${to}`, { fromUid: from, toUid: to, status: 'pending', createdAt: now });
  }

  // Live locations. Chloe has sharing OFF and Dev's is stale.
  const locs = {
    maya: [P.kpu, 'pl_kpu', 120], ava: [P.kpuGym, 'pl_kpu_gym', 45], ben: [P.library, 'pl_kpu_library', 80],
    chloe: [P.centralCity, 'pl_central_city', 20], dev: [P.bearCreek, null, 0], leo: [P.newtonCafe, 'pl_newton_cafe', 25],
    eli: [P.guildford, 'pl_guildford_climb', 35],
  };
  for (const [uid, [p, placeId, sinceMin]] of Object.entries(locs)) {
    const updatedAt = uid === 'dev' ? new Date(Date.now() - 5 * 3_600_000).toISOString() : now;
    await store.set(C.locations, uid, { ...p, updatedAt, placeId, placeSince: placeId ? minutesAgo(sinceMin) : null });
  }
  // Who shares their location with whom.
  const shares = [['ava', 'maya'], ['ben', 'maya'], ['chloe', 'maya'], ['dev', 'maya'], ['leo', 'maya'], ['eli', 'maya'], ['maya', 'ava'], ['maya', 'leo']];
  for (const [owner, viewer] of shares) {
    await store.set(C.locationShares, `${owner}_${viewer}`, { ownerId: owner, viewerId: viewer, enabled: true, updatedAt: now });
  }

  // Activities, private details and participants.
  for (const [id, owner, title, category, visibility, inHours, place, areaName, capacity, members, radiusKm, description, meetingPoint, opts] of ACTIVITIES) {
    const everyone = [owner, ...members];
    await store.set(C.activities, id, {
      ownerId: owner, title, category, description, startTime: hoursFromNow(inHours), durationMinutes: opts.duration ?? 90,
      approxLocation: approximate(P[place]), areaName, radiusKm, capacity, participantCount: everyone.length,
      visibility, joinPolicy: opts.joinPolicy ?? 'open', closed: !!opts.closed,
      status: everyone.length >= capacity ? ACTIVITY_STATUS.FULL : ACTIVITY_STATUS.OPEN,
      hidden: false, createdAt: now, updatedAt: now, demo: true,
    });
    await store.set(C.activityPrivate, id, { ownerId: owner, exactLocation: P[place], meetingPoint });
    for (const uid of everyone) {
      await store.set(C.participants, participantId(id, uid), { activityId: id, userId: uid, joinedAt: now, role: uid === owner ? 'owner' : 'member' });
    }
  }
  // Ava's pending request for Maya's badminton.
  await store.set(C.joinRequests, participantId('act_badminton', 'ava'), { activityId: 'act_badminton', userId: 'ava', ownerId: 'maya', status: 'pending', createdAt: now });

  // One open report for the admin demo.
  await store.add(C.reports, {
    reporterId: 'ava', targetType: 'activity', targetId: 'act_omar', targetOwnerId: 'omar', reason: 'spam',
    details: 'Looks like an ad for a paid course.', status: 'open', createdAt: now,
  });
  return { users: USERS.length, activities: ACTIVITIES.length };
}
