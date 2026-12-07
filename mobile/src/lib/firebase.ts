// mobile/src/lib/firebase.ts
// Firebase sign-in. On only when EXPO_PUBLIC_FIREBASE_API_KEY is set; otherwise demo login.
import { getApps, initializeApp } from 'firebase/app';
import { createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, type Auth } from 'firebase/auth';

// Firebase settings from environment variables.
const config = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

export const firebaseEnabled = !!config.apiKey;

// Created on first use.
let auth: Auth | null = null;
// Creates the Firebase app and auth once.
function getFirebaseAuth() {
  if (!firebaseEnabled) throw new Error('Firebase is not configured');
  if (!auth) auth = getAuth(getApps()[0] ?? initializeApp(config));
  return auth;
}

// Signs in, or creates a new account.
export async function firebaseSignIn(email: string, password: string, createAccount: boolean) {
  const a = getFirebaseAuth();
  const cred = createAccount ? await createUserWithEmailAndPassword(a, email, password) : await signInWithEmailAndPassword(a, email, password);
  return cred.user;
}

// Current user's ID token, or null.
export async function firebaseIdToken() {
  return auth?.currentUser ? auth.currentUser.getIdToken() : null;
}

// Signs out of Firebase.
export async function firebaseSignOut() {
  if (auth) await signOut(auth);
}
