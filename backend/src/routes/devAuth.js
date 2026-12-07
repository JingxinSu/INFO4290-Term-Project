// backend/src/routes/devAuth.js
// Password-less demo login. Only used when AUTH_MODE=dev.
import { Router } from 'express';
import { C } from '../domain/constants.js';
import { asyncHandler as h, badRequest } from '../lib/errors.js';
import { createProfile } from '../services/users.js';

// Routes under /dev-auth.
export function devAuthRouter(store) {
  const r = Router();

  // Demo accounts for the login screen.
  r.get('/accounts', h(async (_req, res) => {
    const [users, privs, roles] = await Promise.all([store.query(C.users, []), store.query(C.privateProfiles, []), store.query(C.adminRoles, [])]);
    const emails = new Map(privs.map((p) => [p.id, p.email]));
    const admins = new Set(roles.map((r) => r.id));
    res.json(users
      .filter((u) => u.demoAccount)
      .map((u) => ({ uid: u.id, nickname: u.nickname, avatar: u.avatar, email: emails.get(u.id), demoNote: u.demoNote ?? '', isAdmin: admins.has(u.id) })));
  }));

  // Sign in by email. Creates the account if it is new.
  r.post('/login', h(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw badRequest('invalid_email', 'Enter a valid email');
    const [existing] = await store.query(C.privateProfiles, [['email', '==', email]]);
    let uid = existing?.id;
    let created = false;
    if (!uid) {
      uid = `u_${store.newId().replace(/-/g, '').slice(0, 12)}`;
      await createProfile(store, uid, { nickname: req.body?.nickname || email.split('@')[0], email });
      created = true;
    }
    res.json({ uid, token: `dev:${uid}`, created });
  }));

  return r;
}
