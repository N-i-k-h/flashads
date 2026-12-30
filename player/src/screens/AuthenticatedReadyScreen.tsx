import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { AutoStartBootToggle } from '../components/AutoStartBootToggle';
import { FlashAdsHeader } from '../components/FlashAdsHeader';
import { useTvFocusLabel } from '../services/deviceDetection';
import { COLORS } from '../theme/colors';
import type {
  CacheStorageStats,
  LocalPlaylistManifest,
  StoredDeviceCredentials,
  SyncProgressInfo,
} from '../types/player';

interface AuthenticatedReadyScreenProps {
  credentials: StoredDeviceCredentials;
  connectionOnline: boolean;
  statusMessage: string | null;
  isChecking: boolean;
  activeManifest: LocalPlaylistManifest | null;
  cacheStats: CacheStorageStats;
  syncProgress: SyncProgressInfo | null;
  isSyncing: boolean;
  optionsOpen?: boolean;
  bootSettingVersion?: number;
  overlayAllowed?: boolean;
  onStartPlayback: () => void;
  onSyncNow: () => Promise<void>;
  onVerifyConnection: () => Promise<void>;
  onResetPairing: () => Promise<void>;
}

const READY_FOCUS_LABELS = [
  'Start FlashAds app when device boots',
  'Play Ads',
  'Sync Now',
  'Verify Device Connection',
  'Unpair Screen',
  'Cancel Unpair',
  'Confirm Unpair',
] as const;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) {
    return '0 MB';
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${mb.toFixed(1)} MB`;
}

function AuthenticatedReadyScreenComponent({
  credentials,
  connectionOnline,
  statusMessage,
  isChecking,
  activeManifest,
  cacheStats,
  syncProgress,
  isSyncing,
  optionsOpen = false,
  bootSettingVersion = 0,
  overlayAllowed,
  onStartPlayback,
  onSyncNow,
  onVerifyConnection,
  onResetPairing,
}: AuthenticatedReadyScreenProps): React.JSX.Element {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  const isTv = credentials.runtimeDevice.useTvInterface;
  const [confirmUnpairVisible, setConfirmUnpairVisible] = useState(false);
  const [isUnpairing, setIsUnpairing] = useState(false);
  const [focusedLabel, setFocusLabel] = useTvFocusLabel(
    isTv ? 'Play Ads' : '',
    READY_FOCUS_LABELS,
  );

  const orientationLabel =
    credentials.orientation === 'portrait' ? 'Portrait' : 'Landscape';

  const isBootToggleFocused =
    isTv && focusedLabel === 'Start FlashAds app when device boots';
  const isPlayFocused = isTv && focusedLabel === 'Play Ads';
  const isSyncFocused = isTv && focusedLabel === 'Sync Now';
  const isVerifyFocused = isTv && focusedLabel === 'Verify Device Connection';
  const isUnpairFocused = isTv && focusedLabel === 'Unpair Screen';
  const isCancelUnpairFocused = isTv && focusedLabel === 'Cancel Unpair';
  const isConfirmUnpairFocused = isTv && focusedLabel === 'Confirm Unpair';

  const cachedItemCount = activeManifest?.items.length ?? 0;
  const isDownloading = syncProgress?.phase === 'downloading';

  const handleConfirmUnpair = async () => {
    if (isUnpairing) {
      return;
    }
    setIsUnpairing(true);
    try {
      await onResetPairing();
    } finally {
      setIsUnpairing(false);
      setConfirmUnpairVisible(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContainer,
        isLandscape && styles.scrollLandscape,
      ]}>
      <View
        style={[
          styles.card,
          isLandscape ? styles.cardLandscape : styles.cardPortrait,
        ]}>
        <FlashAdsHeader compact isTv={isTv} />

        <View
          style={[
            styles.statusPill,
            !connectionOnline && styles.statusPillOffline,
          ]}>
          <View
            style={[
              styles.statusDot,
              !connectionOnline && styles.statusDotOffline,
            ]}
          />
          <Text
            testID="ready-connection-status"
            style={[
              styles.statusText,
              !connectionOnline && styles.statusTextOffline,
            ]}>
            {connectionOnline
              ? 'Authenticated • Connected'
              : 'Offline Mode • Local Cache Active'}
          </Text>
        </View>

        <Text
          testID="ready-screen-heading"
          style={[styles.heading, isTv && styles.headingTv]}>
          Player Ready
        </Text>
        <Text style={styles.subtitle}>
          Authenticated as {credentials.screenName}.
          {cachedItemCount > 0
            ? ` ${cachedItemCount} ad${cachedItemCount === 1 ? '' : 's'} ready offline.`
            : ' Waiting for playlist sync.'}
        </Text>

        <View style={isLandscape ? styles.landscapeBody : styles.portraitBody}>
          <View style={isLandscape ? styles.landscapeLeftCol : styles.portraitFull}>
            <View style={styles.infoBox}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Screen Name</Text>
                <Text testID="ready-screen-name" style={styles.infoValue}>
                  {credentials.screenName}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Assigned Device Category</Text>
                <Text testID="ready-admin-category" style={styles.infoValue}>
                  {credentials.adminAssignedCategory}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Detected Runtime</Text>
                <Text testID="ready-runtime-device" style={styles.infoValue}>
                  {credentials.runtimeDevice.runtimeLabel}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Cached Playlist</Text>
                <Text testID="ready-cached-playlist" style={styles.infoValue}>
                  {activeManifest
                    ? `${activeManifest.playlistName} (${cachedItemCount})`
                    : 'None cached yet'}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Offline Storage</Text>
                <Text testID="ready-cache-stats" style={styles.infoValue}>
                  {formatBytes(cacheStats.totalBytes)} used •{' '}
                  {formatBytes(cacheStats.freeSpaceBytes)} free
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Orientation</Text>
                <Text style={styles.infoValue}>
                  {orientationLabel} ({credentials.resolution})
                </Text>
              </View>
              <View style={[styles.infoRow, styles.infoRowLast]}>
                <Text style={styles.infoLabel}>Credential Storage</Text>
                <Text style={styles.infoValueOk}>Android Keystore</Text>
              </View>
            </View>

            <View style={styles.bootOptionWrap}>
              <AutoStartBootToggle
                isTv={isTv}
                compact
                isFocused={isBootToggleFocused}
                reloadKey={bootSettingVersion}
                overlayAllowed={overlayAllowed}
                onFocus={() =>
                  setFocusLabel('Start FlashAds app when device boots')
                }
                onBlur={() =>
                  setFocusLabel(prev =>
                    prev === 'Start FlashAds app when device boots' ? '' : prev,
                  )
                }
              />
            </View>
          </View>

          <View style={isLandscape ? styles.landscapeRightCol : styles.portraitFull}>
            {/* Fixed-height status slot eliminates vertical layout shifts during background activity */}
            <View testID="ready-status-slot" style={styles.statusSlot}>
              {isDownloading && syncProgress ? (
                <View testID="ready-sync-banner" style={styles.noticeBox}>
                  <Text
                    style={styles.noticeText}
                    numberOfLines={1}
                    ellipsizeMode="tail">
                    {syncProgress.completedFiles}/{syncProgress.totalFiles} files
                    {' '}• {Math.min(100, Math.max(0, syncProgress.overallPercent))}%
                    {' '}• {syncProgress.message}
                  </Text>
                  <View style={styles.progressTrack}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${Math.min(
                            100,
                            Math.max(0, syncProgress.overallPercent),
                          )}%`,
                        },
                      ]}
                    />
                  </View>
                </View>
              ) : statusMessage ? (
                <View style={styles.noticeBox}>
                  <Text
                    testID="ready-status-notice"
                    style={styles.noticeText}
                    numberOfLines={2}>
                    {statusMessage}
                  </Text>
                </View>
              ) : syncProgress &&
                (syncProgress.phase === 'activating' ||
                  syncProgress.phase === 'cleaning' ||
                  syncProgress.phase === 'error' ||
                  syncProgress.phase === 'completed') ? (
                <View testID="ready-sync-banner" style={styles.noticeBox}>
                  <Text style={styles.noticeText} numberOfLines={2}>
                    {syncProgress.message}
                  </Text>
                </View>
              ) : (
                <Text
                  testID="ready-idle-indicator"
                  style={styles.idleStatusText}
                  numberOfLines={1}>
                  {connectionOnline
                    ? 'Silent background sync active'
                    : 'Offline mode • local cache preserved'}
                </Text>
              )}
            </View>

            <TouchableOpacity
              testID="btn-play-ads"
              accessibilityRole="button"
              accessibilityLabel="Play Ads"
              focusable
              hasTVPreferredFocus={isTv && !confirmUnpairVisible && !optionsOpen}
              activeOpacity={0.85}
              onFocus={() => setFocusLabel('Play Ads')}
              onPress={onStartPlayback}
              style={[
                styles.playButton,
                isPlayFocused && styles.primaryButtonFocused,
              ]}>
              <Text style={styles.primaryButtonText}>Play Ads</Text>
            </TouchableOpacity>

            <View style={styles.actionsColumn}>
              <TouchableOpacity
                testID="btn-sync-now"
                accessibilityRole="button"
                accessibilityLabel="Sync Now"
                focusable
                disabled={isSyncing}
                activeOpacity={0.85}
                onFocus={() => setFocusLabel('Sync Now')}
                onPress={onSyncNow}
                style={[
                  styles.secondaryButton,
                  isSyncFocused && styles.secondaryButtonFocused,
                ]}>
                {isSyncing ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={COLORS.orange} />
                    <Text style={styles.secondaryButtonText}>Syncing...</Text>
                  </View>
                ) : (
                  <Text style={styles.secondaryButtonText}>Sync Now</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                testID="btn-verify-connection"
                accessibilityRole="button"
                accessibilityLabel="Verify Device Connection"
                focusable
                disabled={isChecking}
                activeOpacity={0.85}
                onFocus={() => setFocusLabel('Verify Device Connection')}
                onPress={onVerifyConnection}
                style={[
                  styles.secondaryButton,
                  isVerifyFocused && styles.secondaryButtonFocused,
                ]}>
                {isChecking ? (
                  <View style={styles.loadingRow}>
                    <ActivityIndicator size="small" color={COLORS.orange} />
                    <Text style={styles.secondaryButtonText}>Checking...</Text>
                  </View>
                ) : (
                  <Text style={styles.secondaryButtonText}>
                    {connectionOnline ? 'Verify Session' : 'Retry Connection'}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                testID="btn-unpair-device"
                accessibilityRole="button"
                accessibilityLabel="Unpair Screen"
                focusable
                disabled={isUnpairing}
                activeOpacity={0.85}
                onFocus={() => setFocusLabel('Unpair Screen')}
                onPress={() => {
                  setConfirmUnpairVisible(true);
                  if (isTv) {
                    setFocusLabel('Cancel Unpair');
                  }
                }}
                style={[
                  styles.secondaryButton,
                  isUnpairFocused && styles.secondaryButtonFocused,
                ]}>
                <Text style={styles.secondaryButtonText}>Unpair Screen</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>

      <Modal
        visible={confirmUnpairVisible}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isUnpairing) {
            setConfirmUnpairVisible(false);
          }
        }}>
        <View style={styles.modalBackdrop}>
          <View testID="unpair-confirm-dialog" style={styles.modalCard}>
            <Text style={styles.modalHeading}>Unpair This Screen?</Text>
            <Text style={styles.modalBody}>
              This will remove the saved device credential and clear all offline
              cached advertisements for &quot;{credentials.screenName}&quot;. You
              will need a new 6-digit pairing code to reconnect.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity
                testID="btn-cancel-unpair"
                accessibilityRole="button"
                accessibilityLabel="Cancel Unpair"
                focusable
                hasTVPreferredFocus={confirmUnpairVisible}
                disabled={isUnpairing}
                onFocus={() => setFocusLabel('Cancel Unpair')}
                onPress={() => setConfirmUnpairVisible(false)}
                style={[
                  styles.secondaryButton,
                  styles.modalBtn,
                  isCancelUnpairFocused && styles.secondaryButtonFocused,
                ]}>
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="btn-confirm-unpair"
                accessibilityRole="button"
                accessibilityLabel="Confirm Unpair"
                focusable
                disabled={isUnpairing}
                onFocus={() => setFocusLabel('Confirm Unpair')}
                onPress={handleConfirmUnpair}
                style={[
                  styles.dangerButton,
                  styles.modalBtn,
                  isConfirmUnpairFocused && styles.dangerButtonFocused,
                ]}>
                {isUnpairing ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Text style={styles.primaryButtonText}>Confirm Unpair</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    backgroundColor: COLORS.background,
  },
  scrollLandscape: {
    paddingHorizontal: 32,
    paddingVertical: 10,
  },
  card: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 22,
    paddingVertical: 18,
    shadowColor: COLORS.orange,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.07,
    shadowRadius: 24,
    elevation: 4,
  },
  cardPortrait: {
    maxWidth: 440,
  },
  cardLandscape: {
    maxWidth: 880,
    paddingVertical: 14,
  },
  portraitBody: {
    width: '100%',
  },
  portraitFull: {
    width: '100%',
  },
  landscapeBody: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 18,
  },
  landscapeLeftCol: {
    flex: 1.25,
  },
  landscapeRightCol: {
    flex: 0.9,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginBottom: 6,
  },
  statusPillOffline: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.success,
    marginRight: 8,
  },
  statusDotOffline: {
    backgroundColor: COLORS.error,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
  statusTextOffline: {
    color: COLORS.error,
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textDark,
    textAlign: 'center',
  },
  headingTv: {
    fontSize: 24,
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 10,
  },
  infoBox: {
    width: '100%',
    backgroundColor: COLORS.orangeLight,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 2,
    marginBottom: 8,
  },
  bootOptionWrap: {
    width: '100%',
    marginBottom: 8,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  infoRowLast: {
    borderBottomWidth: 0,
  },
  infoLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  infoValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textDark,
  },
  infoValueOk: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
  noticeBox: {
    width: '100%',
    backgroundColor: COLORS.orangeLight,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.orange,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 4,
  },
  statusSlot: {
    width: '100%',
    minHeight: 46,
    justifyContent: 'center',
    marginBottom: 8,
  },
  idleStatusText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  noticeText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.orangeDark,
    textAlign: 'center',
  },
  progressTrack: {
    width: '100%',
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.white,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.orange,
  },
  playButton: {
    width: '100%',
    backgroundColor: COLORS.orange,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  actionsColumn: {
    flexDirection: 'column',
    gap: 8,
    width: '100%',
  },
  primaryButtonFocused: {
    backgroundColor: COLORS.orangeDark,
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
  primaryButtonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    width: '100%',
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 9,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonFocused: {
    backgroundColor: COLORS.orangeLight,
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
  secondaryButtonText: {
    color: COLORS.orange,
    fontSize: 13,
    fontWeight: '700',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: COLORS.white,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 22,
    gap: 12,
  },
  modalHeading: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.textDark,
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.textMuted,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 11,
  },
  dangerButton: {
    backgroundColor: COLORS.error,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerButtonFocused: {
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
});

export const AuthenticatedReadyScreen = React.memo(
  AuthenticatedReadyScreenComponent,
);
