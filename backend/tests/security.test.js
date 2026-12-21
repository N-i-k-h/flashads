import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { Admin } from '../src/models/Admin.js';
import { Content } from '../src/models/Content.js';
import { Screen } from '../src/models/Screen.js';
import { Playlist } from '../src/models/Playlist.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { hashSecretValue } from '../src/utils/hashToken.js';
import { getSecurityConfig } from '../src/config/env.js';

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

describe('Flash Ads Comprehensive Security Suite', () => {
  let app;
  let adminA;
  let adminB;
  let agentA;
  let agentB;
  let csrfA;
  let csrfB;
  let contentA;
  let screenA;
  let screenB;
  let playlistA;
  let playlistB;
  const createdIds = { admins: [], contents: [], screens: [], playlists: [] };

  const pass = 'SecAuditPass123!';

  before(async () => {
    await connectDatabase({ dbName: process.env.MONGODB_TEST_DB_NAME || 'flash_ads_test' });
    app = createApp();
    agentA = request.agent(app);
    agentB = request.agent(app);

    adminA = await Admin.create({
      name: 'Admin Owner A',
      email: `sec_a_${Date.now()}@flashads.test`,
      password: pass,
      role: 'admin',
    });
    adminB = await Admin.create({
      name: 'Admin Owner B',
      email: `sec_b_${Date.now()}@flashads.test`,
      password: pass,
      role: 'admin',
    });
    createdIds.admins.push(adminA._id, adminB._id);

    const loginA = await agentA.post('/api/v1/auth/login').send({ email: adminA.email, password: pass });
    assert.equal(loginA.status, 200);
    csrfA = getCookie(loginA.headers['set-cookie'], 'flashads_csrf');

    const loginB = await agentB.post('/api/v1/auth/login').send({ email: adminB.email, password: pass });
    assert.equal(loginB.status, 200);
    csrfB = getCookie(loginB.headers['set-cookie'], 'flashads_csrf');

    contentA = await Content.create({
      title: 'Owned Asset A',
      originalFileName: 'owned_a.png',
      fileName: 'owned_a.png',
      fileType: 'image',
      mimeType: 'image/png',
      fileSize: 512,
      storageKey: `sec-test/${Date.now()}-a.png`,
      uploadedBy: adminA._id,
    });
    createdIds.contents.push(contentA._id);

    const scrARes = await agentA
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrfA)
      .send({ screenName: 'Sec Screen A' });
    assert.equal(scrARes.status, 201);
    screenA = scrARes.body.data.screen;
    playlistA = scrARes.body.data.screen.assignedPlaylist.id;
    createdIds.screens.push(screenA.id);
    createdIds.playlists.push(playlistA);

    const scrBRes = await agentB
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrfB)
      .send({ screenName: 'Sec Screen B' });
    assert.equal(scrBRes.status, 201);
    screenB = scrBRes.body.data.screen;
    playlistB = scrBRes.body.data.screen.assignedPlaylist.id;
    createdIds.screens.push(screenB.id);
    createdIds.playlists.push(playlistB);
  });

  after(async () => {
    await Screen.deleteMany({ _id: { $in: createdIds.screens } });
    await Playlist.deleteMany({ _id: { $in: createdIds.playlists } });
    await Content.deleteMany({ _id: { $in: createdIds.contents } });
    await RefreshToken.deleteMany({ adminId: { $in: createdIds.admins } });
    await Admin.deleteMany({ _id: { $in: createdIds.admins } });
    await disconnectDatabase();
  });

  it('1. Rejects unauthenticated access to protected routes', async () => {
    for (const pathUrl of ['/api/v1/screens', '/api/v1/content', '/api/v1/playlists', '/api/v1/dashboard/summary', '/api/v1/auth/me']) {
      const res = await request(app).get(pathUrl);
      assert.equal(res.status, 401);
    }
  });

  it('2 & 3. Rejects invalid JWT and expired JWT', async () => {
    const invalidRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer not.a.valid.jwt');
    assert.equal(invalidRes.status, 401);

    const { jwtIssuer, jwtAudience } = getSecurityConfig();
    const expiredJwt = jwt.sign(
      { id: String(adminA._id), role: 'admin', tv: 0 },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', issuer: jwtIssuer, audience: jwtAudience, expiresIn: -10 }
    );
    const expRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${expiredJwt}`);
    assert.equal(expRes.status, 401);
    assert.equal(expRes.body.error.code, 'TOKEN_EXPIRED');
  });

  it('4 & 5. Rotates refresh tokens, detects reuse, and revokes token family', async () => {
    const tempAgent = request.agent(app);
    const loginRes = await tempAgent
      .post('/api/v1/auth/login')
      .send({ email: adminA.email, password: pass });
    assert.equal(loginRes.status, 200);
    const initialRefreshCookie = getCookie(loginRes.headers['set-cookie'], 'flashads_refresh_token');
    assert.ok(initialRefreshCookie);

    // Valid rotation
    const refresh1 = await tempAgent.post('/api/v1/auth/refresh');
    assert.equal(refresh1.status, 200);
    const rotatedRefreshCookie = getCookie(refresh1.headers['set-cookie'], 'flashads_refresh_token');
    assert.notEqual(rotatedRefreshCookie, initialRefreshCookie);

    // Replay of old (already rotated) refresh token -> must trigger reuse detection and revoke family
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`flashads_refresh_token=${initialRefreshCookie}`]);
    assert.equal(replay.status, 401);
    assert.equal(replay.body.error.code, 'REFRESH_REUSED');

    // Now even the rotated token from the same family must be revoked
    const afterReuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`flashads_refresh_token=${rotatedRefreshCookie}`]);
    assert.equal(afterReuse.status, 401);
  });

  it('6. Enforces brute-force login account lockout after repeated failures', async () => {
    const lockUser = await Admin.create({
      name: 'Lockout User',
      email: `lock_${Date.now()}@flashads.test`,
      password: pass,
      role: 'admin',
    });
    createdIds.admins.push(lockUser._id);

    for (let i = 0; i < 5; i += 1) {
      const fail = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: lockUser.email, password: 'WrongPassword!' });
      assert.equal(fail.status, 401);
      assert.equal(fail.body.error.message, 'Invalid email or password.');
    }

    const lockedAttempt = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: lockUser.email, password: pass });
    assert.equal(lockedAttempt.status, 423);
    assert.equal(lockedAttempt.body.error.code, 'ACCOUNT_LOCKED');
  });

  it('7. Blocks NoSQL injection payloads and HPP array queries', async () => {
    const nosqlBody = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: { $gt: '' }, password: { $ne: '' } });
    assert.equal(nosqlBody.status, 400);
    assert.equal(nosqlBody.body.error.code, 'INVALID_INPUT');

    const nosqlQuery = await agentA.get('/api/v1/screens?q[$where]=1');
    assert.equal(nosqlQuery.status, 400);

    // HPP duplicate query array collapses safely instead of crashing
    const hppRes = await agentA.get('/api/v1/screens?q=one&q=two');
    assert.equal(hppRes.status, 200);
  });

  it('8 & 9. Prevents cross-account IDOR on content deletion and playlist modification + enforces CSRF', async () => {
    // Missing CSRF header on cookie-auth POST/DELETE must fail with 403
    const noCsrf = await agentB.delete(`/api/v1/content/${contentA._id}`);
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.body.error.code, 'CSRF_INVALID');

    // Admin B cannot delete Admin A's content
    const crossDelete = await agentB
      .delete(`/api/v1/content/${contentA._id}`)
      .set('X-CSRF-Token', csrfB);
    assert.equal(crossDelete.status, 403);

    // Admin B cannot modify Admin A's playlist
    const crossPlaylist = await agentB
      .patch(`/api/v1/playlists/${playlistA}`)
      .set('X-CSRF-Token', csrfB)
      .send({ name: 'Hijacked Playlist' });
    assert.equal(crossPlaylist.status, 403);
  });

  it('10 & 11. Rejects spoofed/malicious file signatures (SVG/HTML/EXE) and oversized uploads', async () => {
    const svgPayload = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const svgRes = await agentA
      .post('/api/v1/content/upload')
      .set('X-CSRF-Token', csrfA)
      .attach('file', svgPayload, { filename: 'evil.png', contentType: 'image/png' });
    assert.equal(svgRes.status, 400);
    assert.equal(svgRes.body.error.code, 'INVALID_FILE_SIGNATURE');

    const exePayload = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff]);
    const exeRes = await agentA
      .post('/api/v1/content/upload')
      .set('X-CSRF-Token', csrfA)
      .attach('file', exePayload, { filename: 'payload.jpg', contentType: 'image/jpeg' });
    assert.equal(exeRes.status, 400);
    assert.equal(exeRes.body.error.code, 'INVALID_FILE_SIGNATURE');

    // Test size limit cleanly with temporary MAX_UPLOAD_SIZE_MB=1
    const prevMax = process.env.MAX_UPLOAD_SIZE_MB;
    process.env.MAX_UPLOAD_SIZE_MB = '1';
    try {
      const oversized = Buffer.alloc(1024 * 1024 + 512, 0x00);
      const sizeRes = await agentA
        .post('/api/v1/content/upload')
        .set('X-CSRF-Token', csrfA)
        .attach('file', oversized, { filename: 'big.png', contentType: 'image/png' });
      assert.equal(sizeRes.status, 413);
      assert.equal(sizeRes.body.error.code, 'FILE_TOO_LARGE');
    } finally {
      if (prevMax === undefined) delete process.env.MAX_UPLOAD_SIZE_MB;
      else process.env.MAX_UPLOAD_SIZE_MB = prevMax;
    }
  });

  it('12, 13, 14, 15, 16, 17, 18. Pairing security: invalid, expired, reused, excessive attempts, atomic concurrency, revocation & cross-screen isolation', async () => {
    // 12. Invalid code
    const badCode = await request(app).post('/api/v1/player/verify-code').send({ code: '000001' });
    assert.equal(badCode.status, 401);

    // Generate fresh code for Screen A and test atomic concurrency (16) + reuse (14)
    const genA = await agentA
      .post(`/api/v1/screens/${screenA.id}/generate-code`)
      .set('X-CSRF-Token', csrfA);
    assert.equal(genA.status, 200);
    const codeA = genA.body.data.verificationCode.code;

    // 16. Concurrent pairing race condition test
    const [race1, race2] = await Promise.all([
      request(app).post('/api/v1/player/verify-code').send({ code: codeA, deviceId: 'RACE-1' }),
      request(app).post('/api/v1/player/verify-code').send({ code: codeA, deviceId: 'RACE-2' }),
    ]);
    const statuses = [race1.status, race2.status].sort();
    assert.deepEqual(statuses, [200, 401]);

    const winner = race1.status === 200 ? race1 : race2;
    const tokenA = winner.body.data.deviceCredentials.deviceToken;

    // 14. Reusing already verified code fails
    const reuseRes = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code: codeA });
    assert.equal(reuseRes.status, 401);

    // 18. Screen A device token can ONLY access Screen A's playlist (never Screen B's)
    const plRes = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${tokenA}`);
    assert.equal(plRes.status, 200);
    assert.equal(plRes.body.data.screen.id, screenA.id);
    assert.equal(plRes.body.data.playlist.id, playlistA);
    assert.notEqual(plRes.body.data.playlist.id, playlistB);

    // 13 & 15. Expired code + excessive pairing attempts lock code
    const genExp = await agentA
      .post(`/api/v1/screens/${screenA.id}/generate-code`)
      .set('X-CSRF-Token', csrfA);
    const expCode = genExp.body.data.verificationCode.code;
    await Screen.updateOne(
      { _id: screenA.id },
      { $set: { pairingCodeExpiresAt: new Date(Date.now() - 60000) } }
    );

    const expAttempt = await request(app).post('/api/v1/player/verify-code').send({ code: expCode });
    assert.equal(expAttempt.status, 401);

    // Exhaust attempts 2..4, then attempt 5 hits MAX_PAIRING_ATTEMPTS=5 -> 429 and wipes code hash
    for (let i = 0; i < 3; i += 1) {
      const att = await request(app).post('/api/v1/player/verify-code').send({ code: expCode });
      assert.equal(att.status, 401);
    }
    const lockedRes = await request(app).post('/api/v1/player/verify-code').send({ code: expCode });
    assert.equal(lockedRes.status, 429);

    // Subsequent attempt after lock stays rejected
    const afterLockRes = await request(app).post('/api/v1/player/verify-code').send({ code: expCode });
    assert.equal(afterLockRes.status, 401);

    // 17. Re-pair Screen A then revoke -> device immediately rejected
    const genA2 = await agentA
      .post(`/api/v1/screens/${screenA.id}/generate-code`)
      .set('X-CSRF-Token', csrfA);
    const verify2 = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code: genA2.body.data.verificationCode.code });
    assert.equal(verify2.status, 200);
    const tokenA2 = verify2.body.data.deviceCredentials.deviceToken;

    const revRes = await agentA
      .post(`/api/v1/screens/${screenA.id}/revoke`)
      .set('X-CSRF-Token', csrfA);
    assert.equal(revRes.status, 200);

    const blockedHb = await request(app)
      .post('/api/v1/player/heartbeat')
      .set('Authorization', `Bearer ${tokenA2}`);
    assert.equal(blockedHb.status, 401);
  });

  it('19, 20, 21. Enforces CORS allowlist, per-code rate limiting, and hides internal error details', async () => {
    const isolatedApp = createApp();
    // 19. CORS rejection
    const corsRes = await request(isolatedApp)
      .get('/api/v1/health')
      .set('Origin', 'https://evil-attacker.example.com');
    assert.equal(corsRes.status, 403);
    assert.equal(corsRes.body.error.code, 'CORS_FORBIDDEN');

    // 20. Rate limiting on verify-code per IP + code target (max 8 per 15m)
    const rateCode = '777888';
    let hit429 = false;
    for (let i = 0; i < 10; i += 1) {
      const r = await request(isolatedApp).post('/api/v1/player/verify-code').send({ code: rateCode });
      if (r.status === 429) {
        hit429 = true;
        break;
      }
    }
    assert.equal(hit429, true);

    // 21. Invalid ObjectId and malformed JSON never leak stack traces or env vars
    const badId = await agentA.get('/api/v1/screens/not-an-object-id');
    assert.equal(badId.status, 400);
    assert.equal(JSON.stringify(badId.body).includes('stack'), false);

    const badJson = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.error.code, 'INVALID_JSON');

    // Verify secret hashes are never present in admin screen list
    const listRes = await agentA.get('/api/v1/screens');
    assert.equal(listRes.status, 200);
    const listStr = JSON.stringify(listRes.body);
    assert.equal(listStr.includes('pairingCodeHash'), false);
    assert.equal(listStr.includes('deviceTokenHash'), false);
    assert.equal(listStr.includes(hashSecretValue('777888')), false);
  });
});
