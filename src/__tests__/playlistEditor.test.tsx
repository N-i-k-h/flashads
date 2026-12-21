import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PlaylistEditorPage } from '../features/playlists/PlaylistEditorPage';
import { AppContext } from '../context/appContextInstance';
import type { Playlist } from '../types';

vi.mock('../services/contentService', () => ({
  fetchContentList: vi.fn(async () => ({
    items: [
      {
        id: 'asset-2',
        filename: 'summer_promo.png',
        type: 'image',
        url: 'https://cdn.example/summer.png',
        thumbnailUrl: '',
        sizeBytes: 12000,
        orientation: 'landscape',
        uploadDate: '2026-12-19',
        durationSeconds: 10,
      },
    ],
    pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
  })),
}));

const basePlaylist: Playlist = {
  id: 'pl-1',
  name: 'Lobby Loop',
  description: 'Original description',
  items: [
    {
      id: 'item-1',
      mediaAssetId: 'asset-1',
      filename: 'welcome.jpg',
      type: 'image',
      url: '',
      thumbnailUrl: '',
      orientation: 'landscape',
      durationSeconds: 12,
      order: 1,
    },
  ],
  totalDuration: 12,
  assignedScreenIds: [],
  updatedAt: '2026-12-19T10:00:00.000Z',
};

function makeCtx(playlist: Playlist, updatePlaylist = vi.fn(async () => playlist)) {
  return {
    screens: [],
    mediaAssets: [],
    contentPagination: { page: 1, limit: 24, total: 0, totalPages: 1 },
    playlists: [playlist],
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
    createPlaylist: vi.fn(),
    updatePlaylist,
    deletePlaylist: vi.fn(),
    assignPlaylistScreens: vi.fn(),
    showToast: vi.fn(),
    removeToast: vi.fn(),
  };
}

describe('PlaylistEditorPage draft preservation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('preserves unsaved name/item drafts when polling updates updatedAt, and fetches dedicated media picker', async () => {
    const updatePlaylist = vi.fn(async () => basePlaylist);
    const { rerender } = render(
      <MemoryRouter initialEntries={['/playlists/pl-1']}>
        <AppContext.Provider value={makeCtx(basePlaylist, updatePlaylist) as never}>
          <Routes>
            <Route path="/playlists/:id" element={<PlaylistEditorPage />} />
          </Routes>
        </AppContext.Provider>
      </MemoryRouter>
    );

    const nameInput = screen.getByLabelText('Playlist name') as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Edited Draft Name' } });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();

    // Simulate 15s polling returning a newer server updatedAt
    const polledPlaylist: Playlist = {
      ...basePlaylist,
      name: 'Server Renamed Externally',
      updatedAt: '2026-12-19T10:05:00.000Z',
    };
    rerender(
      <MemoryRouter initialEntries={['/playlists/pl-1']}>
        <AppContext.Provider value={makeCtx(polledPlaylist, updatePlaylist) as never}>
          <Routes>
            <Route path="/playlists/:id" element={<PlaylistEditorPage />} />
          </Routes>
        </AppContext.Provider>
      </MemoryRouter>
    );

    expect(nameInput.value).toBe('Edited Draft Name');
    expect(screen.getByText(/draft is preserved/i)).toBeInTheDocument();

    // Wait for dedicated picker fetch (limit: 100) to populate
    await waitFor(() => {
      expect(screen.getByText('summer_promo.png')).toBeInTheDocument();
    });
  });
});
