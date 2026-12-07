// backend/src/services/safety.js
// Reports and blocks.
import { C } from '../domain/constants.js';
import { badRequest, notFound } from '../lib/errors.js';
import { optionalString, requireEnum, requireString } from '../lib/validate.js';
import { removeFriendship } from './friends.js';
import { publicProfile } from './social.js';

// Allowed report reasons.
export const REPORT_REASONS = ['spam', 'harassment', 'unsafe', 'inappropriate', 'fake', 'other'];

// Saves a report about an activity or a user.
export async function createReport(store, uid, body) {
  const targetType = requireEnum(body.targetType, 'targetType', ['activity', 'user']);
  const targetId = requireString(body.targetId, 'targetId', { max: 128 });
  const reason = requireEnum(body.reason, 'reason', REPORT_REASONS);
  const target = await store.get(targetType === 'activity' ? C.activities : C.users, targetId);
  if (!target) throw notFound('Report target not found');
  if (targetType === 'user' && targetId === uid) throw badRequest('self_report', 'You cannot report yourself');
  const id = await store.add(C.reports, {
    reporterId: uid,
    targetType,
    targetId,
    targetOwnerId: targetType === 'activity' ? target.ownerId : targetId,
    reason,
    details: optionalString(body.details, 'details', { max: 500 }) ?? '',
    status: 'open',
    createdAt: new Date().toISOString(),
  });
  return { id, status: 'open' };
}

// Blocking also removes the friendship.
export async function blockUser(store, uid, otherUid) {
  if (otherUid === uid) throw badRequest('self_block', 'You cannot block yourself');
  if (!(await store.get(C.users, otherUid))) throw notFound('User not found');
  await store.set(C.blocks, `${uid}_${otherUid}`, { blockerId: uid, blockedId: otherUid, createdAt: new Date().toISOString() });
  await removeFriendship(store, uid, otherUid);
  return { blocked: true };
}

// Removes my block on another user.
export async function unblockUser(store, uid, otherUid) {
  await store.delete(C.blocks, `${uid}_${otherUid}`);
  return { blocked: false };
}

// Users I have blocked.
export async function listBlocks(store, uid) {
  const rows = await store.query(C.blocks, [['blockerId', '==', uid]]);
  const users = await store.getMany(C.users, rows.map((r) => r.blockedId));
  return users.filter(Boolean).map(publicProfile);
}
