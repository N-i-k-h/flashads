import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import {FlashAdsHeader} from '../components/FlashAdsHeader';
import {useTvFocusLabel} from '../services/deviceDetection';
import {COLORS} from '../theme/colors';
import type {
  PlayerPlaylistSummary,
  StoredDeviceCredentials,
  SyncProgressInfo,
} from '../types/player';

export type PostPairingDownloadState =
  | 'idle'
  | 'downloading'
  | 'completed'
  | 'empty'
  | 'error';

interface PairingSuccessScreenProps {
  credentials: StoredDeviceCredentials;
  assignedPlaylist: PlayerPlaylistSummary['playlist'] | null;
  isFetchingPlaylist: boolean;
  playlistFetchError: string | null;
  downloadState: PostPairingDownloadState;
  syncProgress: SyncProgressInfo | null;
  downloadError: string | null;
  onDownloadAds: () => void;
  onOpenControls?: () => void;
}

const SUCCESS_FOCUS_LABELS = [
  'Download Advertisements',
  'Player Controls',
] as const;

export function PairingSuccessScreen({
  credentials,
  assignedPlaylist,
  isFetchingPlaylist,
  playlistFetchError,
  downloadState,
  syncProgress,
  downloadError,
  onDownloadAds,
  onOpenControls,
}: PairingSuccessScreenProps): React.JSX.Element {
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;
  const isTv = credentials.runtimeDevice.useTvInterface;
  const [focusedLabel, setFocusedLabel] = useTvFocusLabel(
    'Download Advertisements',
    SUCCESS_FOCUS_LABELS,
  );

  const orientationLabel =
    credentials.orientation === 'portrait' ? 'Portrait' : 'Landscape';
  const isDownloadFocused = isTv && focusedLabel === 'Download Advertisements';
  const isControlsFocused = isTv && focusedLabel === 'Player Controls';

  const isDownloading = downloadState === 'downloading';
  const isCompleted = downloadState === 'completed';

  const assignedCount = assignedPlaylist?.items.length ?? 0;
  const totalFiles =
    syncProgress && syncProgress.totalFiles > 0
      ? syncProgress.totalFiles
      : assignedCount;
  const completedFiles = isCompleted
    ? totalFiles
    : syncProgress?.completedFiles ?? 0;
  const percent = isCompleted
    ? 100
    : Math.min(100, Math.max(0, syncProgress?.overallPercent ?? 0));

  let playlistSummaryText = 'No advertisements assigned yet';
  if (isFetchingPlaylist) {
    playlistSummaryText = 'Fetching assigned playlist...';
  } else if (playlistFetchError) {
    playlistSummaryText = 'Unable to load playlist';
  } else if (assignedPlaylist) {
    playlistSummaryText = `${assignedPlaylist.name} (${assignedCount} file${assignedCount === 1 ? '' : 's'})`;
  }

  let primaryButtonLabel = 'Download Advertisements';
  if (isFetchingPlaylist) {
    primaryButtonLabel = 'Loading Playlist...';
  } else if (isDownloading) {
    primaryButtonLabel = 'Downloading Advertisements...';
  } else if (isCompleted) {
    primaryButtonLabel = 'Starting Playback...';
  } else if (downloadState === 'error' || playlistFetchError) {
    primaryButtonLabel = 'Retry Download';
  } else if (downloadState === 'empty') {
    primaryButtonLabel = 'Check Playlist Again';
  }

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
            styles.connectedPill,
            downloadState === 'error' && styles.pillError,
          ]}>
          <View
            style={[
              styles.connectedDot,
              downloadState === 'error' && styles.dotError,
            ]}
          />
          <Text
            style={[
              styles.connectedText,
              downloadState === 'error' && styles.textError,
            ]}>
            {isCompleted
              ? 'Download Completed'
              : 'Connected • Android Keystore'}
          </Text>
        </View>

        <Text
          testID="pairing-success-heading"
          style={[styles.heading, isTv && styles.headingTv]}>
          Device Connected Successfully
        </Text>
        <Text style={styles.subtitle}>
          {isCompleted
            ? 'All advertisements verified locally. Launching full-screen playback...'
            : 'Download your assigned advertisements to cache media for reliable offline playback.'}
        </Text>

        <View style={isLandscape ? styles.landscapeBody : styles.portraitBody}>
          <View
            style={
              isLandscape ? styles.landscapeLeftCol : styles.portraitFull
            }>
            <View style={styles.infoBox}>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Screen Name</Text>
                <Text testID="success-screen-name" style={styles.infoValue}>
                  {credentials.screenName}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Assigned Device Category</Text>
                <Text testID="success-admin-category" style={styles.infoValue}>
                  {credentials.adminAssignedCategory}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Assigned Playlist</Text>
                <Text testID="success-playlist-summary" style={styles.infoValue}>
                  {playlistSummaryText}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Connection Status</Text>
                <Text testID="success-status" style={styles.statusValue}>
                  Connected • Online
                </Text>
              </View>
              <View style={[styles.infoRow, styles.infoRowLast]}>
                <Text style={styles.infoLabel}>Orientation</Text>
                <Text testID="success-orientation" style={styles.infoValue}>
                  {orientationLabel} ({credentials.resolution})
                </Text>
              </View>
            </View>
          </View>

          <View
            style={
              isLandscape ? styles.landscapeRightCol : styles.portraitFull
            }>
            {isDownloading ? (
              <View testID="download-progress-card" style={styles.progressCard}>
                <View style={styles.progressHeaderRow}>
                  <Text style={styles.progressTitle}>
                    Downloading Advertisements
                  </Text>
                  <Text
                    testID="download-progress-percent"
                    style={styles.progressPercent}>
                    {percent}%
                  </Text>
                </View>
                <View style={styles.progressTrack}>
                  <View
                    style={[styles.progressFill, {width: `${percent}%`}]}
                  />
                </View>
                <Text
                  testID="download-progress-count"
                  style={styles.progressFilesText}>
                  {completedFiles} of {totalFiles} file
                  {totalFiles === 1 ? '' : 's'} downloaded • {percent}%
                </Text>
                {syncProgress?.message ? (
                  <Text
                    testID="download-progress-detail"
                    style={styles.progressDetailText}
                    numberOfLines={2}>
                    {syncProgress.message}
                  </Text>
                ) : null}
              </View>
            ) : null}

            {isCompleted ? (
              <View
                testID="download-completed-banner"
                style={styles.completedCard}>
                <Text
                  testID="download-completed-text"
                  style={styles.completedTitle}>
                  Download Completed
                </Text>
                <View style={styles.progressTrack}>
                  <View style={styles.progressFillSuccess} />
                </View>
                <Text style={styles.completedDetail}>
                  {completedFiles} of {totalFiles} file
                  {totalFiles === 1 ? '' : 's'} verified • 100%
                </Text>
              </View>
            ) : null}

            {(downloadError || playlistFetchError) && !isDownloading ? (
              <View testID="download-error-banner" style={styles.errorCard}>
                <Text style={styles.errorText}>
                  {downloadError || playlistFetchError}
                </Text>
              </View>
            ) : null}

            {downloadState === 'empty' && !downloadError ? (
              <View testID="download-empty-banner" style={styles.noticeCard}>
                <Text style={styles.noticeText}>
                  No advertisements are assigned to this screen yet. Assign ads
                  from the dashboard and tap Check Playlist Again.
                </Text>
              </View>
            ) : null}

            <TouchableOpacity
              testID="btn-download-ads"
              accessibilityRole="button"
              accessibilityLabel="Download Advertisements"
              focusable
              hasTVPreferredFocus
              disabled={isFetchingPlaylist || isDownloading || isCompleted}
              activeOpacity={0.85}
              onFocus={() => setFocusedLabel('Download Advertisements')}
              onPress={onDownloadAds}
              style={[
                styles.primaryButton,
                (isFetchingPlaylist || isDownloading || isCompleted) &&
                  styles.primaryButtonBusy,
                isDownloadFocused && styles.primaryButtonFocused,
              ]}>
              {isFetchingPlaylist || isDownloading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={COLORS.white} />
                  <Text style={styles.primaryButtonText}>
                    {primaryButtonLabel}
                  </Text>
                </View>
              ) : (
                <Text style={styles.primaryButtonText}>
                  {primaryButtonLabel}
                </Text>
              )}
            </TouchableOpacity>

            {(downloadState === 'empty' || downloadState === 'error') &&
            onOpenControls ? (
              <TouchableOpacity
                testID="btn-open-controls"
                accessibilityRole="button"
                accessibilityLabel="Player Controls"
                focusable
                activeOpacity={0.85}
                onFocus={() => setFocusedLabel('Player Controls')}
                onPress={onOpenControls}
                style={[
                  styles.secondaryButton,
                  isControlsFocused && styles.secondaryButtonFocused,
                ]}>
                <Text style={styles.secondaryButtonText}>
                  Open Player Controls
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
    backgroundColor: COLORS.background,
  },
  scrollLandscape: {
    paddingHorizontal: 32,
    paddingVertical: 12,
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
    shadowOffset: {width: 0, height: 8},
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
    flex: 1.2,
  },
  landscapeRightCol: {
    flex: 0.95,
  },
  connectedPill: {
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
  pillError: {
    backgroundColor: COLORS.errorBg,
    borderColor: COLORS.errorBorder,
  },
  connectedDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.success,
    marginRight: 8,
  },
  dotError: {
    backgroundColor: COLORS.error,
  },
  connectedText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
  textError: {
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
    marginBottom: 12,
  },
  infoBox: {
    width: '100%',
    backgroundColor: COLORS.orangeLight,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 16,
    paddingVertical: 2,
    marginBottom: 10,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 7,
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
  statusValue: {
    flexShrink: 1,
    textAlign: 'right',
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
  },
  progressCard: {
    width: '100%',
    backgroundColor: COLORS.orangeLight,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.orange,
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  progressHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textDark,
  },
  progressPercent: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.orange,
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.white,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.orange,
  },
  progressFillSuccess: {
    width: '100%',
    height: '100%',
    backgroundColor: COLORS.success,
  },
  progressFilesText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.orangeDark,
  },
  progressDetailText: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  completedCard: {
    width: '100%',
    backgroundColor: COLORS.successBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    padding: 12,
    marginBottom: 10,
    gap: 6,
  },
  completedTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.success,
    textAlign: 'center',
  },
  completedDetail: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.success,
    textAlign: 'center',
  },
  errorCard: {
    width: '100%',
    backgroundColor: COLORS.errorBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    padding: 10,
    marginBottom: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.error,
    textAlign: 'center',
  },
  noticeCard: {
    width: '100%',
    backgroundColor: COLORS.orangeLight,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.orange,
    padding: 10,
    marginBottom: 10,
  },
  noticeText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.orangeDark,
    textAlign: 'center',
  },
  primaryButton: {
    width: '100%',
    backgroundColor: COLORS.orange,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 14,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  primaryButtonBusy: {
    opacity: 0.9,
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
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryButton: {
    width: '100%',
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 10,
    paddingHorizontal: 14,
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
});
