import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  BackHandler,
  DeviceEventEmitter,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {FlashAdsHeader} from '../components/FlashAdsHeader';
import {useTvFocusLabel} from '../services/deviceDetection';
import {COLORS} from '../theme/colors';
import type {PlayerApiError, RuntimeDeviceInfo} from '../types/player';

interface PairingScreenProps {
  runtimeDevice: RuntimeDeviceInfo;
  onSubmitCode: (code: string) => Promise<void>;
  isSubmitting: boolean;
  error: PlayerApiError | null;
  onClearError: () => void;
  onOpenOptions?: () => void;
}

const CODE_LENGTH = 6;
const DIGIT_SLOTS = [0, 1, 2, 3, 4, 5];

interface KeypadCell {
  id: string;
  label: string;
  accessibilityLabel: string;
  testID: string;
  kind: 'digit' | 'clear' | 'backspace';
}

const KEYPAD_ROWS: KeypadCell[][] = [
  [
    {id: '1', label: '1', accessibilityLabel: 'Digit 1', testID: 'tv-key-1', kind: 'digit'},
    {id: '2', label: '2', accessibilityLabel: 'Digit 2', testID: 'tv-key-2', kind: 'digit'},
    {id: '3', label: '3', accessibilityLabel: 'Digit 3', testID: 'tv-key-3', kind: 'digit'},
  ],
  [
    {id: '4', label: '4', accessibilityLabel: 'Digit 4', testID: 'tv-key-4', kind: 'digit'},
    {id: '5', label: '5', accessibilityLabel: 'Digit 5', testID: 'tv-key-5', kind: 'digit'},
    {id: '6', label: '6', accessibilityLabel: 'Digit 6', testID: 'tv-key-6', kind: 'digit'},
  ],
  [
    {id: '7', label: '7', accessibilityLabel: 'Digit 7', testID: 'tv-key-7', kind: 'digit'},
    {id: '8', label: '8', accessibilityLabel: 'Digit 8', testID: 'tv-key-8', kind: 'digit'},
    {id: '9', label: '9', accessibilityLabel: 'Digit 9', testID: 'tv-key-9', kind: 'digit'},
  ],
  [
    {id: 'clear', label: 'Clear', accessibilityLabel: 'Clear', testID: 'tv-key-clear', kind: 'clear'},
    {id: '0', label: '0', accessibilityLabel: 'Digit 0', testID: 'tv-key-0', kind: 'digit'},
    {id: 'backspace', label: 'Backspace', accessibilityLabel: 'Backspace', testID: 'tv-key-backspace', kind: 'backspace'},
  ],
];

const KEYPAD_FOCUS_LABELS = [
  'Digit 1',
  'Digit 2',
  'Digit 3',
  'Digit 4',
  'Digit 5',
  'Digit 6',
  'Digit 7',
  'Digit 8',
  'Digit 9',
  'Clear',
  'Digit 0',
  'Backspace',
  'Connect Screen',
  'Retry pairing',
  'Player Options',
] as const;

export function PairingScreen({
  runtimeDevice,
  onSubmitCode,
  isSubmitting,
  error,
  onClearError,
  onOpenOptions,
}: PairingScreenProps): React.JSX.Element {
  const {width, height} = useWindowDimensions();
  const isTvHardware = runtimeDevice.useTvInterface;
  const isLandscape = width > height;
  const useTwoColumnTvLayout = isTvHardware && isLandscape;
  const phoneBoxWidth = Math.max(
    36,
    Math.min(44, Math.floor((width - 122) / CODE_LENGTH)),
  );

  const inputRef = useRef<TextInput>(null);
  const [code, setCode] = useState('');
  const [manualInputFocused, setManualInputFocused] = useState(false);
  const [focusedLabel, setFocusedLabel] = useTvFocusLabel(
    isTvHardware ? 'Digit 1' : '',
    KEYPAD_FOCUS_LABELS,
  );

  const isCodeComplete = /^\d{6}$/.test(code);

  const handleDigitAppend = useCallback(
    (digit: string) => {
      if (isSubmitting || !/^\d$/.test(digit)) {
        return;
      }
      if (error) {
        onClearError();
      }
      setCode(prev => (prev.length < CODE_LENGTH ? `${prev}${digit}` : prev));
    },
    [error, isSubmitting, onClearError],
  );

  const handleBackspace = useCallback(() => {
    if (isSubmitting) {
      return;
    }
    if (error) {
      onClearError();
    }
    setCode(prev => prev.slice(0, -1));
  }, [error, isSubmitting, onClearError]);

  const handleClearDigits = useCallback(() => {
    if (isSubmitting) {
      return;
    }
    if (error) {
      onClearError();
    }
    setCode('');
  }, [error, isSubmitting, onClearError]);

  const handleManualCodeChange = useCallback(
    (rawValue: string) => {
      if (isSubmitting) {
        return;
      }
      const digitsOnly = rawValue.replace(/\D/g, '').slice(0, CODE_LENGTH);
      setCode(digitsOnly);
      if (error) {
        onClearError();
      }
    },
    [error, isSubmitting, onClearError],
  );

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      'FlashAdsHardwareKey',
      (payload?: {type?: string; digit?: string}) => {
        if (!payload) {
          return;
        }
        if (payload.type === 'digit' && payload.digit) {
          handleDigitAppend(payload.digit);
        } else if (payload.type === 'backspace') {
          handleBackspace();
        }
      },
    );
    return () => subscription.remove();
  }, [handleBackspace, handleDigitAppend]);

  useEffect(() => {
    if (!isTvHardware) {
      return undefined;
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSubmitting) {
        return true;
      }
      if (code.length > 0) {
        handleBackspace();
        return true;
      }
      if (error) {
        onClearError();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [code.length, error, handleBackspace, isSubmitting, isTvHardware, onClearError]);

  const handleSubmit = async () => {
    if (isSubmitting || !isCodeComplete) {
      return;
    }
    await onSubmitCode(code);
  };

  const handleRetry = async () => {
    if (isSubmitting) {
      return;
    }
    if (isCodeComplete && error?.kind === 'NETWORK_ERROR') {
      await onSubmitCode(code);
      return;
    }
    onClearError();
    setCode('');
    if (!isTvHardware) {
      inputRef.current?.focus();
    }
  };

  const renderCodeEntry = (larger: boolean) => (
    <View style={styles.codeSection}>
      <Pressable
        testID="pairing-code-box-group"
        focusable={!isTvHardware}
        accessibilityLabel={`Pairing code ${code || 'empty'}`}
        onPress={() => {
          if (!isTvHardware) {
            inputRef.current?.focus();
          }
        }}
        style={[
          styles.codeWrapper,
          manualInputFocused && styles.codeWrapperFocused,
        ]}>
        <View style={styles.digitGrid}>
          {DIGIT_SLOTS.map(slot => {
            const digit = code[slot] || '';
            const isNextSlot =
              slot === Math.min(code.length, 5) && code.length < CODE_LENGTH;
            return (
              <View
                key={slot}
                style={[
                  styles.digitBox,
                  larger
                    ? styles.tvDigitBox
                    : [styles.phoneDigitBox, {width: phoneBoxWidth}],
                  Boolean(digit) && styles.digitBoxFilled,
                  isNextSlot && styles.digitBoxNext,
                ]}>
                <Text
                  style={[
                    styles.digitText,
                    larger ? styles.tvDigitText : styles.phoneDigitText,
                  ]}>
                  {digit}
                </Text>
              </View>
            );
          })}
        </View>

        <TextInput
          ref={inputRef}
          testID="pairing-code-input"
          value={code}
          onChangeText={handleManualCodeChange}
          onFocus={() => {
            setManualInputFocused(true);
            setFocusedLabel('');
          }}
          onBlur={() => setManualInputFocused(false)}
          onSubmitEditing={handleSubmit}
          keyboardType="number-pad"
          returnKeyType="done"
          editable={!isSubmitting}
          focusable={!isTvHardware}
          caretHidden
          importantForAutofill="no"
          autoComplete="off"
          accessibilityLabel="Enter 6-digit pairing code"
          style={styles.hiddenInput}
        />
      </Pressable>

      <Text testID="pairing-digit-count" style={styles.digitHintText}>
        {code.length}/6 digits entered
        {isTvHardware && focusedLabel ? ` • Focus: ${focusedLabel}` : ' • Type or tap keys'}
      </Text>
    </View>
  );

  const renderErrorBanner = () => {
    if (!error) {
      return null;
    }
    const isRetryFocused = focusedLabel === 'Retry pairing';
    return (
      <View testID="pairing-error-banner" style={styles.errorBox}>
        <Text style={styles.errorText}>{error.message}</Text>
        <Pressable
          testID="btn-retry"
          accessibilityRole="button"
          accessibilityLabel="Retry pairing"
          focusable
          disabled={isSubmitting}
          onFocus={() => setFocusedLabel('Retry pairing')}
          onBlur={() =>
            setFocusedLabel(prev => (prev === 'Retry pairing' ? '' : prev))
          }
          onPress={handleRetry}
          style={({pressed}) => [
            styles.retryButton,
            (isRetryFocused || pressed) && styles.retryButtonActive,
          ]}>
          <Text style={styles.retryButtonText}>
            {error.kind === 'NETWORK_ERROR' && isCodeComplete
              ? 'Retry Connection'
              : 'Clear & Retry'}
          </Text>
        </Pressable>
      </View>
    );
  };

  const renderKeypadGrid = (larger: boolean) => (
    <View testID="pairing-keypad-grid" style={styles.keypadGrid}>
      {KEYPAD_ROWS.map((row, rowIdx) => (
        <View key={rowIdx} style={styles.keypadRow}>
          {row.map(cell => {
            const isFocused = focusedLabel === cell.accessibilityLabel;
            const isUtility = cell.kind !== 'digit';
            return (
              <Pressable
                key={cell.id}
                testID={cell.testID}
                accessibilityRole="button"
                accessibilityLabel={cell.accessibilityLabel}
                focusable
                hasTVPreferredFocus={isTvHardware && cell.id === '1'}
                disabled={isSubmitting}
                onFocus={() => setFocusedLabel(cell.accessibilityLabel)}
                onBlur={() =>
                  setFocusedLabel(prev =>
                    prev === cell.accessibilityLabel ? '' : prev,
                  )
                }
                onPress={() => {
                  if (cell.kind === 'digit') {
                    handleDigitAppend(cell.id);
                  } else if (cell.kind === 'clear') {
                    handleClearDigits();
                  } else {
                    handleBackspace();
                  }
                }}
                style={({pressed}) => [
                  styles.keypadButton,
                  larger ? styles.keypadButtonLarge : styles.keypadButtonCompact,
                  isUtility && styles.keypadButtonUtility,
                  (isFocused || pressed) && styles.keypadButtonHighlighted,
                ]}>
                {({pressed}) => (
                  <Text
                    style={[
                      styles.keypadButtonText,
                      larger
                        ? styles.keypadTextLarge
                        : styles.keypadTextCompact,
                      isUtility && styles.keypadUtilityText,
                      (isFocused || pressed) && styles.keypadButtonTextActive,
                    ]}>
                    {cell.label}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );

  const renderConnectButton = (larger: boolean) => {
    const isConnectFocused = focusedLabel === 'Connect Screen';
    const isDisabled = !isCodeComplete || isSubmitting;
    return (
      <View
        style={[
          styles.connectFocusHalo,
          isConnectFocused && !isDisabled && styles.connectFocusHaloActive,
        ]}>
        <Pressable
          testID="btn-submit-pairing"
          accessibilityRole="button"
          accessibilityLabel="Connect Screen"
          accessibilityState={{disabled: isDisabled}}
          focusable={!isDisabled}
          disabled={isDisabled}
          onFocus={() => setFocusedLabel('Connect Screen')}
          onBlur={() =>
            setFocusedLabel(prev => (prev === 'Connect Screen' ? '' : prev))
          }
          onPress={handleSubmit}
          style={({pressed}) => [
            styles.submitButton,
            larger ? styles.submitButtonLarge : styles.submitButtonCompact,
            !isCodeComplete && styles.submitButtonIncomplete,
            isSubmitting && styles.submitButtonSubmitting,
            pressed && !isDisabled && styles.submitButtonPressed,
          ]}>
          {isSubmitting ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={COLORS.white} />
              <Text style={styles.submitButtonText}>Connecting...</Text>
            </View>
          ) : (
            <Text style={styles.submitButtonText}>Connect Screen</Text>
          )}
        </Pressable>
      </View>
    );
  };

  if (useTwoColumnTvLayout) {
    return (
      <ScrollView
        contentContainerStyle={styles.tvRoot}
        keyboardShouldPersistTaps="handled">
        <View style={styles.tvCard} testID="pairing-tv-layout">
          <View style={styles.tvLeftColumn}>
            <FlashAdsHeader compact isTv />

            <Text testID="pairing-heading" style={styles.tvHeading}>
              Connect Your Screen
            </Text>
            <Text style={styles.tvInstruction}>
              Enter the pairing code from your dashboard.
            </Text>

            {renderCodeEntry(true)}
            {renderErrorBanner()}

            <View style={styles.runtimeTag}>
              <Text testID="runtime-device-badge" style={styles.runtimeTagText}>
                Detected: {runtimeDevice.runtimeLabel}
              </Text>
            </View>
            {onOpenOptions ? (
              <Pressable
                testID="btn-player-options"
                accessibilityRole="button"
                accessibilityLabel="Player Options"
                focusable
                onFocus={() => setFocusedLabel('Player Options')}
                onBlur={() =>
                  setFocusedLabel(prev =>
                    prev === 'Player Options' ? '' : prev,
                  )
                }
                onPress={onOpenOptions}
                style={({pressed}) => [
                  styles.optionsButton,
                  (focusedLabel === 'Player Options' || pressed) &&
                    styles.optionsButtonFocused,
                ]}>
                <Text style={styles.optionsButtonText}>Player Options</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.tvRightColumn}>
            {renderKeypadGrid(true)}
            {renderConnectButton(true)}
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={[
        styles.phoneScroll,
        isLandscape && styles.phoneScrollLandscape,
      ]}
      keyboardShouldPersistTaps="handled">
      <View
        style={styles.phoneCard}
        testID={isTvHardware ? 'pairing-tv-layout' : 'pairing-phone-layout'}>
        <FlashAdsHeader compact />

        <Text testID="pairing-heading" style={styles.phoneHeading}>
          Connect Your Screen
        </Text>
        <Text style={styles.phoneInstruction}>
          Enter the pairing code from your dashboard.
        </Text>

        {renderCodeEntry(false)}
        {renderErrorBanner()}
        {renderKeypadGrid(false)}
        {renderConnectButton(false)}

        <View style={styles.runtimeTag}>
          <Text testID="runtime-device-badge" style={styles.runtimeTagText}>
            Detected: {runtimeDevice.runtimeLabel}
          </Text>
        </View>
        {onOpenOptions ? (
          <Pressable
            testID="btn-player-options"
            accessibilityRole="button"
            accessibilityLabel="Player Options"
            focusable
            onFocus={() => setFocusedLabel('Player Options')}
            onBlur={() =>
              setFocusedLabel(prev => (prev === 'Player Options' ? '' : prev))
            }
            onPress={onOpenOptions}
            style={({pressed}) => [
              styles.optionsButton,
              (focusedLabel === 'Player Options' || pressed) &&
                styles.optionsButtonFocused,
            ]}>
            <Text style={styles.optionsButtonText}>Player Options</Text>
          </Pressable>
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  // Android TV Landscape Card
  tvRoot: {
    flexGrow: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
    paddingVertical: 16,
  },
  tvCard: {
    width: '100%',
    maxWidth: 880,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 28,
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 28,
    paddingVertical: 22,
    shadowColor: COLORS.orange,
    shadowOffset: {width: 0, height: 8},
    shadowOpacity: 0.07,
    shadowRadius: 24,
    elevation: 4,
  },
  tvLeftColumn: {
    flex: 1,
    alignItems: 'center',
  },
  tvRightColumn: {
    width: 370,
    alignItems: 'stretch',
  },
  tvHeading: {
    fontSize: 24,
    fontWeight: '800',
    color: COLORS.textDark,
    textAlign: 'center',
  },
  tvInstruction: {
    fontSize: 14,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 14,
  },

  // Phone Portrait Card
  phoneScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    backgroundColor: COLORS.background,
  },
  phoneScrollLandscape: {
    paddingHorizontal: 32,
  },
  phoneCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 18,
    paddingVertical: 18,
    shadowColor: COLORS.orange,
    shadowOffset: {width: 0, height: 8},
    shadowOpacity: 0.07,
    shadowRadius: 24,
    elevation: 4,
    alignItems: 'center',
  },
  phoneHeading: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textDark,
    textAlign: 'center',
  },
  phoneInstruction: {
    fontSize: 13,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 12,
  },

  // Shared 6-Digit Manual Entry Boxes
  codeSection: {
    width: '100%',
    alignItems: 'center',
  },
  codeWrapper: {
    position: 'relative',
    padding: 5,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  codeWrapperFocused: {
    borderColor: COLORS.orange,
    backgroundColor: COLORS.orangeLight,
  },
  digitGrid: {
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
  },
  digitBox: {
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tvDigitBox: {
    width: 52,
    height: 62,
  },
  phoneDigitBox: {
    width: 44,
    height: 52,
  },
  digitBoxFilled: {
    borderColor: COLORS.orange,
    backgroundColor: COLORS.orangeLight,
  },
  digitBoxNext: {
    borderColor: COLORS.orange,
  },
  digitText: {
    fontWeight: '800',
    color: COLORS.textDark,
  },
  tvDigitText: {
    fontSize: 28,
  },
  phoneDigitText: {
    fontSize: 24,
  },
  hiddenInput: {
    position: 'absolute',
    width: '100%',
    height: '100%',
    color: 'transparent',
    opacity: 0.01,
  },
  digitHintText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
    marginTop: 6,
    marginBottom: 12,
    textAlign: 'center',
  },

  // Shared 3-Column Numeric Keypad
  keypadGrid: {
    width: '100%',
    gap: 8,
    marginBottom: 12,
  },
  keypadRow: {
    flexDirection: 'row',
    gap: 8,
  },
  keypadButton: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  keypadButtonLarge: {
    height: 52,
  },
  keypadButtonCompact: {
    height: 46,
  },
  keypadButtonUtility: {
    backgroundColor: '#F9FAFB',
  },
  keypadButtonHighlighted: {
    borderColor: COLORS.orange,
    borderWidth: 2.5,
    backgroundColor: COLORS.orangeLight,
  },
  keypadButtonText: {
    fontWeight: '700',
    color: COLORS.textDark,
  },
  keypadTextLarge: {
    fontSize: 21,
  },
  keypadTextCompact: {
    fontSize: 19,
  },
  keypadUtilityText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMuted,
  },
  keypadButtonTextActive: {
    color: COLORS.orangeDark,
  },

  // Error Banner & Retry
  errorBox: {
    width: '100%',
    backgroundColor: COLORS.errorBg,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
    alignItems: 'center',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.error,
    textAlign: 'center',
    marginBottom: 8,
  },
  retryButton: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.orange,
  },
  retryButtonActive: {
    backgroundColor: COLORS.orangeLight,
    borderColor: COLORS.orangeDark,
    borderWidth: 2.5,
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.orange,
  },

  // Connect Screen CTA
  connectFocusHalo: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: 'transparent',
    backgroundColor: 'transparent',
    padding: 2,
  },
  connectFocusHaloActive: {
    borderColor: COLORS.orange,
    backgroundColor: COLORS.orangeLight,
  },
  submitButton: {
    width: '100%',
    backgroundColor: COLORS.orange,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonLarge: {
    height: 52,
  },
  submitButtonCompact: {
    height: 48,
  },
  submitButtonIncomplete: {
    backgroundColor: '#FDBA74',
    borderColor: '#FDBA74',
  },
  submitButtonSubmitting: {
    opacity: 0.8,
  },
  submitButtonPressed: {
    backgroundColor: COLORS.orangeDark,
    borderColor: COLORS.orangeDark,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  submitButtonText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '700',
  },

  runtimeTag: {
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.orangeLight,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  runtimeTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  optionsButton: {
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: COLORS.white,
    borderWidth: 1.5,
    borderColor: COLORS.orange,
  },
  optionsButtonFocused: {
    backgroundColor: COLORS.orangeLight,
    borderColor: COLORS.textDark,
    borderWidth: 2.5,
  },
  optionsButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.orange,
  },
});
