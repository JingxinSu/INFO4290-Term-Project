// backend/src/seed/seedFirestore.js
// Writes the demo data to Firestore and creates a Firebase Auth account for each demo user.
// Run from backend/:  npm run seed:firestore            (add or update the demo data)
//                     npm run seed:firestore -- --reset (delete all app data first)
// Needs GOOGLE_APPLICATION_CREDENTIALS and DEMO_PASSWORD in backend/.env.
// On the real project add "-- --use-cloud-quota" (it writes about 200 docs; --reset also
// reads and deletes everything). On the emulator no flag is needed.
import { C } from '../domain/constants.js';
import { getFirebaseApp } from '../lib/firebaseAdmin.js';
import { exitUnlessCloudAllowed, loadSettings, usingEmulator } from '../lib/settings.js';
import { createFirestoreStore } from '../store/firestoreStore.js';
import { seedDemoData } from './demoData.js';

loadSettings();
exitUnlessCloudAllowed('npm run seed:firestore');
console.log(usingEmulator() ? 'Seeding the local EMULATOR' : 'Seeding the REAL Firebase project');
const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 8) {
  console.error('Set DEMO_PASSWORD (8+ characters) in backend/.env first.');
  process.exit(1);
}

const store = await createFirestoreStore();

// Optional: start from an empty database (demo times are relative to now).
if (process.argv.includes('--reset')) {
  await store.clear(Object.values(C));
  console.log('Deleted existing app data.');
}

const summary = await seedDemoData(store);
console.log(`Seeded Firestore: ${summary.users} users, ${summary.activities} activities`);

// One Auth account per demo user, with the same uid so the data lines up.
const { getAuth } = await import('firebase-admin/auth');
const auth = getAuth(await getFirebaseApp());
const [users, privs] = await Promise.all([store.query(C.users, [['demoAccount', '==', true]]), store.query(C.privateProfiles, [])]);
const emails = new Map(privs.map((p) => [p.id, p.email]));
for (const u of users) {
  const account = { email: emails.get(u.id), password, displayName: u.nickname, emailVerified: true };
  try {
    await auth.updateUser(u.id, account);
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
    await auth.createUser({ uid: u.id, ...account });
  }
}
console.log(`Auth accounts ready: ${users.length} (email <uid>@orby.demo, password = DEMO_PASSWORD)`);
await store.close();
process.exit(0);
