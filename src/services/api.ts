import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';

const PLACEHOLDER_HOST_PATTERN = /(^|\.)(yourdomain\.com|example\.com|example\.org|example\.net)$/i;
const LOCAL_HOST_PATTERN = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|::1)$/i;

export function resolveApiBaseUrl(rawUrl: string | undefined, isProd: boolean): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    if (isProd) {
      throw new Error(
        'Production build requires VITE_API_BASE_URL (use "/api/v1" for same-origin proxy or an explicit HTTPS URL).'
      );
    }
    return 'http://localhost:5000/api/v1';
  }

  // Same-origin relative path (recommended behind Nginx /api/ proxy)
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      throw new Error('VITE_API_BASE_URL must not be a protocol-relative URL.');
    }
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid VITE_API_BASE_URL: "${trimmed}".`);
  }

  if (isProd) {
    if (parsed.protocol !== 'https:') {
      throw new Error('In production, VITE_API_BASE_URL must use HTTPS or a same-origin "/api/v1" path.');
    }
    if (LOCAL_HOST_PATTERN.test(parsed.hostname)) {
      throw new Error('In production, VITE_API_BASE_URL must not point to localhost or loopback.');
    }
    if (PLACEHOLDER_HOST_PATTERN.test(parsed.hostname)) {
      throw new Error('In production, VITE_API_BASE_URL must not use a placeholder domain.');
    }
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('VITE_API_BASE_URL must use HTTP or HTTPS.');
  }

  return trimmed;
}

export const API_BASE_URL = resolveApiBaseUrl(
  import.meta.env.VITE_API_BASE_URL,
  Boolean(import.meta.env.PROD)
);

export const UNAUTHORIZED_EVENT = 'flashads:unauthorized';
const CSRF_COOKIE_NAME = 'flashads_csrf';

// Kept in memory as backup for split-subdomain deployments where document.cookie cannot read the API cookie
let memoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  memoryCsrfToken = token && token.trim() ? token.trim() : null;
}

export function getCsrfToken(): string | null {
  return readCookie(CSRF_COOKIE_NAME) || memoryCsrfToken;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function captureCsrfFromResponse(
  headers: Record<string, unknown> | undefined,
  data: unknown
): void {
  const headerVal =
    (typeof headers?.['x-csrf-token'] === 'string' && headers['x-csrf-token']) ||
    (typeof headers?.['X-CSRF-Token'] === 'string' && headers['X-CSRF-Token']) ||
    null;
  if (headerVal) {
    setCsrfToken(headerVal);
    return;
  }
  const bodyToken =
    data &&
    typeof data === 'object' &&
    'data' in data &&
    (data as { data?: { csrfToken?: unknown } }).data?.csrfToken;
  if (typeof bodyToken === 'string' && bodyToken.trim()) {
    setCsrfToken(bodyToken);
  }
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const playerApiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  withCredentials: false,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const method = (config.method || 'get').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      config.headers['X-CSRF-Token'] = csrfToken;
    }
  }
  return config;
});

let refreshInFlight: Promise<void> | null = null;
let rateLimitedUntilMs = 0;

function parseRetryAfterHeader(
  headers: Record<string, unknown> | undefined,
  bodyRetryAfter?: unknown
): number | undefined {
  const rawHeader =
    (typeof headers?.['retry-after'] === 'string' && headers['retry-after']) ||
    (typeof headers?.['Retry-After'] === 'string' && headers['Retry-After']) ||
    null;
  if (rawHeader) {
    const asSeconds = Number(rawHeader.trim());
    if (Number.isFinite(asSeconds) && asSeconds > 0) {
      return Math.ceil(asSeconds);
    }
    const asDate = Date.parse(rawHeader);
    if (!Number.isNaN(asDate)) {
      return Math.max(1, Math.ceil((asDate - Date.now()) / 1000));
    }
  }
  if (typeof bodyRetryAfter === 'number' && Number.isFinite(bodyRetryAfter) && bodyRetryAfter > 0) {
    return Math.ceil(bodyRetryAfter);
  }
  return undefined;
}

export function getRateLimitRemainingSeconds(): number {
  const diff = rateLimitedUntilMs - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export function clearRateLimitCooldown(): void {
  rateLimitedUntilMs = 0;
}

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

apiClient.interceptors.response.use(
  (response) => {
    captureCsrfFromResponse(response.headers as Record<string, unknown>, response.data);
    if (response.config?.url?.includes('/auth/logout')) {
      setCsrfToken(null);
    }
    return response;
  },
  async (
    error: AxiosError<{ error?: { message?: string; code?: string; retryAfterSeconds?: number } }>
  ) => {
    const originalConfig = error.config as RetriableConfig | undefined;
    const url = originalConfig?.url || '';

    // Respect Retry-After on HTTP 429 without retrying automatically or logging out
    if (error.response?.status === 429) {
      const retryAfter = parseRetryAfterHeader(
        error.response.headers as Record<string, unknown>,
        error.response.data?.error?.retryAfterSeconds
      );
      if (retryAfter) {
        rateLimitedUntilMs = Math.max(rateLimitedUntilMs, Date.now() + retryAfter * 1000);
      }
      return Promise.reject(error);
    }

    const isAuthEndpoint =
      url.includes('/auth/login') ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/logout') ||
      url.includes('/auth/forgot-password') ||
      url.includes('/auth/reset-password');

    if (
      error.response?.status === 401 &&
      originalConfig &&
      !originalConfig._retry &&
      !isAuthEndpoint
    ) {
      originalConfig._retry = true;
      try {
        if (!refreshInFlight) {
          refreshInFlight = apiClient
            .post('/auth/refresh')
            .then(() => undefined)
            .finally(() => {
              refreshInFlight = null;
            });
        }
        await refreshInFlight;
        return apiClient(originalConfig);
      } catch (refreshErr) {
        const refreshStatus = axios.isAxiosError(refreshErr)
          ? refreshErr.response?.status
          : undefined;
        // Only invalidate session on explicit auth rejection, never on transient network/5xx errors
        if (refreshStatus === 401 || refreshStatus === 403) {
          setCsrfToken(null);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
          }
        }
        return Promise.reject(refreshErr);
      }
    }

    if (error.response?.status === 401 && !isAuthEndpoint) {
      setCsrfToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      }
    }

    return Promise.reject(error);
  }
);

export function extractApiError(
  error: unknown,
  fallback = 'Request failed. Please try again.'
): {
  message: string;
  code?: string;
  status?: number;
  retryAfterSeconds?: number;
  details?: unknown;
} {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const payload = error.response?.data as
      | {
          error?: {
            message?: string;
            code?: string;
            retryAfterSeconds?: number;
            details?: unknown;
          };
          message?: string;
        }
      | undefined;
    const retryAfterSeconds =
      status === 429
        ? parseRetryAfterHeader(
            error.response?.headers as Record<string, unknown> | undefined,
            payload?.error?.retryAfterSeconds
          )
        : undefined;

    let message = payload?.error?.message || payload?.message || '';
    if (!message) {
      if (status === 401) {
        message = 'Your session has expired. Please sign in again.';
      } else if (status === 403) {
        message = 'You do not have permission to perform this action.';
      } else if (status === 429) {
        message = retryAfterSeconds
          ? `Too many requests. Please wait ${retryAfterSeconds}s before retrying.`
          : 'Too many requests. Please wait briefly before retrying.';
      } else if (typeof status === 'number' && status >= 500) {
        message = 'Server error occurred. Please try again shortly.';
      } else if (error.code === 'ERR_NETWORK') {
        message = 'Cannot reach Flash Ads backend API. Ensure the backend server is running.';
      } else {
        message = fallback;
      }
    } else if (status === 429 && retryAfterSeconds && !/\d+\s*s/i.test(message)) {
      message = `${message} Retry in ${retryAfterSeconds}s.`;
    }

    return {
      message,
      code: payload?.error?.code || error.code,
      status,
      retryAfterSeconds,
      details: payload?.error?.details,
    };
  }

  if (error instanceof Error) {
    return { message: error.message || fallback };
  }

  return { message: fallback };
}
