import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  canDrawOverlays,
  getAutoStartOnBoot,
  openOverlayPermissionSettings,
  setAutoStartOnBoot,
} from '../services/displayControl';
import {COLORS} from '../theme/colors';

interface AutoStartBootToggleProps {
  isTv: boolean;
  isFocused: boolean;
  hasTVPreferredFocus?: boolean;
  compact?: boolean;
  reloadKey?: number;
  overlayAllowed?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  testID?: string;
}

/**
 * Single persisted player setting: "Start FlashAds app when device boots".
 * Reads native Android SharedPreferences on mount (never overwrites existing prefs)
 * and persists toggles immediately.
 */
export function AutoStartBootToggle({
  isTv,
  isFocused,
  hasTVPreferredFocus = false,
  compact = false,
  reloadKey = 0,
  overlayAllowed: overlayAllowedProp,
  onFocus,
  onBlur,
  testID = 'toggle-auto-start-boot',
}: AutoStartBootToggleProps): React.JSX.Element {
  const [autoStartEnabled, setAutoStartEnabled] = useState<boolean>(true);
  const [overlayAllowedState, setOverlayAllowedState] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const overlayAllowed =
    typeof overlayAllowedProp === 'boolean'
      ? overlayAllowedProp
      : overlayAllowedState;

  useEffect(() => {
    let active = true;
    Promise.all([getAutoStartOnBoot(), canDrawOverlays().catch(() => true)])
      .then(([enabled, allowed]) => {
        if (active) {
          setAutoStartEnabled(Boolean(enabled));
          setOverlayAllowedState(Boolean(allowed));
          setErrorMessage(null);
          if (reloadKey > 0) {
            setFeedback(null);
          }
        }
      })
      .catch(() => {
        if (active) {
          setErrorMessage('Unable to load saved boot setting.');
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const handleToggle = useCallback(async () => {
    if (isLoading || isSaving) {
      return;
    }
    const previous = autoStartEnabled;
    const next = !previous;
    setAutoStartEnabled(next);
    setIsSaving(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      const saved = await setAutoStartOnBoot(next);
      setAutoStartEnabled(saved);
      if (saved) {
        const allowed = await canDrawOverlays().catch(() => true);
        setOverlayAllowedState(Boolean(allowed));
      }
      setFeedback(saved ? 'Saved • Enabled (ON)' : 'Saved • Disabled (OFF)');
    } catch {
      setAutoStartEnabled(previous);
      setErrorMessage('Failed to save setting. Please try again.');
    } finally {
      setIsSaving(false);
    }
  }, [autoStartEnabled, isLoading, isSaving]);

  const handleOpenOverlaySettings = useCallback(async () => {
    setErrorMessage(null);
    try {
      const opened = await openOverlayPermissionSettings();
      if (!opened) {
        setErrorMessage(
          'Unable to open Display over other apps settings on this device.',
        );
      }
    } catch {
      setErrorMessage(
        'Unable to open Display over other apps settings on this device.',
      );
    }
  }, []);

  return (
    <View style={styles.wrapper}>
      <Pressable
        testID={testID}
        accessibilityRole="switch"
        accessibilityLabel="Start FlashAds app when device boots"
        accessibilityState={{
          checked: autoStartEnabled,
          disabled: isLoading || isSaving,
        }}
        focusable={!isLoading && !isSaving}
        hasTVPreferredFocus={hasTVPreferredFocus}
        disabled={isLoading || isSaving}
        onFocus={onFocus}
        onBlur={onBlur}
        onPress={handleToggle}
        style={({pressed}) => [
          styles.settingRow,
          compact && styles.settingRowCompact,
          (isFocused || pressed) && styles.settingRowFocused,
        ]}>
        <View style={styles.settingTextCol}>
          <Text
            style={[
              styles.settingTitle,
              isTv && !compact && styles.settingTitleTv,
              compact && styles.settingTitleCompact,
            ]}>
            Start FlashAds app when device boots
          </Text>
          <Text
            style={[
              styles.settingDescription,
              compact && styles.settingDescriptionCompact,
            ]}>
            Automatically launch the FlashAds application when the Android TV or
            device starts.
          </Text>
        </View>

        <View style={styles.toggleCol}>
          {isLoading || isSaving ? (
            <ActivityIndicator size="small" color={COLORS.orange} />
          ) : (
            <>
              <View
                style={[
                  styles.switchTrack,
                  compact && styles.switchTrackCompact,
                  autoStartEnabled
                    ? styles.switchTrackOn
                    : styles.switchTrackOff,
                ]}>
                <View
                  style={[
                    styles.switchThumb,
                    compact && styles.switchThumbCompact,
                  ]}
                />
              </View>
              <Text
                testID="auto-start-state-label"
                style={[
                  styles.stateLabel,
                  autoStartEnabled ? styles.stateLabelOn : styles.stateLabelOff,
                ]}>
                {autoStartEnabled ? 'ON' : 'OFF'}
              </Text>
            </>
          )}
        </View>
      </Pressable>

      {autoStartEnabled && !overlayAllowed ? (
        <Pressable
          testID="btn-grant-overlay-permission"
          accessibilityRole="button"
          accessibilityLabel="Allow Display over other apps permission"
          focusable
          onPress={handleOpenOverlaySettings}
          style={({pressed}) => [
            styles.permissionBanner,
            pressed && styles.permissionBannerPressed,
          ]}>
          <Text style={styles.permissionBannerText}>
            Permission needed: Allow &quot;Display over other apps&quot; so
            auto-boot works
          </Text>
          <Text style={styles.permissionBannerCta}>Open Settings</Text>
        </Pressable>
      ) : null}

      {errorMessage ? (
        <Text testID="player-options-error" style={styles.errorText}>
          {errorMessage}
        </Text>
      ) : feedback ? (
        <Text testID="player-options-feedback" style={styles.feedbackText}>
          {feedback}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  settingRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    backgroundColor: COLORS.orangeLight,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COLORS.border,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  settingRowCompact: {
    gap: 12,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  settingRowFocused: {
    borderColor: COLORS.orange,
    borderWidth: 3,
    backgroundColor: '#FFE8DB',
  },
  settingTextCol: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textDark,
    marginBottom: 4,
  },
  settingTitleTv: {
    fontSize: 17,
  },
  settingTitleCompact: {
    fontSize: 13,
    marginBottom: 2,
  },
  settingDescription: {
    fontSize: 13,
    lineHeight: 18,
    color: COLORS.textMuted,
  },
  settingDescriptionCompact: {
    fontSize: 11,
    lineHeight: 15,
  },
  toggleCol: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 54,
    gap: 3,
  },
  switchTrack: {
    width: 54,
    height: 30,
    borderRadius: 15,
    padding: 3,
    justifyContent: 'center',
  },
  switchTrackCompact: {
    width: 48,
    height: 26,
    borderRadius: 13,
  },
  switchTrackOn: {
    backgroundColor: COLORS.orange,
    alignItems: 'flex-end',
  },
  switchTrackOff: {
    backgroundColor: '#CBD5E1',
    alignItems: 'flex-start',
  },
  switchThumb: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.white,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  switchThumbCompact: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  stateLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  stateLabelOn: {
    color: COLORS.orangeDark,
  },
  stateLabelOff: {
    color: COLORS.textMuted,
  },
  permissionBanner: {
    width: '100%',
    marginTop: 8,
    backgroundColor: COLORS.orangeLight,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.orange,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  permissionBannerPressed: {
    backgroundColor: '#FFE8DB',
  },
  permissionBannerText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    color: COLORS.textDark,
  },
  permissionBannerCta: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.orangeDark,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.success,
    textAlign: 'center',
    marginTop: 6,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.error,
    textAlign: 'center',
    marginTop: 6,
  },
});
