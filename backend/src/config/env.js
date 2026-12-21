const WEAK_PLACEHOLDER_SECRETS = new Set([
  'change_this_to_a_strong_random_secret_before_production',
  'flash_ads_local_dev_jwt_secret_change_in_prod',
  'change_this_to_a_different_strong_random_pepper',
  'secret',
  'changeme',
]);

export function parseDurationToMs(spec, fallbackMs = 15 * 60 * 1000) {
  if (typeof spec === 'number' && Number.isFinite(spec) && spec > 0) {
    return spec * 1000;
  }
  const match = String(spec || '')
    .trim()
    .match(/^(\d+)\s*(s|m|h|d)$/i);
  if (!match) {
    return fallbackMs;
  }
  const value = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return value * (multipliers[unit] || 1000);
}

export function validateEnvironment() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';

  const mongoUri = process.env.MONGODB_URI?.trim() || '';
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required.');
  }

  const jwtSecret = process.env.JWT_SECRET?.trim() || '';
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is required.');
  }

  const tokenPepper = process.env.TOKEN_HASH_PEPPER?.trim() || '';

  if (isProd) {
    if (jwtSecret.length < 32 || WEAK_PLACEHOLDER_SECRETS.has(jwtSecret)) {
      throw new Error(
        'In production, JWT_SECRET must be a strong random secret of at least 32 characters.'
      );
    }
    if (!tokenPepper || tokenPepper.length < 32 || WEAK_PLACEHOLDER_SECRETS.has(tokenPepper)) {
      throw new Error(
        'In production, TOKEN_HASH_PEPPER must be a strong random secret of at least 32 characters.'
      );
    }
    if (tokenPepper === jwtSecret) {
      console.warn(
        '[Security] Warning: TOKEN_HASH_PEPPER should be distinct from JWT_SECRET in production.'
      );
    }
    const clientUrls = (process.env.CLIENT_URL || '').trim();
    if (!clientUrls || clientUrls.includes('*')) {
      throw new Error('In production, CLIENT_URL must specify explicit origin(s) and never "*".');
    }
    const origins = clientUrls.split(',').map((o) => o.trim()).filter(Boolean);
    for (const origin of origins) {
      if (!origin.startsWith('https://')) {
        throw new Error(`In production, CLIENT_URL origin must use HTTPS: ${origin}`);
      }
    }
    if (process.env.COOKIE_SECURE === 'false') {
      throw new Error('In production, COOKIE_SECURE cannot be set to false.');
    }
    const webhookUrl = (process.env.PASSWORD_RESET_WEBHOOK_URL || '').trim();
    if (webhookUrl && !webhookUrl.startsWith('https://')) {
      throw new Error('In production, PASSWORD_RESET_WEBHOOK_URL must use HTTPS.');
    }
  } else {
    if (jwtSecret.length < 32 || WEAK_PLACEHOLDER_SECRETS.has(jwtSecret)) {
      console.warn(
        '[Security] Warning: Development JWT_SECRET is set. Generate a >=32-char random secret before deploying to production.'
      );
    }
    if (!tokenPepper) {
      console.warn(
        '[Security] Warning: TOKEN_HASH_PEPPER is not set; falling back to JWT_SECRET in development.'
      );
    }
  }

  const sameSite = (process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase();
  if (!['lax', 'strict', 'none'].includes(sameSite)) {
    throw new Error(`Invalid COOKIE_SAME_SITE value: "${sameSite}". Expected lax, strict, or none.`);
  }
  const effectiveCookieSecure =
    process.env.COOKIE_SECURE === 'true'
      ? true
      : process.env.COOKIE_SECURE === 'false'
      ? false
      : isProd;
  if (sameSite === 'none' && !effectiveCookieSecure) {
    throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true.');
  }

  const accessTtlRaw = (process.env.JWT_ACCESS_EXPIRES_IN || '15m').trim();
  if (!/^\d+\s*(s|m|h|d)$/i.test(accessTtlRaw)) {
    throw new Error(`Invalid JWT_ACCESS_EXPIRES_IN format: "${accessTtlRaw}". Example: 15m, 1h.`);
  }

  const signedTtlRaw = process.env.R2_SIGNED_URL_TTL_SECONDS;
  if (signedTtlRaw !== undefined && signedTtlRaw !== '') {
    const parsedTtl = Number(signedTtlRaw);
    if (!Number.isFinite(parsedTtl) || parsedTtl < 60 || parsedTtl > 604800) {
      throw new Error(
        `Invalid R2_SIGNED_URL_TTL_SECONDS value: "${signedTtlRaw}". Must be between 60 and 604800.`
      );
    }
  }
}

export function getSecurityConfig() {
  const isProd = (process.env.NODE_ENV || 'development') === 'production';
  const cookieSecure =
    process.env.COOKIE_SECURE === 'true'
      ? true
      : process.env.COOKIE_SECURE === 'false'
      ? false
      : isProd;
  const accessTokenTtl = (process.env.JWT_ACCESS_EXPIRES_IN || '15m').trim();

  return {
    isProd,
    cookieSecure,
    cookieSameSite: (process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase(),
    jwtIssuer: process.env.JWT_ISSUER || 'flashads-api',
    jwtAudience: process.env.JWT_AUDIENCE || 'flashads-admin',
    accessTokenTtl,
    accessTokenMaxAgeMs: parseDurationToMs(accessTokenTtl, 15 * 60 * 1000),
    refreshTokenTtlDays: Math.max(1, Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 7),
    maxFailedLogins: Math.max(3, Number(process.env.MAX_FAILED_LOGINS) || 5),
    accountLockMinutes: Math.max(1, Number(process.env.ACCOUNT_LOCK_MINUTES) || 15),
    passwordResetTtlMinutes: Math.max(5, Number(process.env.PASSWORD_RESET_TTL_MINUTES) || 30),
    passwordResetWebhookUrl: (process.env.PASSWORD_RESET_WEBHOOK_URL || '').trim(),
    passwordResetWebhookSecret: (process.env.PASSWORD_RESET_WEBHOOK_SECRET || '').trim(),
    maxUploadSizeBytes:
      Math.max(1, Number(process.env.MAX_UPLOAD_SIZE_MB) || 100) * 1024 * 1024,
    maxConcurrentUploads: Math.max(1, Number(process.env.MAX_CONCURRENT_UPLOADS) || 2),
    signedUrlTtlSeconds: Math.min(
      604800,
      Math.max(60, Number(process.env.R2_SIGNED_URL_TTL_SECONDS) || 900)
    ),
  };
}
