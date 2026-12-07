// mobile/src/lib/session.tsx
// Login session: current user, sign in and sign out.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, Platform } from 'react-native';
import { ApiError, api, setTokenProvider } from './api';
import { firebaseConfigured, firebaseDeleteNewAccount, firebaseIdToken, firebaseSignIn, firebaseSignOut, onFirebaseUser } from './firebase';
import { authErrorText, register } from './registration';
import { realtime } from './realtime';
import type { Me } from './types';

// loading: checking a saved login. unavailable: server cannot be used (`problem` says why).
// The app never switches to demo mode by itself.
type Status = 'loading' | 'unavailable' | 'signedOut' | 'signedIn';

// Demo build (`npm run start:demo`, sets EXPO_PUBLIC_ORBY_DEMO=1): password-less demo accounts.
// Every other build uses Firebase.
export const DEMO_BUILD = process.env.EXPO_PUBLIC_ORBY_DEMO === '1';
const AUTH_MODE: 'firebase' | 'dev' = DEMO_BUILD ? 'dev' : 'firebase';
const SERVER_DEMO = 'The Orby server is running in demo mode, so Firebase accounts cannot be used. Start the normal server with "npm start" in backend/.';

// What screens get from useSession().
type Session = {
  status: Status;
  me: Me | null;
  authMode: 'firebase' | 'dev';
  // Why the app cannot be used right now (status 'unavailable'), and a way to try again.
  problem: string | null;
  retry: () => void;
  refreshMe: () => Promise<Me | null>;
  setMe: (me: Me) => void;
  signInDemo: (email: string, nickname?: string) => Promise<void>;
  signInFirebase: (email: string, password: string, createAccount: boolean, nickname?: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);
const TOKEN_KEY = 'orby.devToken';

// Keeps the demo token in localStorage (web only).
const storage = {
  get: () => { try { return Platform.OS === 'web' ? globalThis.localStorage?.getItem(TOKEN_KEY) ?? null : null; } catch { return null; } },
  set: (v: string | null) => {
    try {
      if (Platform.OS !== 'web') return;
      if (v) globalThis.localStorage?.setItem(TOKEN_KEY, v); else globalThis.localStorage?.removeItem(TOKEN_KEY);
    } catch { /* storage unavailable */ }
  },
};

// Holds the session for the whole app.
export function SessionProvider({ children }: { children: ReactNode }) {
  const [modeKnown, setModeKnown] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Bumped by retry() to check the server again.
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  // Demo token, restored from storage on web.
  const [devToken, setDevToken] = useState<string | null>(() => storage.get());
  // True while signInFirebase runs, so the listener does not race it.
  const signingIn = useRef(false);

  // Set during render so screens have a token on their first fetch.
  setTokenProvider(async (force) => (AUTH_MODE === 'firebase' ? firebaseIdToken(force) : devToken));

  // The server cannot be used: show why (login screen), never fall back to demo mode.
  const fail = useCallback((message: string) => { setProblem(message); setStatus('unavailable'); }, []);

  // Reloads my info. A rejected login means signed out; a network error keeps the session
  // (screens show their own "cannot reach the server" message and try again later).
  const refreshMe = useCallback(async () => {
    try {
      const next = await api.me();
      setMe(next);
      setStatus('signedIn');
      return next;
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) return null;
      setMe(null);
      setStatus('signedOut');
      return null;
    }
  }, []);

  // On start (and on retry): the app must be set up, and the server reachable and in the same mode.
  useEffect(() => {
    if (AUTH_MODE === 'firebase' && !firebaseConfigured) {
      fail('This app build has no Firebase settings (mobile/.env: EXPO_PUBLIC_FIREBASE_*). See README "Firebase Setup".');
      return;
    }
    let live = true;
    api.health()
      .then((h) => {
        if (!live) return;
        if (h.authMode === AUTH_MODE) { setModeKnown(true); return; }
        fail(DEMO_BUILD ? 'This development build expects the demo server ("npm run start:demo" in backend/), but the server uses Firebase.' : SERVER_DEMO);
      })
      .catch((e) => { if (live) fail(e instanceof Error ? e.message : String(e)); });
    return () => { live = false; };
  }, [attempt, fail]);

  // Checks the server again (Retry button).
  const retry = useCallback(() => {
    setModeKnown(false);
    setStatus('loading');
    setAttempt((n) => n + 1);
  }, []);

  // Demo login: restore a saved token, if any.
  useEffect(() => {
    if (!modeKnown || AUTH_MODE !== 'dev' || status !== 'loading') return;
    if (devToken) refreshMe();
    else setStatus('signedOut');
  }, [modeKnown, devToken, refreshMe, status]);

  // Firebase login: Firebase restores the saved login, then tells us who is signed in.
  useEffect(() => {
    if (!modeKnown || AUTH_MODE !== 'firebase') return;
    return onFirebaseUser(async (user) => {
      if (signingIn.current) return;
      if (!user) { setMe(null); setStatus('signedOut'); return; }
      try {
        // Makes my profile if missing, then loads it.
        setMe(await api.bootstrap());
        setStatus('signedIn');
      } catch (e) {
        // Server gone: say so (keep the login for Retry). Otherwise signed out.
        if (e instanceof ApiError && e.status === 0) return fail(e.message);
        setMe(null);
        setStatus('signedOut');
      }
    });
  }, [modeKnown, fail]);

  // Live updates: only while signed in and the app is on screen.
  useEffect(() => {
    if (status !== 'signedIn') { realtime.stop({ forget: true }); return; }
    const sync = () => (AppState.currentState === 'active' ? realtime.start() : realtime.stop());
    sync();
    const sub = AppState.addEventListener('change', sync);
    return () => { sub.remove(); realtime.stop(); };
  }, [status]);

  // Demo login by email.
  const signInDemo = useCallback(async (email: string, nickname?: string) => {
    const { token } = await api.devLogin(email, nickname);
    storage.set(token);
    setDevToken(token);
    // Use the new token right away (state updates later).
    setTokenProvider(async () => token);
    await refreshMe();
  }, [refreshMe]);

  // Firebase sign-up (createAccount) or sign-in, then load my profile.
  const signInFirebase = useCallback(async (email: string, password: string, createAccount: boolean, nickname?: string) => {
    signingIn.current = true; // the Firebase listener waits until we are done
    try {
      if (createAccount) {
        // Sign-up steps are in registration.ts.
        const { me: next } = await register({ email, password, nickname }, {
          health: api.health,
          ready: api.ready,
          createAccount: (e, p) => firebaseSignIn(e, p, true),
          signIn: (e, p) => firebaseSignIn(e, p, false),
          signOut: firebaseSignOut,
          deleteAccount: firebaseDeleteNewAccount,
          bootstrap: api.bootstrap,
        });
        setMe(next);
        setStatus('signedIn');
        return;
      }
      // Sign-in: the server must be in Firebase mode.
      if ((await api.health()).authMode !== 'firebase') throw new Error(SERVER_DEMO);
      await firebaseSignIn(email, password, false).catch((e) => { throw new Error(authErrorText(e)); });
      try {
        // Also makes a missing profile (safe to repeat).
        const next = await api.bootstrap();
        setMe(next);
        setStatus('signedIn');
      } catch (e) {
        await firebaseSignOut().catch(() => {}); // do not stay half signed in
        throw e;
      }
    } finally {
      signingIn.current = false;
    }
  }, []);

  // Clears the session.
  const signOut = useCallback(async () => {
    if (AUTH_MODE === 'firebase') await firebaseSignOut();
    storage.set(null);
    setDevToken(null);
    setMe(null);
    setStatus('signedOut');
  }, []);

  const value = useMemo<Session>(() => ({
    status, me, authMode: AUTH_MODE, problem, retry, refreshMe, setMe, signInDemo, signInFirebase, signOut,
  }), [status, me, problem, retry, refreshMe, signInDemo, signInFirebase, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// Gets the session in a screen.
export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

// Loads data with loading/error state and reload(). Waits for the login to be restored.
// onFocus: load each time the screen is shown instead of once.
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], { onFocus = false } = {}) {
  const { status } = useSession();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (status !== 'signedIn') return;
    setLoading(true);
    try {
      setData(await fn());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, ...deps]);
  useEffect(() => { if (!onFocus) reload(); }, [reload, onFocus]);
  useFocusEffect(useCallback(() => { if (onFocus) reload(); }, [reload, onFocus]));
  return { data, error, loading, reload, setData };
}
