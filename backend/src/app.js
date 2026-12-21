import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';

import { getDatabaseStatus } from './config/db.js';
import { getR2Config } from './config/cloudflare.js';
import { requireDatabaseConnection } from './middleware/dbReadyMiddleware.js';
import { errorHandler, notFoundHandler } from './middleware/errorMiddleware.js';
import {
  normalizeQueryParams,
  sanitizeMongoInput,
} from './middleware/securityMiddleware.js';

import authRoutes from './routes/authRoutes.js';
import contentRoutes from './routes/contentRoutes.js';
import screenRoutes from './routes/screenRoutes.js';
import playlistRoutes from './routes/playlistRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import playerRoutes from './routes/playerRoutes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1' || process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: process.env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    })
  );

  const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter((o) => o && o !== '*');

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          // Non-browser clients (native signage players / curl) have no Origin header
          return callback(null, true);
        }
        if (allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-XSRF-Token', 'X-Device-Token'],
      exposedHeaders: ['X-CSRF-Token', 'Retry-After'],
    })
  );

  app.use((req, res, next) => {
    const incomingId = req.headers['x-request-id'];
    req.requestId =
      typeof incomingId === 'string' && /^[a-zA-Z0-9._-]{8,64}$/.test(incomingId)
        ? incomingId
        : crypto.randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });

  app.use(cookieParser());
  app.use(express.json({ limit: '512kb' }));
  app.use(express.urlencoded({ extended: false, limit: '512kb' }));
  app.use(normalizeQueryParams);
  app.use(sanitizeMongoInput);

  // Health & readiness endpoint (never exposes MongoDB URI or credentials)
  app.get('/api/v1/health', (req, res) => {
    const db = getDatabaseStatus();
    const r2 = getR2Config();
    res.status(db.connected ? 200 : 503).json({
      success: db.connected,
      status: db.connected ? 'ok' : 'degraded',
      service: 'flashads-backend',
      environment: process.env.NODE_ENV || 'development',
      database: {
        connected: db.connected,
        state: db.state,
        name: db.databaseName,
      },
      storage: {
        provider: 'cloudflare-r2',
        configured: r2.isConfigured,
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', requireDatabaseConnection, authRoutes);
  app.use('/api/v1/content', requireDatabaseConnection, contentRoutes);
  app.use('/api/v1/screens', requireDatabaseConnection, screenRoutes);
  app.use('/api/v1/playlists', requireDatabaseConnection, playlistRoutes);
  app.use('/api/v1/dashboard', requireDatabaseConnection, dashboardRoutes);
  app.use('/api/v1/player', requireDatabaseConnection, playerRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
