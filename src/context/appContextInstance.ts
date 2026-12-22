import { createContext } from 'react';
import {
  Screen,
  MediaAsset,
  Playlist,
  PlaylistItem,
  ContentPagination,
  ToastItem,
  VerificationCodePayload,
  ScreenOrientation,
  OperatingHours,
} from '../types';

export interface AppContextType {
  screens: Screen[];
  mediaAssets: MediaAsset[];
  contentPagination: ContentPagination;
  playlists: Playlist[];
  toasts: ToastItem[];
  theme: 'light' | 'dark';
  isLoadingData: boolean;
  dataError: string | null;
  toggleTheme: () => void;
  refreshAllData: () => Promise<void>;
  loadContentPage: (params?: {
    q?: string;
    fileType?: 'all' | 'image' | 'video';
    sort?: 'newest' | 'oldest' | 'name-asc' | 'name-desc' | 'size-desc';
    page?: number;
    limit?: number;
  }) => Promise<void>;

  registerScreenWithCode: (payload: {
    name: string;
    description?: string;
    orientation: ScreenOrientation;
    resolution?: string;
    defaultImageDuration?: number;
  }) => Promise<{ screen: Screen; verificationCode: VerificationCodePayload }>;
  generateVerificationCode: (screenId: string) => Promise<VerificationCodePayload | null>;
  revokeScreenDevice: (screenId: string) => Promise<void>;
  updateScreen: (
    id: string,
    updates: {
      name?: string;
      description?: string;
      orientation?: ScreenOrientation;
      defaultImageDuration?: number;
      operatingHours?: OperatingHours;
      assignedPlaylist?: string | null;
    }
  ) => Promise<void>;
  deleteScreen: (id: string) => Promise<void>;

  uploadMediaFile: (
    file: File,
    metadata?: { orientation?: ScreenOrientation; duration?: number; title?: string },
    onProgress?: (percent: number) => void,
    signal?: AbortSignal
  ) => Promise<MediaAsset>;
  renameMediaAsset: (id: string, newFilename: string) => Promise<void>;
  deleteMediaAsset: (id: string, force?: boolean) => Promise<void>;
  deleteMediaAssets: (
    ids: string[],
    force?: boolean
  ) => Promise<{ deletedIds: string[]; conflictMessage: string | null }>;

  getScreenPlaylist: (screenId: string) => Playlist | undefined;
  saveScreenPlaylist: (screenId: string, items: PlaylistItem[]) => Promise<void>;
  addContentToScreenPlaylist: (
    screenId: string,
    asset: MediaAsset,
    durationSeconds?: number
  ) => Promise<Playlist>;
  removeContentFromScreenPlaylist: (
    screenId: string,
    contentId: string
  ) => Promise<Playlist | null>;
  createPlaylist: (payload: {
    name: string;
    description?: string;
    assignedScreens?: string[];
    items?: Array<{ contentId: string; order: number; duration?: number | null }>;
  }) => Promise<Playlist>;
  updatePlaylist: (
    playlistId: string,
    payload: {
      name?: string;
      description?: string;
      items?: PlaylistItem[];
    }
  ) => Promise<Playlist>;
  deletePlaylist: (playlistId: string, force?: boolean) => Promise<void>;
  assignPlaylistScreens: (playlistId: string, screenIds: string[]) => Promise<Playlist>;

  showToast: (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => void;
  removeToast: (id: string) => void;
}

export const AppContext = createContext<AppContextType | undefined>(undefined);
