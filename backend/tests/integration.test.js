import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { Admin } from '../src/models/Admin.js';
import { Content } from '../src/models/Content.js';
import { Screen } from '../src/models/Screen.js';
import { Playlist } from '../src/models/Playlist.js';
import { RefreshToken } from '../src/models/RefreshToken.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

function extractCookieValue(setCookieHeaders, cookieName) {
  for (const header of setCookieHeaders || []) {
    if (header.startsWith(`${cookieName}=`)) {
      return header.slice(cookieName.length + 1).split(';')[0];
    }
  }
  return '';
}

const TEST_DB_NAME = process.env.MONGODB_TEST_DB_NAME || 'flash_ads_test';

describe(`Flash Ads Backend Integration (isolated DB: ${TEST_DB_NAME})`, () => {
  let app;
  let agent;
  let csrfToken;
  let testAdminId;
  let testContentId;
  let testScreenId;
  let testPlaylistId;
  let pairingCode;
  let deviceToken;

  const testEmail = `verify_${Date.now()}@flashads.test`;
  const testPassword = 'TestPassword123!';

  before(async () => {
    const conn = await connectDatabase({ dbName: TEST_DB_NAME });
    assert.equal(conn.connected, true);
    assert.equal(conn.databaseName, TEST_DB_NAME);
    app = createApp();
    agent = request.agent(app);
  });

  after(async () => {
    if (testScreenId) await Screen.deleteOne({ _id: testScreenId });
    if (testPlaylistId) await Playlist.deleteOne({ _id: testPlaylistId });
    if (testContentId) await Content.deleteOne({ _id: testContentId });
    if (testAdminId) {
      await RefreshToken.deleteMany({ adminId: testAdminId });
      await Admin.deleteOne({ _id: testAdminId });
    }
    await disconnectDatabase();
  });

  it('GET /api/v1/health reports connected MongoDB without leaking credentials', async () => {
    const res = await request(app).get('/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.database.connected, true);
    assert.equal(res.body.database.name, TEST_DB_NAME);
    const serialized = JSON.stringify(res.body);
    assert.equal(serialized.includes('mongodb+srv://'), false);
    assert.equal(serialized.includes('mongodb://'), false);
    try {
      const parsed = new URL(process.env.MONGODB_URI || '');
      if (parsed.password) {
        assert.equal(serialized.includes(parsed.password), false);
        assert.equal(serialized.includes(decodeURIComponent(parsed.password)), false);
      }
      if (parsed.username) {
        assert.equal(serialized.includes(parsed.username), false);
      }
    } catch {
      // Skip URI credential assertion if URI format is non-standard
    }
  });

  it('inserts, retrieves, and deletes a temporary MongoDB document cleanly', async () => {
    const tempCollection = mongoose.connection.collection('__health_probe_temp');
    const marker = `probe-${Date.now()}`;
    const insertRes = await tempCollection.insertOne({ marker, createdAt: new Date() });
    assert.ok(insertRes.insertedId);

    const found = await tempCollection.findOne({ _id: insertRes.insertedId });
    assert.equal(found.marker, marker);

    const deleteRes = await tempCollection.deleteOne({ _id: insertRes.insertedId });
    assert.equal(deleteRes.deletedCount, 1);
  });

  it('authenticates Admin login via HttpOnly cookies + CSRF, GET /me, and rejects unauthenticated requests', async () => {
    const unauth = await request(app).get('/api/v1/screens');
    assert.equal(unauth.status, 401);

    const admin = await Admin.create({
      name: 'Temp Test Admin',
      email: testEmail,
      password: testPassword,
      role: 'superadmin',
    });
    testAdminId = String(admin._id);

    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: testEmail, password: testPassword });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.admin.email, testEmail);

    csrfToken = extractCookieValue(loginRes.headers['set-cookie'], 'flashads_csrf');
    assert.ok(csrfToken);

    const meRes = await agent.get('/api/v1/auth/me');
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.admin.email, testEmail);
  });

  it('returns 503 STORAGE_UNAVAILABLE on content upload when Cloudflare R2 credentials are missing', async () => {
    const saved = {
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
      R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
      R2_BUCKET_NAME: process.env.R2_BUCKET_NAME,
    };
    delete process.env.CLOUDFLARE_ACCOUNT_ID;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET_NAME;
    try {
      const res = await agent
        .post('/api/v1/content/upload')
        .set('X-CSRF-Token', csrfToken)
        .attach('file', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]), {
          filename: 'probe.png',
          contentType: 'image/png',
        });
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'STORAGE_UNAVAILABLE');
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('creates, pairs, heartbeats, manages playlists, revokes, and logs out cleanly', async () => {
    const createRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrfToken)
      .send({ screenName: 'Atlas Integration TV', description: 'Temp verification screen' });
    assert.equal(createRes.status, 201);
    testScreenId = createRes.body.data.screen.id;
    testPlaylistId = createRes.body.data.screen.assignedPlaylist.id;
    pairingCode = createRes.body.data.verificationCode.code;
    assert.match(pairingCode, /^\d{6}$/);

    const okVerify = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code: pairingCode, deviceId: 'TEST-DEV-01' });
    assert.equal(okVerify.status, 200);
    deviceToken = okVerify.body.data.deviceCredentials.deviceToken;
    assert.ok(deviceToken);

    const hb = await request(app)
      .post('/api/v1/player/heartbeat')
      .set('Authorization', `Bearer ${deviceToken}`);
    assert.equal(hb.status, 200);
    assert.equal(hb.body.data.deviceStatus, 'online');

    const tempContent = await Content.create({
      title: 'Temp Banner',
      originalFileName: 'temp_banner.jpg',
      fileName: 'temp_banner.jpg',
      fileType: 'image',
      mimeType: 'image/jpeg',
      fileSize: 1024,
      storageKey: `temp/${Date.now()}-temp_banner.jpg`,
      uploadedBy: testAdminId,
    });
    testContentId = String(tempContent._id);

    const addItem = await agent
      .post(`/api/v1/playlists/${testPlaylistId}/items`)
      .set('X-CSRF-Token', csrfToken)
      .send({ contentId: testContentId, duration: 12 });
    assert.equal(addItem.status, 200);
    assert.equal(addItem.body.data.playlist.items.length, 1);

    const summary = await agent.get('/api/v1/dashboard/summary');
    assert.equal(summary.status, 200);
    assert.ok(summary.body.data.totalScreens >= 1);

    const revokeRes = await agent
      .post(`/api/v1/screens/${testScreenId}/revoke`)
      .set('X-CSRF-Token', csrfToken);
    assert.equal(revokeRes.status, 200);
    assert.equal(revokeRes.body.data.screen.pairingStatus, 'revoked');

    const blockedPl = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${deviceToken}`);
    assert.equal(blockedPl.status, 401);

    const logoutRes = await agent
      .post('/api/v1/auth/logout')
      .set('X-CSRF-Token', csrfToken);
    assert.equal(logoutRes.status, 200);

    const afterLogout = await agent.get('/api/v1/auth/me');
    assert.equal(afterLogout.status, 401);
  });
});
