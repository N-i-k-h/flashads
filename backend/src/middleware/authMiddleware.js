import jwt from 'jsonwebtoken';
import { Admin } from '../models/Admin.js';
import { RevokedAccessToken } from '../models/RevokedAccessToken.js';
import { AppError } from '../utils/apiResponse.js';
import { getSecurityConfig } from '../config/env.js';
import { hashSecretValue } from '../utils/hashToken.js';
import { logSecurityEvent } from '../utils/securityLogger.js';
import { ACCESS_COOKIE_NAME } from './securityMiddleware.js';

export async function revokeAccessJti(jti, expTimestampSec) {
  if (!jti) return;
  const jtiHash = hashSecretValue(jti);
  const expiresAt = expTimestampSec
    ? new Date(expTimestampSec * 1000)
    : new Date(Date.now() + 30 * 60 * 1000);
  await RevokedAccessToken.updateOne(
    { jtiHash },
    { $setOnInsert: { jtiHash, expiresAt } },
    { upsert: true }
  );
}

export function getJwtSecret() {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) {
    throw new AppError('JWT_SECRET is not configured on the server.', 500, 'AUTH_CONFIG_ERROR');
  }
  return secret;
}

export async function requireAdminAuth(req, res, next) {
  try {
    const cookieToken = req.cookies?.[ACCESS_COOKIE_NAME];
    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    const token = cookieToken || bearerToken;
    const authSource = cookieToken ? 'cookie' : bearerToken ? 'bearer' : null;

    if (!token) {
      logSecurityEvent('UNAUTHORIZED_API_ACCESS', { ip: req.ip, path: req.originalUrl }, 'warn');
      return next(new AppError('Authentication required.', 401, 'UNAUTHORIZED'));
    }

    const { jwtIssuer, jwtAudience } = getSecurityConfig();
    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret(), {
        algorithms: ['HS256'],
        issuer: jwtIssuer,
        audience: jwtAudience,
      });
    } catch (err) {
      logSecurityEvent(
        err.name === 'TokenExpiredError' ? 'EXPIRED_JWT' : 'INVALID_JWT',
        { ip: req.ip, path: req.originalUrl },
        'warn'
      );
      if (err.name === 'TokenExpiredError') {
        return next(new AppError('Session expired. Please sign in again.', 401, 'TOKEN_EXPIRED'));
      }
      return next(new AppError('Invalid authentication token.', 401, 'INVALID_TOKEN'));
    }

    if (decoded.jti) {
      const revoked = await RevokedAccessToken.exists({
        jtiHash: hashSecretValue(decoded.jti),
      });
      if (revoked) {
        logSecurityEvent(
          'REVOKED_JWT_REUSE',
          { ip: req.ip, adminId: decoded.id, path: req.originalUrl },
          'warn'
        );
        return next(new AppError('Session has been revoked. Please sign in again.', 401, 'SESSION_REVOKED'));
      }
    }

    const admin = await Admin.findById(decoded.id).lean();
    if (!admin) {
      return next(new AppError('Admin account no longer exists.', 401, 'UNAUTHORIZED'));
    }

    if (typeof decoded.tv === 'number' && decoded.tv !== (admin.tokenVersion || 0)) {
      logSecurityEvent(
        'STALE_TOKEN_VERSION',
        { ip: req.ip, adminId: String(admin._id), path: req.originalUrl },
        'warn'
      );
      return next(new AppError('Session invalidated. Please sign in again.', 401, 'SESSION_REVOKED'));
    }

    req.admin = admin;
    req.authSource = authSource;
    req.authTokenJti = decoded.jti || null;
    req.authTokenExp = decoded.exp || null;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.admin || !allowedRoles.includes(req.admin.role)) {
      logSecurityEvent(
        'PERMISSION_VIOLATION',
        {
          ip: req.ip,
          adminId: req.admin ? String(req.admin._id) : null,
          role: req.admin?.role,
          requiredRoles: allowedRoles,
          path: req.originalUrl,
        },
        'warn'
      );
      return next(new AppError('Insufficient permissions for this operation.', 403, 'FORBIDDEN'));
    }
    next();
  };
}

export function assertResourceOwnership(resourceOwnerId, admin, resourceType, resourceId, ip) {
  if (admin.role === 'superadmin') return;
  if (!resourceOwnerId || String(resourceOwnerId) !== String(admin._id)) {
    logSecurityEvent(
      'PERMISSION_VIOLATION',
      {
        ip,
        adminId: String(admin._id),
        role: admin.role,
        resourceType,
        resourceId: String(resourceId),
      },
      'warn'
    );
    throw new AppError(`You do not have permission to access this ${resourceType}.`, 403, 'FORBIDDEN');
  }
}
