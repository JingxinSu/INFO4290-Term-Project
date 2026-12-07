// backend/src/routes/api.js
// All /api routes. Each one calls a service.
import { Router } from 'express';
import { asyncHandler } from '../lib/errors.js';
import * as activities from '../services/activities.js';
import * as admin from '../services/admin.js';
import * as friends from '../services/friends.js';
import * as locations from '../services/locations.js';
import * as safety from '../services/safety.js';
import * as users from '../services/users.js';

// Every route here needs a signed-in user (req.auth.uid).
export function apiRouter(store) {
  const r = Router();
  // Runs fn(uid, req) and sends the result as JSON.
  const send = (fn, status = 200) => asyncHandler(async (req, res) => res.status(status).json(await fn(req.auth.uid, req)));
  // Request body, or {} if missing.
  const body = (req) => req.body ?? {};

  // Profile and privacy
  r.post('/me/bootstrap', send((uid, req) => users.bootstrap(store, uid, req.auth.email, body(req))));
  r.get('/me', send((uid) => users.getMe(store, uid)));
  r.patch('/me/profile', send((uid, req) => users.updateProfile(store, uid, body(req))));
  r.patch('/me/privacy', send((uid, req) => users.updatePrivacy(store, uid, body(req))));
  r.put('/me/location', send((uid, req) => locations.updateMyLocation(store, uid, body(req))));
  r.delete('/me/location', send((uid) => locations.clearMyLocation(store, uid)));

  // Users and friends
  r.get('/users/search', send((uid, req) => users.searchUsers(store, uid, req.query.q)));
  r.get('/users/:uid', send((uid, req) => users.getUserProfile(store, uid, req.params.uid)));
  r.get('/friends', send((uid) => friends.listFriends(store, uid)));
  r.get('/friends/locations', send((uid) => locations.friendLocations(store, uid)));
  r.post('/friends/requests', send((uid, req) => friends.sendRequest(store, uid, body(req)), 201));
  // One route per action: accept, reject, cancel.
  for (const action of ['accept', 'reject', 'cancel']) {
    r.post(`/friends/requests/:id/${action}`, send((uid, req) => friends.respondToRequest(store, uid, req.params.id, action)));
  }
  r.delete('/friends/:uid', send((uid, req) => friends.unfriend(store, uid, req.params.uid)));
  r.put('/location-shares/:friendUid', send((uid, req) => locations.setLocationShare(store, uid, req.params.friendUid, req.body?.enabled)));

  // Activities
  r.get('/activities', send((uid, req) => activities.listActivities(store, uid, req.query)));
  r.get('/activities/mine', send((uid) => activities.myActivities(store, uid)));
  r.post('/activities', send((uid, req) => activities.createActivity(store, uid, body(req)), 201));
  r.get('/activities/:id', send((uid, req) => activities.getActivity(store, uid, req.params.id)));
  r.patch('/activities/:id', send((uid, req) => activities.updateActivity(store, uid, req.params.id, body(req))));
  r.post('/activities/:id/cancel', send((uid, req) => activities.cancelActivity(store, uid, req.params.id)));
  r.post('/activities/:id/join', send((uid, req) => activities.joinActivity(store, uid, req.params.id)));
  r.post('/activities/:id/requests/:uid/:action(approve|decline)', send((uid, req) =>
    activities.respondJoinRequest(store, uid, req.params.id, req.params.uid, req.params.action)));
  r.post('/activities/:id/leave', send((uid, req) => activities.leaveActivity(store, uid, req.params.id)));

  // Safety
  r.post('/reports', send((uid, req) => safety.createReport(store, uid, body(req)), 201));
  r.get('/blocks', send((uid) => safety.listBlocks(store, uid)));
  r.post('/blocks/:uid', send((uid, req) => safety.blockUser(store, uid, req.params.uid)));
  r.delete('/blocks/:uid', send((uid, req) => safety.unblockUser(store, uid, req.params.uid)));

  // Moderation (admins only)
  r.get('/admin/reports', send((uid, req) => admin.listReports(store, uid, req.query)));
  r.post('/admin/reports/:id/resolve', send((uid, req) => admin.resolveReport(store, uid, req.params.id, body(req))));
  r.post('/admin/activities/:id/hidden', send((uid, req) => admin.setActivityHidden(store, uid, req.params.id, req.body?.hidden)));
  r.post('/admin/users/:uid/restricted', send((uid, req) => admin.setUserRestricted(store, uid, req.params.uid, req.body?.restricted)));

  return r;
}
