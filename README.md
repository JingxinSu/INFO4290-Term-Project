# Orby

Orby is a map-first social app that helps students and young adults find and join nearby
in-person activities. Users see what their friends are doing on a map, and can choose to meet
new people once they have built a small circle of friends.

INFO 4290 Capstone Project, Group 11.

## Quick Start: Local Demo (No Firebase Required)

Use this mode for the final presentation or to try Orby on your own computer.
You need Node.js 22.18 or later and npm. No Firebase account, credentials, or
`.env` files are required. Internet access is needed to install dependencies
and load the web map.

### 1. Start the backend

Open a terminal in the project root:

```bash
cd backend
npm ci
npm run start:demo
```

Leave this terminal running. The backend runs at `http://localhost:4000`.

### 2. Option A:Start the web app

Open a second terminal in the project root:

```bash
cd mobile
npm ci
npm run start:demo -- --web
```

If the browser does not open automatically, open the URL shown by Expo.
After the first setup, you can skip `npm ci` unless the dependencies change.

### 3. Option B: Start the mobile app

Install Expo Go on your iPhone or Android phone
and create a free Expo account at https://expo.dev.

Make sure your phone and computer are connected
to the same Wi-Fi network.

Keep the backend running. Open a second terminal
in the project root:

```bash
cd mobile
npm ci
npx expo login
npm run start:demo
```

Log in to Expo Go on your phone using the same
Expo account as the Expo CLI on your computer.

Scan the QR code shown in the terminal:

- **iOS:** use the Camera app.
- **Android:** use the Expo Go app.

The app connects to the backend using the
computer's LAN IP address on port 4000.

If the app cannot connect, check that:

- Both devices are on the same Wi-Fi network.
- Expo Go and Expo CLI use the same Expo account.
- The backend is running in Local Demo mode.
- The firewall allows incoming connections on port 4000.

After the first setup, you can skip `npm ci` unless
the dependencies change. You do not need to log in
again if your Expo session is still active.

### 4. Try the demo

Select **Maya** on the login screen. No password is needed.
Open **Explore**, select **Sunset walk**, then try **Join** and **Leave**
to see the participant count change. Sign out and select **Leo** to see
Explore locked at four of the five required friends.

The demo uses sample data stored in memory. Restarting the backend resets
the data. If the app cannot connect, make sure both terminals are running
in demo mode.

For real sign-in and persistent data, see [Firebase Mode](#firebase-mode).

## Core Features

- **Map-based discovery** with two modes: **Friends** (friends' activities and live locations)
  and **Explore** (Public activities from new people).
- **Five-friend rule:** Explore and "Open to New People" unlock after five confirmed friends.
  Strangers see each other's Public activities only when both have it turned on.
- **Activities:** create, join, leave and Ask to Join, with four states: Open to Join, Ask to Join,
  Full and Closed. Joins are transaction-safe, so an activity never goes over capacity.
- **Privacy:** Friends Only or Public visibility; the exact meeting point is shown only to
  participants; live location is shared with chosen friends only and expires after 2 hours.
- **Safety:** block and report users or activities; an admin can review reports, hide activities
  and restrict accounts.
- **Live updates:** changes made by other users appear without reloading (Server-Sent Events,
  with polling as a fallback).

## Technology Stack

| Component | Technology |
|---|---|
| App | React Native, Expo (SDK 58), Expo Router, TypeScript |
| Maps | react-native-maps (iOS/Android), Leaflet with OpenStreetMap (web) |
| Device location | Expo Location |
| Backend | Node.js, Express |
| Live updates | Server-Sent Events |
| Authentication | Firebase Authentication (email and password) |
| Database | Cloud Firestore, accessed by the backend through the Firebase Admin SDK |
| Database security | Firebase Security Rules |
| Backend hosting | Local server |
| Testing | Node.js Test Runner, Firebase Emulator Suite |
| Continuous integration | GitHub Actions |

## Project Structure

```text
orby/
  backend/
    src/domain/       Permission and privacy rules
    src/services/     Activities, friends, safety, admin, live updates
    src/store/        Firestore and in-memory storage
    src/seed/         Demonstration data
    test/             Backend tests
    scripts/          Checks for rules, performance and end-to-end flows
  mobile/
    src/app/          Screens and navigation (Expo Router)
    src/lib/          API client, session, sign-up, live updates
    test/             App logic tests
  firestore.rules     Firestore Security Rules
  firebase.json       Firebase and emulator configuration
  docs/               Project documentation
```

## Firebase Mode

This mode uses Firebase Authentication for email and password sign-in and Cloud Firestore
to keep data after the backend restarts. The Express backend still runs on your computer.
Firebase access is required for this mode only.

### Requirements

- Node.js 22.18 or later (Node.js 24 recommended) and npm
- Expo Go on an iPhone or Android phone (optional, for testing on a phone)
- Java 21 (only for the Firebase Emulator Suite)
- Access to the Firebase project, granted by the project owner (see Firebase Setup)

### 1. Install

```bash
cd backend
npm ci
cd ../mobile
npm ci
```

### 2. Configure

Create the two local configuration files from the examples (see Firebase Setup for the values):

- `backend/.env` from `backend/.env.example`
- `mobile/.env` from `mobile/.env.example`

### 3. Start the backend

```bash
cd backend
npm start
```

The backend runs at `http://localhost:4000` and uses Cloud Firestore and Firebase
Authentication. If the Firebase settings or the key file are missing, it stops and says what
is missing.

### 4. Start the app

In a second terminal:

```bash
cd mobile
npm start
```

- **Web:** press `w`. The web app connects to port 4000 on the same computer.
- **Phone:** scan the QR code with Expo Go. The phone and the computer must be on the same
  Wi-Fi network. The app connects to the backend at the computer's LAN IP address on port 4000
  (the same address the Expo development server uses).

Users create an account or sign in with email and password.

### Connecting to the backend

The app finds the backend automatically in most cases. To set the address yourself, add it to
`mobile/.env` and restart Expo:

```bash
# Use the computer's LAN IP address (for example from `ipconfig` on Windows
# or `ipconfig getifaddr en0` on macOS). Do not use localhost on a phone.
EXPO_PUBLIC_API_URL=http://192.168.1.20:4000
```

If a phone cannot connect, check that both devices are on the same network and that the
computer's firewall allows incoming connections on port 4000.

## Application Modes

**Cloud Firebase is the default when using `npm start`. Use Local Demo mode
for the final presentation and instructor review. The Firebase Emulator
is for local testing.

| | Cloud Firebase (default) | Firebase Emulator | Memory Store |
|---|---|---|---|
| Purpose | Email sign-in and persistent data | Local testing with Firebase | Final presentation and instructor review |
| Backend command | `npm start` | `npm run start:emulator` | `npm run start:demo` |
| App command | `npm start` | `npm start` (with `EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR` set) | `npm run start:demo` |
| Data | Cloud Firestore | Local emulator, cleared when it stops | In memory, reset on restart |
| Sign-in | Firebase email and password | Emulator email and password | Pick a demonstration account, no password |

The app and the backend must run in the same mode. If they do not match, or the backend cannot
be reached, the app shows the reason and a **Try again** button.

To use the emulator from a phone, set the emulator address with the computer's LAN IP address in
`mobile/.env`:

```bash
EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR=http://192.168.1.20:9099
```

## Firebase Setup

Orby uses the Firebase project `orby-11ed3` on the free Spark plan. The project owner must add
each team member to the project in the Firebase Console before they can complete these steps.

1. **App configuration** (`mobile/.env`): copy the Web App values from Firebase Console >
   Project settings > Your apps into `EXPO_PUBLIC_FIREBASE_API_KEY`,
   `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN`, `EXPO_PUBLIC_FIREBASE_PROJECT_ID` and
   `EXPO_PUBLIC_FIREBASE_APP_ID`. These values identify the project and are not secret.
2. **Backend credentials** (`backend/.env`): generate your own service account key in
   Firebase Console > Project settings > Service accounts > Generate new private key. Save it as
   `backend/serviceAccount.json`, and set `GOOGLE_APPLICATION_CREDENTIALS=./serviceAccount.json`
   and `FIREBASE_PROJECT_ID=orby-11ed3`.
3. **Security Rules and indexes** (already deployed; run again after changing them):

   ```bash
   npx firebase-tools deploy --only firestore:rules,firestore:indexes
   ```

The service account key gives full access to the database. Keep it only on your own computer:
never commit it, and never send it by email or chat. `.env` files and `serviceAccount*.json` are
ignored by Git. If a key may have been exposed, delete it in the Firebase Console and generate a
new one.

### Security Rules

The app reads and writes all data through the backend, which checks every visibility, privacy
and capacity rule. `firestore.rules` adds a second layer for direct client access:

- Clients cannot write to any collection.
- A signed-in user can read public profiles, their own private settings, and their own
  friendships, friend requests, location shares, activities and participations.
- Locations, blocks, reports, admin roles and the audit log cannot be read by clients.

Known limitation: public profiles, including the moderation `restricted` flag, can be read by
any signed-in user. See [docs/RTM.md](docs/RTM.md) for the full list.

### Free plan limits

The Spark plan allows 50,000 document reads, 20,000 writes and 20,000 deletes per day, reset at
midnight Pacific time. When a limit is reached, Firestore requests fail until the reset, and the
app shows that the daily quota is used up. Automated tests use the Memory Store or the emulator,
so they do not use this quota.

## Demonstration Accounts

There are two separate sets of demonstration accounts:

- **Firebase demonstration accounts** (Cloud Firebase and the emulator): real Firebase
  Authentication accounts named `<name>@orby.demo`, for example `maya@orby.demo` and
  `admin@orby.demo`. The password is set by the team in `backend/.env` (`DEMO_PASSWORD`) and is
  shared only within the team. The normal app does not list these accounts.
- **Memory Store accounts** (`npm run start:demo`): simulated accounts with no password, chosen
  from a list on the login screen. They exist only in that mode.

Both sets use the same demonstration data:

| Account | Scenario |
|---|---|
| Maya | 6 friends, Explore unlocked |
| Leo | 4 confirmed friends and 1 pending request, Explore locked |
| Sam | 5 friends, Open to New People off |
| Nora | 5 friends, Open to New People on |
| Omar | 5 friends, Open to New People off |
| Jin | 3 friends, not eligible for Explore |
| Zoe | No friends yet, pending friend requests |
| Orby Admin | Reviews reports and moderates content |

A step-by-step demo script and the data maintenance notes are in [docs/DEMO.md](docs/DEMO.md).

## Testing

Automated tests use the Memory Store or the Firebase Emulator Suite. They never use the real
Firebase project.

### Backend (Memory Store)

```bash
cd backend
npm test
```

### App

```bash
cd mobile
npm test             # sign-up workflow and live-update client
npx tsc --noEmit     # TypeScript check
```

### Firebase Emulator Suite

Needs Java 21. Emulator data is removed when it stops.

```bash
cd backend
npm run test:emulator   # all backend tests on the Firestore and Auth emulators
npm run rules:emulator  # firestore.rules checked with a signed-in user token
npm run e2e:emulator    # end-to-end flow with emulator sign-in tokens, including a backend restart
```

### Continuous integration

GitHub Actions runs the backend tests (Memory Store), the app's TypeScript check and the app
tests on every push and pull request, on Node.js 22.18. The workflow has no Firebase credentials.

### Latest results

The Memory Store, emulator and app results are from the latest version of the code. The Cloud
Firestore results are from an earlier version and are marked as such.

| Test | Environment | Result |
|---|---|---|
| Backend tests (`npm test`) | Memory Store | 75 passed (8 sign-up tests run only on the emulator) |
| Backend tests (`npm run test:emulator`) | Firebase Emulator Suite | 83 / 83 passed |
| Security Rules (`npm run rules:emulator`) | Firestore emulator | 16 / 16 passed |
| End-to-end flow (`npm run e2e:emulator`) | Firebase Emulator Suite | 21 / 21 passed |
| App tests (`npm test`) and TypeScript check | Node.js | 24 / 24 passed, 0 type errors |
| Backend tests on Cloud Firestore (earlier version, 7 Dec) | Cloud Firestore (separate test collections) | 45 / 45 passed; not repeated after live updates and the new sign-up workflow were added |
| Deployed Security Rules (7 Dec) | Cloud Firestore | 16 / 16 passed; `firestore.rules` has not changed since |

Tests that use the real project need the flag `-- --use-cloud-quota` and are run only when the
team agrees. They are described in [docs/RTM.md](docs/RTM.md).

## Current Project Status

| Area | Status |
|---|---|
| Web app | Working |
| iOS (Expo Go) | Core features tested on a real iPhone |
| Android (Expo Go) | App bundle builds; not yet tested on a real device |
| Sign-up, sign-in and saved sessions | Working; the improved sign-up workflow is tested on the emulator and on web, not yet on a phone |
| Friends and Explore discovery, five-friend rule | Implemented and tested |
| Activities, join states and Ask to Join | Implemented and tested |
| Safety and moderation | Implemented and tested |
| Live updates | Working on web; not yet verified on a phone |
| Loading time | Feed API: 353 ms median with 50 activities (Cloud Firestore, development computer, earlier version); not measured on a phone |

Live update timing measured so far: about 0.6 s from one user's change to another user's screen,
measured in the web app with a local backend (Memory Store) on the same computer. It may be
different on phones or other networks. Details are in [docs/REALTIME.md](docs/REALTIME.md).

## Documentation

- [Demo Guide](docs/DEMO.md)
- [Feature Status](docs/STATUS.md)
- [Final Audit and Requirements Traceability Matrix](docs/RTM.md)
- [Real-time Activity Sync](docs/REALTIME.md)

## Team Members

**INFO 4290, Group 11**

- **Yifan Yang**: frontend, UI/UX design, map interface and usability testing.
- **Jingxin Su**: backend, Firebase design, security rules and technical documentation.
