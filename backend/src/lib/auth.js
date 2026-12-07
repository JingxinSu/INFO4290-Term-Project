// backend/src/lib/auth.js
// Checks the Bearer token and sets req.auth = { uid, email }.
import { unauthorized } from './errors.js';
import { getFirebaseApp } from './firebaseAdmin.js';

// Returns a function that turns a token into { uid, email }.
export function createAuthVerifier(mode) {
  // Firebase mode: verify the ID token (also checks if it was revoked).
  if (mode === 'firebase') {
    return async (token) => {
      const { getAuth } = await import('firebase-admin/auth');
      const decoded = await getAuth(await getFirebaseApp()).verifyIdToken(token, true);
      return { uid: decoded.uid, email: decoded.email ?? null };
    };
  }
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
    } catch {
      next(unauthorized('Invalid or expired token'));
    }
  };
}
