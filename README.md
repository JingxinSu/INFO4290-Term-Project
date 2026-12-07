Orby is a map-first social app that helps users find
and join nearby in-person activities. Users can see
their friends' activities and choose to meet new people.

This project is developed for INFO 4290, Group 11.

## Core Features

- Map-based activity discovery
- Friends and Explore modes
- Five confirmed friends required to unlock Explore
- Both users must enable Open to New People
  and meet the five-friend requirement for stranger discovery
- Four activity states: Open to Join, Ask to Join,
  Full, and Closed
- Create, join, and leave activities
- Activity visibility and location privacy
- User blocking, reporting, and moderation

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React Native, Expo, Expo Router |
| Web Map | Leaflet, OpenStreetMap |
| Mobile Map | react-native-maps |
| Backend | Node.js, Express |
| Authentication | Firebase Authentication |
| Database | Cloud Firestore |
| Planned Deployment | Google Cloud Run |
| Testing | Node.js Test Runner |

## Project Structure

```text
orby/
  backend/
    src/domain/       Permission and privacy rules
    src/services/     Friends, activities, safety, admin
    src/store/        Memory and Firestore storage
    src/seed/         Demo data
    test/             Backend tests
  mobile/
    src/app/          App screens and navigation
  firestore.rules     Database security rules
  firebase.json       Firebase configuration
  docs/               Project documentation
```

## Getting Started

### Requirements

- Node.js 20 or later
- npm

The default demo mode does not require a Firebase account.

### 1. Start the Backend

Open a terminal and run:

```bash
cd backend
npm install
npm start
```

The backend runs at:

http://localhost:4000

### 2. Start the Frontend

Open a new terminal from the project root and run:

```bash
cd mobile
npm install
npm run web
```

Open the browser URL shown in the terminal.

### 3. Run on a Mobile Device

```bash
cd mobile
npx expo start
```

Make sure your phone and computer are connected to the
same Wi-Fi network.

Set the backend URL in the mobile environment:

```env
EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_IP:4000
```

Native map support may require a development build and
additional configuration.

## Demo Accounts

Use the demo account picker to test different scenarios.

| Account | Demo Scenario |
|---|---|
| Maya | 6 friends, Explore enabled |
| Leo | 4 confirmed friends and 1 pending request, Explore locked |
| Sam | 5 friends, Open to New People disabled |
| Nora | 5 friends, Open to New People enabled |
| Omar | 5 friends, Open to New People disabled |
| Jin | 3 friends, not eligible for Explore |
| Zoe | 0 friends, pending friend requests |
| Orby Admin | Review user reports |

Demo data is stored in memory and resets when the
backend restarts.

## Application Modes

| Setting | Demo Mode | Firebase Mode |
|---|---|---|
| Storage | Memory | Firestore |
| Authentication | Demo accounts | Firebase Authentication |
| Backend STORE | memory | firestore |
| Backend AUTH_MODE | dev | firebase |

Demo mode is for local development and testing only.

Do not use `AUTH_MODE=dev` in production.

Firebase mode requires additional project configuration.

## Testing

Run the backend tests:

```bash
cd backend
npm test
```

The backend tests cover:

- Friendship rules
- Five-friend requirement
- Activity visibility and discovery rules
- Join and leave operations
- Ask to Join
- Safety and moderation rules

## Current Project Status

| Feature | Status |
|---|---|
| Web map prototype | Working |
| Friends and Explore views | Working |
| Activity details and join states | Working |
| Friendship and discovery rules | Implemented and tested |
| Ask to Join and moderation | Backend implemented |
| Demo accounts and activities | Working |
| Firebase integration | Code prepared |
| iOS and Android maps | Device testing pending |
| Background location | Planned |
| Two-second loading target | Not yet tested |

The current version is a midterm prototype.

The main user interface and backend rules are implemented.
Firebase integration, mobile device testing, and performance
testing are the next steps.

## Documentation

- [Demo Guide](docs/DEMO.md)
- [Feature Status](docs/STATUS.md)

## Team Members

**INFO 4290 — Group 11**

- **Yifan Yang** — Frontend, UI/UX design, map interface,
  and usability testing.
- **Jingxin Su** — Backend, Firebase design, security rules,
  and technical documentation.