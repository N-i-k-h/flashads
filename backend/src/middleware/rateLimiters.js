/**
 * Centralized, independent rate-limit policies for Flash Ads API.
 *
 * NOTE: Default express-rate-limit storage is in-memory per Node process.
 * For multi-instance horizontal scaling in production, supply a shared store
 * (such as `rate-limit-redis`) via a single Redis instance so counters stay
 * consistent across workers.
 */
import rateLimit from 'express-rate-limit';
import { hashSecretValue } from '../utils/hashToken.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

function sanitizeClientKey(req) {
  if (req.admin?._id) {
    return `adm:${String(req.admin._id)}`;
  }
  const rawDeviceToken =
    typeof req.headers['x-device-token'] === 'string'
      ? req.headers['x-device-token'].trim()
      : '';
  if (rawDeviceToken.length >= 16) {
    return `dev:${hashSecretValue(rawDeviceToken).slice(0, 24)}`;
  }
  const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
  return `ip:${hashSecretValue(String(rawIp)).slice(0, 16)}`;
}

function getClientRateKey(req) {
  if (req.admin?._id) {
    return `adm:${String(req.admin._id)}`;
  }
  return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
}

export function getDeviceRateKey(req) {
  const rawToken =
    typeof req.headers['x-device-token'] === 'string'
      ? req.headers['x-device-token'].trim()
      : '';
  if (rawToken.length >= 16) {
    return `dev:${hashSecretValue(rawToken).slice(0, 24)}`;
  }
  return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
}

function computeRetryAfterSeconds(req, options) {
  const resetTime = req.rateLimit?.resetTime;
  if (resetTime instanceof Date) {
    const remainingMs = resetTime.getTime() - Date.now();
    if (remainingMs > 0) {
      return Math.max(1, Math.ceil(remainingMs / 1000));
    }
  }
  return Math.max(1, Math.ceil((options.windowMs || 60000) / 1000));
}

function createPolicyLimiter({
  category,
  windowMs,
  max,
  code,
  message,
  keyGenerator,
  skip,
}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    skip,
    handler: (req, res, _next, options) => {
      const retryAfterSeconds = computeRetryAfterSeconds(req, options);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      // Safe diagnostic logging: never logs passwords, JWTs, cookies, API keys, or Authorization headers
      logSecurityEvent(
        'RATE_LIMIT_EXCEEDED',
        {
          requestId: req.requestId || null,
          method: req.method,
          endpoint: `${req.baseUrl || ''}${req.path || ''}` || req.originalUrl?.split('?')[0] || '/',
          rateLimitCategory: category,
          clientKey: sanitizeClientKey(req),
          retryAfterSeconds,
        },
        'warn'
      );
      return res.status(options.statusCode || 429).json({
        success: false,
        error: {
          code,
          message,
          retryAfterSeconds,
        },
      });
    },
  });
}

// --- Authentication & Session Policies (independent from admin CRUD & player traffic) ---
export const authLoginLimiter = createPolicyLimiter({
  category: 'auth_login',
  windowMs: 15 * 60 * 1000,
  max: 15,
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many login attempts. Please try again later.',
});

export const authRefreshLimiter = createPolicyLimiter({
  category: 'auth_refresh',
  windowMs: 15 * 60 * 1000,
  max: 60,
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many token refresh requests. Please sign in again.',
});

export const authPasswordResetLimiter = createPolicyLimiter({
  category: 'auth_password_reset',
  windowMs: 15 * 60 * 1000,
  max: 10,
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many password reset requests. Please try again later.',
});

export const authMeLimiter = createPolicyLimiter({
  category: 'auth_me',
  windowMs: 15 * 60 * 1000,
  max: 180,
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many session verification requests. Please wait before retrying.',
  keyGenerator: getClientRateKey,
});

// --- Authenticated Admin API Policies (keyed by verified admin ID when available) ---
export const adminApiLimiter = createPolicyLimiter({
  category: 'admin_api',
  windowMs: 5 * 60 * 1000,
  max: 300,
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many API requests. Please wait before retrying.',
  keyGenerator: getClientRateKey,
});

export const uploadLimiter = createPolicyLimiter({
  category: 'content_upload',
  windowMs: 15 * 60 * 1000,
  max: 60,
  code: 'TOO_MANY_UPLOADS',
  message: 'Too many upload requests. Please wait before uploading more files.',
  keyGenerator: getClientRateKey,
});

export const sensitiveActionLimiter = createPolicyLimiter({
  category: 'sensitive_admin_action',
  windowMs: 15 * 60 * 1000,
  max: 60,
  code: 'TOO_MANY_REQUESTS',
  message: 'Too many sensitive action requests. Please wait before retrying.',
  keyGenerator: getClientRateKey,
});

// --- Android Player Policies (isolated from web dashboard traffic) ---
export const playerVerifyIpLimiter = createPolicyLimiter({
  category: 'player_verify_ip',
  windowMs: 15 * 60 * 1000,
  max: 30,
  code: 'TOO_MANY_ATTEMPTS',
  message: 'Too many verification attempts. Please wait before trying again.',
});

export const playerVerifyTargetLimiter = createPolicyLimiter({
  category: 'player_verify_target',
  windowMs: 15 * 60 * 1000,
  max: 8,
  code: 'TOO_MANY_ATTEMPTS',
  message: 'Too many attempts for this verification code.',
  keyGenerator: (req) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : 'unknown';
    return `${req.ip}:${hashSecretValue(code).slice(0, 16)}`;
  },
});

export const playerHeartbeatLimiter = createPolicyLimiter({
  category: 'player_heartbeat',
  windowMs: 60 * 1000,
  max: (req) =>
    typeof req.headers['x-device-token'] === 'string' &&
    req.headers['x-device-token'].trim().length >= 16
      ? 30
      : 120,
  code: 'HEARTBEAT_RATE_LIMIT',
  message: 'Heartbeat rate limit exceeded.',
  keyGenerator: getDeviceRateKey,
});

export const playerPlaylistLimiter = createPolicyLimiter({
  category: 'player_playlist',
  windowMs: 60 * 1000,
  max: (req) =>
    typeof req.headers['x-device-token'] === 'string' &&
    req.headers['x-device-token'].trim().length >= 16
      ? 30
      : 120,
  code: 'PLAYLIST_RATE_LIMIT',
  message: 'Too many playlist sync requests. Please wait before retrying.',
  keyGenerator: getDeviceRateKey,
});

export const playerRotateTokenLimiter = createPolicyLimiter({
  category: 'player_rotate_token',
  windowMs: 15 * 60 * 1000,
  max: (req) =>
    typeof req.headers['x-device-token'] === 'string' &&
    req.headers['x-device-token'].trim().length >= 16
      ? 20
      : 60,
  code: 'ROTATE_RATE_LIMIT',
  message: 'Too many token rotation attempts. Please wait before trying again.',
  keyGenerator: getDeviceRateKey,
});
