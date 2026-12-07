// backend/src/index.js
// Starts the API server.
// Default (npm start, npm run start:firebase): Cloud Firestore + Firebase Authentication.
// --demo (npm run start:demo): memory store + password-less demo login, for development only.
// On the Firebase emulators (npm run start:emulator) the default mode uses the emulators.
import { createApp } from './app.js';
import { createAuthProbe, createAuthVerifier } from './lib/auth.js';
import { seedDemoData } from './seed/demoData.js';
import { checkFirebaseSetup, loadSettings, usingEmulator } from './lib/settings.js';
import { createStore } from './store/index.js';

const demo = process.argv.includes('--demo');
// Never falls back to demo mode: a missing Firebase setup stops the server with the reason.
let settings;
let store;
try {
  settings = loadSettings({ demo, firebase: !demo });
  if (!demo) checkFirebaseSetup();
  store = await createStore(settings.STORE);
} catch (e) {
  console.error(`Not starting: ${e.message}`);
  process.exit(1);
}
const { PORT, STORE, AUTH_MODE } = settings;
// The memory store gets demo data unless SEED_DEMO=false.
if (STORE === 'memory' && process.env.SEED_DEMO !== 'false') {
  const { users, activities } = await seedDemoData(store);
  console.log(`Seeded demo data: ${users} users, ${activities} activities`);
}

const app = createApp({ store, verifyToken: createAuthVerifier(AUTH_MODE), authMode: AUTH_MODE, checkAuth: createAuthProbe(AUTH_MODE) });
// Start the server.
app.listen(PORT, () => {
  const where = STORE === 'memory' ? 'DEMO MODE (memory store, demo login)' : usingEmulator() ? 'Firebase EMULATORS' : `Cloud Firebase (project ${process.env.FIREBASE_PROJECT_ID})`;
  console.log(`Orby API on http://localhost:${PORT}: ${where}`);
  if (AUTH_MODE === 'dev') console.warn('AUTH_MODE=dev: demo tokens accepted. Do not use in production.');
});
