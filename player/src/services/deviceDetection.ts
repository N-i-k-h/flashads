import {type Dispatch, type SetStateAction, useEffect, useState} from 'react';
import {DeviceEventEmitter, NativeModules, Platform} from 'react-native';
import type {
  PairedScreenInfo,
  RuntimeDeviceCategory,
  RuntimeDeviceInfo,
} from '../types/player';

interface NativeFlashAdsEnv {
  runtimeCategory?: RuntimeDeviceCategory;
  runtimeLabel?: string;
  isUiModeTelevision?: boolean;
  hasLeanback?: boolean;
  hasTelevisionFeature?: boolean;
  hasTouchscreen?: boolean;
  hasTelephony?: boolean;
  smallestWidthDp?: number;
  manufacturer?: string;
  model?: string;
  initialFocusedLabel?: string;
}

function getNativeEnv(): NativeFlashAdsEnv | undefined {
  return NativeModules.FlashAdsEnv as NativeFlashAdsEnv | undefined;
}

/**
 * Automatically detects the runtime Android device category using native
 * UiModeManager / PackageManager Leanback & Television features alongside React Native Platform.isTV.
 * Stored separately from the administrator-assigned dashboard screen category.
 */
export function detectRuntimeDevice(): RuntimeDeviceInfo {
  const nativeEnv = getNativeEnv();
  const rnIsTv = Platform.isTV;

  const isUiModeTelevision = Boolean(nativeEnv?.isUiModeTelevision);
  const hasLeanback = Boolean(nativeEnv?.hasLeanback);
  const hasTelevisionFeature = Boolean(nativeEnv?.hasTelevisionFeature);
  const hasTouchscreen =
    typeof nativeEnv?.hasTouchscreen === 'boolean'
      ? nativeEnv.hasTouchscreen
      : true;
  const hasTelephony =
    typeof nativeEnv?.hasTelephony === 'boolean'
      ? nativeEnv.hasTelephony
      : true;

  let runtimeCategory: RuntimeDeviceCategory =
    nativeEnv?.runtimeCategory || 'android_phone';
  let runtimeLabel = nativeEnv?.runtimeLabel || 'Android Phone';

  if (!nativeEnv?.runtimeCategory && rnIsTv) {
    runtimeCategory = 'android_tv';
    runtimeLabel = 'Android TV';
  }

  const useTvInterface =
    rnIsTv ||
    isUiModeTelevision ||
    hasTelevisionFeature ||
    hasLeanback ||
    runtimeCategory === 'android_tv' ||
    runtimeCategory === 'android_tv_box' ||
    runtimeCategory === 'android_signage_display';

  return {
    runtimeCategory,
    runtimeLabel,
    useTvInterface,
    isUiModeTelevision: isUiModeTelevision || rnIsTv,
    hasLeanback,
    hasTelevisionFeature,
    hasTouchscreen,
    hasTelephony,
    smallestWidthDp: nativeEnv?.smallestWidthDp ?? 0,
    manufacturer: nativeEnv?.manufacturer || 'Android',
    model: nativeEnv?.model || 'Device',
    detectedAt: new Date().toISOString(),
  };
}

/**
 * Derives a read-only display label for the administrator-assigned screen category
 * from backend Screen payload without allowing player-side edits.
 */
export function resolveAdminAssignedCategory(
  screen: Pick<PairedScreenInfo, 'orientation' | 'resolution' | 'deviceCategory' | 'deviceType'>,
): string {
  if (
    typeof screen.deviceCategory === 'string' &&
    screen.deviceCategory.trim().length > 0
  ) {
    return screen.deviceCategory.trim();
  }
  if (
    typeof screen.deviceType === 'string' &&
    screen.deviceType.trim().length > 0
  ) {
    return screen.deviceType.trim();
  }
  return screen.orientation === 'portrait'
    ? 'Portrait Digital Signage'
    : 'Landscape Digital Signage';
}

/**
 * Tracks Android native ViewTreeObserver focus changes (via MainActivity)
 * so TV D-pad focus highlights always match Android's active focused view.
 */
export function useTvFocusLabel(
  initialFallback: string,
  allowedLabels?: readonly string[],
): [string, Dispatch<SetStateAction<string>>] {
  const [focusedLabel, setFocusedLabel] = useState<string>(() => {
    const initial = getNativeEnv()?.initialFocusedLabel?.trim();
    if (
      initial &&
      initial.length > 0 &&
      (!allowedLabels || allowedLabels.includes(initial))
    ) {
      return initial;
    }
    return initialFallback;
  });

  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(
      'FlashAdsFocusChange',
      (payload?: {label?: string}) => {
        if (typeof payload?.label !== 'string') {
          return;
        }
        const next = payload.label.trim();
        if (next === '') {
          setFocusedLabel('');
          return;
        }
        if (allowedLabels && !allowedLabels.includes(next)) {
          return;
        }
        setFocusedLabel(next);
      },
    );
    return () => subscription.remove();
  }, [allowedLabels]);

  return [focusedLabel, setFocusedLabel];
}
