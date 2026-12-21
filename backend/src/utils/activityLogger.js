import { ActivityLog } from '../models/ActivityLog.js';

/**
 * Records a genuine operational event for the Admin Dashboard recent activity feed.
 * Never throws or blocks the primary API operation.
 */
export async function recordActivity({
  actor = null,
  actorId = null,
  actorName = 'System',
  action,
  entityType,
  entityId = null,
  entityName = '',
  details = '',
}) {
  try {
    await ActivityLog.create({
      actorId: actor?._id || actorId || null,
      actorName: actor?.name || actorName || 'System',
      action,
      entityType,
      entityId: entityId ? String(entityId) : null,
      entityName: String(entityName || '').slice(0, 200),
      details: String(details || '').slice(0, 400),
    });
  } catch {
    // Activity logging is best-effort and must never break API operations
  }
}
