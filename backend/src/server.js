import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { getR2Config } from './config/cloudflare.js';
import { validateEnvironment } from './config/env.js';
import { cleanupStaleUploadTempFiles } from './middleware/uploadMiddleware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const PORT = Number(process.env.PORT) || 5000;
// Render requires binding to 0.0.0.0; keep 127.0.0.1 default for local/VPS behind Nginx.
const DEFAULT_HOST = process.env.RENDER === 'true' ? '0.0.0.0' : '127.0.0.1';
const HOST = (process.env.HOST || DEFAULT_HOST).trim();

let server = null;
let isShuttingDown = false;

async function shutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    console.error('[Server] Forced exit after graceful shutdown timeout.');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    if (server) {
      await new Promise((resolve) => {
        server.close(resolve);
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
      });
      console.log('[Server] HTTP server closed.');
    }
    await disconnectDatabase();
    console.log('[Database] MongoDB connection closed.');
    clearTimeout(forceTimer);
    process.exit(0);
  } catch (err) {
    clearTimeout(forceTimer);
    console.error('[Server] Error during graceful shutdown:', err.message);
    process.exit(1);
  }
}

process.on('unhandledRejection', (reason) => {
  console.error(
    '[Server] Unhandled promise rejection:',
    reason instanceof Error ? reason.name : typeof reason
  );
  void shutdown('unhandledRejection');
});

process.on('uncaughtException', (err) => {
  console.error('[Server] Uncaught exception:', err?.name || 'Error');
  void shutdown('uncaughtException');
});

async function startServer() {
  try {
    validateEnvironment();
    await cleanupStaleUploadTempFiles();
    const dbStatus = await connectDatabase();
    const r2 = getR2Config();

    if (r2.isConfigured) {
      console.log(`[Storage] Cloudflare R2: CONFIGURED (bucket: ${r2.bucketName})`);
    } else {
      console.warn(
        '[Storage] Cloudflare R2: NOT CONFIGURED — media upload/delete endpoints will return 503 until R2 credentials are set.'
      );
    }

    const app = createApp();
    server = app.listen(PORT, HOST, () => {
      console.log(`[Server] Flash Ads API running on http://${HOST}:${PORT}/api/v1`);
      console.log(`[Server] Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`[Server] Connected Database: ${dbStatus.databaseName}`);
    });

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  } catch (error) {
    console.error('[Server] Startup aborted:', error.message);
    process.exit(1);
  }
}

startServer();
