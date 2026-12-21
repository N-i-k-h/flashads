import * as Keychain from 'react-native-keychain';
import type {
  RuntimeDeviceCategory,
  StoredDeviceCredentials,
} from '../types/player';

const CREDENTIAL_SERVICE = 'com.flashads.player.device_credentials';

const KEYCHAIN_SET_OPTIONS: Keychain.SetOptions = {
  service: CREDENTIAL_SERVICE,
  storage: Keychain.STORAGE_TYPE.AES_GCM_NO_AUTH,
  accessible: Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const KEYCHAIN_GET_OPTIONS: Keychain.GetOptions = {
  service: CREDENTIAL_SERVICE,
};

const RUNTIME_CATEGORIES = new Set<RuntimeDeviceCategory>([
  'android_phone',
  'android_tv',
  'android_tv_box',
  'android_signage_display',
]);

function isValidStoredCredential(value: unknown): value is StoredDeviceCredentials {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const runtime = candidate.runtimeDevice as Record<string, unknown> | undefined;

  return (
    typeof candidate.screenId === 'string' &&
    candidate.screenId.trim().length > 0 &&
    typeof candidate.screenName === 'string' &&
    candidate.screenName.trim().length > 0 &&
    typeof candidate.deviceId === 'string' &&
    candidate.deviceId.trim().length > 0 &&
    typeof candidate.deviceToken === 'string' &&
    candidate.deviceToken.trim().length >= 16 &&
    typeof candidate.adminAssignedCategory === 'string' &&
    candidate.adminAssignedCategory.trim().length > 0 &&
    (candidate.orientation === 'landscape' ||
      candidate.orientation === 'portrait') &&
    Boolean(
      runtime &&
        typeof runtime.runtimeCategory === 'string' &&
        RUNTIME_CATEGORIES.has(runtime.runtimeCategory as RuntimeDeviceCategory),
    )
  );
}

/**
 * Generates an opaque installation-scoped device identifier tagged by
 * automatically detected runtime hardware environment.
 */
export function buildClientDeviceId(
  runtimeCategory: RuntimeDeviceCategory,
): string {
  const prefixMap: Record<RuntimeDeviceCategory, string> = {
    android_phone: 'PHN',
    android_tv: 'TV',
    android_tv_box: 'BOX',
    android_signage_display: 'DSP',
  };
  const prefix = prefixMap[runtimeCategory];
  const randA = Math.floor(Math.random() * 0xffffff)
    .toString(16)
    .toUpperCase()
    .padStart(6, '0');
  const randB = Date.now().toString(36).toUpperCase().slice(-4);
  return `FA-${prefix}-${randA}${randB}`;
}

export async function saveDeviceCredentials(
  credentials: StoredDeviceCredentials,
): Promise<void> {
  const serialized = JSON.stringify(credentials);
  const result = await Keychain.setGenericPassword(
    credentials.screenId,
    serialized,
    KEYCHAIN_SET_OPTIONS,
  );
  if (!result) {
    throw new Error('Failed to store device credentials in Android Keystore.');
  }
}

export async function loadDeviceCredentials(): Promise<StoredDeviceCredentials | null> {
  const stored = await Keychain.getGenericPassword(KEYCHAIN_GET_OPTIONS);
  if (!stored || !stored.password) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(stored.password);
    if (!isValidStoredCredential(parsed)) {
      await clearDeviceCredentials();
      return null;
    }
    return parsed;
  } catch {
    await clearDeviceCredentials();
    return null;
  }
}

export async function clearDeviceCredentials(): Promise<void> {
  await Keychain.resetGenericPassword({service: CREDENTIAL_SERVICE});
}
