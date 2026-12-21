import { Content } from '../models/Content.js';
import { Screen } from '../models/Screen.js';
import { Playlist } from '../models/Playlist.js';
import { ActivityLog } from '../models/ActivityLog.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { computeEffectiveDeviceStatus } from '../services/pairingService.js';
import { getFileUrl } from '../services/storageService.js';

export async function getDashboardSummary(req, res, next) {
  try {
    const isSuperAdmin = req.admin.role === 'superadmin';
    const contentFilter = isSuperAdmin
      ? { deletionStatus: { $ne: 'pending_storage_delete' } }
      : { uploadedBy: req.admin._id, deletionStatus: { $ne: 'pending_storage_delete' } };
    const resourceFilter = isSuperAdmin ? {} : { createdBy: req.admin._id };
    const activityFilter = isSuperAdmin ? {} : { actorId: req.admin._id };

    const [
      totalContent,
      totalImages,
      totalVideos,
      screens,
      allPlaylists,
      recentContentDocs,
      recentPlaylistDocs,
      recentActivityDocs,
    ] = await Promise.all([
      Content.countDocuments(contentFilter),
      Content.countDocuments({ ...contentFilter, fileType: 'image' }),
      Content.countDocuments({ ...contentFilter, fileType: 'video' }),
      Screen.find(resourceFilter)
        .populate('assignedPlaylist', 'name')
        .select('screenName orientation resolution pairingStatus deviceStatus lastSeen assignedPlaylist')
        .sort({ updatedAt: -1 }),
      Playlist.find(resourceFilter).select('assignedScreens items'),
      Content.find(contentFilter)
        .sort({ createdAt: -1 })
        .limit(5)
        .select('title fileName fileType fileSize duration orientation storageKey thumbnailUrl createdAt'),
      Playlist.find(resourceFilter)
        .sort({ updatedAt: -1 })
        .limit(5)
        .select('name items assignedScreens updatedAt createdAt'),
      ActivityLog.find(activityFilter).sort({ createdAt: -1 }).limit(10),
    ]);

    let onlineScreens = 0;
    let offlineScreens = 0;
    let pairedScreens = 0;
    let pendingScreens = 0;
    let revokedScreens = 0;

    const screenSummaries = screens.map((scr) => {
      const effectiveStatus =
        scr.pairingStatus === 'verified' ? computeEffectiveDeviceStatus(scr) : 'offline';

      if (scr.pairingStatus === 'verified') {
        pairedScreens += 1;
        if (effectiveStatus === 'online') {
          onlineScreens += 1;
        } else {
          offlineScreens += 1;
        }
      } else if (scr.pairingStatus === 'pending') {
        pendingScreens += 1;
        offlineScreens += 1;
      } else if (scr.pairingStatus === 'revoked') {
        revokedScreens += 1;
        offlineScreens += 1;
      }

      return {
        id: String(scr._id),
        screenName: scr.screenName,
        orientation: scr.orientation || 'landscape',
        resolution: scr.resolution || (scr.orientation === 'portrait' ? '1080 x 1920' : '1920 x 1080'),
        pairingStatus: scr.pairingStatus,
        deviceStatus: effectiveStatus,
        lastSeen: scr.lastSeen ? scr.lastSeen.toISOString() : null,
        assignedPlaylistName:
          scr.assignedPlaylist && typeof scr.assignedPlaylist === 'object'
            ? scr.assignedPlaylist.name || null
            : null,
      };
    });

    const activePlaylists = allPlaylists.filter(
      (pl) => (pl.assignedScreens?.length || 0) > 0 && (pl.items?.length || 0) > 0
    ).length;

    const recentContent = await Promise.all(
      recentContentDocs.map(async (item) => {
        const resolvedUrl = item.storageKey ? await getFileUrl(item.storageKey) : '';
        return {
          id: String(item._id),
          title: item.title,
          fileName: item.fileName,
          fileType: item.fileType,
          fileSize: item.fileSize,
          duration: item.duration,
          orientation: item.orientation || 'landscape',
          thumbnailUrl: item.fileType === 'image' ? resolvedUrl : '',
          createdAt: item.createdAt,
        };
      })
    );

    const recentPlaylists = recentPlaylistDocs.map((pl) => ({
      id: String(pl._id),
      name: pl.name,
      itemCount: pl.items?.length || 0,
      totalDuration: (pl.items || []).reduce((sum, i) => sum + (i.duration || 0), 0),
      assignedScreenCount: pl.assignedScreens?.length || 0,
      updatedAt: pl.updatedAt,
      createdAt: pl.createdAt,
    }));

    const recentActivity = recentActivityDocs.map((log) => ({
      id: String(log._id),
      actorName: log.actorName,
      action: log.action,
      entityType: log.entityType,
      entityId: log.entityId,
      entityName: log.entityName,
      details: log.details,
      createdAt: log.createdAt,
    }));

    return sendSuccess(res, 200, {
      totalContent,
      totalImages,
      totalVideos,
      totalScreens: screens.length,
      onlineScreens,
      offlineScreens,
      pairedScreens,
      pendingScreens,
      revokedScreens,
      totalPlaylists: allPlaylists.length,
      activePlaylists,
      recentContent,
      recentPlaylists,
      recentActivity,
      screens: screenSummaries.slice(0, 20),
    });
  } catch (error) {
    next(error);
  }
}
