import { apiClient } from './api';
import { MediaAsset, ScreenOrientation } from '../types';

interface BackendContentItem {
  id: string;
  title: string;
  originalFileName: string;
  fileName: string;
  fileType: 'image' | 'video';
  mimeType: string;
  fileSize: number;
  storageKey: string;
  fileUrl: string;
  thumbnailUrl?: string;
  duration: number | null;
  durationExact?: number | null;
  durationDetected?: boolean;
  orientation?: ScreenOrientation;
  resolution?: string;
  createdAt: string;
}

function formatDateLabel(iso?: string): string {
  if (!iso) return 'Today';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Today';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function mapBackendContent(item: BackendContentItem): MediaAsset {
  return {
    id: item.id,
    filename: item.fileName,
    title: item.title,
    type: item.fileType,
    mimeType: item.mimeType,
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
    sizeBytes: item.fileSize,
    uploadDate: formatDateLabel(item.createdAt),
    createdAt: item.createdAt,
    resolution: item.resolution || '',
    storageKey: item.storageKey,
  };
}

export async function fetchContentList(
  params?: {
    q?: string;
    fileType?: 'all' | 'image' | 'video';
    sort?: string;
    page?: number;
    limit?: number;
  },
  signal?: AbortSignal
): Promise<{
  items: MediaAsset[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const response = await apiClient.get('/content', { params, signal });
  const { items, pagination } = response.data.data as {
    items: BackendContentItem[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  };
  return {
    items: items.map(mapBackendContent),
    pagination,
  };
}

export async function uploadContentFile(
  file: File,
  metadata?: { orientation?: ScreenOrientation; duration?: number; title?: string },
  onProgress?: (percent: number) => void,
  signal?: AbortSignal
): Promise<MediaAsset> {
  const formData = new FormData();
  formData.append('file', file);
  if (metadata?.orientation) formData.append('orientation', metadata.orientation);
  if (metadata?.duration) formData.append('duration', String(metadata.duration));
  if (metadata?.title) formData.append('title', metadata.title);

  const response = await apiClient.post('/content/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000,
    signal,
    onUploadProgress: (event) => {
      if (onProgress && event.total) {
        onProgress(Math.round((event.loaded * 100) / event.total));
      }
    },
  });
  const { content } = response.data.data as { content: BackendContentItem };
  return mapBackendContent(content);
}

export async function renameContentItem(id: string, fileName: string): Promise<MediaAsset> {
  const response = await apiClient.patch(`/content/${encodeURIComponent(id)}`, { fileName });
  const { content } = response.data.data as { content: BackendContentItem };
  return mapBackendContent(content);
}

export async function deleteContentItem(id: string, force = false): Promise<void> {
  await apiClient.delete(`/content/${encodeURIComponent(id)}`, {
    params: force ? { force: 'true' } : undefined,
  });
}
