import mongoose from 'mongoose';
import { AppError } from '../utils/apiResponse.js';

export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        new AppError(details[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR', details)
      );
    }
    req.validatedBody = parsed.data;
    next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(
        new AppError(
          details[0]?.message || 'Invalid query parameters',
          400,
          'VALIDATION_ERROR',
          details
        )
      );
    }
    req.validatedQuery = parsed.data;
    next();
  };
}

export function validateObjectIdParam(...paramNames) {
  const names = paramNames.length > 0 ? paramNames : ['id'];
  return (req, res, next) => {
    for (const name of names) {
      const value = req.params[name];
      if (value && !mongoose.Types.ObjectId.isValid(value)) {
        return next(new AppError(`Invalid identifier for "${name}".`, 400, 'INVALID_ID'));
      }
    }
    next();
  };
}
