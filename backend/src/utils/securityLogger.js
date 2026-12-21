const REDACTED_KEYS = new Set([
  'password',
  'currentpassword',
  'newpassword',
  'token',
  'accesstoken',
  'refreshtoken',
  'devicetoken',
  'pairingcode',
  'code',
  'secret',
  'jwt_secret',
  'mongodb_uri',
  'r2_access_key_id',
  'r2_secret_access_key',
  'authorization',
  'cookie',
  'set-cookie',
  'apikey',
  'api_key',
  'token_hash_pepper',
  'passwordresetwebhooksecret',
  'password_reset_webhook_secret',
  'previousdevicetokenhash',
  'pendingrotationkeyhash',
  'x-device-token',
  'x-csrf-token',
  'x-rotation-idempotency-key',
]);

function redactSensitive(value, depth = 0) {
  if (depth > 4 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('mongodb+srv://') || value.startsWith('mongodb://')) {
      return '[REDACTED_URI]';
    }
    let scrubbed = value
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
      .replace(/([?&](?:token|access_token|refresh_token|code|secret)=)[^&\s]+/gi, '$1[REDACTED]')
      .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[REDACTED_JWT]');
    return scrubbed.length > 256 ? `${scrubbed.slice(0, 256)}...` : scrubbed;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactSensitive(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitive(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export function logSecurityEvent(event, meta = {}, level = 'info') {
  const entry = {
    timestamp: new Date().toISOString(),
    category: 'SECURITY',
    event,
    ...redactSensitive(meta),
  };

  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}
