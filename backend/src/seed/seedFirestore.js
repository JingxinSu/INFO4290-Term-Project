// backend/src/seed/seedFirestore.js
// Seeds demo data into Firestore. Emulator or dev project only.
// FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_PROJECT_ID=orby-dev npm run seed:firestore
import { createFirestoreStore } from '../store/firestoreStore.js';
import { seedDemoData } from './demoData.js';

const store = await createFirestoreStore();
const summary = await seedDemoData(store);
console.log(`Seeded Firestore: ${summary.users} users, ${summary.activities} activities`);
process.exit(0);
