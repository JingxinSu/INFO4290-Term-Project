// backend/src/index.js
// Starts the API server.
import { createApp } from './app.js';
import { createAuthVerifier } from './lib/auth.js';
import { seedDemoData } from './seed/demoData.js';
import { createStore } from './store/index.js';

// Settings from environment variables.
const PORT = Number(process.env.PORT ?? 4000);
const STORE = process.env.STORE ?? 'memory';
const AUTH_MODE = process.env.AUTH_MODE ?? 'dev';

// Open the data store.
const store = await createStore(STORE);
// The memory store gets demo data unless SEED_DEMO=false.
if (STORE === 'memory' && process.env.SEED_DEMO !== 'false') {
  const { users, activities } = await seedDemoData(store);
  console.log(`Seeded demo data: ${users} users, ${activities} activities`);
}

const app = createApp({ store, verifyToken: createAuthVerifier(AUTH_MODE), authMode: AUTH_MODE });
// Start the server.
app.listen(PORT, () => {
  console.log(`Orby API on http://localhost:${PORT} (store=${STORE}, auth=${AUTH_MODE})`);
  if (AUTH_MODE === 'dev') console.warn('AUTH_MODE=dev: demo tokens accepted. Do not use in production.');
});
