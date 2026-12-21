import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { validateEnvironment } from '../src/config/env.js';
import { validatePasswordResetWebhookUrl } from '../src/controllers/authController.js';
import { errorHandler } from '../src/middleware/errorMiddleware.js';
import { cleanupStaleUploadTempFiles } from '../src/middleware/uploadMiddleware.js';
import { Admin } from '../src/models/Admin.js';
import { Content } from '../src/models/Content.js';
import { Screen } from '../src/models/Screen.js';
import { Playlist } from '../src/models/Playlist.js';
import { PasswordResetToken } from '../src/models/PasswordResetToken.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { hashSecretValue } from '../src/utils/hashToken.js';
import { logSecurityEvent } from '../src/utils/securityLogger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const TEST_DB_NAME = process.env.MONGODB_TEST_DB_NAME || 'flash_ads_test';

function getCookie(setCookieHeaders, name) {
  for (const h of setCookieHeaders || []) {
    if (h.startsWith(`${name}=`)) {
      return h.slice(name.length + 1).split(';')[0];
    }
  }
  return '';
}

function withEnv(overrides, fn) {
  const saved = {};
  for (const key of Object.keys(overrides)) {
    saved[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (saved[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = saved[key];
      }
    }
  }
}

describe('Flash Ads Batch 4 Hardening & Concurrency Suite', () => {
  let app;
  let admin;
  let agent;
  let csrf;
  const createdIds = { admins: [], contents: [], screens: [], playlists: [] };
  const pass = 'HardeningPass123!';

  before(async () => {
    await connectDatabase({ dbName: TEST_DB_NAME });
    app = createApp();

    const suffix = Date.now();
    admin = await Admin.create({
      name: 'Hardening Admin',
      email: `hardening-${suffix}@flashads.test`,
      password: pass,
      role: 'admin',
    });
    createdIds.admins.push(admin._id);

    agent = request.agent(app);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: pass });
    assert.equal(loginRes.status, 200);
    csrf = loginRes.body.data.csrfToken || getCookie(loginRes.headers['set-cookie'], 'flashads_csrf');
    assert.ok(csrf);
  });

  after(async () => {
    if (createdIds.screens.length) await Screen.deleteMany({ _id: { $in: createdIds.screens } });
    if (createdIds.playlists.length) await Playlist.deleteMany({ _id: { $in: createdIds.playlists } });
    if (createdIds.contents.length) await Content.deleteMany({ _id: { $in: createdIds.contents } });
    if (createdIds.admins.length) {
      await PasswordResetToken.deleteMany({ adminId: { $in: createdIds.admins } });
      await RefreshToken.deleteMany({ adminId: { $in: createdIds.admins } });
      await Admin.deleteMany({ _id: { $in: createdIds.admins } });
    }
    await disconnectDatabase();
  });

  it('validates production environment variables strictly', () => {
    const validProd = {
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/flash_ads',
      JWT_SECRET: 'a'.repeat(40),
      TOKEN_HASH_PEPPER: 'b'.repeat(40),
      CLIENT_URL: 'https://admin.flashads.example',
      COOKIE_SECURE: 'true',
      COOKIE_SAME_SITE: 'lax',
      JWT_ACCESS_EXPIRES_IN: '15m',
      R2_SIGNED_URL_TTL_SECONDS: '900',
      PASSWORD_RESET_WEBHOOK_URL: 'https://hooks.flashads.example/reset',
    };

    withEnv(validProd, () => assert.doesNotThrow(() => validateEnvironment()));
    withEnv({ ...validProd, COOKIE_SECURE: 'false' }, () => assert.throws(() => validateEnvironment()));
    withEnv({ ...validProd, COOKIE_SAME_SITE: 'none', COOKIE_SECURE: undefined }, () =>
      assert.doesNotThrow(() => validateEnvironment())
    );
    withEnv({ ...validProd, COOKIE_SAME_SITE: 'invalid' }, () =>
      assert.throws(() => validateEnvironment())
    );
    withEnv({ ...validProd, NODE_ENV: 'development', COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'false' }, () =>
      assert.throws(() => validateEnvironment())
    );
    withEnv({ ...validProd, JWT_ACCESS_EXPIRES_IN: '15minutes' }, () =>
      assert.throws(() => validateEnvironment())
    );
    withEnv({ ...validProd, R2_SIGNED_URL_TTL_SECONDS: '10' }, () =>
      assert.throws(() => validateEnvironment())
    );
    withEnv({ ...validProd, PASSWORD_RESET_WEBHOOK_URL: 'http://hooks.flashads.example/reset' }, () =>
      assert.throws(() => validateEnvironment())
    );
  });

  it('blocks SSRF/private/loopback/insecure URLs for password reset webhook', async () => {
    assert.equal((await validatePasswordResetWebhookUrl('', true)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://127.0.0.1:8080/hook', false)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://169.254.169.254/latest/meta-data', false)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://10.0.0.5/hook', false)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://192.168.1.10/hook', false)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://[::1]/hook', false)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://localhost:3000/hook', false)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('http://8.8.8.8/hook', true)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('https://user:pass@8.8.8.8/hook', true)).valid, false);
    assert.equal((await validatePasswordResetWebhookUrl('https://8.8.8.8/hook', true)).valid, true);
  });

  it('preserves existing valid reset token on webhook failure and signs payload with timestamp HMAC', async () => {
    const existingPlain = crypto.randomBytes(32).toString('hex');
    const existingHash = hashSecretValue(existingPlain);
    await PasswordResetToken.create({
      tokenHash: existingHash,
      adminId: admin._id,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    });

    const originalFetch = globalThis.fetch;
    let capturedHeaders = null;
    let capturedBody = null;
    const savedUrl = process.env.PASSWORD_RESET_WEBHOOK_URL;
    const savedSecret = process.env.PASSWORD_RESET_WEBHOOK_SECRET;
    const savedClient = process.env.CLIENT_URL;
    process.env.PASSWORD_RESET_WEBHOOK_URL = 'https://8.8.8.8/reset-hook';
    process.env.PASSWORD_RESET_WEBHOOK_SECRET = 'webhook-test-secret-value';
    process.env.CLIENT_URL = 'https://admin.flashads.example///';

    try {
      // 1) Simulate webhook outage -> should return 502 and keep existing token unused
      globalThis.fetch = async () => ({ ok: false, status: 500 });
      const failRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: admin.email });
      assert.equal(failRes.status, 502);
      assert.equal(failRes.body.error.code, 'EMAIL_DELIVERY_FAILED');

      const stillValid = await PasswordResetToken.findOne({ tokenHash: existingHash });
      assert.ok(stillValid);
      assert.equal(stillValid.usedAt, null);

      // 2) Simulate success -> HMAC verifies over timestamp.rawBody, trailing slash stripped, old token invalidated
      globalThis.fetch = async (_url, opts) => {
        capturedHeaders = opts.headers;
        capturedBody = opts.body;
        return { ok: true, status: 200 };
      };
      const okRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: admin.email });
      assert.equal(okRes.status, 200);
      assert.ok(capturedHeaders['X-FlashAds-Timestamp']);
      const expectedSig = crypto
        .createHmac('sha256', process.env.PASSWORD_RESET_WEBHOOK_SECRET)
        .update(`${capturedHeaders['X-FlashAds-Timestamp']}.${capturedBody}`)
        .digest('hex');
      assert.equal(capturedHeaders['X-FlashAds-Signature'], expectedSig);
      const parsedBody = JSON.parse(capturedBody);
      assert.ok(parsedBody.resetUrl.startsWith('https://admin.flashads.example/reset-password?token='));

      const oldAfter = await PasswordResetToken.findOne({ tokenHash: existingHash });
      assert.ok(oldAfter.usedAt);
    } finally {
      globalThis.fetch = originalFetch;
      if (savedUrl === undefined) delete process.env.PASSWORD_RESET_WEBHOOK_URL;
      else process.env.PASSWORD_RESET_WEBHOOK_URL = savedUrl;
      if (savedSecret === undefined) delete process.env.PASSWORD_RESET_WEBHOOK_SECRET;
      else process.env.PASSWORD_RESET_WEBHOOK_SECRET = savedSecret;
      if (savedClient === undefined) delete process.env.CLIENT_URL;
      else process.env.CLIENT_URL = savedClient;
    }
  });

  it('scrubs query tokens, Bearer headers, and JWT strings in securityLogger', () => {
    const originalLog = console.log;
    let output = '';
    console.log = (line) => {
      output += line;
    };
    try {
      logSecurityEvent('TEST_SCRUB', {
        path: '/reset-password?token=secret123&ok=1',
        header: 'Bearer abc.def.ghi',
        jwt: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue',
        passwordResetWebhookSecret: 'must-hide',
      });
    } finally {
      console.log = originalLog;
    }
    assert.equal(output.includes('secret123'), false);
    assert.equal(output.includes('abc.def.ghi'), false);
    assert.equal(output.includes('signaturevalue'), false);
    assert.equal(output.includes('must-hide'), false);
    assert.equal(output.includes('[REDACTED]'), true);
  });

  it('maps Mongoose VersionError to HTTP 409 VERSION_CONFLICT', () => {
    let status = null;
    let payload = null;
    const err = new Error('No matching document found for id');
    err.name = 'VersionError';
    const res = {
      setHeader() {},
      status(code) {
        status = code;
        return this;
      },
      json(body) {
        payload = body;
        return this;
      },
    };
    errorHandler(err, { method: 'PATCH', originalUrl: '/api/v1/playlists/x' }, res, () => {});
    assert.equal(status, 409);
    assert.equal(payload.error.code, 'VERSION_CONFLICT');
  });

  it('excludes pending_storage_delete content from reads/dashboard/playlists and enforces duplicate checks', async () => {
    const suffix = Date.now();
    const [activeContent, deletingContent] = await Promise.all([
      Content.create({
        title: 'Active Asset',
        originalFileName: 'active.png',
        fileName: 'active.png',
        fileType: 'image',
        mimeType: 'image/png',
        fileSize: 1024,
        storageKey: `hardening/${suffix}-active.png`,
        uploadedBy: admin._id,
        deletionStatus: 'active',
      }),
      Content.create({
        title: 'Pending Delete Asset',
        originalFileName: 'deleting.png',
        fileName: 'deleting.png',
        fileType: 'image',
        mimeType: 'image/png',
        fileSize: 1024,
        storageKey: `hardening/${suffix}-deleting.png`,
        uploadedBy: admin._id,
        deletionStatus: 'pending_storage_delete',
      }),
    ]);
    createdIds.contents.push(activeContent._id, deletingContent._id);

    const getRes = await agent.get(`/api/v1/content/${deletingContent._id}`);
    assert.equal(getRes.status, 404);

    const dupPlRes = await agent
      .post('/api/v1/playlists')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Dup Test',
        items: [
          { contentId: String(activeContent._id), duration: 10, order: 1 },
          { contentId: String(activeContent._id), duration: 15, order: 2 },
        ],
      });
    assert.equal(dupPlRes.status, 409);
    assert.equal(dupPlRes.body.error.code, 'DUPLICATE_PLAYLIST_ITEM');

    const pendingPlRes = await agent
      .post('/api/v1/playlists')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Pending Item Test',
        items: [{ contentId: String(deletingContent._id), duration: 10, order: 1 }],
      });
    assert.equal(pendingPlRes.status, 400);

    const dashRes = await agent.get('/api/v1/dashboard/summary');
    assert.equal(dashRes.status, 200);
    const idsInDash = (dashRes.body.data.recentContent || []).map((c) => c.id);
    assert.equal(idsInDash.includes(String(deletingContent._id)), false);
  });

  it('preserves non-empty default playlist on screen delete while cleaning empty isDefault playlist', async () => {
    const content = await Content.create({
      title: 'Keep Me',
      originalFileName: 'keep.png',
      fileName: 'keep.png',
      fileType: 'image',
      mimeType: 'image/png',
      fileSize: 500,
      storageKey: `hardening/${Date.now()}-keep.png`,
      uploadedBy: admin._id,
    });
    createdIds.contents.push(content._id);

    // Empty default playlist should be cleaned up
    const scrEmptyRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Empty Default Screen' });
    assert.equal(scrEmptyRes.status, 201);
    const emptyScrId = scrEmptyRes.body.data.screen.id;
    const emptyPlId = scrEmptyRes.body.data.screen.assignedPlaylist.id;
    createdIds.screens.push(emptyScrId);
    createdIds.playlists.push(emptyPlId);

    const delEmptyRes = await agent
      .delete(`/api/v1/screens/${emptyScrId}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(delEmptyRes.status, 200);
    assert.equal(delEmptyRes.body.data.deletedDefaultPlaylistId, emptyPlId);
    assert.equal(await Playlist.findById(emptyPlId), null);

    // Non-empty default playlist must be preserved
    const scrNonEmptyRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Filled Default Screen' });
    assert.equal(scrNonEmptyRes.status, 201);
    const filledScrId = scrNonEmptyRes.body.data.screen.id;
    const filledPlId = scrNonEmptyRes.body.data.screen.assignedPlaylist.id;
    createdIds.screens.push(filledScrId);
    createdIds.playlists.push(filledPlId);

    const addItemRes = await agent
      .post(`/api/v1/playlists/${filledPlId}/items`)
      .set('X-CSRF-Token', csrf)
      .send({ contentId: String(content._id), duration: 10 });
    assert.equal(addItemRes.status, 200);

    const delFilledRes = await agent
      .delete(`/api/v1/screens/${filledScrId}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(delFilledRes.status, 200);
    assert.equal(delFilledRes.body.data.deletedDefaultPlaylistId, null);
    assert.ok(await Playlist.findById(filledPlId));
  });

  it('supports idempotent device-token rotation recovery within grace window and blocks old token on playlist/heartbeat', async () => {
    const scrRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Rotation Grace Screen' });
    assert.equal(scrRes.status, 201);
    const scrId = scrRes.body.data.screen.id;
    const code = scrRes.body.data.verificationCode.code;
    createdIds.screens.push(scrId);
    createdIds.playlists.push(scrRes.body.data.screen.assignedPlaylist.id);

    const pairRes = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code, deviceId: 'test-rot-dev' });
    assert.equal(pairRes.status, 200);
    const oldToken = pairRes.body.data.deviceCredentials.deviceToken;
    const idempotencyKey = 'rot-key-0123456789abcdef';

    const rot1 = await request(app)
      .post('/api/v1/player/rotate-token')
      .set('X-Device-Token', oldToken)
      .set('X-Rotation-Idempotency-Key', idempotencyKey)
      .send({});
    assert.equal(rot1.status, 200);
    const newToken = rot1.body.data.deviceCredentials.deviceToken;
    assert.ok(newToken && newToken !== oldToken);

    // Old token must fail on non-rotation endpoints
    const oldPl = await request(app)
      .get('/api/v1/player/playlist')
      .set('X-Device-Token', oldToken);
    assert.equal(oldPl.status, 401);

    const oldHb = await request(app)
      .post('/api/v1/player/heartbeat')
      .set('X-Device-Token', oldToken)
      .send({});
    assert.equal(oldHb.status, 401);

    // Retry with old token + matching idempotency key recovers cleanly
    const rotRecover = await request(app)
      .post('/api/v1/player/rotate-token')
      .set('X-Device-Token', oldToken)
      .set('X-Rotation-Idempotency-Key', idempotencyKey)
      .send({});
    assert.equal(rotRecover.status, 200);
    assert.ok(rotRecover.body.data.deviceCredentials.deviceToken);
    assert.equal(rotRecover.body.data.deviceCredentials.recovered, true);

    // Wrong key using old token must be rejected
    const rotWrongKey = await request(app)
      .post('/api/v1/player/rotate-token')
      .set('X-Device-Token', oldToken)
      .set('X-Rotation-Idempotency-Key', 'different-wrong-key-123456')
      .send({});
    assert.equal(rotWrongKey.status, 401);
  });

  it('cleans up stale disk-spooled upload temp files safely', async () => {
    const uploadDir = path.join(os.tmpdir(), 'flashads-uploads');
    await fs.mkdir(uploadDir, { recursive: true });
    const staleFile = path.join(uploadDir, `stale-test-${Date.now()}.upload.tmp`);
    await fs.writeFile(staleFile, 'temp-bytes');
    const oldDate = new Date(Date.now() - 3 * 60 * 60 * 1000);
    await fs.utimes(staleFile, oldDate, oldDate);

    await cleanupStaleUploadTempFiles(60 * 60 * 1000);
    await assert.rejects(() => fs.access(staleFile));
  });
});
