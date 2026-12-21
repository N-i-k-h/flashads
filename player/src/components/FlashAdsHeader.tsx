import React from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import {COLORS} from '../theme/colors';

const FLASH_ADS_MARK = require('../assets/brand/flash_ads_mark.png');

interface FlashAdsHeaderProps {
  compact?: boolean;
  isTv?: boolean;
}

function FlashAdsHeaderComponent({
  compact = false,
  isTv = false,
}: FlashAdsHeaderProps): React.JSX.Element {
  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <Image
        source={FLASH_ADS_MARK}
        style={[styles.logoMark, compact && styles.logoMarkCompact]}
        resizeMode="contain"
        accessibilityLabel="Flash Ads Logo"
        accessibilityRole="image"
      />
      <Text
        style={[
          styles.appName,
          isTv && !compact && styles.appNameTv,
          compact && styles.appNameCompact,
        ]}>
        Flash <Text style={styles.appNameAccent}>Ads</Text>
      </Text>
      <Text
        style={[
          styles.subtitle,
          isTv && !compact && styles.subtitleTv,
          compact && styles.subtitleCompact,
        ]}>
        Digital Signage Player
      </Text>
    </View>
  );
}

export const FlashAdsHeader = React.memo(FlashAdsHeaderComponent);

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginBottom: 18,
  },
  containerCompact: {
    marginBottom: 8,
  },
  logoMark: {
    width: 72,
    height: 72,
    marginBottom: 12,
  },
  logoMarkCompact: {
    width: 48,
    height: 48,
    marginBottom: 6,
  },
  appName: {
    fontSize: 28,
    fontWeight: '800',
    color: COLORS.textDark,
    letterSpacing: -0.3,
  },
  appNameAccent: {
    color: COLORS.orange,
  },
  appNameTv: {
    fontSize: 34,
  },
  appNameCompact: {
    fontSize: 24,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '500',
    color: COLORS.textMuted,
    marginTop: 4,
  },
  subtitleTv: {
    fontSize: 16,
  },
  subtitleCompact: {
    fontSize: 13,
    marginTop: 2,
  },
});
