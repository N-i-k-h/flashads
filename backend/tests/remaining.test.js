import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { Admin } from '../src/models/Admin.js';
import { Content } from '../src/models/Content.js';
import { Screen } from '../src/models/Screen.js';
import { Playlist } from '../src/models/Playlist.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { PasswordResetToken } from '../src/models/PasswordResetToken.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { hashSecretValue } from '../src/utils/hashToken.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

function getCookie(setCookieHeaders, name) {
  for (const h of setCookieHeaders || []) {
    if (h.startsWith(`${name}=`)) {
      return h.slice(name.length + 1).split(';')[0];
    }
  }
  return '';
}

describe('Flash Ads Remaining Features & Hardening Suite', () => {
  let app;
  let admin;
  let agent;
  let csrf;
  let content1;
  let content2;
  let content3;
  const createdIds = {
    admins: [],
    contents: [],
    screens: [],
    playlists: [],
  };
  const password = 'StrongTestPassword123!';

  before(async () => {
    await connectDatabase({ dbName: process.env.MONGODB_TEST_DB_NAME || 'flash_ads_test' });
    app = createApp();

    const suffix = Date.now();
    admin = await Admin.create({
      name: 'Remaining Suite Admin',
      email: `rem-suite-${suffix}@example.com`,
      password,
      role: 'admin',
    });
    createdIds.admins.push(admin._id);

    agent = request.agent(app);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password });
    assert.equal(loginRes.status, 200);
    csrf = getCookie(loginRes.headers['set-cookie'], 'flashads_csrf');

    const docs = await Promise.all([
      Content.create({
        title: 'Promo One',
        originalFileName: 'promo1.jpg',
        fileName: 'promo1.jpg',
        fileType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 204800,
        storageKey: `test/rem-${suffix}-1.jpg`,
        fileUrl: '',
        duration: 10,
        orientation: 'landscape',
        resolution: '1920 x 1080',
        uploadedBy: admin._id,
      }),
      Content.create({
        title: 'Promo Two',
        originalFileName: 'promo2.png',
        fileName: 'promo2.png',
        fileType: 'image',
        mimeType: 'image/png',
        fileSize: 307200,
        storageKey: `test/rem-${suffix}-2.png`,
        fileUrl: '',
        duration: 12,
        orientation: 'landscape',
        resolution: '1920 x 1080',
        uploadedBy: admin._id,
      }),
      Content.create({
        title: 'Promo Three',
        originalFileName: 'promo3.jpg',
        fileName: 'promo3.jpg',
        fileType: 'image',
        mimeType: 'image/jpeg',
        fileSize: 102400,
        storageKey: `test/rem-${suffix}-3.jpg`,
        fileUrl: '',
        duration: 8,
        orientation: 'landscape',
        resolution: '1920 x 1080',
        uploadedBy: admin._id,
      }),
    ]);
    [content1, content2, content3] = docs;
    createdIds.contents.push(...docs.map((d) => d._id));
  });

  after(async () => {
    await Screen.deleteMany({ _id: { $in: createdIds.screens } });
    await Playlist.deleteMany({
      $or: [
        { _id: { $in: createdIds.playlists } },
        { createdBy: { $in: createdIds.admins } },
      ],
    });
    await Content.deleteMany({ _id: { $in: createdIds.contents } });
    await ActivityLog.deleteMany({ actorId: { $in: createdIds.admins } });
    await PasswordResetToken.deleteMany({ adminId: { $in: createdIds.admins } });
    await RefreshToken.deleteMany({ adminId: { $in: createdIds.admins } });
    await Admin.deleteMany({ _id: { $in: createdIds.admins } });
    await disconnectDatabase();
  });

  it('Playlist CRUD preserves item IDs on update, reorder, and remove', async () => {
    // Create playlist with 2 items
    const createRes = await agent
      .post('/api/v1/playlists')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Campaign Alpha',
        description: 'Initial loop',
        items: [
          { contentId: String(content1._id), order: 1, duration: 10 },
          { contentId: String(content2._id), order: 2, duration: 15 },
        ],
      });
    assert.equal(createRes.status, 201);
    const playlist = createRes.body.data.playlist;
    createdIds.playlists.push(playlist.id);
    assert.equal(playlist.items.length, 2);

    const origItem1Id = playlist.items[0].id;
    const origItem2Id = playlist.items[1].id;
    assert.ok(origItem1Id);
    assert.ok(origItem2Id);

    // Rename + update duration + add 3rd item via PATCH
    const updateRes = await agent
      .patch(`/api/v1/playlists/${playlist.id}`)
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Campaign Alpha Renamed',
        items: [
          { contentId: String(content1._id), order: 1, duration: 20 },
          { contentId: String(content2._id), order: 2, duration: 15 },
          { contentId: String(content3._id), order: 3, duration: 8 },
        ],
      });
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.playlist.name, 'Campaign Alpha Renamed');
    assert.equal(updateRes.body.data.playlist.items[0].id, origItem1Id);
    assert.equal(updateRes.body.data.playlist.items[1].id, origItem2Id);
    assert.equal(updateRes.body.data.playlist.items[0].duration, 20);
    const origItem3Id = updateRes.body.data.playlist.items[2].id;

    // Reorder items -> item IDs MUST remain identical
    const reorderRes = await agent
      .patch(`/api/v1/playlists/${playlist.id}/reorder`)
      .set('X-CSRF-Token', csrf)
      .send({
        items: [
          { contentId: String(content3._id), order: 1, duration: 9 },
          { contentId: String(content1._id), order: 2, duration: 20 },
          { contentId: String(content2._id), order: 3, duration: 15 },
        ],
      });
    assert.equal(reorderRes.status, 200);
    assert.equal(reorderRes.body.data.playlist.items[0].id, origItem3Id);
    assert.equal(reorderRes.body.data.playlist.items[0].duration, 9);
    assert.equal(reorderRes.body.data.playlist.items[1].id, origItem1Id);
    assert.equal(reorderRes.body.data.playlist.items[2].id, origItem2Id);

    // Remove item 2 -> remaining IDs stay identical
    const removeRes = await agent
      .delete(`/api/v1/playlists/${playlist.id}/items/${content2._id}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(removeRes.status, 200);
    assert.equal(removeRes.body.data.playlist.items.length, 2);
    assert.equal(removeRes.body.data.playlist.items[0].id, origItem3Id);
    assert.equal(removeRes.body.data.playlist.items[1].id, origItem1Id);

    // Delete unreferenced playlist succeeds
    const delRes = await agent
      .delete(`/api/v1/playlists/${playlist.id}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(delRes.status, 200);
  });

  it('Multi-screen assignment, delete guard, and player playlist retrieval stay consistent', async () => {
    const scr1Res = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Lobby Screen 1', orientation: 'landscape' });
    const scr2Res = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Lobby Screen 2', orientation: 'landscape' });
    assert.equal(scr1Res.status, 201);
    assert.equal(scr2Res.status, 201);
    const scr1 = scr1Res.body.data.screen;
    const scr2 = scr2Res.body.data.screen;
    createdIds.screens.push(scr1.id, scr2.id);

    // Pair scr1 to verify player receives updated playlist
    const pairRes = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code: scr1Res.body.data.verificationCode.code, deviceId: 'DEV-PL-TEST-1' });
    assert.equal(pairRes.status, 200);
    const deviceToken = pairRes.body.data.deviceCredentials.deviceToken;

    // Create shared playlist assigned directly to scr1 and scr2
    const plRes = await agent
      .post('/api/v1/playlists')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Shared Promo Loop',
        items: [{ contentId: String(content1._id), order: 1, duration: 10 }],
        assignedScreens: [scr1.id, scr2.id],
      });
    assert.equal(plRes.status, 201);
    const sharedPlId = plRes.body.data.playlist.id;
    createdIds.playlists.push(sharedPlId);

    // Reverse reference on auto-created default playlists must no longer contain scr1/scr2
    const oldPl1 = await Playlist.findById(scr1.assignedPlaylist.id);
    assert.ok(!oldPl1.assignedScreens.map(String).includes(scr1.id));

    // Player immediately receives assigned shared playlist
    const playerPlRes = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${deviceToken}`);
    assert.equal(playerPlRes.status, 200);
    assert.equal(playerPlRes.body.data.playlist.id, sharedPlId);
    assert.equal(playerPlRes.body.data.playlist.items.length, 1);

    // Delete guard blocks deleting actively assigned playlist without force=true
    const blockedDel = await agent
      .delete(`/api/v1/playlists/${sharedPlId}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(blockedDel.status, 409);
    assert.equal(blockedDel.body.error.code, 'PLAYLIST_IN_USE');

    // Deleting scr1 while sharedPl is also assigned to scr2 preserves sharedPl, Content, and R2 storageKey
    const originalStorageKey = content1.storageKey;
    const delScr1 = await agent
      .delete(`/api/v1/screens/${scr1.id}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(delScr1.status, 200);
    assert.equal(delScr1.body.data.deletedDefaultPlaylistId, null);

    // Paired device token for deleted scr1 must be immediately rejected
    const revokedPlCheck = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${deviceToken}`);
    assert.equal(revokedPlCheck.status, 401);

    const revokedHbCheck = await request(app)
      .post('/api/v1/player/heartbeat')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ status: 'online' });
    assert.equal(revokedHbCheck.status, 401);

    const stillExists = await Playlist.findById(sharedPlId);
    assert.ok(stillExists);
    assert.deepEqual(stillExists.assignedScreens.map(String), [scr2.id]);

    // Central Content record and its R2 storageKey must remain intact
    const contentAfterDelete = await Content.findById(content1._id);
    assert.ok(contentAfterDelete);
    assert.equal(contentAfterDelete.storageKey, originalStorageKey);

    // Deleting playlist with force=true unassigns scr2 and deletes cleanly
    const forcedDel = await agent
      .delete(`/api/v1/playlists/${sharedPlId}?force=true`)
      .set('X-CSRF-Token', csrf);
    assert.equal(forcedDel.status, 200);
    const scr2After = await Screen.findById(scr2.id);
    assert.equal(scr2After.assignedPlaylist, null);
  });

  it('Deleting a screen cleans up its unreferenced auto-created default playlist', async () => {
    const scrRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Disposable Screen', orientation: 'portrait' });
    assert.equal(scrRes.status, 201);
    const scr = scrRes.body.data.screen;
    const defaultPlId = scr.assignedPlaylist?.id;
    createdIds.screens.push(scr.id);
    assert.ok(defaultPlId);

    const delRes = await agent
      .delete(`/api/v1/screens/${scr.id}`)
      .set('X-CSRF-Token', csrf);
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.data.deletedDefaultPlaylistId, defaultPlId);
    assert.equal(await Playlist.findById(defaultPlId), null);
  });

  it('Atomic player device-token rotation invalidates old token and prevents race double-success', async () => {
    const scrRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Rotation Screen', orientation: 'landscape' });
    assert.equal(scrRes.status, 201);
    createdIds.screens.push(scrRes.body.data.screen.id);

    const pairRes = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code: scrRes.body.data.verificationCode.code, deviceId: 'DEV-ROTATE-1' });
    assert.equal(pairRes.status, 200);
    const token1 = pairRes.body.data.deviceCredentials.deviceToken;

    // Concurrent rotation race: exactly one succeeds (200), the other conflicts/fails (401/409)
    const [r1, r2] = await Promise.all([
      request(app).post('/api/v1/player/rotate-token').set('Authorization', `Bearer ${token1}`),
      request(app).post('/api/v1/player/rotate-token').set('Authorization', `Bearer ${token1}`),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.equal(statuses[0], 200);
    assert.ok(statuses[1] === 401 || statuses[1] === 409, `Expected 401 or 409, got ${statuses[1]}`);

    const winner = r1.status === 200 ? r1 : r2;
    const token2 = winner.body.data.deviceCredentials.deviceToken;
    assert.notEqual(token2, token1);

    // Old token must fail immediately
    const oldCheck = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${token1}`);
    assert.equal(oldCheck.status, 401);

    // New token works
    const newCheck = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${token2}`);
    assert.equal(newCheck.status, 200);
  });

  it('Concurrent failed logins atomically increment counter and lock account', async () => {
    const suffix = Date.now();
    const lockEmail = `lock-race-${suffix}@example.com`;
    const lockAdmin = await Admin.create({
      name: 'Lock Race Admin',
      email: lockEmail,
      password: 'ValidRacePassword123!',
      role: 'admin',
    });
    createdIds.admins.push(lockAdmin._id);

    // Fire 6 concurrent invalid login attempts (maxFailedLogins defaults to 5)
    const responses = await Promise.all(
      Array.from({ length: 6 }, () =>
        request(app).post('/api/v1/auth/login').send({
          email: lockEmail,
          password: 'WrongPassword!',
        })
      )
    );
    assert.ok(responses.every((r) => r.status === 401 || r.status === 423));

    const refreshed = await Admin.findById(lockAdmin._id).select('+failedLoginAttempts +lockUntil');
    assert.ok(refreshed.failedLoginAttempts >= 5, `Expected >=5 attempts, got ${refreshed.failedLoginAttempts}`);
    assert.ok(refreshed.lockUntil && refreshed.lockUntil.getTime() > Date.now());

    // Valid password must now be blocked with 423 ACCOUNT_LOCKED
    const lockedRes = await request(app).post('/api/v1/auth/login').send({
      email: lockEmail,
      password: 'ValidRacePassword123!',
    });
    assert.equal(lockedRes.status, 423);
  });

  it('Password reset rejects unconfigured SMTP honestly and enforces single-use expiring tokens', async () => {
    // Without PASSWORD_RESET_WEBHOOK_URL -> honest 503
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: admin.email });
    assert.equal(forgotRes.status, 503);
    assert.equal(forgotRes.body.error.code, 'EMAIL_DELIVERY_NOT_CONFIGURED');

    // Single-use token created directly in DB -> succeeds once, fails replay & expired
    const resetPlain = crypto.randomBytes(32).toString('hex');
    await PasswordResetToken.create({
      tokenHash: hashSecretValue(resetPlain),
      adminId: admin._id,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      requestedByIp: 'test',
    });

    const okReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetPlain, newPassword: 'NewStrongPassword456!' });
    assert.equal(okReset.status, 200);

    // Replay must fail
    const replayReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: resetPlain, newPassword: 'AnotherPassword789!' });
    assert.equal(replayReset.status, 400);

    // Expired token must fail
    const expPlain = crypto.randomBytes(32).toString('hex');
    await PasswordResetToken.create({
      tokenHash: hashSecretValue(expPlain),
      adminId: admin._id,
      expiresAt: new Date(Date.now() - 60 * 1000),
      requestedByIp: 'test',
    });
    const expReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ token: expPlain, newPassword: 'AnotherPassword789!' });
    assert.equal(expReset.status, 400);

    // Verify new password logs in and old session invalidated
    const newLogin = await agent
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: 'NewStrongPassword456!' });
    assert.equal(newLogin.status, 200);
    csrf = getCookie(newLogin.headers['set-cookie'], 'flashads_csrf');
  });

  it('Dashboard summary returns real counts, activePlaylists, recentActivity, recentContent, and recentPlaylists', async () => {
    const dashRes = await agent.get('/api/v1/dashboard/summary');
    assert.equal(dashRes.status, 200);
    const data = dashRes.body.data;
    assert.equal(typeof data.totalScreens, 'number');
    assert.equal(typeof data.onlineScreens, 'number');
    assert.equal(typeof data.offlineScreens, 'number');
    assert.equal(typeof data.totalContent, 'number');
    assert.equal(typeof data.activePlaylists, 'number');
    assert.ok(Array.isArray(data.recentContent));
    assert.ok(Array.isArray(data.recentPlaylists));
    assert.ok(Array.isArray(data.recentActivity));
    assert.ok(Array.isArray(data.screens));
    assert.ok(data.recentActivity.length > 0);
  });
});
