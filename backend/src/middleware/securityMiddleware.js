import crypto from 'node:crypto';
import { AppError } from '../utils/apiResponse.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

export const ACCESS_COOKIE_NAME = 'flashads_access_token';
export const REFRESH_COOKIE_NAME = 'flashads_refresh_token';
export const CSRF_COOKIE_NAME = 'flashads_csrf';

function sanitizeObject(value, findings) {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeObject(item, findings));
  }

  const sanitized = {};
  for (const [key, val] of Object.entries(value)) {
    if (key.startsWith('$') || key.includes('.')) {
      findings.push(key);
      continue;
    }
    sanitized[key] = sanitizeObject(val, findings);
  }
  return sanitized;
}

/**
 * Strips MongoDB operator keys ($gt, $ne, $where, etc.) and dotted keys from body, query, and params.
 */
export function sanitizeMongoInput(req, res, next) {
  const findings = [];
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body, findings);
  }
  if (req.query && typeof req.query === 'object') {
    const cleanQuery = sanitizeObject(req.query, findings);
    for (const key of Object.keys(req.query)) {
      delete req.query[key];
    }
    Object.assign(req.query, cleanQuery);
  }
  if (req.params && typeof req.params === 'object') {
    const cleanParams = sanitizeObject(req.params, findings);
    Object.assign(req.params, cleanParams);
  }

  if (findings.length > 0) {
    logSecurityEvent(
      'NOSQL_INJECTION_ATTEMPT',
      { ip: req.ip, path: req.originalUrl, strippedKeys: findings },
      'warn'
    );
    return next(
      new AppError('Malicious or invalid request parameters detected.', 400, 'INVALID_INPUT')
    );
  }

  next();
}

/**
 * HPP protection: collapses duplicate query parameter arrays to the last scalar value.
 */
export function normalizeQueryParams(req, res, next) {
  if (req.query && typeof req.query === 'object') {
    for (const [key, val] of Object.entries(req.query)) {
      if (Array.isArray(val)) {
        req.query[key] = val.length > 0 ? String(val[val.length - 1]) : '';
      }
    }
  }
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit cookie CSRF protection for cookie-authenticated state-changing admin routes.
 */
export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Only enforce CSRF when cookie-based auth is present (not Bearer-only API clients or login/refresh)
  const hasAccessCookie = Boolean(req.cookies?.[ACCESS_COOKIE_NAME]);
  if (!hasAccessCookie) {
    return next();
  }

  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
  const csrfHeader = req.get('x-csrf-token') || req.get('x-xsrf-token');

  if (!csrfCookie || !csrfHeader) {
    logSecurityEvent('CSRF_VALIDATION_FAILED', { ip: req.ip, path: req.originalUrl }, 'warn');
    return next(new AppError('CSRF token missing.', 403, 'CSRF_INVALID'));
  }

  const bufA = Buffer.from(String(csrfCookie));
  const bufB = Buffer.from(String(csrfHeader));
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    logSecurityEvent('CSRF_VALIDATION_FAILED', { ip: req.ip, path: req.originalUrl }, 'warn');
    return next(new AppError('CSRF token mismatch.', 403, 'CSRF_INVALID'));
  }

  next();
}
