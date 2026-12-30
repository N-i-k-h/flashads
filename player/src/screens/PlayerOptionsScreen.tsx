import React, {useEffect} from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {AutoStartBootToggle} from '../components/AutoStartBootToggle';
import {FlashAdsHeader} from '../components/FlashAdsHeader';
import {useTvFocusLabel} from '../services/deviceDetection';
import {COLORS} from '../theme/colors';

interface PlayerOptionsScreenProps {
  isTv: boolean;
  overlayAllowed?: boolean;
  onClose: () => void;
}

const OPTIONS_FOCUS_LABELS = [
  'Start FlashAds app when device boots',
  'Back',
] as const;

/**
 * Player Options screen containing exactly one preference:
 * "Start FlashAds app when device boots" backed by native Android SharedPreferences.
 */
export function PlayerOptionsScreen({
  isTv,
  overlayAllowed,
  onClose,
}: PlayerOptionsScreenProps): React.JSX.Element {
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;

  const [focusedLabel, setFocusLabel] = useTvFocusLabel(
    isTv ? 'Start FlashAds app when device boots' : '',
    OPTIONS_FOCUS_LABELS,
  );

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  const isToggleFocused =
    isTv && focusedLabel === 'Start FlashAds app when device boots';
  const isBackFocused = isTv && focusedLabel === 'Back';

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.scrollContainer,
        isLandscape && styles.scrollLandscape,
      ]}>
      <View
        testID="player-options-screen"
        style={[
          styles.card,
          isLandscape ? styles.cardLandscape : styles.cardPortrait,
        ]}>
        <FlashAdsHeader compact isTv={isTv} />

        <Text
          testID="player-options-heading"
          style={[styles.heading, isTv && styles.headingTv]}>
          Player Options
        </Text>

        <AutoStartBootToggle
          isTv={isTv}
          isFocused={isToggleFocused}
          hasTVPreferredFocus={isTv}
          overlayAllowed={overlayAllowed}
          onFocus={() => setFocusLabel('Start FlashAds app when device boots')}
          onBlur={() =>
            setFocusLabel(prev =>
              prev === 'Start FlashAds app when device boots' ? '' : prev,
            )
          }
        />

        <Pressable
          testID="btn-options-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          focusable
          hitSlop={10}
          onFocus={() => setFocusLabel('Back')}
          onBlur={() => setFocusLabel(prev => (prev === 'Back' ? '' : prev))}
          onPress={onClose}
          style={({pressed}) => [
            styles.backButton,
            (isBackFocused || pressed) && styles.backButtonFocused,
          ]}>
          {({pressed}) => (
            <Text
              style={[
                styles.backButtonText,
                (isBackFocused || pressed) && styles.backButtonTextFocused,
              ]}>
              Back
            </Text>
          )}
        </Pressable>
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
    paddingVertical: 16,
  },
  card: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: COLORS.white,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    paddingHorizontal: 24,
    paddingVertical: 22,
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
    maxWidth: 680,
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.textDark,
    textAlign: 'center',
    marginBottom: 18,
  },
  headingTv: {
    fontSize: 26,
  },
  backButton: {
    width: '100%',
    maxWidth: 240,
    marginTop: 20,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: COLORS.orange,
    paddingVertical: 11,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonFocused: {
    backgroundColor: COLORS.orangeLight,
    borderColor: COLORS.textDark,
    borderWidth: 3,
  },
  backButtonText: {
    color: COLORS.orange,
    fontSize: 14,
    fontWeight: '700',
  },
  backButtonTextFocused: {
    color: COLORS.orangeDark,
  },
});
