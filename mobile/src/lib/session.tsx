// mobile/src/lib/session.tsx
// Login session: current user, sign in and sign out.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { api, setTokenProvider } from './api';
import { firebaseEnabled, firebaseIdToken, firebaseSignIn, firebaseSignOut } from './firebase';
import type { Me } from './types';

// loading: still checking a saved login.
type Status = 'loading' | 'signedOut' | 'signedIn';

// What screens get from useSession().
type Session = {
  status: Status;
  me: Me | null;
  authMode: 'firebase' | 'dev';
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
  const authMode: 'firebase' | 'dev' = firebaseEnabled ? 'firebase' : 'dev';
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  // Demo token, restored from storage on web.
  const [devToken, setDevToken] = useState<string | null>(() => storage.get());

  // Set during render so screens have a token on their first fetch.
  setTokenProvider(async () => (authMode === 'firebase' ? firebaseIdToken() : devToken));

  // Reloads my info. Any error means signed out.
  const refreshMe = useCallback(async () => {
    try {
      const next = await api.me();
      setMe(next);
      setStatus('signedIn');
      return next;
    } catch {
      setMe(null);
      setStatus('signedOut');
      return null;
    }
  }, []);

  useEffect(() => {
    // On start: restore a saved demo login, if any.
    if (status !== 'loading') return;
    if (authMode === 'dev' && devToken) refreshMe();
    else setStatus('signedOut');
  }, [authMode, devToken, refreshMe, status]);

  // Demo login by email.
  const signInDemo = useCallback(async (email: string, nickname?: string) => {
    const { token } = await api.devLogin(email, nickname);
    storage.set(token);
    setDevToken(token);
    // Use the new token right away (state updates later).
    setTokenProvider(async () => token);
    await refreshMe();
  }, [refreshMe]);

  // Firebase login, then create my profile if needed.
  const signInFirebase = useCallback(async (email: string, password: string, createAccount: boolean, nickname?: string) => {
    await firebaseSignIn(email, password, createAccount);
    const next = await api.bootstrap(nickname);
    setMe(next);
    setStatus('signedIn');
  }, []);

  // Clears the session.
  const signOut = useCallback(async () => {
    if (authMode === 'firebase') await firebaseSignOut();
    storage.set(null);
    setDevToken(null);
    setMe(null);
    setStatus('signedOut');
  }, [authMode]);

  const value = useMemo<Session>(() => ({
    status, me, authMode, refreshMe, setMe, signInDemo, signInFirebase, signOut,
  }), [status, me, authMode, refreshMe, signInDemo, signInFirebase, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// Gets the session in a screen.
export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}

// Loads data with loading and error state, plus reload().
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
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
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}
