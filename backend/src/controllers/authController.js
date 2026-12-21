import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import jwt from 'jsonwebtoken';
import { Admin } from '../models/Admin.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { PasswordResetToken } from '../models/PasswordResetToken.js';
import { AppError, sendSuccess } from '../utils/apiResponse.js';
import { getJwtSecret, revokeAccessJti } from '../middleware/authMiddleware.js';
import { getSecurityConfig } from '../config/env.js';
import {
  generateCsrfToken,
  generateOpaqueRefreshToken,
  hashSecretValue,
} from '../utils/hashToken.js';
import { logSecurityEvent } from '../utils/securityLogger.js';
import { recordActivity } from '../utils/activityLogger.js';
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
} from '../middleware/securityMiddleware.js';

function signAccessToken(admin) {
  const { jwtIssuer, jwtAudience, accessTokenTtl } = getSecurityConfig();
  const jti = crypto.randomUUID();
  const token = jwt.sign(
    {
      id: String(admin._id),
      role: admin.role,
      tv: admin.tokenVersion || 0,
    },
    getJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: accessTokenTtl,
      issuer: jwtIssuer,
      audience: jwtAudience,
      jwtid: jti,
    }
  );
  return { token, jti };
}

function setAuthCookies(res, accessToken, refreshToken) {
  const {
    cookieSecure,
    cookieSameSite,
    refreshTokenTtlDays,
    accessTokenMaxAgeMs,
  } = getSecurityConfig();
  const csrfToken = generateCsrfToken();

  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/api/v1',
    maxAge: accessTokenMaxAgeMs,
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/api/v1/auth',
    maxAge: refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/',
    maxAge: refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  });

  // Expose header as well so split-subdomain clients can retain CSRF token in memory
  res.setHeader('X-CSRF-Token', csrfToken);
  return csrfToken;
}

function clearAuthCookies(res) {
  const { cookieSecure, cookieSameSite } = getSecurityConfig();
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/api/v1',
  });
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/api/v1/auth',
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: cookieSecure,
    sameSite: cookieSameSite,
    path: '/',
  });
}

async function issueSessionForAdmin(res, admin, ip, familyId = crypto.randomUUID()) {
  const { refreshTokenTtlDays } = getSecurityConfig();
  const { token: accessToken } = signAccessToken(admin);
  const plainRefresh = generateOpaqueRefreshToken();
  const refreshHash = hashSecretValue(plainRefresh);
  const expiresAt = new Date(Date.now() + refreshTokenTtlDays * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    tokenHash: refreshHash,
    familyId,
    adminId: admin._id,
    expiresAt,
    createdByIp: ip || '',
  });

  const csrfToken = setAuthCookies(res, accessToken, plainRefresh);
  return { refreshHash, csrfToken };
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.validatedBody;
    const { maxFailedLogins, accountLockMinutes } = getSecurityConfig();

    const admin = await Admin.findOne({ email: email.toLowerCase() }).select(
      '+password +failedLoginAttempts +lockUntil'
    );

    if (!admin) {
      logSecurityEvent('ADMIN_LOGIN_FAILED', { ip: req.ip, reason: 'UNKNOWN_ACCOUNT' }, 'warn');
      return next(new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS'));
    }

    if (admin.lockUntil && admin.lockUntil.getTime() > Date.now()) {
      logSecurityEvent(
        'ADMIN_LOGIN_BLOCKED_LOCKED',
        { ip: req.ip, adminId: String(admin._id) },
        'warn'
      );
      return next(
        new AppError(
          'Account temporarily locked due to repeated failed login attempts. Try again later.',
          423,
          'ACCOUNT_LOCKED'
        )
      );
    }

    const isMatch = await admin.comparePassword(password);
    if (!isMatch) {
      const now = Date.now();
      const lockUntilDate = new Date(now + accountLockMinutes * 60 * 1000);
      // Atomic failed-login increment and conditional lockout prevents concurrent bypasses
      const updated = await Admin.findOneAndUpdate(
        { _id: admin._id },
        [
          {
            $set: {
              failedLoginAttempts: {
                $add: [{ $ifNull: ['$failedLoginAttempts', 0] }, 1],
              },
            },
          },
          {
            $set: {
              lockUntil: {
                $cond: [
                  { $gte: ['$failedLoginAttempts', maxFailedLogins] },
                  lockUntilDate,
                  '$lockUntil',
                ],
              },
            },
          },
        ],
        { returnDocument: 'after', projection: '+failedLoginAttempts +lockUntil', updatePipeline: true }
      );

      const nextAttempts = updated?.failedLoginAttempts ?? (admin.failedLoginAttempts || 0) + 1;

      if (nextAttempts >= maxFailedLogins) {
        logSecurityEvent(
          'ADMIN_ACCOUNT_LOCKED',
          { ip: req.ip, adminId: String(admin._id), attempts: nextAttempts },
          'warn'
        );
      } else {
        logSecurityEvent(
          'ADMIN_LOGIN_FAILED',
          { ip: req.ip, adminId: String(admin._id), attempts: nextAttempts },
          'warn'
        );
      }

      // Progressive delay on failed password attempts (capped at 1500ms)
      await new Promise((r) => setTimeout(r, Math.min(1500, nextAttempts * 250)));
      return next(new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS'));
    }

    await Admin.updateOne(
      { _id: admin._id },
      {
        $set: {
          failedLoginAttempts: 0,
          lockUntil: null,
          lastLoginAt: new Date(),
        },
      }
    );

    const { csrfToken } = await issueSessionForAdmin(res, admin, req.ip);

    logSecurityEvent('ADMIN_LOGIN_SUCCESS', {
      ip: req.ip,
      adminId: String(admin._id),
      role: admin.role,
    });
    void recordActivity({
      actor: admin,
      action: 'admin_login',
      entityType: 'auth',
      entityId: admin._id,
      entityName: admin.email,
      details: 'Administrator signed in.',
    });

    return sendSuccess(
      res,
      200,
      {
        admin: {
          id: String(admin._id),
          name: admin.name,
          email: admin.email,
          role: admin.role,
          createdAt: admin.createdAt,
        },
        csrfToken,
      },
      'Signed in successfully.'
    );
  } catch (error) {
    next(error);
  }
}

export async function refreshSession(req, res, next) {
  try {
    const plainRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!plainRefresh) {
      return next(new AppError('Refresh token missing.', 401, 'REFRESH_REQUIRED'));
    }

    const tokenHash = hashSecretValue(plainRefresh);
    const existing = await RefreshToken.findOne({ tokenHash });

    if (!existing) {
      clearAuthCookies(res);
      logSecurityEvent('REFRESH_TOKEN_INVALID', { ip: req.ip }, 'warn');
      return next(new AppError('Invalid refresh session.', 401, 'INVALID_REFRESH_TOKEN'));
    }

    if (existing.revokedAt) {
      // Reuse of a rotated/revoked token indicates potential theft -> revoke entire token family
      await RefreshToken.updateMany(
        { familyId: existing.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
      clearAuthCookies(res);
      logSecurityEvent(
        'REFRESH_TOKEN_REUSE_DETECTED',
        { ip: req.ip, adminId: String(existing.adminId), familyId: existing.familyId },
        'error'
      );
      return next(
        new AppError('Session compromised or expired. Please sign in again.', 401, 'REFRESH_REUSED')
      );
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      clearAuthCookies(res);
      return next(new AppError('Refresh token expired.', 401, 'REFRESH_EXPIRED'));
    }

    const admin = await Admin.findById(existing.adminId);
    if (!admin) {
      clearAuthCookies(res);
      return next(new AppError('Admin account no longer exists.', 401, 'UNAUTHORIZED'));
    }

    // Rotate refresh token atomically
    const { refreshTokenTtlDays } = getSecurityConfig();
    const { token: accessToken } = signAccessToken(admin);
    const nextPlainRefresh = generateOpaqueRefreshToken();
    const nextRefreshHash = hashSecretValue(nextPlainRefresh);
    const nextExpiresAt = new Date(Date.now() + refreshTokenTtlDays * 24 * 60 * 60 * 1000);

    const rotated = await RefreshToken.findOneAndUpdate(
      { _id: existing._id, revokedAt: null },
      { $set: { revokedAt: new Date(), replacedByHash: nextRefreshHash } },
      { returnDocument: 'after' }
    );

    if (!rotated) {
      clearAuthCookies(res);
      return next(new AppError('Session refresh conflict.', 401, 'REFRESH_REUSED'));
    }

    await RefreshToken.create({
      tokenHash: nextRefreshHash,
      familyId: existing.familyId,
      adminId: admin._id,
      expiresAt: nextExpiresAt,
      createdByIp: req.ip || '',
    });

    const csrfToken = setAuthCookies(res, accessToken, nextPlainRefresh);

    return sendSuccess(res, 200, {
      admin: {
        id: String(admin._id),
        name: admin.name,
        email: admin.email,
        role: admin.role,
        createdAt: admin.createdAt,
      },
      csrfToken,
    });
  } catch (error) {
    next(error);
  }
}

export async function logout(req, res, next) {
  try {
    if (req.authTokenJti) {
      await revokeAccessJti(req.authTokenJti, req.authTokenExp);
    }

    const plainRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (plainRefresh) {
      await RefreshToken.updateOne(
        { tokenHash: hashSecretValue(plainRefresh), revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }

    clearAuthCookies(res);
    logSecurityEvent('ADMIN_LOGOUT', { ip: req.ip, adminId: String(req.admin._id) });
    return sendSuccess(res, 200, { loggedOut: true }, 'Logged out successfully.');
  } catch (error) {
    next(error);
  }
}

export async function getMe(req, res, next) {
  try {
    const admin = req.admin;
    const { cookieSecure, cookieSameSite, refreshTokenTtlDays } = getSecurityConfig();
    let csrfToken = req.cookies?.[CSRF_COOKIE_NAME] || '';
    if (!csrfToken && req.cookies?.[ACCESS_COOKIE_NAME]) {
      csrfToken = generateCsrfToken();
      res.cookie(CSRF_COOKIE_NAME, csrfToken, {
        httpOnly: false,
        secure: cookieSecure,
        sameSite: cookieSameSite,
        path: '/',
        maxAge: refreshTokenTtlDays * 24 * 60 * 60 * 1000,
      });
    }
    if (csrfToken) {
      res.setHeader('X-CSRF-Token', csrfToken);
    }
    return sendSuccess(res, 200, {
      admin: {
        id: String(admin._id),
        name: admin.name,
        email: admin.email,
        role: admin.role,
        createdAt: admin.createdAt,
        updatedAt: admin.updatedAt,
      },
      csrfToken: csrfToken || undefined,
    });
  } catch (error) {
    next(error);
  }
}

export async function updateProfile(req, res, next) {
  try {
    const { name, email, currentPassword, newPassword } = req.validatedBody;
    const admin = await Admin.findById(req.admin._id).select('+password');

    if (!admin) {
      return next(new AppError('Admin account not found.', 404, 'ADMIN_NOT_FOUND'));
    }

    const normalizedEmail = email.toLowerCase();
    if (normalizedEmail !== admin.email) {
      const emailTaken = await Admin.exists({
        email: normalizedEmail,
        _id: { $ne: admin._id },
      });
      if (emailTaken) {
        return next(new AppError('Email address is already in use.', 409, 'EMAIL_IN_USE'));
      }
      admin.email = normalizedEmail;
    }

    admin.name = name;

    let passwordRotated = false;
    if (newPassword) {
      const matches = await admin.comparePassword(currentPassword);
      if (!matches) {
        return next(new AppError('Current password is incorrect.', 400, 'INVALID_CURRENT_PASSWORD'));
      }
      admin.password = newPassword;
      admin.tokenVersion = (admin.tokenVersion || 0) + 1;
      passwordRotated = true;
    }

    await admin.save();

    if (passwordRotated) {
      await RefreshToken.updateMany(
        { adminId: admin._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
      await issueSessionForAdmin(res, admin, req.ip);
      logSecurityEvent('ADMIN_PASSWORD_CHANGED', { ip: req.ip, adminId: String(admin._id) });
    }

    return sendSuccess(
      res,
      200,
      {
        admin: {
          id: String(admin._id),
          name: admin.name,
          email: admin.email,
          role: admin.role,
          createdAt: admin.createdAt,
          updatedAt: admin.updatedAt,
        },
      },
      'Profile updated successfully.'
    );
  } catch (error) {
    next(error);
  }
}

function isPrivateOrReservedIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function isPrivateOrReservedIp(ip) {
  const family = net.isIP(ip);
  if (family === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (family === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::' || normalized === '::1') return true;
    const mappedPrefix = '::ffff:';
    if (normalized.startsWith(mappedPrefix)) {
      const rest = normalized.slice(mappedPrefix.length);
      if (net.isIP(rest) === 4) return isPrivateOrReservedIpv4(rest);
    }
    const firstHextet = normalized.split(':')[0] || '0';
    const firstVal = parseInt(firstHextet, 16);
    if (Number.isNaN(firstVal)) return true;
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((firstVal & 0xfe00) === 0xfc00) return true;
    if ((firstVal & 0xffc0) === 0xfe80) return true;
    if ((firstVal & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export async function validatePasswordResetWebhookUrl(rawUrl, isProd) {
  if (!rawUrl) {
    return { valid: false, reason: 'MISSING_URL' };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'INVALID_URL' };
  }
  if (isProd ? parsed.protocol !== 'https:' : parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'INSECURE_PROTOCOL' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'EMBEDDED_CREDENTIALS' };
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!hostname || hostname.toLowerCase() === 'localhost' || hostname.toLowerCase().endsWith('.local')) {
    return { valid: false, reason: 'BLOCKED_HOST' };
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { valid: false, reason: 'PRIVATE_IP' };
    }
    return { valid: true, url: parsed.toString() };
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
      return { valid: false, reason: 'PRIVATE_IP' };
    }
  } catch {
    return { valid: false, reason: 'DNS_FAILED' };
  }
  return { valid: true, url: parsed.toString() };
}

export async function forgotPassword(req, res, next) {
  try {
    const {
      isProd,
      passwordResetTtlMinutes,
      passwordResetWebhookUrl,
      passwordResetWebhookSecret,
    } = getSecurityConfig();

    // Check email delivery config and SSRF safety BEFORE querying accounts so response never leaks account existence
    const webhookCheck = await validatePasswordResetWebhookUrl(passwordResetWebhookUrl, isProd);
    if (!webhookCheck.valid) {
      logSecurityEvent(
        'PASSWORD_RESET_DELIVERY_NOT_CONFIGURED',
        { ip: req.ip, reason: webhookCheck.reason },
        'warn'
      );
      return next(
        new AppError(
          'Password reset email delivery is not configured on this server. Contact an administrator to generate a reset token via the server CLI.',
          503,
          'EMAIL_DELIVERY_NOT_CONFIGURED'
        )
      );
    }

    const { email } = req.validatedBody;
    const normalizedEmail = email.toLowerCase();
    const admin = await Admin.findOne({ email: normalizedEmail });

    if (admin) {
      const plainToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashSecretValue(plainToken);
      const expiresAt = new Date(Date.now() + passwordResetTtlMinutes * 60 * 1000);

      // Keep any previously issued valid reset token intact until delivery succeeds
      await PasswordResetToken.create({
        tokenHash,
        adminId: admin._id,
        expiresAt,
        requestedByIp: req.ip || '',
      });

      const baseUrl = (process.env.CLIENT_URL || 'http://localhost:5173')
        .split(',')[0]
        .trim()
        .replace(/\/+$/, '');
      const resetUrl = `${baseUrl}/reset-password?token=${plainToken}`;

      const rawBody = JSON.stringify({
        to: admin.email,
        name: admin.name,
        resetUrl,
        expiresAt: expiresAt.toISOString(),
      });
      const timestamp = String(Date.now());
      const webhookHeaders = {
        'Content-Type': 'application/json',
        'X-FlashAds-Timestamp': timestamp,
      };
      if (passwordResetWebhookSecret) {
        webhookHeaders['X-FlashAds-Signature'] = crypto
          .createHmac('sha256', passwordResetWebhookSecret)
          .update(`${timestamp}.${rawBody}`)
          .digest('hex');
      }

      let webhookRes;
      try {
        webhookRes = await fetch(webhookCheck.url, {
          method: 'POST',
          headers: webhookHeaders,
          body: rawBody,
          redirect: 'error',
          signal: AbortSignal.timeout(5000),
        });
      } catch (fetchErr) {
        await PasswordResetToken.deleteOne({ tokenHash }).catch(() => {});
        logSecurityEvent(
          'PASSWORD_RESET_WEBHOOK_FAILED',
          { ip: req.ip, errorName: fetchErr?.name || 'FetchError' },
          'error'
        );
        return next(
          new AppError(
            'Unable to send password reset email right now. Please try again later.',
            502,
            'EMAIL_DELIVERY_FAILED'
          )
        );
      }

      if (!webhookRes.ok) {
        await PasswordResetToken.deleteOne({ tokenHash }).catch(() => {});
        logSecurityEvent(
          'PASSWORD_RESET_WEBHOOK_FAILED',
          { ip: req.ip, statusCode: webhookRes.status },
          'error'
        );
        return next(
          new AppError(
            'Unable to send password reset email right now. Please try again later.',
            502,
            'EMAIL_DELIVERY_FAILED'
          )
        );
      }

      // Delivery succeeded: invalidate any older unused reset tokens for this admin
      await PasswordResetToken.updateMany(
        { adminId: admin._id, tokenHash: { $ne: tokenHash }, usedAt: null },
        { $set: { usedAt: new Date() } }
      );

      logSecurityEvent('PASSWORD_RESET_REQUESTED', {
        ip: req.ip,
        adminId: String(admin._id),
      });
      void recordActivity({
        actor: admin,
        action: 'password_reset_requested',
        entityType: 'auth',
        entityId: admin._id,
        entityName: admin.email,
        details: 'Single-use password reset link issued.',
      });
    }

    return sendSuccess(
      res,
      200,
      { requested: true },
      'If an account with that email exists, a single-use password reset link has been sent.'
    );
  } catch (error) {
    next(error);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const { token, newPassword } = req.validatedBody;
    const tokenHash = hashSecretValue(token);
    const now = new Date();

    // Atomic single-use token consumption prevents replay or concurrent reuse
    const consumed = await PasswordResetToken.findOneAndUpdate(
      {
        tokenHash,
        usedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { usedAt: now } },
      { returnDocument: 'after' }
    );

    if (!consumed) {
      logSecurityEvent('PASSWORD_RESET_INVALID_TOKEN', { ip: req.ip }, 'warn');
      return next(
        new AppError(
          'This password reset link is invalid, expired, or has already been used.',
          400,
          'INVALID_OR_EXPIRED_RESET_TOKEN'
        )
      );
    }

    const admin = await Admin.findById(consumed.adminId).select('+password');
    if (!admin) {
      return next(new AppError('Admin account no longer exists.', 404, 'ADMIN_NOT_FOUND'));
    }

    admin.password = newPassword;
    admin.tokenVersion = (admin.tokenVersion || 0) + 1;
    admin.failedLoginAttempts = 0;
    admin.lockUntil = null;
    await admin.save();

    await RefreshToken.updateMany(
      { adminId: admin._id, revokedAt: null },
      { $set: { revokedAt: now } }
    );
    await PasswordResetToken.updateMany(
      { adminId: admin._id, usedAt: null },
      { $set: { usedAt: now } }
    );
    clearAuthCookies(res);

    logSecurityEvent('ADMIN_PASSWORD_RESET_COMPLETED', {
      ip: req.ip,
      adminId: String(admin._id),
    });
    void recordActivity({
      actor: admin,
      action: 'password_reset_completed',
      entityType: 'auth',
      entityId: admin._id,
      entityName: admin.email,
      details: 'Password reset completed; active sessions revoked.',
    });

    return sendSuccess(
      res,
      200,
      { reset: true },
      'Password has been reset successfully. Please sign in with your new password.'
    );
  } catch (error) {
    next(error);
  }
}
