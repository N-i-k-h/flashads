import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Video from 'react-native-video';
import {FlashAdsHeader} from '../components/FlashAdsHeader';
import {setPlaybackDisplayMode} from '../services/displayControl';
import {useTvFocusLabel} from '../services/deviceDetection';
import {verifyManifestPlayableItems} from '../services/mediaCache';
import {buildManifestSignature} from '../services/playlistSync';
import {COLORS} from '../theme/colors';
import type {
  LocalManifestItem,
  LocalPlaylistManifest,
  ScreenOrientation,
  SyncProgressInfo,
} from '../types/player';

interface PlaybackScreenProps {
  manifest: LocalPlaylistManifest | null;
  screenName: string;
  screenOrientation: ScreenOrientation;
  isOnline: boolean;
  syncProgress: SyncProgressInfo | null;
  isTv: boolean;
  optionsOpen?: boolean;
  onOpenOptions?: () => void;
  onExitPlayback: () => void;
}

const PLAYBACK_FOCUS_LABELS = ['Player Options', 'Back to Controls'] as const;

function toLocalFileUri(localPath: string): string {
  if (/^(file|content|https?):\/\//i.test(localPath)) {
    return localPath;
  }
  return `file://${localPath}`;
}

function PlaybackScreenComponent({
  manifest,
  screenName,
  screenOrientation,
  isOnline,
  syncProgress,
  isTv,
  optionsOpen = false,
  onOpenOptions,
  onExitPlayback,
}: PlaybackScreenProps): React.JSX.Element {
  const manifestSignature = useMemo(
    () => buildManifestSignature(manifest),
    [manifest],
  );
  const manifestRef = useRef<LocalPlaylistManifest | null>(manifest);
  const lastVerifiedSignatureRef = useRef<string | null>(null);
  useEffect(() => {
    manifestRef.current = manifest;
  }, [manifest]);

  const [verifiedItems, setVerifiedItems] = useState<LocalManifestItem[]>(
    () => manifest?.items ?? [],
  );
  const [isVerifying, setIsVerifying] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loopCycle, setLoopCycle] = useState(0);
  const [failedItemIds, setFailedItemIds] = useState<string[]>([]);
  const [showControlsHud, setShowControlsHud] = useState(true);
  const [focusLabel, setFocusLabel] = useTvFocusLabel(
    isTv ? 'Back to Controls' : '',
    PLAYBACK_FOCUS_LABELS,
  );

  // Keep screen awake, enable immersive fullscreen, and apply assigned orientation during playback
  useEffect(() => {
    setPlaybackDisplayMode(true, screenOrientation);
    return () => {
      setPlaybackDisplayMode(false);
    };
  }, [screenOrientation]);

  // Only re-verify and reset playback index when the playlist content genuinely changes
  useEffect(() => {
    if (lastVerifiedSignatureRef.current === manifestSignature) {
      return undefined;
    }
    let active = true;
    const loadPlayable = async () => {
      setIsVerifying(true);
      const checked = await verifyManifestPlayableItems(manifestRef.current);
      if (!active) {
        return;
      }
      lastVerifiedSignatureRef.current = manifestSignature;
      setVerifiedItems(checked);
      setCurrentIndex(0);
      setLoopCycle(0);
      setFailedItemIds([]);
      setIsVerifying(false);
    };
    loadPlayable();
    return () => {
      active = false;
    };
  }, [manifestSignature]);

  // Hardware BACK button returns cleanly to Player Ready controls on Phone & TV
  useEffect(() => {
    if (optionsOpen) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onExitPlayback();
      return true;
    });
    return () => subscription.remove();
  }, [onExitPlayback, optionsOpen]);

  // Auto-hide HUD after 5 seconds when actively playing media (pause while Player Options modal is open)
  useEffect(() => {
    if (!showControlsHud || optionsOpen || verifiedItems.length === 0) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setShowControlsHud(false);
    }, 5000);
    return () => clearTimeout(timer);
  }, [optionsOpen, showControlsHud, verifiedItems.length]);

  const playableItems = useMemo(
    () =>
      verifiedItems
        .filter(item => !failedItemIds.includes(item.id))
        .sort((a, b) => a.order - b.order),
    [failedItemIds, verifiedItems],
  );

  const safeIndex =
    playableItems.length > 0 ? currentIndex % playableItems.length : 0;
  const currentItem =
    playableItems.length > 0 ? playableItems[safeIndex] : null;

  const advanceNext = useCallback(() => {
    if (playableItems.length <= 1) {
      setLoopCycle(c => c + 1);
      return;
    }
    setCurrentIndex(prev => (prev + 1) % playableItems.length);
  }, [playableItems.length]);

  const handleMediaError = useCallback(
    (itemId: string) => {
      setFailedItemIds(prev => (prev.includes(itemId) ? prev : [...prev, itemId]));
      // Keep advancing forward cleanly rather than restarting from index 0
      setCurrentIndex(prev => {
        const remaining = playableItems.filter(item => item.id !== itemId).length;
        return remaining > 0 ? prev % remaining : 0;
      });
    },
    [playableItems],
  );

  // Image playback timer based on configured duration (paused while Player Options is open)
  useEffect(() => {
    if (optionsOpen || !currentItem || currentItem.fileType !== 'image') {
      return undefined;
    }
    const durationMs = Math.max(1, Number(currentItem.duration) || 10) * 1000;
    const timer = setTimeout(advanceNext, durationMs);
    return () => clearTimeout(timer);
  }, [advanceNext, currentItem, loopCycle, optionsOpen]);

  const isOptionsFocused = isTv && focusLabel === 'Player Options';
  const isExitFocused = isTv && focusLabel === 'Back to Controls';

  // Hide SurfaceView media & focusable HUD while Player Options is open without resetting playback state
  if (optionsOpen) {
    return <View style={styles.hiddenStage} />;
  }

  if (!currentItem) {
    const isDownloading = syncProgress?.phase === 'downloading';
    return (
      <View testID="playback-empty-screen" style={styles.emptyRoot}>
        <View style={styles.emptyCard}>
          <FlashAdsHeader compact isTv={isTv} />
          {isDownloading || isVerifying ? (
            <ActivityIndicator size="large" color={COLORS.orange} />
          ) : null}
          <Text testID="playback-empty-heading" style={styles.emptyHeading}>
            {failedItemIds.length > 0 && verifiedItems.length > 0
              ? 'Media Playback Unavailable'
              : 'Waiting for Ads'}
          </Text>
          <Text style={styles.emptySubtitle}>
            {syncProgress?.message ||
              (isOnline
                ? `Screen "${screenName}" has no cached media assigned yet.`
                : `Offline (${screenOrientation}). Previously synced playlist not available yet.`)}
          </Text>
          {isDownloading && syncProgress ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {width: `${Math.min(100, Math.max(0, syncProgress.overallPercent))}%`},
                ]}
              />
            </View>
          ) : null}
          <TouchableOpacity
            testID="btn-exit-playback"
            accessibilityRole="button"
            accessibilityLabel="Back to Controls"
            focusable
            hasTVPreferredFocus={isTv}
            activeOpacity={0.85}
            onFocus={() => setFocusLabel('Back to Controls')}
            onPress={onExitPlayback}
            style={[
              styles.exitButton,
              isExitFocused && styles.exitButtonFocused,
            ]}>
            <Text style={styles.exitButtonText}>Back to Controls</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const localUri = toLocalFileUri(currentItem.localPath);
  const isSingleVideo =
    currentItem.fileType === 'video' && playableItems.length === 1;

  return (
    <Pressable
      testID="playback-stage"
      onPress={() => setShowControlsHud(prev => !prev)}
      style={styles.stageRoot}>
      {currentItem.fileType === 'video' ? (
        <Video
          key={isSingleVideo ? currentItem.id : `${currentItem.id}-${loopCycle}`}
          testID="playback-video-player"
          source={{uri: localUri}}
          style={styles.mediaCanvas}
          resizeMode="contain"
          repeat={isSingleVideo}
          paused={false}
          controls={false}
          onEnd={isSingleVideo ? undefined : advanceNext}
          onError={() => handleMediaError(currentItem.id)}
        />
      ) : (
        <Image
          key={`${currentItem.id}-${loopCycle}`}
          testID="playback-image-player"
          source={{uri: localUri}}
          style={styles.mediaCanvas}
          resizeMode="contain"
          onError={() => handleMediaError(currentItem.id)}
        />
      )}

      {showControlsHud ? (
        <View testID="playback-hud" style={styles.hudOverlay}>
          <View style={styles.hudLeft}>
            <View
              style={[
                styles.statusDot,
                !isOnline && styles.statusDotOffline,
              ]}
            />
            <Text style={styles.hudText} numberOfLines={1}>
              {screenName} • {isOnline ? 'Online' : 'Offline Cache'} •{' '}
              {safeIndex + 1}/{playableItems.length}: {currentItem.fileName}
            </Text>
          </View>
          <View style={styles.hudActions}>
            {onOpenOptions ? (
              <TouchableOpacity
                testID="btn-playback-options"
                accessibilityRole="button"
                accessibilityLabel="Player Options"
                focusable
                activeOpacity={0.85}
                onFocus={() => setFocusLabel('Player Options')}
                onPress={onOpenOptions}
                style={[
                  styles.hudOptionsButton,
                  isOptionsFocused && styles.hudOptionsButtonFocused,
                ]}>
                <Text
                  style={[
                    styles.hudOptionsText,
                    isOptionsFocused && styles.hudOptionsTextFocused,
                  ]}>
                  Player Options
                </Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              testID="btn-exit-playback"
              accessibilityRole="button"
              accessibilityLabel="Back to Controls"
              focusable
              hasTVPreferredFocus={isTv && !optionsOpen}
              activeOpacity={0.85}
              onFocus={() => setFocusLabel('Back to Controls')}
              onPress={onExitPlayback}
              style={[
                styles.hudExitButton,
                isExitFocused && styles.hudExitButtonFocused,
              ]}>
              <Text style={styles.hudExitText}>Controls</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

export const PlaybackScreen = React.memo(PlaybackScreenComponent);

const styles = StyleSheet.create({
  hiddenStage: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  stageRoot: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mediaCanvas: {
    width: '100%',
    height: '100%',
  },
  hudOverlay: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: 'rgba(17, 24, 39, 0.78)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  hudLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.success,
  },
  statusDotOffline: {
    backgroundColor: COLORS.orange,
  },
  hudText: {
    flex: 1,
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '600',
  },
  hudActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hudOptionsButton: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  hudOptionsButtonFocused: {
    backgroundColor: COLORS.orangeLight,
    borderColor: COLORS.white,
    borderWidth: 3,
  },
  hudOptionsText: {
    color: COLORS.orangeDark,
    fontSize: 12,
    fontWeight: '700',
  },
  hudOptionsTextFocused: {
    color: COLORS.orangeDark,
  },
  hudExitButton: {
    backgroundColor: COLORS.orange,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  hudExitButtonFocused: {
    backgroundColor: COLORS.orangeDark,
    borderColor: COLORS.white,
    borderWidth: 3,
  },
  hudExitText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyRoot: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  emptyCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 24,
    alignItems: 'center',
    gap: 12,
  },
  emptyHeading: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textDark,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 19,
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.orangeLight,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.orange,
  },
  exitButton: {
    width: '100%',
    marginTop: 6,
    backgroundColor: COLORS.orange,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  exitButtonFocused: {
    backgroundColor: COLORS.orangeDark,
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
  exitButtonText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '700',
  },
});
