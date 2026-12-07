// backend/src/lib/auth.js
// Checks the Bearer token and sets req.auth = { uid, email }.
import { HttpError, unauthorized } from './errors.js';
import { getFirebaseApp } from './firebaseAdmin.js';

// Returns a function that turns a token into { uid, email }.
export function createAuthVerifier(mode) {
  // Firebase mode: verify the ID token (also checks if it was revoked).
  if (mode === 'firebase') {
    return async (token) => {
      const { getAuth } = await import('firebase-admin/auth');
      let decoded;
      try {
        decoded = await getAuth(await getFirebaseApp()).verifyIdToken(token, true);
      } catch (e) {
        // Bad token: 401. Firebase down or key refused: 503 (not the user's fault).
        if (TOKEN_PROBLEMS.has(e?.code)) throw unauthorized('Invalid or expired token');
        console.error('Token check failed:', e?.code ?? '', e?.message ?? e);
        throw authUnavailable();
      }
      // expiresAt: when the token expires (real-time streams close then).
      return { uid: decoded.uid, email: decoded.email ?? null, expiresAt: decoded.exp * 1000 };
    };
  }
  if (mode !== 'dev') throw new Error(`Unknown auth mode "${mode}"`);
  // Dev mode: the token is "dev:<uid>". Local demo only.
  return async (token) => {
    if (!token.startsWith('dev:') || token.length < 5) throw new Error('Malformed dev token');
    return { uid: token.slice(4), email: null };
  };
}

// Express middleware: 401 unless there is a valid Bearer token.
export function authMiddleware(verify) {
  return async (req, _res, next) => {
    const [scheme, token] = (req.get('authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) return next(unauthorized());
    try {
      req.auth = await verify(token);
      next();
    } catch (e) {
      // 401/503 from above pass through; anything else is a bad token.
      next(e instanceof HttpError ? e : unauthorized('Invalid or expired token'));
    }
  };
}

// Firebase errors that mean the token is bad.
const TOKEN_PROBLEMS = new Set([
  'auth/id-token-expired', 'auth/id-token-revoked', 'auth/argument-error', 'auth/invalid-argument',
  'auth/invalid-id-token', 'auth/user-disabled', 'auth/user-not-found', 'auth/project-not-found',
]);

// 503: we cannot check sign-ins right now.
const authUnavailable = () => new HttpError(503, 'auth_unavailable', 'The server cannot check sign-ins right now. Please try again in a moment.');

// For /health/ready: throws if Firebase Authentication does not work.
// Looks up a user that does not exist; "not found" means it works.
export function createAuthProbe(mode) {
  if (mode !== 'firebase') return undefined;
  return async () => {
    const { getAuth } = await import('firebase-admin/auth');
    try {
      await getAuth(await getFirebaseApp()).getUser('orby-readiness-check');
    } catch (e) {
      if (e?.code === 'auth/user-not-found') return;
      console.error('Firebase Authentication check failed:', e?.code ?? '', e?.message ?? e);
      throw authUnavailable();
    }
  };
}
