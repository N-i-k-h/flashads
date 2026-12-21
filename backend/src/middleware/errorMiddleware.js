import crypto from 'node:crypto';
import multer from 'multer';
import { sendError } from '../utils/apiResponse.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

export function notFoundHandler(req, res) {
  return sendError(res, 404, `Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND');
}

export function errorHandler(err, req, res, _next) {
  if (err?.message && err.message.includes('not allowed by CORS')) {
    logSecurityEvent('CORS_ORIGIN_BLOCKED', { ip: req.ip, origin: req.get('origin') }, 'warn');
    return sendError(res, 403, 'Origin not allowed by CORS policy.', 'CORS_FORBIDDEN');
  }

  if (err?.type === 'entity.parse.failed') {
    return sendError(res, 400, 'Malformed JSON request body.', 'INVALID_JSON');
  }

  if (err?.name === 'VersionError') {
    return sendError(
      res,
      409,
      'This resource was modified by another request. Reload and try again.',
      'VERSION_CONFLICT'
    );
  }

  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, 413, 'Uploaded file exceeds the maximum allowed size.', 'FILE_TOO_LARGE');
    }
    return sendError(res, 400, 'File upload validation failed.', 'UPLOAD_ERROR');
  }

  if (err?.name === 'CastError') {
    return sendError(res, 400, `Invalid identifier format for field "${err.path}".`, 'INVALID_ID');
  }

  if (err?.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((e) => ({
      path: e.path,
      message: e.message,
    }));
    return sendError(res, 400, details[0]?.message || 'Validation failed.', 'VALIDATION_ERROR', details);
  }

  if (err?.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return sendError(res, 409, `Duplicate value for ${field}.`, 'DUPLICATE_KEY');
  }

  const statusCode = err?.statusCode || 500;
  const code = err?.code || (statusCode === 500 ? 'INTERNAL_ERROR' : 'APP_ERROR');
  const message =
    statusCode >= 500
      ? 'An unexpected server error occurred.'
      : err?.message || 'Request failed.';

  if (statusCode >= 500) {
    const requestId = crypto.randomUUID();
    res.setHeader('X-Request-Id', requestId);
    logSecurityEvent(
      'SERVER_ERROR',
      {
        requestId,
        statusCode,
        method: req.method,
        path: req.originalUrl,
        errorName: err?.name || 'Error',
      },
      'error'
    );
  }

  return sendError(res, statusCode, message, code, statusCode < 500 ? err?.details : undefined);
}
