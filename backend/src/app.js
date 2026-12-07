// backend/src/app.js
// Builds the Express app: middleware, routes and error handling.
import cors from 'cors';
import express from 'express';
import { authMiddleware } from './lib/auth.js';
import { HttpError } from './lib/errors.js';
import { apiRouter } from './routes/api.js';
import { devAuthRouter } from './routes/devAuth.js';

// Creates the app with a store and a token checker.
export function createApp({ store, verifyToken, authMode }) {
  const app = express();
  app.disable('x-powered-by');
  // Allow requests from the app (any origin).
  app.use(cors());
  // Parse JSON bodies (max 100 KB).
  app.use(express.json({ limit: '100kb' }));

  // Health check.
  app.get('/health', (_req, res) => res.json({ ok: true, store: store.kind, authMode }));
  // Demo login, dev mode only.
  if (authMode === 'dev') app.use('/dev-auth', devAuthRouter(store));
  // All /api routes need a valid token.
  app.use('/api', authMiddleware(verifyToken), apiRouter(store));

  // Unknown route: 404.
  app.use((_req, _res, next) => next(new HttpError(404, 'not_found', 'Route not found')));
  // Error handler: known errors keep their status, others become 500.
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'invalid_json', message: 'Malformed JSON body' } });
    console.error(err);
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong' } });
  });
  return app;
}
