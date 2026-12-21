import dns from 'node:dns';
import mongoose from 'mongoose';

let lastConnectionError = null;
let listenersRegistered = false;

const FALLBACK_DNS_SERVERS = ['8.8.8.8', '1.1.1.1'];

function isSrvDnsError(err) {
  const message = err?.message || '';
  return (
    err?.syscall === 'querySrv' ||
    err?.code === 'ECONNREFUSED' ||
    /querySrv\s+(ECONNREFUSED|ETIMEOUT|ESERVFAIL)/i.test(message)
  );
}

function registerConnectionListeners() {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    lastConnectionError = null;
    console.log(`[Database] MongoDB connected (database: ${mongoose.connection.name})`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[Database] MongoDB disconnected.');
  });

  mongoose.connection.on('reconnected', () => {
    lastConnectionError = null;
    console.log(`[Database] MongoDB reconnected (database: ${mongoose.connection.name})`);
  });

  mongoose.connection.on('error', (err) => {
    lastConnectionError = err.message;
    console.error('[Database] MongoDB connection error:', err.message);
  });
}

/**
 * Connects to MongoDB using process.env.MONGODB_URI.
 * Throws on missing URI or connection failure so the server never starts without a live DB.
 */
export async function connectDatabase(options = {}) {
  const uri = process.env.MONGODB_URI?.trim();

  if (!uri) {
    lastConnectionError = 'MONGODB_URI is not configured in backend/.env.';
    throw new Error(lastConnectionError);
  }

  registerConnectionListeners();
  mongoose.set('strictQuery', true);

  const connectOpts = {
    serverSelectionTimeoutMS: 10000,
    ...(options.dbName ? { dbName: options.dbName } : {}),
  };

  try {
    await mongoose.connect(uri, connectOpts);
  } catch (err) {
    // Windows/ISP hotspot DNS servers occasionally refuse Node's c-ares SRV lookups; retry with public IPv4 resolvers.
    if (uri.startsWith('mongodb+srv://') && isSrvDnsError(err)) {
      const configuredFallback = process.env.DNS_SERVERS
        ?.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const resolvers =
        configuredFallback && configuredFallback.length > 0
          ? configuredFallback
          : FALLBACK_DNS_SERVERS;

      console.warn(
        `[Database] SRV lookup failed via system DNS (${err.message}). Retrying with resolvers: ${resolvers.join(', ')}`
      );
      dns.setServers(resolvers);

      await mongoose.connect(uri, connectOpts);
    } else {
      throw err;
    }
  }

  lastConnectionError = null;
  return {
    connected: true,
    databaseName: mongoose.connection.name,
  };
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

export function getDatabaseStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return {
    connected: mongoose.connection.readyState === 1,
    state: states[mongoose.connection.readyState] || 'unknown',
    databaseName: mongoose.connection.name || null,
    error: lastConnectionError,
  };
}
