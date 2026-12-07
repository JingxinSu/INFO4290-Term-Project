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
// realtime: the hub that tells other users' apps to reload (services/realtime.js).
export function apiRouter(store, realtime) {
  const r = Router();
  // Runs fn(uid, req) and sends the result as JSON.
  // after(uid, req, result): runs after success (live-update notices); never fails the request.
  const send = (fn, status = 200, after) => asyncHandler(async (req, res) => {
    const result = await fn(req.auth.uid, req);
    res.status(status).json(result);
    if (after && realtime) {
      try { after(req.auth.uid, req, result); } catch (e) { console.error('[realtime]', e); }
    }
  });
  // Live-update notices, run after a change succeeded. uid = the user who made the change.
  // The activity in the URL changed.
  const activityInUrl = (uid, req) => realtime.activityChanged(req.params.id, { actor: uid });
  // Friendship or block between me and the user in the URL changed.
  const meAndUserInUrl = (uid, req) => realtime.usersChanged([uid, req.params.uid], { actor: uid });
  // The other user in a friend request id "<fromUid>_<toUid>".
  const otherInRequest = (uid, id) => (id.startsWith(`${uid}_`) ? id.slice(uid.length + 1) : id.endsWith(`_${uid}`) ? id.slice(0, -(uid.length + 1)) : null);
  // Remembers which activities this user was shown, so later changes reach them.
  const shown = (fn) => async (uid, req) => {
    const out = await fn(uid, req);
    const list = out.activities ?? (out.created ? [...out.created, ...out.joined] : [out]);
    realtime?.remember(uid, list.map((a) => a.id));
    return out;
  };

  // Real-time stream (Server-Sent Events). Hints only; data still comes from the routes below.
  r.get('/events', (req, res) => {
    if (!realtime) return res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
    realtime.connect(req.auth.uid, req, res, { expiresAt: req.auth.expiresAt });
  });
  // Request body, or {} if missing.
  const body = (req) => req.body ?? {};

  // Profile and privacy
  r.post('/me/bootstrap', send((uid, req) => users.bootstrap(store, uid, req.auth.email, body(req))));
  r.get('/me', send((uid) => users.getMe(store, uid)));
  r.patch('/me/profile', send((uid, req) => users.updateProfile(store, uid, body(req))));
  // Open to New People changes who can see my Public activities.
  r.patch('/me/privacy', send((uid, req) => users.updatePrivacy(store, uid, body(req)), 200,
    (uid, req) => { if (body(req).openToNewPeople !== undefined) realtime.usersChanged([uid], { actor: uid }); }));
  r.put('/me/location', send((uid, req) => locations.updateMyLocation(store, uid, body(req))));
  r.delete('/me/location', send((uid) => locations.clearMyLocation(store, uid)));

  // Users and friends
  r.get('/users/search', send((uid, req) => users.searchUsers(store, uid, req.query.q)));
  r.get('/users/:uid', send((uid, req) => users.getUserProfile(store, uid, req.params.uid)));
  r.get('/friends', send((uid) => friends.listFriends(store, uid)));
  r.get('/friends/locations', send((uid) => locations.friendLocations(store, uid)));
  r.post('/friends/requests', send((uid, req) => friends.sendRequest(store, uid, body(req)), 201, (uid, req, result) => {
    const other = body(req).toUid;
    if (result.status === 'accepted') realtime.usersChanged([uid, other], { actor: uid });
    else realtime.friendsChanged([other], { actor: uid });
  }));
  // One route per action: accept, reject, cancel.
  for (const action of ['accept', 'reject', 'cancel']) {
    r.post(`/friends/requests/:id/${action}`, send((uid, req) => friends.respondToRequest(store, uid, req.params.id, action), 200, (uid, req) => {
      const other = otherInRequest(uid, req.params.id);
      if (action === 'accept') realtime.usersChanged([uid, other], { actor: uid });
      else realtime.friendsChanged([other], { actor: uid });
    }));
  }
  r.delete('/friends/:uid', send((uid, req) => friends.unfriend(store, uid, req.params.uid), 200, meAndUserInUrl));
  r.put('/location-shares/:friendUid', send((uid, req) => locations.setLocationShare(store, uid, req.params.friendUid, req.body?.enabled)));

  // Activities
  r.get('/activities', send(shown((uid, req) => activities.listActivities(store, uid, req.query))));
  r.get('/activities/mine', send(shown((uid) => activities.myActivities(store, uid))));
  r.post('/activities', send((uid, req) => activities.createActivity(store, uid, body(req)), 201, (uid, req, result) => realtime.activityChanged(result.id, { actor: uid })));
  r.get('/activities/:id', send(shown((uid, req) => activities.getActivity(store, uid, req.params.id))));
  r.patch('/activities/:id', send((uid, req) => activities.updateActivity(store, uid, req.params.id, body(req)), 200, activityInUrl));
  r.post('/activities/:id/cancel', send((uid, req) => activities.cancelActivity(store, uid, req.params.id), 200, activityInUrl));
  r.post('/activities/:id/join', send((uid, req) => activities.joinActivity(store, uid, req.params.id), 200, activityInUrl));
  // The person whose request was answered is told directly (they may not see the activity yet).
  r.post('/activities/:id/requests/:uid/:action(approve|decline)', send((uid, req) =>
    activities.respondJoinRequest(store, uid, req.params.id, req.params.uid, req.params.action), 200,
    (uid, req) => realtime.activityChanged(req.params.id, { actor: uid, involved: [req.params.uid] })));
  r.post('/activities/:id/leave', send((uid, req) => activities.leaveActivity(store, uid, req.params.id), 200, activityInUrl));

  // Safety
  r.post('/reports', send((uid, req) => safety.createReport(store, uid, body(req)), 201));
  r.get('/blocks', send((uid) => safety.listBlocks(store, uid)));
  r.post('/blocks/:uid', send((uid, req) => safety.blockUser(store, uid, req.params.uid), 200, meAndUserInUrl));
  r.delete('/blocks/:uid', send((uid, req) => safety.unblockUser(store, uid, req.params.uid), 200, meAndUserInUrl));

  // Moderation (admins only)
  r.get('/admin/reports', send((uid, req) => admin.listReports(store, uid, req.query)));
  r.post('/admin/reports/:id/resolve', send((uid, req) => admin.resolveReport(store, uid, req.params.id, body(req)), 200, (uid, req, result) => {
    if (result.action === 'hide_activity') realtime.activityChanged(result.target.id, { actor: uid });
    if (result.action === 'restrict_user') realtime.usersChanged([result.target.ownerId], { actor: uid });
  }));
  r.post('/admin/activities/:id/hidden', send((uid, req) => admin.setActivityHidden(store, uid, req.params.id, req.body?.hidden), 200, activityInUrl));
  r.post('/admin/users/:uid/restricted', send((uid, req) => admin.setUserRestricted(store, uid, req.params.uid, req.body?.restricted), 200,
    (uid, req) => realtime.usersChanged([req.params.uid], { actor: uid })));

  return r;
}
