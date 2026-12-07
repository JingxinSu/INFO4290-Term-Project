// backend/scripts/idToken.js
// Gets a Firebase ID token for a demo uid, without a password:
// a custom token is swapped for an ID token by Firebase Auth (or the Auth emulator).
// Used only by the check scripts in this folder. Call loadSettings() first.
import { readFileSync } from 'node:fs';
import { getFirebaseApp } from '../src/lib/firebaseAdmin.js';
import { BACKEND_DIR } from '../src/lib/settings.js';

// Web API key from mobile/.env (public by design). The Auth emulator accepts any key.
export function webApiKey() {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) return 'emulator-key';
  const env = readFileSync(`${BACKEND_DIR}/../mobile/.env`, 'utf8');
  const key = env.match(/^EXPO_PUBLIC_FIREBASE_API_KEY=(.*)$/m)?.[1]?.trim();
  if (!key) throw new Error('EXPO_PUBLIC_FIREBASE_API_KEY missing in mobile/.env');
  return key;
}

let signer;
// Auth client that can sign custom tokens.
async function getSigner() {
  const { getAuth } = await import('firebase-admin/auth');
  // The Auth emulator signs nothing, so the normal app is enough.
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST) return getAuth(await getFirebaseApp());
  // Real project: signing needs the key itself (a second app made from the key file).
  const { cert, initializeApp } = await import('firebase-admin/app');
  const key = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
  return getAuth(initializeApp({ credential: cert(key) }, 'token-signer'));
}

// ID token for uid.
export async function idTokenFor(uid) {
  signer ??= await getSigner();
  const custom = await signer.createCustomToken(uid);
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/` : 'https://';
  const r = await fetch(`${host}identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${webApiKey()}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`No ID token for ${uid}: ${JSON.stringify(j.error)}`);
  return j.idToken;
}
