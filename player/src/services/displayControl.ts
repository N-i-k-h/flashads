import {NativeModules} from 'react-native';
import type {ScreenOrientation} from '../types/player';

interface NativeFlashAdsDisplay {
  setKeepScreenOn(enabled: boolean): void;
  setImmersiveMode(enabled: boolean): void;
  setOrientationMode(mode: string): void;
  setAutoStartEnabled?(enabled: boolean): Promise<boolean>;
  isAutoStartEnabled?(): Promise<boolean>;
  canDrawOverlays?(): Promise<boolean>;
  openOverlayPermissionSettings?(): Promise<boolean>;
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

export async function getAutoStartOnBoot(): Promise<boolean> {
  const native = getDisplayModule();
  if (native?.isAutoStartEnabled) {
    return Boolean(await native.isAutoStartEnabled());
  }
  return true;
}

export async function setAutoStartOnBoot(enabled: boolean): Promise<boolean> {
  const native = getDisplayModule();
  if (!native?.setAutoStartEnabled) {
    return enabled;
  }
  return Boolean(await native.setAutoStartEnabled(enabled));
}

export async function canDrawOverlays(): Promise<boolean> {
  const native = getDisplayModule();
  if (!native?.canDrawOverlays) {
    return true;
  }
  return Boolean(await native.canDrawOverlays());
}

export async function openOverlayPermissionSettings(): Promise<boolean> {
  const native = getDisplayModule();
  if (!native?.openOverlayPermissionSettings) {
    return false;
  }
  return Boolean(await native.openOverlayPermissionSettings());
}
