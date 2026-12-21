import { apiClient } from './api';
import { Playlist, PlaylistItem, ScreenOrientation } from '../types';

interface BackendPlaylistItem {
  id: string;
  contentId: string;
  fileName: string;
  fileType: 'image' | 'video';
  fileUrl: string;
  thumbnailUrl?: string;
  orientation?: ScreenOrientation;
  duration: number | null;
  durationExact?: number | null;
  durationDetected?: boolean;
  order: number;
}

interface BackendPlaylist {
  id: string;
  name: string;
  description?: string;
  items: BackendPlaylistItem[];
  totalDuration: number;
  assignedScreens: Array<
    | {
        id: string;
        screenName?: string;
        pairingStatus?: string;
        deviceStatus?: string;
      }
    | string
  >;
  createdAt?: string;
  updatedAt: string;
}

export function mapBackendPlaylist(p: BackendPlaylist): Playlist {
  const assignedScreenIds = (p.assignedScreens || []).map((s) =>
    typeof s === 'string' ? s : s.id
  );
  const assignedScreens = (p.assignedScreens || [])
    .filter((s): s is { id: string; screenName?: string; pairingStatus?: string; deviceStatus?: string } => typeof s === 'object' && Boolean(s?.id))
    .map((s) => ({
      id: s.id,
      screenName: s.screenName || 'Screen',
      pairingStatus: s.pairingStatus,
      deviceStatus: s.deviceStatus,
    }));

  return {
    id: p.id,
    name: p.name,
    description: p.description || '',
    screenId: assignedScreenIds[0],
    assignedScreenIds,
    assignedScreens,
    totalDuration: p.totalDuration,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    items: (p.items || []).map((item) => ({
      id: item.id,
      mediaAssetId: item.contentId,
      filename: item.fileName,
      type: item.fileType,
      url: item.fileUrl,
      thumbnailUrl: item.thumbnailUrl || (item.fileType === 'image' ? item.fileUrl : ''),
      orientation: item.orientation || 'landscape',
      durationSeconds:
        typeof item.duration === 'number' && item.duration > 0
          ? item.duration
          : item.fileType === 'image'
          ? 10
          : null,
      durationExact: item.durationExact ?? null,
      durationDetected: Boolean(item.durationDetected),
      order: item.order,
    })),
  };
}

export async function fetchPlaylistsList(): Promise<Playlist[]> {
  const response = await apiClient.get('/playlists');
  const { playlists } = response.data.data as { playlists: BackendPlaylist[] };
  return playlists.map(mapBackendPlaylist);
}

export async function fetchPlaylistById(id: string): Promise<Playlist> {
  const response = await apiClient.get(`/playlists/${encodeURIComponent(id)}`);
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}

export async function createPlaylistApi(payload: {
  name: string;
  description?: string;
  items?: Array<{ contentId: string; order: number; duration?: number | null }>;
  assignedScreens?: string[];
}): Promise<Playlist> {
  const response = await apiClient.post('/playlists', payload);
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}

export async function updatePlaylistMetaApi(
  playlistId: string,
  payload: {
    name?: string;
    description?: string;
    items?: PlaylistItem[];
  }
): Promise<Playlist> {
  const body: Record<string, unknown> = {};
  if (payload.name !== undefined) body.name = payload.name;
  if (payload.description !== undefined) body.description = payload.description;
  if (payload.items !== undefined) {
    body.items = payload.items.map((item, idx) => ({
      ...(item.id && /^[a-f\d]{24}$/i.test(item.id) ? { id: item.id } : {}),
      contentId: item.mediaAssetId,
      order: idx + 1,
      duration:
        item.type === 'video'
          ? item.durationSeconds ?? null
          : Math.min(3600, Math.max(1, Number(item.durationSeconds) || 10)),
    }));
  }
  const response = await apiClient.patch(`/playlists/${encodeURIComponent(playlistId)}`, body);
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}

export async function updatePlaylistItemsApi(
  playlistId: string,
  items: PlaylistItem[],
  name?: string
): Promise<Playlist> {
  return updatePlaylistMetaApi(playlistId, {
    ...(name !== undefined ? { name } : {}),
    items,
  });
}

export async function deletePlaylistApi(
  playlistId: string,
  force = false
): Promise<{ id: string }> {
  const response = await apiClient.delete(`/playlists/${encodeURIComponent(playlistId)}`, {
    ...(force ? { params: { force: 'true' } } : {}),
  });
  return response.data.data as { id: string };
}

export async function addPlaylistItemApi(
  playlistId: string,
  contentId: string,
  duration?: number | null
): Promise<Playlist> {
  const response = await apiClient.post(`/playlists/${encodeURIComponent(playlistId)}/items`, {
    contentId,
    ...(typeof duration === 'number' && duration >= 1 ? { duration } : {}),
  });
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}

export async function removePlaylistItemApi(
  playlistId: string,
  contentId: string
): Promise<Playlist> {
  const response = await apiClient.delete(
    `/playlists/${encodeURIComponent(playlistId)}/items/${encodeURIComponent(contentId)}`
  );
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}

export async function reorderPlaylistItemsApi(
  playlistId: string,
  items: Array<{ id?: string; contentId: string; order: number; duration?: number }>
): Promise<Playlist> {
  const response = await apiClient.patch(`/playlists/${encodeURIComponent(playlistId)}/reorder`, {
    items: items.map((item, idx) => ({
      ...(item.id && /^[a-f\d]{24}$/i.test(item.id) ? { id: item.id } : {}),
      contentId: item.contentId,
      order: item.order ?? idx + 1,
      ...(item.duration !== undefined
        ? { duration: Math.min(3600, Math.max(1, Number(item.duration) || 10)) }
        : {}),
    })),
  });
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}

export async function assignPlaylistScreensApi(
  playlistId: string,
  screenIds: string[]
): Promise<Playlist> {
  const response = await apiClient.patch(`/playlists/${encodeURIComponent(playlistId)}/assign`, {
    screenIds,
  });
  const { playlist } = response.data.data as { playlist: BackendPlaylist };
  return mapBackendPlaylist(playlist);
}
