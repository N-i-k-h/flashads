import {NativeModules} from 'react-native';
import type {ScreenOrientation} from '../types/player';

interface NativeFlashAdsDisplay {
  setKeepScreenOn(enabled: boolean): void;
  setImmersiveMode(enabled: boolean): void;
  setOrientationMode(mode: string): void;
  setAutoStartEnabled?(enabled: boolean): Promise<boolean>;
  isAutoStartEnabled?(): Promise<boolean>;
}

function getDisplayModule(): NativeFlashAdsDisplay | undefined {
  return NativeModules.FlashAdsDisplay as NativeFlashAdsDisplay | undefined;
}

export function setPlaybackDisplayMode(
  active: boolean,
  orientation?: ScreenOrientation,
): void {
  const native = getDisplayModule();
  if (!native) {
    return;
  }
  try {
    native.setKeepScreenOn(active);
    native.setImmersiveMode(active);
    native.setOrientationMode(active && orientation ? orientation : 'unspecified');
  } catch {
    // Non-fatal on test runners or unsupported devices
  }
}

export async function setAutoStartOnBoot(enabled: boolean): Promise<void> {
  const native = getDisplayModule();
  if (native?.setAutoStartEnabled) {
    await native.setAutoStartEnabled(enabled);
  }
}
