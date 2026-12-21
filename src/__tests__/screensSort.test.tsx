import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ScreensPage } from '../features/screens/ScreensPage';
import { AppContext } from '../context/appContextInstance';
import type { Screen } from '../types';

const mockScreens: Screen[] = [
  {
    id: 'scr-offline-recent',
    name: 'Zebra Lobby',
    orientation: 'landscape',
    status: 'offline',
    deviceStatus: 'offline',
    verificationStatus: 'verified',
    lastSeen: '2 minutes ago',
    lastSeenAt: '2026-12-19T12:00:00.000Z',
    registeredDate: '2026-12-01',
  },
  {
    id: 'scr-online',
    name: 'Alpha Entrance',
    orientation: 'landscape',
    status: 'online',
    deviceStatus: 'online',
    verificationStatus: 'verified',
    lastSeen: '10 seconds ago',
    lastSeenAt: '2026-12-19T12:05:00.000Z',
    registeredDate: '2026-12-01',
  },
  {
    id: 'scr-revoked',
    name: 'Beta Kiosk',
    orientation: 'portrait',
    status: 'revoked',
    deviceStatus: 'offline',
    verificationStatus: 'revoked',
    lastSeen: '10 days ago',
    lastSeenAt: '2026-12-09T12:00:00.000Z',
    registeredDate: '2026-12-01',
  },
];

function renderWithApp() {
  const ctx = {
    screens: mockScreens,
    mediaAssets: [],
    contentPagination: { page: 1, limit: 24, total: 0, totalPages: 1 },
    playlists: [],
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
    updatePlaylist: vi.fn(),
    deletePlaylist: vi.fn(),
    assignPlaylistScreens: vi.fn(),
    showToast: vi.fn(),
    removeToast: vi.fn(),
  };

  return render(
    <MemoryRouter>
      <AppContext.Provider value={ctx as never}>
        <ScreensPage />
      </AppContext.Provider>
    </MemoryRouter>
  );
}

describe('ScreensPage sorting', () => {
  it('sorts online screens before offline and revoked screens, and orders lastSeenAt numerically', () => {
    renderWithApp();

    // Open sort dropdown and pick "Recently Active"
    fireEvent.click(screen.getByRole('button', { name: /sort/i }));
    fireEvent.click(screen.getByRole('button', { name: /recently active/i }));

    const namesAfterLastSeen = screen
      .getAllByRole('heading', { level: 3 })
      .map((el) => el.textContent);
    expect(namesAfterLastSeen).toEqual(['Alpha Entrance', 'Zebra Lobby', 'Beta Kiosk']);

    // Switch sort to status (online first)
    fireEvent.click(screen.getByRole('button', { name: /sort/i }));
    fireEvent.click(screen.getByRole('button', { name: /status \(online first\)/i }));

    const namesAfterStatus = screen
      .getAllByRole('heading', { level: 3 })
      .map((el) => el.textContent);
    expect(namesAfterStatus[0]).toBe('Alpha Entrance');
    expect(namesAfterStatus[2]).toBe('Beta Kiosk');
  });
});
