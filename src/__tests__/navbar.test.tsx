import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Navbar } from '../components/layout/Navbar';
import { AppContext } from '../context/appContextInstance';
import { AuthContext } from '../context/authContextInstance';

describe('Navbar primary navigation order', () => {
  it('renders Screens, Content / Library, and Playlists in exact order without Dashboard', () => {
    const appCtx = {
      screens: [],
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
      addContentToScreenPlaylist: vi.fn(),
      removeContentFromScreenPlaylist: vi.fn(),
      createPlaylist: vi.fn(),
      updatePlaylist: vi.fn(),
      deletePlaylist: vi.fn(),
      assignPlaylistScreens: vi.fn(),
      showToast: vi.fn(),
      removeToast: vi.fn(),
    };

    const authCtx = {
      currentUser: {
        id: 'adm-1',
        name: 'Test Admin',
        email: 'admin@example.com',
        role: 'admin' as const,
      },
      isAuthenticated: true,
      isAuthLoading: false,
      login: vi.fn(),
      logout: vi.fn(),
      updateProfile: vi.fn(),
    };

    render(
      <MemoryRouter initialEntries={['/screens']}>
        <AuthContext.Provider value={authCtx}>
          <AppContext.Provider value={appCtx as never}>
            <Navbar />
          </AppContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );

    const primaryNav = screen.getByRole('navigation', { name: /primary navigation/i });
    const links = within(primaryNav).getAllByRole('link');
    expect(links.map((el) => el.textContent?.trim())).toEqual([
      'Screens',
      'Content / Library',
      'Playlists',
    ]);
    expect(links.map((el) => el.getAttribute('href'))).toEqual([
      '/screens',
      '/content',
      '/playlists',
    ]);
    expect(within(primaryNav).queryByText(/dashboard/i)).not.toBeInTheDocument();
  });
});
