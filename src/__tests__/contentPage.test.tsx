import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ContentPage } from '../features/content/ContentPage';
import { AppContext } from '../context/appContextInstance';
import type { MediaAsset } from '../types';

const mockAssets: MediaAsset[] = [
  {
    id: 'm1',
    filename: 'promo_a.png',
    type: 'image',
    url: 'https://cdn.example/a.png',
    thumbnailUrl: '',
    sizeBytes: 2048,
    orientation: 'landscape',
    uploadDate: '2026-12-19',
  },
  {
    id: 'm2',
    filename: 'promo_b.png',
    type: 'image',
    url: 'https://cdn.example/b.png',
    thumbnailUrl: '',
    sizeBytes: 4096,
    orientation: 'landscape',
    uploadDate: '2026-12-19',
  },
];

describe('ContentPage pagination and partial bulk delete', () => {
  it('passes active sort on Next page and prunes only deletedIds after partial bulk-delete conflict', async () => {
    const loadContentPage = vi.fn(async () => {});
    const deleteMediaAssets = vi.fn(async () => ({
      deletedIds: ['m1'],
      conflictMessage: 'promo_b.png is used in Lobby Loop.',
    }));

    const ctx = {
      screens: [],
      mediaAssets: mockAssets,
      contentPagination: { page: 1, limit: 2, total: 4, totalPages: 2 },
      playlists: [],
      toasts: [],
      theme: 'light' as const,
      isLoadingData: false,
      dataError: null,
      toggleTheme: vi.fn(),
      refreshAllData: vi.fn(),
      loadContentPage,
      registerScreenWithCode: vi.fn(),
      generateVerificationCode: vi.fn(),
      revokeScreenDevice: vi.fn(),
      updateScreen: vi.fn(),
      deleteScreen: vi.fn(),
      uploadMediaFile: vi.fn(),
      renameMediaAsset: vi.fn(),
      deleteMediaAsset: vi.fn(),
      deleteMediaAssets,
      getScreenPlaylist: vi.fn(),
      saveScreenPlaylist: vi.fn(),
      createPlaylist: vi.fn(),
      updatePlaylist: vi.fn(),
      deletePlaylist: vi.fn(),
      assignPlaylistScreens: vi.fn(),
      showToast: vi.fn(),
      removeToast: vi.fn(),
    };

    render(
      <MemoryRouter>
        <AppContext.Provider value={ctx as never}>
          <ContentPage />
        </AppContext.Provider>
      </MemoryRouter>
    );

    // Click Next pagination button
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(loadContentPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 2, sort: 'newest', fileType: 'all' })
    );

    // Select both items and trigger bulk delete
    fireEvent.click(screen.getByText(/Select all \(2\)/i));
    fireEvent.click(screen.getByRole('button', { name: /Delete Selected/i }));
    fireEvent.click(screen.getByRole('button', { name: /Delete 2 Files/i }));

    await waitFor(() => {
      expect(deleteMediaAssets).toHaveBeenCalledWith(['m1', 'm2'], false);
      expect(screen.getByText('promo_b.png is used in Lobby Loop.')).toBeInTheDocument();
    });

    // Only m2 should remain selected (m1 pruned)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('1')).toBeInTheDocument();
  });
});
