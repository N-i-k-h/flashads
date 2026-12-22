import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ScreenDetailPage } from '../features/screens/ScreenDetailPage';
import { ScreensPage } from '../features/screens/ScreensPage';
import { AppContext } from '../context/appContextInstance';
import type { MediaAsset, Playlist, Screen } from '../types';

const mockFetchContentList = vi.fn();

vi.mock('../services/contentService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/contentService')>();
  return {
    ...actual,
    fetchContentList: (...args: unknown[]) => mockFetchContentList(...args),
  };
});

const baseScreen: Screen = {
  id: 'scr-101',
  name: 'Main Lobby Display',
  description: 'Ground floor display',
  orientation: 'landscape',
  resolution: '1920 x 1080',
  status: 'online',
  deviceStatus: 'online',
  verificationStatus: 'verified',
  lastSeen: 'Just now',
  registeredDate: '2026-12-01',
  assignedPlaylistId: 'pl-101',
  assignedPlaylistName: 'Main Lobby Display Playlist',
  defaultImageDuration: 10,
};

const existingAsset: MediaAsset = {
  id: 'cnt-existing',
  filename: 'existing-banner.png',
  title: 'Existing Banner',
  type: 'image',
  mimeType: 'image/png',
  url: 'https://example.com/existing-banner.png',
  thumbnailUrl: 'https://example.com/existing-banner.png',
  orientation: 'landscape',
  durationSeconds: 10,
  sizeBytes: 12000,
  uploadDate: '19 Dec 2026',
};

const uploadedAsset: MediaAsset = {
  id: 'cnt-new-1',
  filename: 'promo-offer.png',
  title: 'Promo Offer',
  type: 'image',
  mimeType: 'image/png',
  url: 'https://example.com/promo-offer.png',
  thumbnailUrl: 'https://example.com/promo-offer.png',
  orientation: 'landscape',
  durationSeconds: 10,
  sizeBytes: 24000,
  uploadDate: '20 Dec 2026',
};

const initialPlaylist: Playlist = {
  id: 'pl-101',
  screenId: 'scr-101',
  name: 'Main Lobby Display Playlist',
  items: [
    {
      id: 'pli-1',
      mediaAssetId: existingAsset.id,
      filename: existingAsset.filename,
      type: 'image',
      url: existingAsset.url,
      thumbnailUrl: existingAsset.thumbnailUrl,
      orientation: 'landscape',
      durationSeconds: 10,
      order: 1,
    },
  ],
  assignedScreenIds: ['scr-101'],
  totalDuration: 10,
  createdAt: '2026-12-01',
  updatedAt: '2026-12-19',
};

function createMockCtx(overrides: Record<string, unknown> = {}) {
  return {
    screens: [baseScreen],
    mediaAssets: [existingAsset],
    contentPagination: { page: 1, limit: 24, total: 1, totalPages: 1 },
    playlists: [initialPlaylist],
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
    deleteScreen: vi.fn().mockResolvedValue(undefined),
    uploadMediaFile: vi.fn().mockResolvedValue(uploadedAsset),
    renameMediaAsset: vi.fn(),
    deleteMediaAsset: vi.fn(),
    deleteMediaAssets: vi.fn(),
    getScreenPlaylist: vi.fn().mockReturnValue(initialPlaylist),
    saveScreenPlaylist: vi.fn().mockResolvedValue(undefined),
    addContentToScreenPlaylist: vi.fn().mockResolvedValue({
      ...initialPlaylist,
      items: [
        ...initialPlaylist.items,
        {
          id: 'pli-2',
          mediaAssetId: uploadedAsset.id,
          filename: uploadedAsset.filename,
          type: 'image',
          url: uploadedAsset.url,
          thumbnailUrl: uploadedAsset.thumbnailUrl,
          orientation: 'landscape',
          durationSeconds: 10,
          order: 2,
        },
      ],
      totalDuration: 20,
    }),
    removeContentFromScreenPlaylist: vi.fn().mockResolvedValue({
      ...initialPlaylist,
      items: [],
      totalDuration: 0,
    }),
    createPlaylist: vi.fn(),
    updatePlaylist: vi.fn(),
    deletePlaylist: vi.fn(),
    assignPlaylistScreens: vi.fn(),
    showToast: vi.fn(),
    removeToast: vi.fn(),
    ...overrides,
  };
}

function renderDetail(ctx: ReturnType<typeof createMockCtx>) {
  return render(
    <MemoryRouter initialEntries={['/screens/scr-101']}>
      <AppContext.Provider value={ctx as never}>
        <Routes>
          <Route path="/screens" element={<div>Screens Listing Route</div>} />
          <Route path="/screens/:id" element={<ScreenDetailPage />} />
        </Routes>
      </AppContext.Provider>
    </MemoryRouter>
  );
}

describe('ScreenDetailPage screen-centric upload & deletion', () => {
  beforeEach(() => {
    mockFetchContentList.mockReset();
    mockFetchContentList.mockResolvedValue({
      items: [existingAsset],
      pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
  });

  it('uploads directly from Screen Details once, refreshes library picker, and auto-assigns to playlist', async () => {
    const ctx = createMockCtx();
    mockFetchContentList
      .mockResolvedValueOnce({
        items: [existingAsset],
        pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
      })
      .mockResolvedValueOnce({
        items: [uploadedAsset, existingAsset],
        pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
      });

    renderDetail(ctx);

    expect(screen.getByRole('heading', { name: 'Screen Content' })).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: /upload content/i })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Upload Content' });
    const fileInput = within(dialog).getByLabelText(/choose image or video files/i);
    const file = new File(['png-bytes'], 'promo-offer.png', { type: 'image/png' });

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(ctx.uploadMediaFile).toHaveBeenCalledTimes(1);
      expect(ctx.addContentToScreenPlaylist).toHaveBeenCalledTimes(1);
      expect(ctx.addContentToScreenPlaylist).toHaveBeenCalledWith('scr-101', uploadedAsset, 10);
    });

    await waitFor(() => {
      expect(within(dialog).getByText('Added')).toBeInTheDocument();
      expect(mockFetchContentList.mock.calls.length).toBeGreaterThanOrEqual(2);
    });
  });

  it('retains uploaded content and retries playlist assignment without re-uploading when assignment fails', async () => {
    const ctx = createMockCtx({
      addContentToScreenPlaylist: vi
        .fn()
        .mockRejectedValueOnce(new Error('Playlist service unavailable'))
        .mockResolvedValueOnce(initialPlaylist),
    });

    renderDetail(ctx);

    fireEvent.click(screen.getAllByRole('button', { name: /upload content/i })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Upload Content' });
    const fileInput = within(dialog).getByLabelText(/choose image or video files/i);
    const file = new File(['png-bytes'], 'promo-offer.png', { type: 'image/png' });

    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(within(dialog).getByText('Not Assigned')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: /retry assignment/i })).toBeInTheDocument();
    });
    expect(ctx.uploadMediaFile).toHaveBeenCalledTimes(1);

    fireEvent.click(within(dialog).getByRole('button', { name: /retry assignment/i }));

    await waitFor(() => {
      expect(ctx.addContentToScreenPlaylist).toHaveBeenCalledTimes(2);
      expect(within(dialog).getByText('Added')).toBeInTheDocument();
    });
    // Must NEVER re-upload the file to R2 / create a duplicate Content record
    expect(ctx.uploadMediaFile).toHaveBeenCalledTimes(1);
  });

  it('removes content from screen playlist without deleting central Content Library media', async () => {
    const ctx = createMockCtx();
    renderDetail(ctx);

    fireEvent.click(
      screen.getByRole('button', { name: /remove existing-banner\.png from screen/i })
    );

    await waitFor(() => {
      expect(ctx.removeContentFromScreenPlaylist).toHaveBeenCalledTimes(1);
      expect(ctx.removeContentFromScreenPlaylist).toHaveBeenCalledWith('scr-101', existingAsset.id);
    });
    expect(ctx.deleteMediaAsset).not.toHaveBeenCalled();
    expect(ctx.deleteMediaAssets).not.toHaveBeenCalled();
  });

  it('shows exact Delete Screen confirmation modal, deletes screen, and navigates back to /screens', async () => {
    const ctx = createMockCtx();
    renderDetail(ctx);

    fireEvent.click(screen.getAllByRole('button', { name: /^delete screen$/i })[0]);

    const dialog = screen.getByRole('dialog', { name: 'Delete Screen?' });
    expect(
      within(dialog).getByText(
        'Are you sure you want to delete this screen? Its device access will be revoked and its screen assignment will be removed. This action cannot be undone.'
      )
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete Screen' }));

    await waitFor(() => {
      expect(ctx.deleteScreen).toHaveBeenCalledTimes(1);
      expect(ctx.deleteScreen).toHaveBeenCalledWith('scr-101');
      expect(screen.getByText('Screens Listing Route')).toBeInTheDocument();
    });
  });

  it('uses the same Delete Screen? confirmation modal copy on ScreensPage listing', () => {
    const ctx = createMockCtx();
    render(
      <MemoryRouter>
        <AppContext.Provider value={ctx as never}>
          <ScreensPage />
        </AppContext.Provider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /screen options/i }));
    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));

    const dialog = screen.getByRole('dialog', { name: 'Delete Screen?' });
    expect(
      within(dialog).getByText(
        'Are you sure you want to delete this screen? Its device access will be revoked and its screen assignment will be removed. This action cannot be undone.'
      )
    ).toBeInTheDocument();
  });

  it('assigns an existing playlist from Upload Playlist without leaving Screen Details', async () => {
    const secondPlaylist: Playlist = {
      id: 'pl-202',
      name: 'Weekend Offers',
      items: [],
      assignedScreenIds: [],
      totalDuration: 0,
      createdAt: '2026-12-05',
      updatedAt: '2026-12-19',
    };
    const ctx = createMockCtx({
      playlists: [initialPlaylist, secondPlaylist],
      updateScreen: vi.fn().mockResolvedValue(undefined),
    });
    renderDetail(ctx);

    fireEvent.click(screen.getAllByRole('button', { name: /upload playlist/i })[0]);
    const dialog = screen.getByRole('dialog', { name: 'Upload Playlist' });
    fireEvent.click(within(dialog).getByRole('button', { name: /weekend offers/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /^assign playlist$/i }));

    await waitFor(() => {
      expect(ctx.updateScreen).toHaveBeenCalledTimes(1);
      expect(ctx.updateScreen).toHaveBeenCalledWith('scr-101', { assignedPlaylist: 'pl-202' });
    });
  });

  it('creates a new playlist from uploaded media and retries creation without re-uploading on failure', async () => {
    const ctx = createMockCtx({
      createPlaylist: vi
        .fn()
        .mockRejectedValueOnce(new Error('Playlist save failed'))
        .mockResolvedValueOnce({
          id: 'pl-new',
          name: 'Holiday Loop',
          items: [],
          assignedScreenIds: ['scr-101'],
          totalDuration: 10,
          createdAt: '2026-12-22',
          updatedAt: '2026-12-22',
        }),
    });
    renderDetail(ctx);

    fireEvent.click(screen.getAllByRole('button', { name: /upload content/i })[0]);
    const contentDialog = screen.getByRole('dialog', { name: 'Upload Content' });
    // Switch directly inside the Upload Content modal to Upload Playlist
    fireEvent.click(within(contentDialog).getByRole('button', { name: /upload playlist/i }));

    const dialog = screen.getByRole('dialog', { name: 'Upload Playlist' });
    fireEvent.click(within(dialog).getByRole('button', { name: /new playlist upload/i }));
    fireEvent.change(within(dialog).getByPlaceholderText(/weekend promo loop/i), {
      target: { value: 'Holiday Loop' },
    });

    const fileInput = within(dialog).getByLabelText(/choose playlist media files/i);
    const file = new File(['png-bytes'], 'promo-offer.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    fireEvent.click(within(dialog).getByRole('button', { name: /create & upload playlist/i }));

    await waitFor(() => {
      expect(ctx.uploadMediaFile).toHaveBeenCalledTimes(1);
      expect(ctx.createPlaylist).toHaveBeenCalledTimes(1);
      expect(within(dialog).getByRole('button', { name: /retry playlist creation/i })).toBeInTheDocument();
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /retry playlist creation/i }));

    await waitFor(() => {
      expect(ctx.createPlaylist).toHaveBeenCalledTimes(2);
      expect(ctx.createPlaylist).toHaveBeenLastCalledWith({
        name: 'Holiday Loop',
        description: '',
        assignedScreens: ['scr-101'],
        items: [{ contentId: uploadedAsset.id, order: 1, duration: 10 }],
      });
    });
    // Must never re-upload the media file to R2 on retry
    expect(ctx.uploadMediaFile).toHaveBeenCalledTimes(1);
  });
});
