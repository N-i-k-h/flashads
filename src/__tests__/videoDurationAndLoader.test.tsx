import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosError } from 'axios';
import { FlashAdsLoader } from '../components/ui/FlashAdsLoader';
import { PlaylistEditorPage } from '../features/playlists/PlaylistEditorPage';
import { AppContext } from '../context/appContextInstance';
import { extractApiError, apiClient } from '../services/api';
import { getCurrentAdmin } from '../services/authService';
import type { MediaAsset, Playlist } from '../types';

const mockFetchContentList = vi.fn();

vi.mock('../services/contentService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/contentService')>();
  return {
    ...actual,
    fetchContentList: (...args: unknown[]) => mockFetchContentList(...args),
  };
});

const videoAsset: MediaAsset = {
  id: 'vid-45',
  filename: 'launch-spot.mp4',
  title: 'Launch Spot',
  type: 'video',
  mimeType: 'video/mp4',
  url: 'https://example.com/launch-spot.mp4',
  thumbnailUrl: '',
  orientation: 'landscape',
  durationSeconds: 45,
  durationDetected: true,
  sizeBytes: 1024000,
  uploadDate: '20 Dec 2026',
};

const imageAsset: MediaAsset = {
  id: 'img-10',
  filename: 'offer-banner.png',
  title: 'Offer Banner',
  type: 'image',
  mimeType: 'image/png',
  url: 'https://example.com/offer-banner.png',
  thumbnailUrl: 'https://example.com/offer-banner.png',
  orientation: 'landscape',
  durationSeconds: 10,
  sizeBytes: 120000,
  uploadDate: '20 Dec 2026',
};

const basePlaylist: Playlist = {
  id: 'pl-dur-1',
  name: 'Duration Test Loop',
  description: '',
  assignedScreenIds: [],
  items: [
    {
      id: 'item-vid',
      mediaAssetId: videoAsset.id,
      filename: videoAsset.filename,
      type: 'video',
      url: videoAsset.url,
      thumbnailUrl: '',
      orientation: 'landscape',
      durationSeconds: 45,
      durationDetected: true,
      order: 1,
    },
    {
      id: 'item-img',
      mediaAssetId: imageAsset.id,
      filename: imageAsset.filename,
      type: 'image',
      url: imageAsset.url,
      thumbnailUrl: imageAsset.thumbnailUrl,
      orientation: 'landscape',
      durationSeconds: 10,
      order: 2,
    },
  ],
  totalDuration: 55,
  updatedAt: '2026-12-20T12:00:00.000Z',
};

describe('Video duration lock, FlashAdsLoader, and API 429 / auth deduplication', () => {
  beforeEach(() => {
    mockFetchContentList.mockReset();
    mockFetchContentList.mockResolvedValue({
      items: [videoAsset, imageAsset],
      pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
  });

  it('displays video duration as read-only/disabled (00:45) while keeping image duration editable', async () => {
    const updatePlaylist = vi.fn().mockResolvedValue(basePlaylist);
    const ctx = {
      screens: [],
      mediaAssets: [videoAsset, imageAsset],
      contentPagination: { page: 1, limit: 24, total: 2, totalPages: 1 },
      playlists: [basePlaylist],
      toasts: [],
      theme: 'light' as const,
      isLoadingData: false,
      dataError: null,
      toggleTheme: vi.fn(),
      refreshAllData: vi.fn(),
      loadContentPage: vi.fn(),
      registerScreenWithCode: vi.fn(),
      generateVerificationCode: vi.fn(),
      revokeScreenDevice: vi.fn(),
      updateScreen: vi.fn(),
      deleteScreen: vi.fn(),
      uploadMediaFile: vi.fn(),
      renameMediaAsset: vi.fn(),
      deleteMediaAsset: vi.fn(),
      deleteMediaAssets: vi.fn(),
      getScreenPlaylist: vi.fn(),
      saveScreenPlaylist: vi.fn(),
      addContentToScreenPlaylist: vi.fn(),
      removeContentFromScreenPlaylist: vi.fn(),
      createPlaylist: vi.fn(),
      updatePlaylist,
      deletePlaylist: vi.fn(),
      assignPlaylistScreens: vi.fn(),
      showToast: vi.fn(),
      removeToast: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={['/playlists/pl-dur-1']}>
        <AppContext.Provider value={ctx as never}>
          <Routes>
            <Route path="/playlists/:id" element={<PlaylistEditorPage />} />
          </Routes>
        </AppContext.Provider>
      </MemoryRouter>
    );

    const videoDurationInput = screen.getByLabelText(
      /duration for video launch-spot\.mp4 \(read-only\)/i
    ) as HTMLInputElement;
    expect(videoDurationInput.value).toBe('00:45');
    expect(videoDurationInput.disabled).toBe(true);
    expect(videoDurationInput.readOnly).toBe(true);

    const imageDurationInput = screen.getByLabelText(
      /duration in seconds for offer-banner\.png/i
    ) as HTMLInputElement;
    expect(imageDurationInput.disabled).toBe(false);
    fireEvent.change(imageDurationInput, { target: { value: '20' } });

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => {
      expect(updatePlaylist).toHaveBeenCalledTimes(1);
    });
    const savedPayload = updatePlaylist.mock.calls[0][1];
    expect(savedPayload.items[0].durationSeconds).toBe(45);
    expect(savedPayload.items[1].durationSeconds).toBe(20);
  });

  it('renders accessible FlashAdsLoader variants cleanly', () => {
    const { rerender } = render(<FlashAdsLoader variant="fullPage" message="Starting console..." />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Starting console...')).toBeInTheDocument();

    rerender(<FlashAdsLoader variant="upload" message="Uploading video..." progress={65} />);
    expect(screen.getByText('Uploading video...')).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument();

    rerender(<FlashAdsLoader variant="button" message="Saving" />);
    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('extracts accurate status-specific messages and Retry-After on HTTP 429', () => {
    const err429 = new AxiosError('Too Many Requests', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'retry-after': '45' },
      config: {} as never,
      data: {
        success: false,
        error: { code: 'TOO_MANY_REQUESTS', message: 'Too many API requests.' },
      },
    });
    const parsed429 = extractApiError(err429);
    expect(parsed429.status).toBe(429);
    expect(parsed429.retryAfterSeconds).toBe(45);
    expect(parsed429.message).toContain('45s');

    const err401 = new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
      status: 401,
      statusText: 'Unauthorized',
      headers: {},
      config: {} as never,
      data: {},
    });
    expect(extractApiError(err401).message).toMatch(/session has expired/i);
  });

  it('deduplicates concurrent getCurrentAdmin() calls into one GET /auth/me request', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: {
        success: true,
        data: {
          admin: { id: 'adm-1', name: 'Admin', email: 'a@b.com', role: 'admin' },
        },
      },
    } as never);

    const [u1, u2] = await Promise.all([getCurrentAdmin(), getCurrentAdmin()]);
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(u1.id).toBe('adm-1');
    expect(u2.id).toBe('adm-1');
    getSpy.mockRestore();
  });
});
