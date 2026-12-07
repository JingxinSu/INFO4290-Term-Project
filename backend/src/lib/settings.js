// backend/src/lib/settings.js
// Reads server settings from backend/.env and the environment, and refuses unsafe ones.
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The backend folder, so relative paths work from any working directory.
export const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// demo: memory store + demo login (ignores backend/.env).
// firebase: Firestore + Firebase Auth (the emulators if they run). Neither: from the environment.
export function loadSettings({ demo = false, firebase = false } = {}) {
  if (demo) {
    process.env.STORE = 'memory';
    process.env.AUTH_MODE = 'dev';
  } else {
    // Values already set in the shell win over the file.
    const envFile = resolve(BACKEND_DIR, '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    if (firebase) {
      process.env.STORE = 'firestore';
      process.env.AUTH_MODE = 'firebase';
    }
  }

  const STORE = process.env.STORE ?? 'memory';
  if (!['memory', 'firestore'].includes(STORE)) throw new Error(`Unknown STORE "${STORE}" (use memory or firestore)`);

  // No AUTH_MODE: demo login only with the memory store, Firebase otherwise.
  const AUTH_MODE = process.env.AUTH_MODE ?? (STORE === 'memory' ? 'dev' : 'firebase');
  if (!['dev', 'firebase'].includes(AUTH_MODE)) throw new Error(`Unknown AUTH_MODE "${AUTH_MODE}" (use dev or firebase)`);

  // Demo tokens ("dev:<uid>") need no password, so they must never reach real data.
  if (AUTH_MODE === 'dev' && STORE !== 'memory') throw new Error('AUTH_MODE=dev is only allowed with STORE=memory');
  if (AUTH_MODE === 'dev' && process.env.NODE_ENV === 'production') throw new Error('AUTH_MODE=dev is not allowed when NODE_ENV=production');

  if (usingEmulator()) {
    // Local emulators: a "demo-" project id never reaches the cloud, and no key file is used.
    process.env.FIREBASE_PROJECT_ID = process.env.GCLOUD_PROJECT?.startsWith('demo-') ? process.env.GCLOUD_PROJECT : 'demo-orby';
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  } else {
    // Key file path relative to the backend folder.
    const cred = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    if (cred && !isAbsolute(cred)) process.env.GOOGLE_APPLICATION_CREDENTIALS = resolve(BACKEND_DIR, cred);
  }

  return { PORT: Number(process.env.PORT ?? 4000), STORE, AUTH_MODE };
}

// Throws (with what is missing) if Cloud Firebase is not set up. No secrets printed.
// Skipped on the emulators and on Cloud Run.
export function checkFirebaseSetup() {
  if (usingEmulator() || process.env.K_SERVICE) return;
  // CI must test with the memory store or the emulators, never the real project.
  if (process.env.CI) throw new Error('the Cloud Firebase server does not start in CI. Use "npm run start:demo" or the emulators.');
  const problems = [];
  if (!process.env.FIREBASE_PROJECT_ID) problems.push('FIREBASE_PROJECT_ID is not set (backend/.env)');
  const cred = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!cred) problems.push('GOOGLE_APPLICATION_CREDENTIALS is not set (backend/.env: path to the service account key file)');
  else if (!existsSync(cred)) problems.push(`the service account key file was not found at ${cred}`);
  if (problems.length) {
    throw new Error(`Firebase is not set up: ${problems.join('; ')}.
`
      + 'See README "Firebase Setup". For an offline demo without Firebase use "npm run start:demo".');
  }
}

// True when the Firebase Emulator Suite is in use (set by `firebase emulators:exec`).
export function usingEmulator() {
  return !!process.env.FIRESTORE_EMULATOR_HOST;
}

// Flag that confirms a script may use the real Firebase project.
export const CLOUD_FLAG = '--use-cloud-quota';

// Throws if a script would use the real Firebase project (free quota) without --use-cloud-quota.
// Fine on the emulators; never allowed in CI.
export function requireCloudPermission(what) {
  if (usingEmulator()) return;
  if (process.env.CI) throw new Error(`${what} would use the real Firebase project; not allowed in CI.`);
  // ORBY_CLOUD_CONFIRMED: set by a parent script that already asked.
  if (process.argv.includes(CLOUD_FLAG) || process.env.ORBY_CLOUD_CONFIRMED === '1') return;
  throw new Error(`${what} uses the REAL Firebase project and its free daily quota.
`
    + `Use the emulator version (see README "Testing"), or add "-- ${CLOUD_FLAG}" only when the team agreed to spend quota.`);
}

// Same check for command-line scripts: prints the reason and exits instead of throwing.
export function exitUnlessCloudAllowed(what) {
  try {
    requireCloudPermission(what);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
