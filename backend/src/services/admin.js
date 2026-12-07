// backend/src/services/admin.js
// Moderation tools for admins. Every action is logged.
import { C } from '../domain/constants.js';
import { forbidden, notFound } from '../lib/errors.js';
import { optionalString, requireEnum } from '../lib/validate.js';
import { audit, isAdmin, publicProfile } from './social.js';

// Throws 403 unless uid is an admin.
async function requireAdmin(store, uid) {
  if (!(await isAdmin(store, uid))) throw forbidden('admin_only', 'Administrator role required');
}

// Reports with a status, newest first, with names and titles.
export async function listReports(store, uid, { status = 'open' } = {}) {
  await requireAdmin(store, uid);
  requireEnum(status, 'status', ['open', 'resolved', 'dismissed']);
  const reports = await store.query(C.reports, [['status', '==', status]]);
  const userIds = [...new Set(reports.flatMap((r) => [r.reporterId, r.targetOwnerId]))];
  const users = new Map((await store.getMany(C.users, userIds)).filter(Boolean).map((u) => [u.id, u]));
  const activities = new Map(
    (await store.getMany(C.activities, reports.filter((r) => r.targetType === 'activity').map((r) => r.targetId)))
      .filter(Boolean).map((a) => [a.id, a]),
  );
  return reports
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => {
      const a = activities.get(r.targetId);
      const owner = users.get(r.targetOwnerId);
      return {
        ...r,
        reporter: publicProfile(users.get(r.reporterId)),
        targetUser: owner ? { ...publicProfile(owner), restricted: !!owner.restricted } : null,
        targetActivity: a ? { id: a.id, title: a.title, hidden: !!a.hidden, status: a.status } : null,
      };
    });
}

// Closes a report: dismiss it, hide the activity, or restrict the user.
export async function resolveReport(store, uid, reportId, body) {
  await requireAdmin(store, uid);
  const action = requireEnum(body.action, 'action', ['dismiss', 'hide_activity', 'restrict_user']);
  const note = optionalString(body.note, 'note', { max: 300 }) ?? '';
  const report = await store.get(C.reports, reportId);
  if (!report) throw notFound('Report not found');

  if (action === 'hide_activity') {
    if (report.targetType !== 'activity') throw forbidden('invalid_action', 'Only activity reports can hide an activity');
    await store.update(C.activities, report.targetId, { hidden: true, updatedAt: new Date().toISOString() });
  }
  if (action === 'restrict_user') {
    await store.update(C.users, report.targetOwnerId, { restricted: true });
    await store.update(C.privateProfiles, report.targetOwnerId, { openToNewPeople: false });
  }
  const status = action === 'dismiss' ? 'dismissed' : 'resolved';
  await store.update(C.reports, reportId, { status, resolution: { action, note, by: uid, at: new Date().toISOString() } });
  await audit(store, uid, `report.${action}`, { reportId, targetType: report.targetType, targetId: report.targetId });
  // target: lets the real-time hub tell affected users (admin-only response).
  return { id: reportId, status, action, target: { type: report.targetType, id: report.targetId, ownerId: report.targetOwnerId } };
}

// Hides or shows an activity.
export async function setActivityHidden(store, uid, activityId, hidden) {
  await requireAdmin(store, uid);
  if (!(await store.get(C.activities, activityId))) throw notFound('Activity not found');
  await store.update(C.activities, activityId, { hidden: !!hidden });
  await audit(store, uid, hidden ? 'activity.hide' : 'activity.unhide', { activityId });
  return { id: activityId, hidden: !!hidden };
}

// Restricts or unrestricts a user.
export async function setUserRestricted(store, uid, targetUid, restricted) {
  await requireAdmin(store, uid);
  if (!(await store.get(C.users, targetUid))) throw notFound('User not found');
  await store.update(C.users, targetUid, { restricted: !!restricted });
  await audit(store, uid, restricted ? 'user.restrict' : 'user.unrestrict', { targetUid });
  return { uid: targetUid, restricted: !!restricted };
}
