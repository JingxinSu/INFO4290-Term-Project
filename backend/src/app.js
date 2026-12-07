// backend/src/app.js
// Builds the Express app: middleware, routes and error handling.
import cors from 'cors';
import express from 'express';
import { authMiddleware } from './lib/auth.js';
import { HttpError } from './lib/errors.js';
import { createReadiness } from './lib/readiness.js';
import { apiRouter } from './routes/api.js';
import { devAuthRouter } from './routes/devAuth.js';
import { createRealtimeHub } from './services/realtime.js';

// Creates the app. realtime: false = no live updates (the app polls).
// checkAuth: optional check that sign-ins work (for /health/ready).
export function createApp({ store, verifyToken, authMode, realtime = true, checkAuth }) {
  const app = express();
  // Live-update hub; on app.locals so the server and tests can close it.
  const hub = realtime ? createRealtimeHub(store) : null;
  app.locals.realtime = hub;
  app.disable('x-powered-by');
  app.use(cors()); // allow the app from any origin
  app.use(express.json({ limit: '100kb' })); // JSON bodies up to 100 KB

  // Is the server up, and in which mode?
  app.get('/health', (_req, res) => res.json({ ok: true, store: store.kind, authMode }));

  // Can the server create profiles now? The app asks before sign-up.
  const readiness = createReadiness(store, checkAuth);
  app.get('/health/ready', async (_req, res) => {
    const error = await readiness();
    if (!error) return res.json({ ok: true, ready: true });
    const r = errorResponse(error);
    res.status(r.status === 500 ? 503 : r.status).json({ ok: false, ready: false, error: r.error });
  });

  // Demo login, demo mode only.
  if (authMode === 'dev') app.use('/dev-auth', devAuthRouter(store));
  // Every /api route needs a valid token.
  app.use('/api', authMiddleware(verifyToken), apiRouter(store, hub));

  // Unknown route.
  app.use((_req, _res, next) => next(new HttpError(404, 'not_found', 'Route not found')));
  // All errors end here.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const r = errorResponse(err);
    res.status(r.status).json({ error: r.error });
  });
  return app;
}

// Turns an error into { status, error } for the app. Never sends secrets.
export function errorResponse(err) {
  // profileWritten: false = a failed sign-up saved nothing (see users.bootstrap).
  const extra = err?.profileWritten === false ? { profileWritten: false } : {};
  if (err instanceof HttpError) return { status: err.status, error: { code: err.code, message: err.message, ...extra } };
  if (err?.type === 'entity.parse.failed') return { status: 400, error: { code: 'invalid_json', message: 'Malformed JSON body' } };
  console.error(err);
  // Firestore errors (gRPC codes) that we can explain.
  const known = {
    8: ['quota_exceeded', 'The free daily Firestore quota is used up. Orby works again after it resets (midnight Pacific time).'],
    7: ['server_credentials', 'The server cannot use Firebase: its key was refused. Check backend/.env and the key file.'],
    16: ['server_credentials', 'The server cannot use Firebase: its key was refused. Check backend/.env and the key file.'],
    14: ['firestore_unavailable', 'The server cannot reach Firestore right now. Please try again.'],
    4: ['firestore_unavailable', 'The server cannot reach Firestore right now. Please try again.'],
  }[err?.code];
  if (known) return { status: 503, error: { code: known[0], message: known[1], ...extra } };
  return { status: 500, error: { code: 'internal', message: 'Something went wrong on the server. Please try again.', ...extra } };
}
