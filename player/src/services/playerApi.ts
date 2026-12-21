import {API_REQUEST_TIMEOUT_MS, getApiBaseUrl} from '../config/env';
import type {
  HeartbeatResponseData,
  PairingErrorKind,
  PlayerApiError,
  PlayerPlaylistSummary,
  RotateTokenResponseData,
  VerifyPairingResponseData,
} from '../types/player';

interface BackendEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
}

const EXPLICIT_AUTH_ERROR_CODES = new Set([
  'DEVICE_UNAUTHORIZED',
  'DEVICE_REVOKED',
  'SCREEN_REVOKED',
  'SCREEN_UNAUTHENTICATED',
]);

function buildApiError(
  kind: PairingErrorKind,
  statusCode: number,
  message: string,
  extra?: {hasBackendAuthCode?: boolean; retryAfterSeconds?: number},
): PlayerApiError {
  return {kind, statusCode, message, ...extra};
}

function parseRetryAfter(headerVal: string | null): number | undefined {
  if (!headerVal) {
    return undefined;
  }
  const asSeconds = Number(headerVal.trim());
  if (Number.isFinite(asSeconds) && asSeconds > 0) {
    return Math.ceil(asSeconds);
  }
  const asDate = Date.parse(headerVal);
  if (!Number.isNaN(asDate)) {
    return Math.max(1, Math.ceil((asDate - Date.now()) / 1000));
  }
  return undefined;
}

function mapPairingError(
  statusCode: number,
  backendCode?: string,
  backendMessage?: string,
  retryAfterSeconds?: number,
): PlayerApiError {
  switch (backendCode) {
    case 'CODE_EXPIRED':
      return buildApiError(
        'CODE_EXPIRED',
        statusCode,
        'This pairing code has expired. Generate a new 6-digit code in the Flash Ads dashboard.',
      );
    case 'CODE_ALREADY_USED':
      return buildApiError(
        'CODE_ALREADY_USED',
        statusCode,
        'This pairing code has already been used. Generate a new code in the Flash Ads dashboard.',
      );
    case 'SCREEN_REVOKED':
      return buildApiError(
        'SCREEN_REVOKED',
        statusCode,
        'This screen has been revoked by an administrator. Re-enable or create a new screen in the dashboard.',
        {hasBackendAuthCode: true},
      );
    case 'TOO_MANY_ATTEMPTS':
    case 'HEARTBEAT_RATE_LIMIT':
    case 'ROTATE_RATE_LIMIT':
    case 'RATE_LIMIT_EXCEEDED':
      return buildApiError(
        'TOO_MANY_ATTEMPTS',
        statusCode,
        backendMessage ||
          'Too many requests. Please wait briefly before retrying.',
        {retryAfterSeconds},
      );
    case 'TOKEN_ROTATION_CONFLICT':
      return buildApiError(
        'TOKEN_ROTATION_CONFLICT',
        statusCode,
        backendMessage || 'Token rotation conflict detected. Retrying safely.',
      );
    case 'INVALID_CODE':
    case 'VALIDATION_ERROR':
      return buildApiError(
        'INVALID_CODE',
        statusCode,
        'Invalid or already-used 6-digit pairing code. Check the code in the dashboard and try again.',
      );
    case 'DEVICE_REVOKED':
      return buildApiError(
        'DEVICE_REVOKED',
        statusCode,
        'This device was revoked by an administrator. Enter a new pairing code to reconnect.',
        {hasBackendAuthCode: true},
      );
    case 'DEVICE_UNAUTHORIZED':
    case 'SCREEN_UNAUTHENTICATED':
      return buildApiError(
        'DEVICE_UNAUTHORIZED',
        statusCode,
        'Device credential is invalid or revoked. Pair this screen again using a new 6-digit code.',
        {hasBackendAuthCode: true},
      );
    default:
      if (statusCode === 429) {
        return buildApiError(
          'TOO_MANY_ATTEMPTS',
          statusCode,
          backendMessage ||
            `Server rate limit reached${retryAfterSeconds ? `. Retry in ${retryAfterSeconds}s.` : '. Please retry shortly.'}`,
          {retryAfterSeconds},
        );
      }
      if (statusCode === 409) {
        return buildApiError(
          'TOKEN_ROTATION_CONFLICT',
          statusCode,
          backendMessage || 'Request conflicted with a concurrent update. Please retry.',
        );
      }
      // HTML/non-JSON 401/403 (e.g. proxy, WAF, captive portal) MUST NOT mark hasBackendAuthCode=true
      if (statusCode === 401 || statusCode === 403) {
        return buildApiError(
          'SERVER_ERROR',
          statusCode,
          backendMessage ||
            'Access temporarily blocked by network or gateway. Cached playlist preserved.',
          {hasBackendAuthCode: Boolean(backendCode && EXPLICIT_AUTH_ERROR_CODES.has(backendCode))},
        );
      }
      return buildApiError(
        'SERVER_ERROR',
        statusCode,
        backendMessage || 'Unexpected server response. Please try again.',
      );
  }
}

async function requestJson<T>(
  path: string,
  options: {
    method: 'GET' | 'POST';
    body?: Record<string, unknown>;
    deviceToken?: string;
    extraHeaders?: Record<string, string>;
  },
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...options.extraHeaders,
  };

  if (options.deviceToken) {
    headers.Authorization = `Bearer ${options.deviceToken}`;
    headers['x-device-token'] = options.deviceToken;
  }

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const retryAfterSeconds = parseRetryAfter(
      response.headers?.get?.('retry-after') ??
        response.headers?.get?.('Retry-After') ??
        null,
    );

    let payload: BackendEnvelope<T> | null = null;
    try {
      payload = (await response.json()) as BackendEnvelope<T>;
    } catch {
      payload = null;
    }

    if (!response.ok || !payload?.success || !payload.data) {
      throw mapPairingError(
        response.status,
        payload?.error?.code,
        payload?.error?.message,
        retryAfterSeconds,
      );
    }

    return payload.data;
  } catch (err) {
    if (err && typeof err === 'object' && 'kind' in err && 'statusCode' in err) {
      throw err;
    }
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    throw buildApiError(
      'NETWORK_ERROR',
      0,
      isTimeout
        ? 'Connection timed out while contacting Flash Ads server. Check your network and retry.'
        : 'Cannot connect to Flash Ads server. Check that the backend and network are available.',
    );
  } finally {
    clearTimeout(timeoutHandle);
  }
}

export async function verifyPairingCode(
  code: string,
  deviceId: string,
): Promise<VerifyPairingResponseData> {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) {
    throw buildApiError(
      'VALIDATION_ERROR',
      400,
      'Enter all 6 numeric digits before submitting.',
    );
  }

  return requestJson<VerifyPairingResponseData>('/player/verify-code', {
    method: 'POST',
    body: {
      code: normalized,
      deviceId,
    },
  });
}

export async function sendDeviceHeartbeat(
  deviceToken: string,
): Promise<HeartbeatResponseData> {
  return requestJson<HeartbeatResponseData>('/player/heartbeat', {
    method: 'POST',
    deviceToken,
  });
}

export async function fetchPlayerScreenState(
  deviceToken: string,
): Promise<PlayerPlaylistSummary> {
  return requestJson<PlayerPlaylistSummary>('/player/playlist', {
    method: 'GET',
    deviceToken,
  });
}

export async function rotateDeviceToken(
  deviceToken: string,
  options?: {idempotencyKey?: string},
): Promise<RotateTokenResponseData> {
  const extraHeaders: Record<string, string> = {};
  const body: Record<string, unknown> = {};
  if (options?.idempotencyKey) {
    extraHeaders['X-Rotation-Idempotency-Key'] = options.idempotencyKey;
    body.idempotencyKey = options.idempotencyKey;
  }
  return requestJson<RotateTokenResponseData>('/player/rotate-token', {
    method: 'POST',
    deviceToken,
    extraHeaders,
    body: options?.idempotencyKey ? body : undefined,
  });
}

export async function revokeDeviceSession(deviceToken: string): Promise<void> {
  await requestJson('/player/revoke', {
    method: 'POST',
    deviceToken,
  });
}

/**
 * Only returns true when the Flash Ads backend explicitly returned a JSON auth-rejection
 * error code — never wipes Keystore credentials or offline cache for proxy/WAF/captive-portal
 * HTML 401/403 responses.
 */
export function isAuthRejectedError(error: unknown): error is PlayerApiError {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const candidate = error as PlayerApiError;
  return Boolean(
    candidate.hasBackendAuthCode &&
      (candidate.kind === 'DEVICE_UNAUTHORIZED' ||
        candidate.kind === 'DEVICE_REVOKED' ||
        candidate.kind === 'SCREEN_REVOKED'),
  );
}
