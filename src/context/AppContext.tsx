import React, { useState, useEffect, useCallback, useRef } from 'react';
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
import { useAuth } from '../hooks/useAuth';
import { extractApiError, getRateLimitRemainingSeconds } from '../services/api';
import {
  fetchScreensList,
  createScreenApi,
  updateScreenApi,
  deleteScreenApi,
  generateScreenCodeApi,
  revokeScreenApi,
  clearPlayerSessionForScreen,
} from '../services/screenService';
import {
  fetchContentList,
  uploadContentFile,
  renameContentItem,
  deleteContentItem,
} from '../services/contentService';
import {
  fetchPlaylistsList,
  createPlaylistApi,
  updatePlaylistMetaApi,
  updatePlaylistItemsApi,
  addPlaylistItemApi,
  removePlaylistItemApi,
  deletePlaylistApi,
  assignPlaylistScreensApi,
} from '../services/playlistService';
import { AppContext } from './appContextInstance';

function mergeScreensPreservingPendingCode(prev: Screen[], loadedScreens: Screen[]): Screen[] {
  return loadedScreens.map((scr) => {
    const existing = prev.find((p) => p.id === scr.id);
    if (
      scr.verificationStatus === 'pending' &&
      existing?.activeVerificationCode &&
      Date.parse(existing.activeVerificationCode.expiresAt) > Date.now()
    ) {
      return { ...scr, activeVerificationCode: existing.activeVerificationCode };
    }
    return scr;
  });
}

const DEFAULT_CONTENT_LIMIT = 24;
const MAX_VISIBLE_TOASTS = 5;
const THEME_STORAGE_KEY = 'flashads_as_theme_v2';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isAuthLoading } = useAuth();

  const [screens, setScreens] = useState<Screen[]>([]);
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [contentPagination, setContentPagination] = useState<ContentPagination>({
    page: 1,
    limit: DEFAULT_CONTENT_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const contentReqIdRef = useRef(0);
  const contentAbortRef = useRef<AbortController | null>(null);
  const authSessionEpochRef = useRef(0);
  const prevAuthRef = useRef(isAuthenticated);
  const screensRef = useRef<Screen[]>(screens);
  const playlistsRef = useRef<Playlist[]>(playlists);

  useEffect(() => {
    screensRef.current = screens;
  }, [screens]);

  useEffect(() => {
    playlistsRef.current = playlists;
  }, [playlists]);

  useEffect(() => {
    if (prevAuthRef.current !== isAuthenticated) {
      prevAuthRef.current = isAuthenticated;
      authSessionEpochRef.current += 1;
      contentAbortRef.current?.abort();
    }
  }, [isAuthenticated]);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const handle of timers.values()) {
        window.clearTimeout(handle);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const showToast = useCallback(
    (type: 'success' | 'error' | 'info' | 'warning', title: string, message?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-(MAX_VISIBLE_TOASTS - 1)), { id, type, title, message }]);
      const handle = window.setTimeout(() => {
        toastTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
      toastTimersRef.current.set(id, handle);
    },
    []
  );

  const removeToast = useCallback((id: string) => {
    const handle = toastTimersRef.current.get(id);
    if (handle !== undefined) {
      window.clearTimeout(handle);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const syncScreensAndPlaylistsQuietly = useCallback(async () => {
    try {
      const [freshScreens, freshPlaylists] = await Promise.all([
        fetchScreensList(),
        fetchPlaylistsList(),
      ]);
      setScreens((prev) => mergeScreensPreservingPendingCode(prev, freshScreens));
      setPlaylists(freshPlaylists);
    } catch {
      // Secondary refresh failures must never turn a succeeded primary mutation into an error
    }
  }, []);

  const loadContentPage = useCallback(
    async (params?: {
      q?: string;
      fileType?: 'all' | 'image' | 'video';
      sort?: 'newest' | 'oldest' | 'name-asc' | 'name-desc' | 'size-desc';
      page?: number;
      limit?: number;
    }) => {
      if (!isAuthenticated) return;
      const reqId = ++contentReqIdRef.current;
      const epoch = authSessionEpochRef.current;
      contentAbortRef.current?.abort();
      const controller = new AbortController();
      contentAbortRef.current = controller;
      try {
        const res = await fetchContentList(
          {
            q: params?.q,
            fileType: params?.fileType,
            sort: params?.sort,
            page: params?.page ?? 1,
            limit: params?.limit ?? DEFAULT_CONTENT_LIMIT,
          },
          controller.signal
        );
        if (reqId !== contentReqIdRef.current || epoch !== authSessionEpochRef.current) {
          return;
        }
        setMediaAssets(res.items);
        setContentPagination(res.pagination);
      } catch (error) {
        if ((error as { name?: string })?.name === 'CanceledError' || (error as { code?: string })?.code === 'ERR_CANCELED') {
          return;
        }
        if (reqId !== contentReqIdRef.current || epoch !== authSessionEpochRef.current) {
          return;
        }
        const parsed = extractApiError(error, 'Failed to load media library.');
        showToast('error', 'Content Load Failed', parsed.message);
      }
    },
    [isAuthenticated, showToast]
  );

  const refreshAllData = useCallback(async () => {
    if (!isAuthenticated) {
      setScreens([]);
      setMediaAssets([]);
      setPlaylists([]);
      setContentPagination({ page: 1, limit: DEFAULT_CONTENT_LIMIT, total: 0, totalPages: 1 });
      setDataError(null);
      setIsLoadingData(false);
      return;
    }

    const epoch = authSessionEpochRef.current;
    setIsLoadingData(true);
    setDataError(null);
    try {
      const [loadedScreens, loadedContent, loadedPlaylists] = await Promise.all([
        fetchScreensList(),
        fetchContentList({ page: 1, limit: DEFAULT_CONTENT_LIMIT }),
        fetchPlaylistsList(),
      ]);
      if (epoch !== authSessionEpochRef.current) return;
      setScreens((prev) => mergeScreensPreservingPendingCode(prev, loadedScreens));
      setMediaAssets(loadedContent.items);
      setContentPagination(loadedContent.pagination);
      setPlaylists(loadedPlaylists);
    } catch (error) {
      if (epoch !== authSessionEpochRef.current) return;
      const parsed = extractApiError(error, 'Failed to load workspace data.');
      setDataError(parsed.message);
      showToast('error', 'Connection Error', parsed.message);
    } finally {
      if (epoch === authSessionEpochRef.current) {
        setIsLoadingData(false);
      }
    }
  }, [isAuthenticated, showToast]);

  useEffect(() => {
    if (isAuthLoading) {
      return;
    }
    if (!isAuthenticated) {
      return;
    }

    let cancelled = false;
    const epoch = authSessionEpochRef.current;
    Promise.all([
      fetchScreensList(),
      fetchContentList({ page: 1, limit: DEFAULT_CONTENT_LIMIT }),
      fetchPlaylistsList(),
    ])
      .then(([loadedScreens, loadedContent, loadedPlaylists]) => {
        if (cancelled || epoch !== authSessionEpochRef.current) return;
        setScreens((prev) => mergeScreensPreservingPendingCode(prev, loadedScreens));
        setMediaAssets(loadedContent.items);
        setContentPagination(loadedContent.pagination);
        setPlaylists(loadedPlaylists);
        setDataError(null);
      })
      .catch((error) => {
        if (cancelled || epoch !== authSessionEpochRef.current) return;
        const parsed = extractApiError(error, 'Failed to load workspace data.');
        setDataError(parsed.message);
        showToast('error', 'Connection Error', parsed.message);
      })
      .finally(() => {
        if (!cancelled && epoch === authSessionEpochRef.current) {
          setIsLoadingData(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isAuthLoading, showToast]);

  // Non-overlapping background poll that pauses when hidden or in HTTP 429 cooldown
  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    let timerId: number | null = null;
    const epoch = authSessionEpochRef.current;

    const scheduleNext = (delayMs: number) => {
      if (cancelled || epoch !== authSessionEpochRef.current) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(runPoll, delayMs);
    };

    const runPoll = async () => {
      if (cancelled || epoch !== authSessionEpochRef.current) return;
      if (typeof document !== 'undefined' && document.hidden) {
        scheduleNext(15000);
        return;
      }
      const cooldownSec = getRateLimitRemainingSeconds();
      if (cooldownSec > 0) {
        scheduleNext(Math.max(15000, cooldownSec * 1000));
        return;
      }
      try {
        const [freshScreens, freshPlaylists] = await Promise.all([
          fetchScreensList(),
          fetchPlaylistsList(),
        ]);
        if (cancelled || epoch !== authSessionEpochRef.current) return;
        setScreens((prev) => mergeScreensPreservingPendingCode(prev, freshScreens));
        setPlaylists(freshPlaylists);
        setDataError(null);
      } catch (err) {
        const parsed = extractApiError(err);
        if (parsed.status === 429 && parsed.retryAfterSeconds) {
          scheduleNext(Math.max(15000, parsed.retryAfterSeconds * 1000));
          return;
        }
      }
      scheduleNext(20000);
    };

    scheduleNext(20000);
    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isAuthenticated]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const registerScreenWithCode = async (payload: {
    name: string;
    description?: string;
    orientation: ScreenOrientation;
    resolution?: string;
    defaultImageDuration?: number;
  }) => {
    try {
      const { screen, verificationCode } = await createScreenApi({
        screenName: payload.name,
        description: payload.description,
        orientation: payload.orientation,
        resolution: payload.resolution,
        defaultImageDuration: payload.defaultImageDuration,
      });

      setScreens((prev) => [screen, ...prev]);
      void fetchPlaylistsList()
        .then(setPlaylists)
        .catch(() => {});

      showToast(
        'info',
        'Screen Registered',
        `"${screen.name}" is pending verification. Share code ${verificationCode.code} with the player.`
      );
      return { screen, verificationCode };
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to register screen.');
      showToast('error', 'Screen Registration Failed', parsed.message);
      throw error;
    }
  };

  const generateVerificationCode = async (
    screenId: string
  ): Promise<VerificationCodePayload | null> => {
    try {
      const { screen, verificationCode } = await generateScreenCodeApi(screenId);
      clearPlayerSessionForScreen(screenId);
      setScreens((prev) => prev.map((s) => (s.id === screenId ? screen : s)));
      showToast(
        'info',
        'Verification Code Generated',
        `New 6-digit code ${verificationCode.code} expires in 10 minutes.`
      );
      return verificationCode;
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to generate verification code.');
      showToast('error', 'Code Generation Failed', parsed.message);
      return null;
    }
  };

  const revokeScreenDevice = async (screenId: string): Promise<void> => {
    try {
      const updated = await revokeScreenApi(screenId);
      clearPlayerSessionForScreen(screenId);
      setScreens((prev) => prev.map((s) => (s.id === screenId ? updated : s)));
      showToast(
        'warning',
        'Device Revoked',
        `"${updated.name}" has been revoked and cannot play advertisements.`
      );
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to revoke device.');
      showToast('error', 'Revoke Failed', parsed.message);
      throw error;
    }
  };

  const updateScreen = async (
    id: string,
    updates: {
      name?: string;
      description?: string;
      orientation?: ScreenOrientation;
      defaultImageDuration?: number;
      operatingHours?: OperatingHours;
      assignedPlaylist?: string | null;
    }
  ) => {
    try {
      const updated = await updateScreenApi(id, {
        ...(updates.name !== undefined ? { screenName: updates.name } : {}),
        ...(updates.description !== undefined ? { description: updates.description } : {}),
        ...(updates.orientation !== undefined ? { orientation: updates.orientation } : {}),
        ...(updates.defaultImageDuration !== undefined
          ? { defaultImageDuration: updates.defaultImageDuration }
          : {}),
        ...(updates.operatingHours !== undefined ? { operatingHours: updates.operatingHours } : {}),
        ...(updates.assignedPlaylist !== undefined
          ? { assignedPlaylist: updates.assignedPlaylist }
          : {}),
      });
      setScreens((prev) => prev.map((s) => (s.id === id ? updated : s)));
      if (updates.assignedPlaylist !== undefined) {
        await syncScreensAndPlaylistsQuietly();
      }
      showToast('success', 'Screen Updated', 'Screen changes saved successfully.');
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to update screen.');
      showToast('error', 'Update Failed', parsed.message);
      throw error;
    }
  };

  const deleteScreen = async (id: string) => {
    try {
      const target = screens.find((s) => s.id === id);
      await deleteScreenApi(id);
      clearPlayerSessionForScreen(id);
      setScreens((prev) => prev.filter((s) => s.id !== id));
      void fetchPlaylistsList()
        .then(setPlaylists)
        .catch(() => {});
      showToast('info', 'Screen Deleted', `"${target?.name || 'Screen'}" was removed.`);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to delete screen.');
      showToast('error', 'Delete Failed', parsed.message);
      throw error;
    }
  };

  const uploadMediaFile = async (
    file: File,
    metadata?: { orientation?: ScreenOrientation; duration?: number; title?: string },
    onProgress?: (percent: number) => void,
    signal?: AbortSignal
  ): Promise<MediaAsset> => {
    try {
      const uploaded = await uploadContentFile(file, metadata, onProgress, signal);
      setMediaAssets((prev) => [uploaded, ...prev]);
      setContentPagination((prev) => ({
        ...prev,
        total: prev.total + 1,
        totalPages: Math.max(1, Math.ceil((prev.total + 1) / Math.max(1, prev.limit))),
      }));
      showToast('success', 'File Uploaded', `"${uploaded.filename}" uploaded successfully.`);
      return uploaded;
    } catch (error) {
      if ((error as { name?: string })?.name === 'CanceledError' || (error as { code?: string })?.code === 'ERR_CANCELED') {
        throw new Error('Upload cancelled.');
      }
      const parsed = extractApiError(error, 'Failed to upload file.');
      showToast('error', 'Upload Failed', parsed.message);
      throw new Error(parsed.message);
    }
  };

  const renameMediaAsset = async (id: string, newFilename: string) => {
    try {
      const updated = await renameContentItem(id, newFilename);
      setMediaAssets((prev) => prev.map((m) => (m.id === id ? updated : m)));
      void fetchPlaylistsList()
        .then(setPlaylists)
        .catch(() => {});
      showToast('success', 'File Renamed', `Updated to "${updated.filename}".`);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to rename media.');
      showToast('error', 'Rename Failed', parsed.message);
      throw error;
    }
  };

  const deleteMediaAsset = async (id: string, force = false) => {
    try {
      const asset = mediaAssets.find((m) => m.id === id);
      await deleteContentItem(id, force);
      setMediaAssets((prev) => prev.filter((m) => m.id !== id));
      setContentPagination((prev) => {
        const nextTotal = Math.max(0, prev.total - 1);
        return {
          ...prev,
          total: nextTotal,
          totalPages: Math.max(1, Math.ceil(nextTotal / Math.max(1, prev.limit))),
        };
      });
      if (force) {
        void syncScreensAndPlaylistsQuietly();
      }
      showToast('info', 'Media Deleted', `"${asset?.filename || 'File'}" removed.`);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to delete media.');
      if (parsed.code !== 'CONTENT_IN_USE') {
        showToast('error', 'Delete Failed', parsed.message);
      }
      throw error;
    }
  };

  const deleteMediaAssets = async (
    ids: string[],
    force = false
  ): Promise<{ deletedIds: string[]; conflictMessage: string | null }> => {
    const deletedIds: string[] = [];
    let conflictMessage: string | null = null;

    for (const id of ids) {
      try {
        await deleteContentItem(id, force);
        deletedIds.push(id);
      } catch (error) {
        const parsed = extractApiError(error, 'Failed to delete selected files.');
        if (parsed.code === 'CONTENT_IN_USE') {
          conflictMessage = parsed.message;
        } else {
          showToast('error', 'Bulk Delete Failed', parsed.message);
        }
        break;
      }
    }

    if (deletedIds.length > 0) {
      setMediaAssets((prev) => prev.filter((m) => !deletedIds.includes(m.id)));
      setContentPagination((prev) => {
        const nextTotal = Math.max(0, prev.total - deletedIds.length);
        return {
          ...prev,
          total: nextTotal,
          totalPages: Math.max(1, Math.ceil(nextTotal / Math.max(1, prev.limit))),
        };
      });
      void syncScreensAndPlaylistsQuietly();
      if (!conflictMessage) {
        showToast('info', 'Files Deleted', `Deleted ${deletedIds.length} files.`);
      }
    }

    return { deletedIds, conflictMessage };
  };

  const getScreenPlaylist = (screenId: string): Playlist | undefined => {
    const screen = screens.find((s) => s.id === screenId);
    if (!screen) return undefined;
    if (screen.assignedPlaylistId) {
      const existing = playlists.find((p) => p.id === screen.assignedPlaylistId);
      if (existing) return existing;
    }
    return playlists.find(
      (p) => p.screenId === screenId || p.assignedScreenIds?.includes(screenId)
    );
  };

  const applyPlaylistToLocalState = useCallback((savedPlaylist: Playlist) => {
    const assignedIds = new Set(savedPlaylist.assignedScreenIds || []);
    const computeNextPlaylists = (prev: Playlist[]): Playlist[] => {
      const exists = prev.some((p) => p.id === savedPlaylist.id);
      const next = exists
        ? prev.map((p) => (p.id === savedPlaylist.id ? savedPlaylist : p))
        : [savedPlaylist, ...prev];
      return next.map((p) =>
        p.id === savedPlaylist.id
          ? savedPlaylist
          : {
              ...p,
              assignedScreenIds: (p.assignedScreenIds || []).filter((sid) => !assignedIds.has(sid)),
              assignedScreens: (p.assignedScreens || []).filter((s) => !assignedIds.has(s.id)),
            }
      );
    };
    const computeNextScreens = (prev: Screen[]): Screen[] =>
      prev.map((s) => {
        if (assignedIds.has(s.id)) {
          return {
            ...s,
            assignedPlaylistId: savedPlaylist.id,
            assignedPlaylistName: savedPlaylist.name,
            assignedPlaylistItemCount: savedPlaylist.items.length,
            assignedPlaylistDuration: savedPlaylist.totalDuration,
          };
        }
        if (s.assignedPlaylistId === savedPlaylist.id) {
          return {
            ...s,
            assignedPlaylistId: null,
            assignedPlaylistName: null,
            assignedPlaylistItemCount: 0,
            assignedPlaylistDuration: 0,
          };
        }
        return s;
      });

    // Update refs synchronously so sequential multi-file uploads reuse a newly created playlist
    playlistsRef.current = computeNextPlaylists(playlistsRef.current);
    screensRef.current = computeNextScreens(screensRef.current);
    setPlaylists(computeNextPlaylists);
    setScreens(computeNextScreens);
  }, []);

  const saveScreenPlaylist = async (screenId: string, items: PlaylistItem[]) => {
    try {
      const existing = getScreenPlaylist(screenId);
      let savedPlaylist: Playlist;
      if (existing) {
        savedPlaylist = await updatePlaylistItemsApi(existing.id, items);
      } else {
        const screen = screens.find((s) => s.id === screenId);
        const created = await createPlaylistApi({
          name: `${screen?.name || 'Screen'} Playlist`,
          assignedScreens: [screenId],
          items: items.map((item, idx) => ({
            contentId: item.mediaAssetId,
            order: idx + 1,
            duration:
              item.type === 'video'
                ? item.durationSeconds ?? null
                : Math.min(3600, Math.max(1, Number(item.durationSeconds) || 10)),
          })),
        });
        savedPlaylist = created;
      }

      applyPlaylistToLocalState(savedPlaylist);
      showToast('success', 'Playlist Saved', 'Playlist changes saved successfully.');
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to save playlist.');
      showToast('error', 'Save Failed', parsed.message);
      throw error;
    }
  };

  const addContentToScreenPlaylist = async (
    screenId: string,
    asset: MediaAsset,
    durationSeconds?: number
  ): Promise<Playlist> => {
    const screen = screensRef.current.find((s) => s.id === screenId);
    const resolvedDuration =
      asset.type === 'video'
        ? asset.durationSeconds ?? null
        : Math.min(
            3600,
            Math.max(
              1,
              durationSeconds ??
                (screen?.defaultImageDuration || asset.durationSeconds || 10)
            )
          );
    const existing = screen?.assignedPlaylistId
      ? playlistsRef.current.find((p) => p.id === screen.assignedPlaylistId)
      : playlistsRef.current.find(
          (p) => p.screenId === screenId || p.assignedScreenIds?.includes(screenId)
        );

    try {
      let savedPlaylist: Playlist;
      if (existing) {
        if (existing.items.some((item) => item.mediaAssetId === asset.id)) {
          return existing;
        }
        savedPlaylist = await addPlaylistItemApi(existing.id, asset.id, resolvedDuration);
      } else {
        savedPlaylist = await createPlaylistApi({
          name: `${screen?.name || 'Screen'} Playlist`,
          assignedScreens: [screenId],
          items: [
            {
              contentId: asset.id,
              order: 1,
              duration: resolvedDuration,
            },
          ],
        });
      }
      applyPlaylistToLocalState(savedPlaylist);
      return savedPlaylist;
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to add content to screen playlist.');
      showToast('error', 'Playlist Assignment Failed', parsed.message);
      throw error;
    }
  };

  const removeContentFromScreenPlaylist = async (
    screenId: string,
    contentId: string
  ): Promise<Playlist | null> => {
    const existing = getScreenPlaylist(screenId);
    if (!existing) return null;
    try {
      const savedPlaylist = await removePlaylistItemApi(existing.id, contentId);
      applyPlaylistToLocalState(savedPlaylist);
      showToast(
        'info',
        'Removed From Screen',
        'Media removed from this screen playlist. The file remains in Content Library.'
      );
      return savedPlaylist;
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to remove media from screen.');
      showToast('error', 'Remove Failed', parsed.message);
      throw error;
    }
  };

  const createPlaylist = async (payload: {
    name: string;
    description?: string;
    assignedScreens?: string[];
    items?: Array<{ contentId: string; order: number; duration?: number | null }>;
  }): Promise<Playlist> => {
    try {
      const created = await createPlaylistApi(payload);
      applyPlaylistToLocalState(created);
      showToast('success', 'Playlist Created', `"${created.name}" is ready to edit.`);
      return created;
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to create playlist.');
      showToast('error', 'Create Failed', parsed.message);
      throw error;
    }
  };

  const updatePlaylist = async (
    playlistId: string,
    payload: {
      name?: string;
      description?: string;
      items?: PlaylistItem[];
    }
  ): Promise<Playlist> => {
    try {
      const updated = await updatePlaylistMetaApi(playlistId, payload);
      applyPlaylistToLocalState(updated);
      showToast('success', 'Playlist Updated', `"${updated.name}" saved successfully.`);
      return updated;
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to update playlist.');
      showToast('error', 'Update Failed', parsed.message);
      throw error;
    }
  };

  const deletePlaylist = async (playlistId: string, force = false): Promise<void> => {
    try {
      const target = playlists.find((p) => p.id === playlistId);
      await deletePlaylistApi(playlistId, force);
      setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      setScreens((prev) =>
        prev.map((s) =>
          s.assignedPlaylistId === playlistId
            ? {
                ...s,
                assignedPlaylistId: null,
                assignedPlaylistName: null,
                assignedPlaylistItemCount: 0,
                assignedPlaylistDuration: 0,
              }
            : s
        )
      );
      showToast('info', 'Playlist Deleted', `"${target?.name || 'Playlist'}" was deleted.`);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to delete playlist.');
      if (parsed.code !== 'PLAYLIST_IN_USE') {
        showToast('error', 'Delete Failed', parsed.message);
      }
      throw error;
    }
  };

  const assignPlaylistScreens = async (
    playlistId: string,
    screenIds: string[]
  ): Promise<Playlist> => {
    try {
      const updated = await assignPlaylistScreensApi(playlistId, screenIds);
      applyPlaylistToLocalState(updated);
      showToast(
        'success',
        'Screens Assigned',
        `"${updated.name}" assigned to ${screenIds.length} screen${screenIds.length === 1 ? '' : 's'}.`
      );
      return updated;
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to assign screens.');
      showToast('error', 'Assignment Failed', parsed.message);
      throw error;
    }
  };

  const exposedScreens = isAuthenticated ? screens : [];
  const exposedMediaAssets = isAuthenticated ? mediaAssets : [];
  const exposedPlaylists = isAuthenticated ? playlists : [];
  const exposedPagination = isAuthenticated
    ? contentPagination
    : { page: 1, limit: DEFAULT_CONTENT_LIMIT, total: 0, totalPages: 1 };
  const exposedIsLoading = isAuthLoading ? true : isAuthenticated ? isLoadingData : false;
  const exposedDataError = isAuthenticated ? dataError : null;

  return (
    <AppContext.Provider
      value={{
        screens: exposedScreens,
        mediaAssets: exposedMediaAssets,
        contentPagination: exposedPagination,
        playlists: exposedPlaylists,
        toasts,
        theme,
        isLoadingData: exposedIsLoading,
        dataError: exposedDataError,
        toggleTheme,
        refreshAllData,
        loadContentPage,
        registerScreenWithCode,
        generateVerificationCode,
        revokeScreenDevice,
        updateScreen,
        deleteScreen,
        uploadMediaFile,
        renameMediaAsset,
        deleteMediaAsset,
        deleteMediaAssets,
        getScreenPlaylist,
        saveScreenPlaylist,
        addContentToScreenPlaylist,
        removeContentFromScreenPlaylist,
        createPlaylist,
        updatePlaylist,
        deletePlaylist,
        assignPlaylistScreens,
        showToast,
        removeToast,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};
