import {NativeModules, Platform} from 'react-native';

interface FlashAdsEnvConstants {
  isDebug?: boolean;
  apiBaseUrl?: string;
}

const nativeEnv = NativeModules.FlashAdsEnv as
  | FlashAdsEnvConstants
  | undefined;

const DEV_FALLBACK_URL =
  Platform.OS === 'android'
    ? 'http://10.0.2.2:5000/api/v1'
    : 'http://localhost:5000/api/v1';

// Allow enough time for hosted free-tier cold starts while keeping offline fallback fast via NetInfo.
export const API_REQUEST_TIMEOUT_MS = 45000;

const PLACEHOLDER_HOST_PATTERN =
  /(^|\.)(yourdomain\.com|example\.com|example\.org|example\.net)$/i;
const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|10\.0\.2\.2|0\.0\.0\.0|::1|\[::1\])$/i;

export function validateReleaseApiUrl(baseUrl: string): string | null {
  if (!baseUrl) {
    return 'Production player requires an explicit HTTPS FLASHADS_PROD_API_URL at build time.';
  }
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    return 'Production FLASHADS_PROD_API_URL is not a valid URL.';
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    return 'Production player requires an explicit HTTPS FLASHADS_PROD_API_URL with a valid host.';
  }
  const host = parsed.hostname.toLowerCase();
  if (LOCAL_HOST_PATTERN.test(host)) {
    return `Production FLASHADS_PROD_API_URL cannot target localhost/loopback (${host}).`;
  }
  if (PLACEHOLDER_HOST_PATTERN.test(host)) {
    return `Production FLASHADS_PROD_API_URL cannot use a placeholder domain (${host}).`;
  }
  return null;
}

/**
 * Resolves the backend API URL from Android BuildConfig (debug vs release)
 * rather than __DEV__, so bundled debug APKs still target local dev backend
 * while release builds strictly require an explicit HTTPS non-placeholder URL.
 */
export function getApiBaseUrl(): string {
  const isDebug =
    typeof nativeEnv?.isDebug === 'boolean' ? nativeEnv.isDebug : __DEV__;

  const configuredUrl =
    typeof nativeEnv?.apiBaseUrl === 'string' &&
    nativeEnv.apiBaseUrl.trim().length > 0
      ? nativeEnv.apiBaseUrl.trim()
      : isDebug
      ? DEV_FALLBACK_URL
      : '';

  const baseUrl = configuredUrl.replace(/\/+$/, '');
  if (!isDebug) {
    const err = validateReleaseApiUrl(baseUrl);
    if (err) {
      throw new Error(err);
    }
  }
  return baseUrl;
}
