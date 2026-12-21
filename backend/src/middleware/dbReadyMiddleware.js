import { isDatabaseConnected } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';

/**
 * Ensures MongoDB is connected before executing database-backed routes.
 * Never fakes database responses or silently falls back to mock data.
 */
export function requireDatabaseConnection(req, res, next) {
  if (!isDatabaseConnected()) {
    return next(
      new AppError(
        'Database is currently disconnected. Configure MONGODB_URI and ensure MongoDB is reachable.',
        503,
        'DATABASE_UNAVAILABLE'
      )
    );
  }
  next();
}
