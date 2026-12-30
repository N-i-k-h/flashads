import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import {FlashAdsHeader} from './src/components/FlashAdsHeader';
import {AuthenticatedReadyScreen} from './src/screens/AuthenticatedReadyScreen';
import {PairingScreen} from './src/screens/PairingScreen';
import {PlayerOptionsScreen} from './src/screens/PlayerOptionsScreen';
import {
  PairingSuccessScreen,
  type PostPairingDownloadState,
} from './src/screens/PairingSuccessScreen';
import {PlaybackScreen} from './src/screens/PlaybackScreen';
import {
  detectRuntimeDevice,
  resolveAdminAssignedCategory,
} from './src/services/deviceDetection';
import {
  canDrawOverlays,
  getAutoStartOnBoot,
  openOverlayPermissionSettings,
} from './src/services/displayControl';
import {
  clearManifestDatabase,
  getActiveManifest,
} from './src/services/manifestStore';
import {
  clearAllCachedMedia,
  getCacheStorageStats,
  isManifestCompletelyIntact,
  verifyManifestPlayableItems,
} from './src/services/mediaCache';
import {
  fetchPlayerScreenState,
  isAuthRejectedError,
  revokeDeviceSession,
  rotateDeviceToken,
  sendDeviceHeartbeat,
  verifyPairingCode,
} from './src/services/playerApi';
import {
  buildManifestSignature,
  checkNetworkOnline,
  synchronizePlaylist,
} from './src/services/playlistSync';
import {
  buildClientDeviceId,
  clearDeviceCredentials,
  loadDeviceCredentials,
  saveDeviceCredentials,
} from './src/services/secureStorage';
import {COLORS} from './src/theme/colors';
import type {
  CacheStorageStats,
  LocalPlaylistManifest,
  PlayerApiError,
  PlayerPlaylistSummary,
  StoredDeviceCredentials,
  SyncProgressInfo,
} from './src/types/player';

type Stage =
  | 'booting'
  | 'boot_error'
  | 'pairing'
  | 'paired_success'
  | 'authenticated_ready'
  | 'playing';

const HEARTBEAT_CHECK_INTERVAL_MS = 30000;
const HEARTBEAT_BACKOFF_MAX_MS = 5 * 60 * 1000;
const PLAYLIST_SYNC_INTERVAL_MS = 45000;
const SYNC_BACKOFF_MAX_MS = 5 * 60 * 1000;
const APPSTATE_MIN_HEARTBEAT_GAP_MS = 10000;
const APPSTATE_MIN_SYNC_GAP_MS = 15000;
const NETINFO_RECONNECT_DEBOUNCE_MS = 2000;
const HEARTBEAT_NOTICE_FAILURE_THRESHOLD = 3;
const TOKEN_ROTATION_INTERVAL_MS = 24 * 60 * 60 * 1000;

function areCredentialsEqual(
  a: StoredDeviceCredentials | null,
  b: StoredDeviceCredentials | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.screenId === b.screenId &&
    a.screenName === b.screenName &&
    a.deviceId === b.deviceId &&
    a.deviceToken === b.deviceToken &&
    a.adminAssignedCategory === b.adminAssignedCategory &&
    a.orientation === b.orientation &&
    a.resolution === b.resolution &&
    a.rotatedAt === b.rotatedAt &&
    a.pendingRotationKey === b.pendingRotationKey &&
    a.pendingRotationFromToken === b.pendingRotationFromToken &&
    a.runtimeDevice.runtimeCategory === b.runtimeDevice.runtimeCategory &&
    a.runtimeDevice.useTvInterface === b.runtimeDevice.useTvInterface
  );
}

function areCacheStatsEqual(
  a: CacheStorageStats,
  b: CacheStorageStats,
): boolean {
  return (
    a.totalBytes === b.totalBytes &&
    a.verifiedFileCount === b.verifiedFileCount &&
    a.freeSpaceBytes === b.freeSpaceBytes
  );
}

function generateIdempotencyKey(): string {
  const part = () =>
    Math.floor(Math.random() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
  return `rot-${Date.now().toString(36)}-${part()}-${part()}-${part()}`;
}

function App(): React.JSX.Element {
  const runtimeDevice = useMemo(() => detectRuntimeDevice(), []);

  const [stage, setStage] = useState<Stage>('booting');
  const [bootErrorMessage, setBootErrorMessage] = useState<string | null>(null);
  const [credentials, setCredentials] =
    useState<StoredDeviceCredentials | null>(null);
  const [pairingError, setPairingError] = useState<PlayerApiError | null>(null);
  const [isSubmittingCode, setIsSubmittingCode] = useState(false);

  const [connectionOnline, setConnectionOnline] = useState(true);
  const [readyNotice, setReadyNotice] = useState<string | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(false);
  const [showPlayerOptions, setShowPlayerOptions] = useState(false);
  const [bootSettingVersion, setBootSettingVersion] = useState(0);
  const [overlayAllowed, setOverlayAllowed] = useState(true);
  const [overlayPermissionNeeded, setOverlayPermissionNeeded] = useState(false);
  const [overlayPromptDismissed, setOverlayPromptDismissed] = useState(false);
  const [overlayPromptError, setOverlayPromptError] = useState<string | null>(
    null,
  );
  const [overlayFocusedButton, setOverlayFocusedButton] = useState<
    'allow' | 'not_now' | null
  >(null);

  const [activeManifest, setActiveManifest] =
    useState<LocalPlaylistManifest | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStorageStats>({
    totalBytes: 0,
    verifiedFileCount: 0,
    freeSpaceBytes: 0,
  });
  const [syncProgress, setSyncProgress] = useState<SyncProgressInfo | null>(
    null,
  );
  const [isSyncing, setIsSyncing] = useState(false);

  const [prefetchedState, setPrefetchedState] =
    useState<PlayerPlaylistSummary | null>(null);
  const [isFetchingInitialPlaylist, setIsFetchingInitialPlaylist] =
    useState(false);
  const [playlistFetchError, setPlaylistFetchError] = useState<string | null>(
    null,
  );
  const [postPairingDownloadState, setPostPairingDownloadState] =
    useState<PostPairingDownloadState>('idle');
  const [postPairingDownloadError, setPostPairingDownloadError] = useState<
    string | null
  >(null);

  const mountedRef = useRef(true);
  const sessionEpochRef = useRef(0);
  const credentialsRef = useRef<StoredDeviceCredentials | null>(null);
  const wasOnlineRef = useRef(true);
  const submittingLockRef = useRef(false);
  const validatingLockRef = useRef(false);
  const rotatingLockRef = useRef(false);
  const unpairingLockRef = useRef(false);
  const syncLockRef = useRef(false);
  const abortSyncRef = useRef(false);
  const autoPlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionActiveRef = useRef(false);
  const lastHeartbeatAtRef = useRef(0);
  const nextHeartbeatAllowedAtRef = useRef(0);
  const heartbeatFailureCountRef = useRef(0);
  const lastLoggedHeartbeatErrorRef = useRef<string | null>(null);
  const lastSyncAtRef = useRef(0);
  const nextSyncAllowedAtRef = useRef(0);
  const syncFailureCountRef = useRef(0);
  const activeManifestRef = useRef<LocalPlaylistManifest | null>(null);

  useEffect(() => {
    credentialsRef.current = credentials;
  }, [credentials]);

  useEffect(() => {
    activeManifestRef.current = activeManifest;
  }, [activeManifest]);

  const clearAutoPlayTimer = useCallback(() => {
    if (autoPlayTimerRef.current) {
      clearTimeout(autoPlayTimerRef.current);
      autoPlayTimerRef.current = null;
    }
  }, []);

  const clearBackgroundTimers = useCallback(() => {
    if (heartbeatTimerRef.current) {
      clearTimeout(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sessionActiveRef.current = false;
      clearAutoPlayTimer();
      clearBackgroundTimers();
    };
  }, [clearAutoPlayTimer, clearBackgroundTimers]);

  const refreshStats = useCallback(
    async (manifest: LocalPlaylistManifest | null) => {
      try {
        const stats = await getCacheStorageStats(manifest);
        if (mountedRef.current) {
          setCacheStats(prev => (areCacheStatsEqual(prev, stats) ? prev : stats));
        }
      } catch {
        // Non-fatal stats refresh failure
      }
    },
    [],
  );

  const handleRevokedOrInvalidSession = useCallback(
    async (message: string, expectedToken?: string) => {
      // Never let a stale request using an older pre-rotation token wipe newer credentials
      if (
        expectedToken &&
        credentialsRef.current &&
        credentialsRef.current.deviceToken !== expectedToken
      ) {
        return;
      }

      sessionEpochRef.current += 1;
      sessionActiveRef.current = false;
      abortSyncRef.current = true;
      clearAutoPlayTimer();
      clearBackgroundTimers();
      heartbeatFailureCountRef.current = 0;
      syncFailureCountRef.current = 0;
      nextHeartbeatAllowedAtRef.current = 0;
      nextSyncAllowedAtRef.current = 0;
      lastLoggedHeartbeatErrorRef.current = null;

      await Promise.allSettled([
        clearDeviceCredentials(),
        clearManifestDatabase(),
        clearAllCachedMedia(),
      ]);

      credentialsRef.current = null;
      activeManifestRef.current = null;
      if (!mountedRef.current) {
        return;
      }
      setCredentials(null);
      setActiveManifest(null);
      setPrefetchedState(null);
      setPlaylistFetchError(null);
      setPostPairingDownloadState('idle');
      setPostPairingDownloadError(null);
      setCacheStats(prev =>
        prev.totalBytes === 0 &&
        prev.verifiedFileCount === 0 &&
        prev.freeSpaceBytes === 0
          ? prev
          : {totalBytes: 0, verifiedFileCount: 0, freeSpaceBytes: 0},
      );
      setSyncProgress(null);
      setConnectionOnline(false);
      setReadyNotice(null);
      setPairingError({
        kind: 'DEVICE_REVOKED',
        statusCode: 401,
        message,
        hasBackendAuthCode: true,
      });
      setStage('pairing');
    },
    [clearAutoPlayTimer, clearBackgroundTimers],
  );

  const runPlaylistSyncRef = useRef<
    (
      activeCreds: StoredDeviceCredentials,
      options?: {
        prefetched?: PlayerPlaylistSummary | null;
        autoPlayIfReady?: boolean;
        background?: boolean;
      },
    ) => Promise<void>
  >(async () => {});

  const validateSessionRef = useRef<
    (
      activeCreds: StoredDeviceCredentials,
      options?: {
        showFeedbackNotice?: boolean;
        preserveStage?: boolean;
        manual?: boolean;
        fetchScreenState?: boolean;
      },
    ) => Promise<void>
  >(async () => {});

  const scheduleNextHeartbeat = useCallback((delayMs: number) => {
    if (heartbeatTimerRef.current) {
      clearTimeout(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
    if (!sessionActiveRef.current || !mountedRef.current) {
      return;
    }
    const safeDelay = Math.max(HEARTBEAT_CHECK_INTERVAL_MS, delayMs);
    heartbeatTimerRef.current = setTimeout(() => {
      heartbeatTimerRef.current = null;
      const current = credentialsRef.current;
      if (sessionActiveRef.current && current) {
        validateSessionRef.current(current, {
          preserveStage: true,
          manual: false,
          fetchScreenState: false,
        });
      }
    }, safeDelay);
  }, []);

  const scheduleNextSync = useCallback((delayMs: number) => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    if (!sessionActiveRef.current || !mountedRef.current) {
      return;
    }
    const safeDelay = Math.max(PLAYLIST_SYNC_INTERVAL_MS, delayMs);
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null;
      const current = credentialsRef.current;
      if (sessionActiveRef.current && current) {
        runPlaylistSyncRef.current(current, {background: true});
      }
    }, safeDelay);
  }, []);

  const runPlaylistSync = useCallback(
    async (
      activeCreds: StoredDeviceCredentials,
      options?: {
        prefetched?: PlayerPlaylistSummary | null;
        autoPlayIfReady?: boolean;
        background?: boolean;
      },
    ): Promise<void> => {
      const isBackground = Boolean(options?.background);
      if (
        syncLockRef.current ||
        rotatingLockRef.current ||
        unpairingLockRef.current
      ) {
        return;
      }
      if (isBackground && Date.now() < nextSyncAllowedAtRef.current) {
        scheduleNextSync(nextSyncAllowedAtRef.current - Date.now());
        return;
      }

      const epoch = sessionEpochRef.current;
      const syncToken =
        credentialsRef.current?.deviceToken || activeCreds.deviceToken;
      syncLockRef.current = true;
      abortSyncRef.current = false;
      lastSyncAtRef.current = Date.now();
      if (!isBackground) {
        setIsSyncing(true);
      }

      let nextDelayMs = PLAYLIST_SYNC_INTERVAL_MS;

      try {
        const result = await synchronizePlaylist({
          deviceToken: syncToken,
          prefetchedState: options?.prefetched ?? null,
          background: isBackground,
          onProgress: info => {
            if (!mountedRef.current || epoch !== sessionEpochRef.current) {
              return;
            }
            // Background checks stay silent unless actual files are downloading/activating
            if (
              isBackground &&
              info.phase !== 'downloading' &&
              info.phase !== 'activating' &&
              info.phase !== 'cleaning'
            ) {
              return;
            }
            setSyncProgress(info);
          },
          shouldAbort: () =>
            abortSyncRef.current || epoch !== sessionEpochRef.current,
        });

        if (!mountedRef.current || epoch !== sessionEpochRef.current) {
          return;
        }

        if (result.status === 'revoked') {
          await handleRevokedOrInvalidSession(
            result.message ||
              'Device credential is invalid or revoked. Pair this screen again.',
            syncToken,
          );
          return;
        }

        if (result.status === 'synced' || result.status === 'synced_empty') {
          syncFailureCountRef.current = 0;
          const prevSig = buildManifestSignature(activeManifestRef.current);
          const nextSig = buildManifestSignature(result.manifest);
          if (prevSig !== nextSig) {
            activeManifestRef.current = result.manifest;
            setActiveManifest(result.manifest);
            await refreshStats(result.manifest);
          }
          setConnectionOnline(true);
          if (isBackground) {
            setSyncProgress(prev => (prev === null ? prev : null));
          }
          if (
            options?.autoPlayIfReady &&
            result.manifest &&
            (await isManifestCompletelyIntact(result.manifest))
          ) {
            setStage('playing');
          }
        } else if (result.status === 'up_to_date') {
          syncFailureCountRef.current = 0;
          // Preserve existing manifest object reference and avoid redundant stats/banner updates
          if (!activeManifestRef.current && result.manifest) {
            activeManifestRef.current = result.manifest;
            setActiveManifest(result.manifest);
            await refreshStats(result.manifest);
          }
          setConnectionOnline(true);
          if (isBackground) {
            setSyncProgress(prev => (prev === null ? prev : null));
          }
          if (
            options?.autoPlayIfReady &&
            result.manifest &&
            (await isManifestCompletelyIntact(result.manifest))
          ) {
            setStage('playing');
          }
        } else {
          // Offline, rate-limited, or failed sync: back off cleanly and preserve current manifest
          syncFailureCountRef.current += 1;
          if (result.error?.statusCode === 429) {
            nextDelayMs = Math.max(
              PLAYLIST_SYNC_INTERVAL_MS,
              (result.error.retryAfterSeconds ?? 60) * 1000,
            );
          } else {
            nextDelayMs = Math.min(
              SYNC_BACKOFF_MAX_MS,
              PLAYLIST_SYNC_INTERVAL_MS *
                Math.pow(2, Math.min(syncFailureCountRef.current - 1, 3)),
            );
          }
          if (!activeManifestRef.current && result.manifest) {
            activeManifestRef.current = result.manifest;
            setActiveManifest(result.manifest);
            await refreshStats(result.manifest);
          }
          if (result.status === 'offline') {
            setConnectionOnline(false);
          }
          if (isBackground) {
            setSyncProgress(prev => (prev === null ? prev : null));
          }
        }
      } catch {
        syncFailureCountRef.current += 1;
        nextDelayMs = Math.min(
          SYNC_BACKOFF_MAX_MS,
          PLAYLIST_SYNC_INTERVAL_MS *
            Math.pow(2, Math.min(syncFailureCountRef.current - 1, 3)),
        );
      } finally {
        syncLockRef.current = false;
        nextSyncAllowedAtRef.current = Date.now() + nextDelayMs;
        if (mountedRef.current && epoch === sessionEpochRef.current) {
          if (!isBackground) {
            setIsSyncing(false);
          }
          scheduleNextSync(nextDelayMs);
        }
      }
    },
    [handleRevokedOrInvalidSession, refreshStats, scheduleNextSync],
  );

  const validateStoredSession = useCallback(
    async (
      activeCreds: StoredDeviceCredentials,
      options?: {
        showFeedbackNotice?: boolean;
        preserveStage?: boolean;
        manual?: boolean;
        fetchScreenState?: boolean;
      },
    ): Promise<void> => {
      const isManual = Boolean(options?.manual);
      const shouldFetchScreenState = Boolean(
        options?.fetchScreenState ?? isManual,
      );
      if (validatingLockRef.current || unpairingLockRef.current) {
        return;
      }
      if (!isManual && Date.now() < nextHeartbeatAllowedAtRef.current) {
        scheduleNextHeartbeat(nextHeartbeatAllowedAtRef.current - Date.now());
        return;
      }

      const epoch = sessionEpochRef.current;
      let currentCreds = credentialsRef.current || activeCreds;
      validatingLockRef.current = true;
      lastHeartbeatAtRef.current = Date.now();
      if (isManual) {
        setIsCheckingSession(true);
      }

      let nextDelayMs = HEARTBEAT_CHECK_INTERVAL_MS;

      try {
        // If a previous rotation lost its response mid-flight, recover using persisted Keystore idempotency key
        let justRecoveredRotation = false;
        if (
          currentCreds.pendingRotationKey &&
          currentCreds.pendingRotationFromToken &&
          !rotatingLockRef.current
        ) {
          rotatingLockRef.current = true;
          try {
            const recovered = await rotateDeviceToken(
              currentCreds.pendingRotationFromToken,
              {idempotencyKey: currentCreds.pendingRotationKey},
            );
            if (epoch !== sessionEpochRef.current) {
              return;
            }
            const nextToken = recovered.deviceCredentials?.deviceToken;
            if (nextToken && nextToken.length >= 16) {
              const recoveredCreds: StoredDeviceCredentials = {
                ...currentCreds,
                deviceToken: nextToken,
                rotatedAt: recovered.deviceCredentials.rotatedAt,
                pendingRotationKey: undefined,
                pendingRotationFromToken: undefined,
              };
              await saveDeviceCredentials(recoveredCreds);
              credentialsRef.current = recoveredCreds;
              currentCreds = recoveredCreds;
              justRecoveredRotation = true;
            }
          } catch (recoverErr) {
            if (isAuthRejectedError(recoverErr)) {
              const clearedPending: StoredDeviceCredentials = {
                ...currentCreds,
                pendingRotationKey: undefined,
                pendingRotationFromToken: undefined,
              };
              await saveDeviceCredentials(clearedPending).catch(() => {});
              credentialsRef.current = clearedPending;
              currentCreds = clearedPending;
            }
          } finally {
            rotatingLockRef.current = false;
          }
        }

        const tokenForBeat = currentCreds.deviceToken;
        const heartbeat = await sendDeviceHeartbeat(tokenForBeat);
        if (!mountedRef.current || epoch !== sessionEpochRef.current) {
          return;
        }
        if (heartbeat.pairingStatus !== 'verified') {
          await handleRevokedOrInvalidSession(
            'This screen is no longer verified. Enter a new 6-digit pairing code.',
            tokenForBeat,
          );
          return;
        }

        let updatedCreds: StoredDeviceCredentials = currentCreds;

        // Only query /player/playlist during bootstrap or manual verification;
        // periodic 30s heartbeats skip duplicate playlist fetches.
        if (shouldFetchScreenState) {
          try {
            const remoteState = await fetchPlayerScreenState(tokenForBeat);
            if (!mountedRef.current || epoch !== sessionEpochRef.current) {
              return;
            }
            if (remoteState.screen.pairingStatus !== 'verified') {
              await handleRevokedOrInvalidSession(
                'This screen was revoked by an administrator. Enter a new pairing code.',
                tokenForBeat,
              );
              return;
            }

            const remoteAdminCategory = resolveAdminAssignedCategory({
              orientation: remoteState.screen.orientation,
              resolution: currentCreds.resolution,
              deviceCategory: remoteState.screen.deviceCategory,
              deviceType: remoteState.screen.deviceType,
            });

            if (
              remoteState.screen.screenName !== currentCreds.screenName ||
              remoteState.screen.orientation !== currentCreds.orientation ||
              remoteAdminCategory !== currentCreds.adminAssignedCategory
            ) {
              updatedCreds = {
                ...currentCreds,
                runtimeDevice,
                screenName: remoteState.screen.screenName,
                orientation: remoteState.screen.orientation,
                adminAssignedCategory: remoteAdminCategory,
              };
              await saveDeviceCredentials(updatedCreds);
              credentialsRef.current = updatedCreds;
            }
          } catch (playlistErr) {
            if (isAuthRejectedError(playlistErr)) {
              await handleRevokedOrInvalidSession(
                playlistErr.message,
                tokenForBeat,
              );
              return;
            }
          }
        }

        // Rotate device token securely once per 24h while online with persisted idempotency key
        const lastIssuedMs = Date.parse(
          updatedCreds.rotatedAt || updatedCreds.pairedAt || '',
        );
        const rotationDue =
          !Number.isNaN(lastIssuedMs) &&
          Date.now() - lastIssuedMs >= TOKEN_ROTATION_INTERVAL_MS;
        if (
          rotationDue &&
          !justRecoveredRotation &&
          !rotatingLockRef.current &&
          !syncLockRef.current
        ) {
          rotatingLockRef.current = true;
          const idempotencyKey = generateIdempotencyKey();
          const preRotateToken = updatedCreds.deviceToken;
          try {
            const stagedCreds: StoredDeviceCredentials = {
              ...updatedCreds,
              pendingRotationKey: idempotencyKey,
              pendingRotationFromToken: preRotateToken,
            };
            await saveDeviceCredentials(stagedCreds);
            credentialsRef.current = stagedCreds;

            const rotated = await rotateDeviceToken(preRotateToken, {
              idempotencyKey,
            });
            if (!mountedRef.current || epoch !== sessionEpochRef.current) {
              return;
            }
            const nextToken = rotated.deviceCredentials?.deviceToken;
            if (nextToken && nextToken.length >= 16) {
              const rotatedCreds: StoredDeviceCredentials = {
                ...updatedCreds,
                deviceToken: nextToken,
                rotatedAt: rotated.deviceCredentials.rotatedAt,
                pendingRotationKey: undefined,
                pendingRotationFromToken: undefined,
              };
              await saveDeviceCredentials(rotatedCreds);
              credentialsRef.current = rotatedCreds;
              updatedCreds = rotatedCreds;
            }
          } catch (rotateErr) {
            if (epoch !== sessionEpochRef.current) {
              return;
            }
            if (isAuthRejectedError(rotateErr)) {
              await handleRevokedOrInvalidSession(
                rotateErr.message,
                preRotateToken,
              );
              return;
            }
          } finally {
            rotatingLockRef.current = false;
          }
        }

        if (!mountedRef.current || epoch !== sessionEpochRef.current) {
          return;
        }
        heartbeatFailureCountRef.current = 0;
        lastLoggedHeartbeatErrorRef.current = null;
        credentialsRef.current = updatedCreds;
        setCredentials(prev =>
          areCredentialsEqual(prev, updatedCreds) ? prev : updatedCreds,
        );
        setConnectionOnline(true);
        if (options?.showFeedbackNotice) {
          setReadyNotice(
            `Session verified at ${new Date(heartbeat.lastSeen).toLocaleTimeString()}`,
          );
        } else {
          setReadyNotice(prev => (prev === null ? prev : null));
        }
        if (!options?.preserveStage) {
          setStage(prev => (prev === 'playing' ? 'playing' : 'authenticated_ready'));
        }
      } catch (err) {
        if (!mountedRef.current || epoch !== sessionEpochRef.current) {
          return;
        }
        if (isAuthRejectedError(err)) {
          await handleRevokedOrInvalidSession(
            err.message,
            currentCreds.deviceToken,
          );
          return;
        }
        const apiError = err as PlayerApiError;

        if (apiError?.statusCode === 429 || apiError?.kind === 'TOO_MANY_ATTEMPTS') {
          const retrySec = Math.max(
            Math.ceil(HEARTBEAT_CHECK_INTERVAL_MS / 1000),
            apiError.retryAfterSeconds ?? 60,
          );
          nextDelayMs = retrySec * 1000;
          const errKey = `429:${retrySec}`;
          if (lastLoggedHeartbeatErrorRef.current !== errKey) {
            lastLoggedHeartbeatErrorRef.current = errKey;
            setReadyNotice(
              `Heartbeat paused for ${retrySec}s (server rate limit).`,
            );
          }
          // 429 means the server IS reachable; do not falsely show "Offline Mode"
          if (!options?.preserveStage) {
            setStage(prev =>
              prev === 'playing' ? 'playing' : 'authenticated_ready',
            );
          }
          return;
        }

        heartbeatFailureCountRef.current += 1;
        nextDelayMs = Math.min(
          HEARTBEAT_BACKOFF_MAX_MS,
          HEARTBEAT_CHECK_INTERVAL_MS *
            Math.pow(2, Math.min(heartbeatFailureCountRef.current - 1, 4)),
        );
        setCredentials(prev =>
          prev && areCredentialsEqual(prev, currentCreds) ? prev : currentCreds,
        );
        if (
          isManual ||
          heartbeatFailureCountRef.current >= 2 ||
          apiError?.kind === 'NETWORK_ERROR'
        ) {
          setConnectionOnline(false);
        }
        if (
          isManual ||
          heartbeatFailureCountRef.current >= HEARTBEAT_NOTICE_FAILURE_THRESHOLD
        ) {
          setReadyNotice(
            apiError?.message ||
              'Offline mode active. Stored credential and cached playlist preserved.',
          );
        }
        if (!options?.preserveStage) {
          setStage(prev => (prev === 'playing' ? 'playing' : 'authenticated_ready'));
        }
      } finally {
        validatingLockRef.current = false;
        nextHeartbeatAllowedAtRef.current = Date.now() + nextDelayMs;
        if (mountedRef.current && epoch === sessionEpochRef.current) {
          if (isManual) {
            setIsCheckingSession(false);
          }
          scheduleNextHeartbeat(nextDelayMs);
        }
      }
    },
    [handleRevokedOrInvalidSession, runtimeDevice, scheduleNextHeartbeat],
  );

  useEffect(() => {
    runPlaylistSyncRef.current = runPlaylistSync;
  }, [runPlaylistSync]);

  useEffect(() => {
    validateSessionRef.current = validateStoredSession;
  }, [validateStoredSession]);

  const runBootstrap = useCallback(async (options?: {resetToBooting?: boolean}) => {
    const epoch = sessionEpochRef.current;
    if (options?.resetToBooting) {
      setBootErrorMessage(null);
      setStage('booting');
    }

    try {
      const saved = await loadDeviceCredentials();
      if (!mountedRef.current || epoch !== sessionEpochRef.current) {
        return;
      }
      if (!saved) {
        setStage('pairing');
        return;
      }

      const updatedCreds: StoredDeviceCredentials = {
        ...saved,
        runtimeDevice,
      };
      credentialsRef.current = updatedCreds;
      setCredentials(updatedCreds);

      // Treat SQLite/FS read errors safely without clearing valid Keystore credentials
      let cachedManifest: LocalPlaylistManifest | null = null;
      try {
        cachedManifest = await getActiveManifest();
      } catch {
        cachedManifest = null;
      }

      if (!mountedRef.current || epoch !== sessionEpochRef.current) {
        return;
      }

      setActiveManifest(cachedManifest);
      await refreshStats(cachedManifest);

      const playable = await verifyManifestPlayableItems(cachedManifest).catch(
        () => [],
      );
      if (!mountedRef.current || epoch !== sessionEpochRef.current) {
        return;
      }

      const hasCachedManifest =
        Boolean(cachedManifest) && cachedManifest!.items.length > 0;
      const allFilesAvailable =
        hasCachedManifest && playable.length === cachedManifest!.items.length;

      if (allFilesAvailable) {
        setStage('playing');
        await validateStoredSession(updatedCreds, {
          preserveStage: true,
          fetchScreenState: true,
        });
        if (mountedRef.current && epoch === sessionEpochRef.current) {
          runPlaylistSync(credentialsRef.current || updatedCreds, {
            background: true,
          });
        }
        return;
      }

      if (hasCachedManifest) {
        const online = await checkNetworkOnline();
        if (!mountedRef.current || epoch !== sessionEpochRef.current) {
          return;
        }

        if (!online) {
          wasOnlineRef.current = false;
          setConnectionOnline(false);
          if (playable.length > 0) {
            setStage('playing');
            return;
          }
          setReadyNotice(
            'Offline mode active. Cached playlist preserved; waiting for connectivity to restore missing media.',
          );
          setStage('authenticated_ready');
          return;
        }

        if (playable.length > 0) {
          setStage('playing');
          await validateStoredSession(updatedCreds, {
            preserveStage: true,
            fetchScreenState: true,
          });
          if (mountedRef.current && epoch === sessionEpochRef.current) {
            runPlaylistSync(credentialsRef.current || updatedCreds, {
              background: true,
            });
          }
        } else {
          await validateStoredSession(updatedCreds, {fetchScreenState: true});
          if (mountedRef.current && epoch === sessionEpochRef.current) {
            runPlaylistSync(credentialsRef.current || updatedCreds, {
              autoPlayIfReady: true,
              background: true,
            });
          }
        }
        return;
      }

      await validateStoredSession(updatedCreds, {fetchScreenState: true});
      if (mountedRef.current && epoch === sessionEpochRef.current) {
        runPlaylistSync(credentialsRef.current || updatedCreds, {
          background: true,
        });
      }
    } catch (err) {
      if (!mountedRef.current || epoch !== sessionEpochRef.current) {
        return;
      }
      // NEVER wipe Keystore credentials on transient storage/SQLite/Keystore errors
      setBootErrorMessage(
        err instanceof Error
          ? `Temporary startup error: ${err.message}. Stored credentials were preserved.`
          : 'Temporary startup error. Stored credentials were preserved.',
      );
      setStage('boot_error');
    }
  }, [refreshStats, runPlaylistSync, runtimeDevice, validateStoredSession]);

  useEffect(() => {
    let active = true;
    const kick = async () => {
      await Promise.resolve();
      if (active) {
        await runBootstrap();
      }
    };
    kick();
    return () => {
      active = false;
    };
  }, [runBootstrap]);

  // Single session-scoped heartbeat & sync scheduler (decoupled from stage transitions)
  const isSessionActive =
    (stage === 'authenticated_ready' || stage === 'playing') &&
    Boolean(credentials?.screenId);

  const checkOverlayRequirement = useCallback(() => {
    Promise.all([getAutoStartOnBoot(), canDrawOverlays().catch(() => true)])
      .then(([autoStartEnabled, allowed]) => {
        if (!mountedRef.current) {
          return;
        }
        const isAllowed = Boolean(allowed);
        const needed = Boolean(autoStartEnabled) && !isAllowed;
        setOverlayAllowed(isAllowed);
        setOverlayPermissionNeeded(needed);
        if (!needed) {
          setOverlayPromptError(null);
        }
      })
      .catch(() => {});
  }, []);

  // Single app-wide AppState listener handles both overlay-permission refresh
  // and foreground heartbeat/playlist sync without registering duplicate listeners.
  useEffect(() => {
    const appStateSub = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') {
        return;
      }
      checkOverlayRequirement();
      if (!sessionActiveRef.current) {
        return;
      }
      const current = credentialsRef.current;
      if (!current) {
        return;
      }
      const ts = Date.now();
      if (
        ts >= nextHeartbeatAllowedAtRef.current &&
        ts - lastHeartbeatAtRef.current >= APPSTATE_MIN_HEARTBEAT_GAP_MS
      ) {
        validateSessionRef.current(current, {
          preserveStage: true,
          manual: false,
          fetchScreenState: false,
        });
      }
      if (
        ts >= nextSyncAllowedAtRef.current &&
        ts - lastSyncAtRef.current >= APPSTATE_MIN_SYNC_GAP_MS
      ) {
        runPlaylistSyncRef.current(current, {background: true});
      }
    });
    return () => appStateSub?.remove();
  }, [checkOverlayRequirement]);

  useEffect(() => {
    if (!isSessionActive) {
      sessionActiveRef.current = false;
      clearBackgroundTimers();
      return undefined;
    }

    sessionActiveRef.current = true;
    const now = Date.now();
    const initialHeartbeatDelay =
      nextHeartbeatAllowedAtRef.current > now
        ? nextHeartbeatAllowedAtRef.current - now
        : HEARTBEAT_CHECK_INTERVAL_MS;
    const initialSyncDelay =
      nextSyncAllowedAtRef.current > now
        ? nextSyncAllowedAtRef.current - now
        : PLAYLIST_SYNC_INTERVAL_MS;

    scheduleNextHeartbeat(initialHeartbeatDelay);
    scheduleNextSync(initialSyncDelay);

    const netInfoUnsub = NetInfo.addEventListener(state => {
      const online =
        state.isConnected === true && state.isInternetReachable !== false;
      const transitionedOnline = online && !wasOnlineRef.current;
      wasOnlineRef.current = online;

      if (transitionedOnline) {
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null;
          if (!sessionActiveRef.current || !mountedRef.current) {
            return;
          }
          const current = credentialsRef.current;
          if (!current) {
            return;
          }
          const ts = Date.now();
          if (ts >= nextHeartbeatAllowedAtRef.current) {
            validateSessionRef.current(current, {
              preserveStage: true,
              manual: false,
              fetchScreenState: false,
            });
          }
          if (ts >= nextSyncAllowedAtRef.current) {
            runPlaylistSyncRef.current(current, {background: true});
          }
        }, NETINFO_RECONNECT_DEBOUNCE_MS);
      } else if (!online) {
        if (reconnectTimerRef.current) {
          clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        setConnectionOnline(false);
      }
    });

    return () => {
      sessionActiveRef.current = false;
      clearBackgroundTimers();
      netInfoUnsub();
    };
  }, [
    clearBackgroundTimers,
    credentials?.screenId,
    isSessionActive,
    scheduleNextHeartbeat,
    scheduleNextSync,
  ]);

  const loadAssignedPlaylistAfterPairing = useCallback(
    async (
      activeCreds: StoredDeviceCredentials,
    ): Promise<PlayerPlaylistSummary | null> => {
      setIsFetchingInitialPlaylist(true);
      setPlaylistFetchError(null);
      try {
        const summary = await fetchPlayerScreenState(activeCreds.deviceToken);
        setPrefetchedState(summary);
        if (!summary.playlist || summary.playlist.items.length === 0) {
          setPostPairingDownloadState('empty');
        } else {
          setPostPairingDownloadState('idle');
        }
        return summary;
      } catch (err) {
        if (isAuthRejectedError(err)) {
          await handleRevokedOrInvalidSession(
            err.message,
            activeCreds.deviceToken,
          );
          return null;
        }
        const apiErr = err as PlayerApiError;
        setPlaylistFetchError(
          apiErr?.message || 'Unable to fetch assigned playlist. Please retry.',
        );
        return null;
      } finally {
        if (mountedRef.current) {
          setIsFetchingInitialPlaylist(false);
        }
      }
    },
    [handleRevokedOrInvalidSession],
  );

  const handleDownloadAds = useCallback(async () => {
    const activeCreds = credentialsRef.current;
    if (!activeCreds || syncLockRef.current || isFetchingInitialPlaylist) {
      return;
    }

    clearAutoPlayTimer();
    setPostPairingDownloadError(null);
    setPlaylistFetchError(null);

    let initialState = prefetchedState;
    if (!initialState) {
      initialState = await loadAssignedPlaylistAfterPairing(activeCreds);
      if (!initialState) {
        return;
      }
    }

    if (!initialState.playlist || initialState.playlist.items.length === 0) {
      setPostPairingDownloadState('empty');
      return;
    }

    const epoch = sessionEpochRef.current;
    syncLockRef.current = true;
    abortSyncRef.current = false;
    setIsSyncing(true);
    setPostPairingDownloadState('downloading');

    try {
      const result = await synchronizePlaylist({
        deviceToken: activeCreds.deviceToken,
        prefetchedState: initialState,
        onProgress: info => {
          if (mountedRef.current && epoch === sessionEpochRef.current) {
            setSyncProgress(info);
          }
        },
        shouldAbort: () =>
          abortSyncRef.current || epoch !== sessionEpochRef.current,
      });

      if (!mountedRef.current || epoch !== sessionEpochRef.current) {
        return;
      }

      if (result.status === 'revoked') {
        await handleRevokedOrInvalidSession(
          result.message ||
            'Device credential is invalid or revoked. Pair this screen again.',
          activeCreds.deviceToken,
        );
        return;
      }

      if (result.status === 'synced_empty') {
        setActiveManifest(null);
        await refreshStats(null);
        setPostPairingDownloadState('empty');
        return;
      }

      if (
        (result.status === 'synced' || result.status === 'up_to_date') &&
        result.manifest &&
        (await isManifestCompletelyIntact(result.manifest))
      ) {
        setActiveManifest(result.manifest);
        await refreshStats(result.manifest);
        setConnectionOnline(true);
        setPostPairingDownloadState('completed');
        autoPlayTimerRef.current = setTimeout(() => {
          autoPlayTimerRef.current = null;
          if (mountedRef.current && epoch === sessionEpochRef.current) {
            setStage('playing');
          }
        }, 1200);
        return;
      }

      setPrefetchedState(null);
      setPostPairingDownloadState('error');
      setPostPairingDownloadError(
        result.message || 'Download failed. Please retry.',
      );
      if (result.status === 'offline') {
        setConnectionOnline(false);
      }
    } catch (err) {
      if (mountedRef.current && epoch === sessionEpochRef.current) {
        setPrefetchedState(null);
        setPostPairingDownloadState('error');
        setPostPairingDownloadError(
          err instanceof Error
            ? err.message
            : 'Download failed. Please retry.',
        );
      }
    } finally {
      syncLockRef.current = false;
      if (mountedRef.current) {
        setIsSyncing(false);
      }
    }
  }, [
    clearAutoPlayTimer,
    handleRevokedOrInvalidSession,
    isFetchingInitialPlaylist,
    loadAssignedPlaylistAfterPairing,
    prefetchedState,
    refreshStats,
  ]);

  const handleSubmitCode = async (code: string) => {
    if (submittingLockRef.current) {
      return;
    }
    submittingLockRef.current = true;
    setIsSubmittingCode(true);
    setPairingError(null);

    try {
      const generatedDeviceId = buildClientDeviceId(
        runtimeDevice.runtimeCategory,
      );
      const result = await verifyPairingCode(code, generatedDeviceId);

      const adminAssignedCategory = resolveAdminAssignedCategory(result.screen);
      const stored: StoredDeviceCredentials = {
        screenId: result.deviceCredentials.screenId,
        screenName:
          result.screen.screenName || result.deviceCredentials.screenName,
        deviceId: result.deviceCredentials.deviceId,
        deviceToken: result.deviceCredentials.deviceToken,
        pairedAt: result.deviceCredentials.pairedAt,
        adminAssignedCategory,
        orientation: result.screen.orientation || 'landscape',
        resolution: result.screen.resolution || '1920 x 1080',
        runtimeDevice,
      };

      await saveDeviceCredentials(stored);
      sessionEpochRef.current += 1;
      credentialsRef.current = stored;
      clearAutoPlayTimer();
      setCredentials(stored);
      setPrefetchedState(null);
      setPlaylistFetchError(null);
      setPostPairingDownloadState('idle');
      setPostPairingDownloadError(null);
      setSyncProgress(null);
      setConnectionOnline(true);
      setReadyNotice(null);
      setStage('paired_success');
      await loadAssignedPlaylistAfterPairing(stored);
    } catch (err) {
      const apiError = err as PlayerApiError;
      setPairingError({
        kind: apiError?.kind || 'SERVER_ERROR',
        statusCode: apiError?.statusCode || 500,
        message:
          apiError?.message || 'Unable to verify pairing code. Please retry.',
      });
    } finally {
      submittingLockRef.current = false;
      if (mountedRef.current) {
        setIsSubmittingCode(false);
      }
    }
  };

  const handleOpenOptions = useCallback(() => {
    setShowPlayerOptions(true);
  }, []);

  const handleCloseOptions = useCallback(() => {
    setShowPlayerOptions(false);
    setBootSettingVersion(v => v + 1);
  }, []);

  // Prompt once per app session when auto-boot is ON and "Display over other apps" is missing
  useEffect(() => {
    checkOverlayRequirement();
  }, [bootSettingVersion, checkOverlayRequirement]);

  const isOverlayPromptVisible =
    overlayPermissionNeeded &&
    !overlayPromptDismissed &&
    !showPlayerOptions &&
    stage !== 'booting' &&
    stage !== 'playing';

  useEffect(() => {
    if (!isOverlayPromptVisible) {
      return undefined;
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOverlayPromptDismissed(true);
      return true;
    });
    return () => sub.remove();
  }, [isOverlayPromptVisible]);

  const handleAllowOverlayPermission = useCallback(async () => {
    setOverlayPromptError(null);
    try {
      const opened = await openOverlayPermissionSettings();
      if (!opened) {
        setOverlayPromptError(
          'Unable to open Display over other apps settings on this device.',
        );
      }
    } catch {
      setOverlayPromptError(
        'Unable to open Display over other apps settings on this device.',
      );
    }
  }, []);

  const handleDismissOverlayPrompt = useCallback(() => {
    setOverlayPromptDismissed(true);
    setOverlayPromptError(null);
  }, []);

  const handleResetPairing = useCallback(async () => {
    if (unpairingLockRef.current) {
      return;
    }
    unpairingLockRef.current = true;
    sessionEpochRef.current += 1;
    sessionActiveRef.current = false;
    abortSyncRef.current = true;
    clearAutoPlayTimer();
    clearBackgroundTimers();
    heartbeatFailureCountRef.current = 0;
    syncFailureCountRef.current = 0;
    nextHeartbeatAllowedAtRef.current = 0;
    nextSyncAllowedAtRef.current = 0;
    lastLoggedHeartbeatErrorRef.current = null;
    setIsCheckingSession(true);
    try {
      const token = credentialsRef.current?.deviceToken;
      if (token) {
        await revokeDeviceSession(token).catch(() => {});
      }
      await Promise.allSettled([
        clearDeviceCredentials(),
        clearManifestDatabase(),
        clearAllCachedMedia(),
      ]);
    } finally {
      credentialsRef.current = null;
      activeManifestRef.current = null;
      unpairingLockRef.current = false;
      if (mountedRef.current) {
        setCredentials(null);
        setActiveManifest(null);
        setPrefetchedState(null);
        setPlaylistFetchError(null);
        setPostPairingDownloadState('idle');
        setPostPairingDownloadError(null);
        setCacheStats({totalBytes: 0, verifiedFileCount: 0, freeSpaceBytes: 0});
        setSyncProgress(null);
        setConnectionOnline(false);
        setReadyNotice(null);
        setPairingError(null);
        setIsCheckingSession(false);
        setStage('pairing');
      }
    }
  }, [clearAutoPlayTimer, clearBackgroundTimers]);

  const handleRetryBoot = useCallback(() => {
    runBootstrap({resetToBooting: true});
  }, [runBootstrap]);

  const handleClearPairingError = useCallback(() => {
    setPairingError(null);
  }, []);

  const handleOpenControls = useCallback(() => {
    clearAutoPlayTimer();
    setStage('authenticated_ready');
  }, [clearAutoPlayTimer]);

  const handleStartPlayback = useCallback(() => {
    setStage('playing');
  }, []);

  const handleExitPlayback = useCallback(() => {
    setStage('authenticated_ready');
  }, []);

  const handleSyncNow = useCallback(async () => {
    const current = credentialsRef.current;
    if (current) {
      await runPlaylistSync(current, {background: false});
    }
  }, [runPlaylistSync]);

  const handleVerifyConnection = useCallback(async () => {
    const current = credentialsRef.current;
    if (current) {
      await validateStoredSession(current, {
        showFeedbackNotice: true,
        preserveStage: true,
        manual: true,
        fetchScreenState: true,
      });
    }
  }, [validateStoredSession]);

  const showDarkPlaybackChrome = stage === 'playing' && !showPlayerOptions;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar
        barStyle={showDarkPlaybackChrome ? 'light-content' : 'dark-content'}
        backgroundColor={showDarkPlaybackChrome ? '#000000' : COLORS.background}
        hidden={showDarkPlaybackChrome}
      />

      <View
        importantForAccessibility={
          showPlayerOptions || isOverlayPromptVisible
            ? 'no-hide-descendants'
            : 'auto'
        }
        pointerEvents={
          showPlayerOptions || isOverlayPromptVisible ? 'none' : 'auto'
        }
        style={[styles.stageWrap, showPlayerOptions && styles.hiddenLayer]}>

      {stage === 'booting' ? (
        <View style={styles.bootContainer} testID="boot-loading-view">
          <View style={styles.bootCard}>
            <FlashAdsHeader isTv={runtimeDevice.useTvInterface} />
            <ActivityIndicator size="large" color={COLORS.orange} />
            <Text style={styles.bootText}>
              Checking secure device credentials and cached playlist...
            </Text>
          </View>
        </View>
      ) : null}

      {stage === 'boot_error' ? (
        <View style={styles.bootContainer} testID="boot-error-view">
          <View style={styles.bootCard}>
            <FlashAdsHeader isTv={runtimeDevice.useTvInterface} />
            <Text style={styles.bootErrorTitle}>Startup Recovery</Text>
            <Text style={styles.bootText}>
              {bootErrorMessage ||
                'Temporary storage issue. Your credentials were preserved.'}
            </Text>
            <TouchableOpacity
              testID="btn-boot-retry"
              accessibilityRole="button"
              focusable
              hasTVPreferredFocus={runtimeDevice.useTvInterface}
              onPress={handleRetryBoot}
              style={styles.retryButton}>
              <Text style={styles.retryButtonText}>Retry Startup</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {stage === 'pairing' ? (
        <PairingScreen
          runtimeDevice={runtimeDevice}
          onSubmitCode={handleSubmitCode}
          isSubmitting={isSubmittingCode}
          error={pairingError}
          onClearError={handleClearPairingError}
          onOpenOptions={handleOpenOptions}
        />
      ) : null}

      {stage === 'paired_success' && credentials ? (
        <PairingSuccessScreen
          credentials={credentials}
          assignedPlaylist={prefetchedState?.playlist ?? null}
          isFetchingPlaylist={isFetchingInitialPlaylist}
          playlistFetchError={playlistFetchError}
          downloadState={postPairingDownloadState}
          syncProgress={syncProgress}
          downloadError={postPairingDownloadError}
          onDownloadAds={handleDownloadAds}
          onOpenControls={handleOpenControls}
        />
      ) : null}

      {stage === 'authenticated_ready' && credentials ? (
        <AuthenticatedReadyScreen
          credentials={credentials}
          connectionOnline={connectionOnline}
          statusMessage={readyNotice}
          isChecking={isCheckingSession}
          activeManifest={activeManifest}
          cacheStats={cacheStats}
          syncProgress={syncProgress}
          isSyncing={isSyncing}
          optionsOpen={showPlayerOptions}
          bootSettingVersion={bootSettingVersion}
          overlayAllowed={overlayAllowed}
          onStartPlayback={handleStartPlayback}
          onSyncNow={handleSyncNow}
          onVerifyConnection={handleVerifyConnection}
          onResetPairing={handleResetPairing}
        />
      ) : null}

      {stage === 'playing' && credentials ? (
        <PlaybackScreen
          manifest={activeManifest}
          screenName={credentials.screenName}
          screenOrientation={credentials.orientation}
          isOnline={connectionOnline}
          syncProgress={syncProgress}
          isTv={credentials.runtimeDevice.useTvInterface}
          optionsOpen={showPlayerOptions}
          onOpenOptions={handleOpenOptions}
          onExitPlayback={handleExitPlayback}
        />
      ) : null}

      </View>

      {showPlayerOptions ? (
        <View testID="player-options-overlay" style={styles.optionsOverlay}>
          <PlayerOptionsScreen
            isTv={
              credentials?.runtimeDevice.useTvInterface ??
              runtimeDevice.useTvInterface
            }
            overlayAllowed={overlayAllowed}
            onClose={handleCloseOptions}
          />
        </View>
      ) : null}

      {isOverlayPromptVisible ? (
        <View
          testID="overlay-permission-prompt"
          style={styles.permissionBackdrop}>
          <View style={styles.permissionCard}>
            <FlashAdsHeader
              compact
              isTv={
                credentials?.runtimeDevice.useTvInterface ??
                runtimeDevice.useTvInterface
              }
            />
            <Text style={styles.permissionTitle}>
              Allow Auto-Start Permission
            </Text>
            <Text style={styles.permissionBody}>
              To open FlashAds automatically when the device restarts, allow
              &quot;Display over other apps&quot; for Flash Ads in Settings.
            </Text>
            {overlayPromptError ? (
              <Text
                testID="overlay-permission-error"
                style={styles.permissionError}>
                {overlayPromptError}
              </Text>
            ) : null}
            <View style={styles.permissionActions}>
              <Pressable
                testID="btn-overlay-not-now"
                accessibilityRole="button"
                accessibilityLabel="Not Now"
                focusable
                onFocus={() => setOverlayFocusedButton('not_now')}
                onBlur={() =>
                  setOverlayFocusedButton(prev =>
                    prev === 'not_now' ? null : prev,
                  )
                }
                onPress={handleDismissOverlayPrompt}
                style={({pressed}) => [
                  styles.permissionSecondaryBtn,
                  (overlayFocusedButton === 'not_now' || pressed) &&
                    styles.permissionSecondaryBtnFocused,
                ]}>
                <Text style={styles.permissionSecondaryText}>Not Now</Text>
              </Pressable>
              <Pressable
                testID="btn-overlay-allow"
                accessibilityRole="button"
                accessibilityLabel="Allow Permission"
                focusable
                hasTVPreferredFocus={
                  credentials?.runtimeDevice.useTvInterface ??
                  runtimeDevice.useTvInterface
                }
                onFocus={() => setOverlayFocusedButton('allow')}
                onBlur={() =>
                  setOverlayFocusedButton(prev =>
                    prev === 'allow' ? null : prev,
                  )
                }
                onPress={handleAllowOverlayPermission}
                style={({pressed}) => [
                  styles.permissionPrimaryBtn,
                  (overlayFocusedButton === 'allow' || pressed) &&
                    styles.permissionPrimaryBtnFocused,
                ]}>
                <Text style={styles.permissionPrimaryText}>
                  Allow Permission
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  stageWrap: {
    flex: 1,
  },
  hiddenLayer: {
    display: 'none',
  },
  optionsOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: COLORS.background,
    zIndex: 50,
    elevation: 50,
  },
  permissionBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 60,
    elevation: 60,
  },
  permissionCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 24,
    paddingVertical: 22,
    alignItems: 'center',
    gap: 10,
  },
  permissionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textDark,
    textAlign: 'center',
  },
  permissionBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  permissionError: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.error,
    textAlign: 'center',
  },
  permissionActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 8,
  },
  permissionSecondaryBtn: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionSecondaryBtnFocused: {
    backgroundColor: COLORS.orangeLight,
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
  permissionSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.orangeDark,
  },
  permissionPrimaryBtn: {
    flex: 1.2,
    backgroundColor: COLORS.orange,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionPrimaryBtnFocused: {
    backgroundColor: COLORS.orangeDark,
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
  permissionPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.white,
  },
  bootContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: COLORS.background,
  },
  bootCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 28,
    paddingVertical: 36,
  },
  bootErrorTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textDark,
    marginTop: 8,
  },
  bootText: {
    marginTop: 16,
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 20,
    backgroundColor: COLORS.orange,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 28,
  },
  retryButtonText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
});

export default App;
