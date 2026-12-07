// mobile/src/lib/firebase.ts
// Firebase sign-in. Used when the backend runs with AUTH_MODE=firebase.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApps, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, getAuth, initializeAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
  type Auth, type Persistence, type User,
} from 'firebase/auth';
import { Platform } from 'react-native';

// Optional: Auth emulator address (e.g. http://192.168.1.20:9099) for local testing.
// With it, sign-in never reaches the real project and uses the "demo-orby" project id.
const authEmulator = process.env.EXPO_PUBLIC_FIREBASE_AUTH_EMULATOR;

// Firebase Web App settings from mobile/.env.
const config = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: authEmulator ? 'demo-orby' : process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

// True when mobile/.env has the Firebase settings.
export const firebaseConfigured = !!config.apiKey;

// Created on first use.
let auth: Auth | null = null;

// Creates the Firebase app and auth once. The login is kept between app starts.
function getFirebaseAuth() {
  if (!firebaseConfigured) throw new Error('Firebase is not configured: add EXPO_PUBLIC_FIREBASE_* to mobile/.env');
  if (auth) return auth;
  const app = getApps()[0] ?? initializeApp(config);
  if (Platform.OS === 'web') {
    // Web: Firebase keeps the login in the browser by default.
    auth = getAuth(app);
  } else {
    // Native: keep the login in AsyncStorage. This export only exists in the React Native build.
    const { getReactNativePersistence } = require('firebase/auth') as { getReactNativePersistence: (s: typeof AsyncStorage) => Persistence };
    auth = initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  }
  if (authEmulator) connectAuthEmulator(auth, authEmulator, { disableWarnings: true });
  return auth;
}

// Calls fn with the signed-in user (or null) now and after every change. Returns unsubscribe.
export function onFirebaseUser(fn: (user: User | null) => void) {
  return onAuthStateChanged(getFirebaseAuth(), fn);
}

// Signs in, or creates a new account.
export async function firebaseSignIn(email: string, password: string, createAccount: boolean) {
  const a = getFirebaseAuth();
  const cred = createAccount ? await createUserWithEmailAndPassword(a, email, password) : await signInWithEmailAndPassword(a, email, password);
  return cred.user;
}

// Current user's ID token (refreshed when needed), or null.
// force: ask Firebase for a new token even if the cached one has not expired.
export async function firebaseIdToken(force = false) {
  return auth?.currentUser ? auth.currentUser.getIdToken(force) : null;
}

// Signs out of Firebase.
export async function firebaseSignOut() {
  if (auth) await signOut(auth);
}

// Deletes the account a failed sign-up just made (only if the uid matches).
export async function firebaseDeleteNewAccount(uid: string) {
  const user = auth?.currentUser;
  if (!user || user.uid !== uid) throw new Error('Not the account that was just created');
  await deleteUser(user);
}
