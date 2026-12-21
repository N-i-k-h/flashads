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
import { Admin } from '../src/models/Admin.js';
import { Content } from '../src/models/Content.js';
import { Playlist } from '../src/models/Playlist.js';
import { Screen } from '../src/models/Screen.js';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { ActivityLog } from '../src/models/ActivityLog.js';
import { extractVideoDurationFromFile } from '../src/utils/videoDuration.js';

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

function makeBox(type, payload) {
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt32BE(buf.length, 0);
  buf.write(type, 4, 4, 'ascii');
  payload.copy(buf, 8);
  return buf;
}

function buildSyntheticMp4({ timescale, durationSeconds, version = 0, moovAfterMdat = false }) {
  const ftypPayload = Buffer.alloc(12);
  ftypPayload.write('isom', 0, 4, 'ascii');
  ftypPayload.writeUInt32BE(512, 4);
  ftypPayload.write('isom', 8, 4, 'ascii');
  const ftyp = makeBox('ftyp', ftypPayload);

  const mvhdPayload = Buffer.alloc(version === 1 ? 112 : 100);
  mvhdPayload.writeUInt8(version, 0);
  if (version === 0) {
    mvhdPayload.writeUInt32BE(timescale, 12);
    mvhdPayload.writeUInt32BE(Math.round(durationSeconds * timescale), 16);
  } else {
    mvhdPayload.writeUInt32BE(timescale, 20);
    mvhdPayload.writeBigUInt64BE(BigInt(Math.round(durationSeconds * timescale)), 24);
  }
  const moov = makeBox('moov', makeBox('mvhd', mvhdPayload));
  const mdat = makeBox('mdat', Buffer.alloc(64));

  return moovAfterMdat ? Buffer.concat([ftyp, mdat, moov]) : Buffer.concat([ftyp, moov, mdat]);
}

function buildSyntheticWebm(durationSeconds, timestampScale = 1_000_000) {
  // EBML header: 1A 45 DF A3, size 0x84 (4 bytes), DocType "webm"
  const ebmlHeader = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x82, 0x82, 0x00]);
  // TimestampScale (0x2AD7B1), length 4, value
  const ts = Buffer.alloc(8);
  ts[0] = 0x2a; ts[1] = 0xd7; ts[2] = 0xb1; ts[3] = 0x84;
  ts.writeUInt32BE(timestampScale, 4);
  // Duration (0x4489), length 8, doubleBE (in units of timestampScale ns)
  const durUnits = (durationSeconds * 1_000_000_000) / timestampScale;
  const dur = Buffer.alloc(11);
  dur[0] = 0x44; dur[1] = 0x89; dur[2] = 0x88;
  dur.writeDoubleBE(durUnits, 3);
  const infoPayload = Buffer.concat([ts, dur]);
  const info = Buffer.concat([
    Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | infoPayload.length]),
    infoPayload,
  ]);
  const segment = Buffer.concat([
    Buffer.from([0x18, 0x53, 0x80, 0x67, 0x80 | info.length]),
    info,
  ]);
  return Buffer.concat([ebmlHeader, segment]);
}

describe('Video Duration Automation & Independent Rate Limiters', () => {
  let app;
  let admin;
  let agent;
  let csrf;
  let tmpDir;
  const createdIds = { admins: [], contents: [], playlists: [], screens: [] };

  before(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flashads-dur-test-'));
    await connectDatabase({ dbName: process.env.MONGODB_TEST_DB_NAME || 'flash_ads_test' });
    app = createApp();

    admin = await Admin.create({
      name: 'Duration Test Admin',
      email: `dur-test-${Date.now()}@example.com`,
      password: 'StrongTestPassword123!',
      role: 'admin',
    });
    createdIds.admins.push(admin._id);

    agent = request.agent(app);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: admin.email, password: 'StrongTestPassword123!' });
    assert.equal(loginRes.status, 200);
    csrf = getCookie(loginRes.headers['set-cookie'], 'flashads_csrf');
  });

  after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    await Screen.deleteMany({ _id: { $in: createdIds.screens } });
    await Playlist.deleteMany({ _id: { $in: createdIds.playlists } });
    await Content.deleteMany({ _id: { $in: createdIds.contents } });
    await ActivityLog.deleteMany({ actorId: { $in: createdIds.admins } });
    await RefreshToken.deleteMany({ adminId: { $in: createdIds.admins } });
    await Admin.deleteMany({ _id: { $in: createdIds.admins } });
    await disconnectDatabase();
  });

  it('extracts accurate durations for 25s, 45s, 90s, 125s MP4/MOV/WebM videos and returns null (never 15s) when unavailable', async () => {
    const mp4_25 = path.join(tmpDir, 'v_25s.mp4');
    const mp4_45 = path.join(tmpDir, 'v_45s.mp4');
    const mp4_90 = path.join(tmpDir, 'v_90s.mp4');
    const mp4v1 = path.join(tmpDir, 'v1_125s.mp4');
    const mp4Tail = path.join(tmpDir, 'tail_30s.mp4');
    const webmFile = path.join(tmpDir, 'clip_22s.webm');
    const brokenFile = path.join(tmpDir, 'no_moov.mp4');

    await Promise.all([
      fs.writeFile(mp4_25, buildSyntheticMp4({ timescale: 1000, durationSeconds: 25, version: 0 })),
      fs.writeFile(mp4_45, buildSyntheticMp4({ timescale: 1000, durationSeconds: 45, version: 0 })),
      fs.writeFile(mp4_90, buildSyntheticMp4({ timescale: 1000, durationSeconds: 90, version: 0 })),
      fs.writeFile(mp4v1, buildSyntheticMp4({ timescale: 90000, durationSeconds: 125, version: 1 })),
      fs.writeFile(mp4Tail, buildSyntheticMp4({ timescale: 600, durationSeconds: 30, version: 0, moovAfterMdat: true })),
      fs.writeFile(webmFile, buildSyntheticWebm(22)),
      fs.writeFile(brokenFile, makeBox('ftyp', Buffer.alloc(12))),
    ]);

    const r25 = await extractVideoDurationFromFile(mp4_25, 'video/mp4');
    const r45 = await extractVideoDurationFromFile(mp4_45, 'video/mp4');
    const r90 = await extractVideoDurationFromFile(mp4_90, 'video/mp4');
    const r125 = await extractVideoDurationFromFile(mp4v1, 'video/mp4');
    const r30 = await extractVideoDurationFromFile(mp4Tail, 'video/mp4');
    const r22 = await extractVideoDurationFromFile(webmFile, 'video/webm');
    const rBroken = await extractVideoDurationFromFile(brokenFile, 'video/mp4');

    assert.equal(r25.durationSeconds, 25);
    assert.equal(r45.durationSeconds, 45);
    assert.equal(r90.durationSeconds, 90);
    assert.equal(r125.durationSeconds, 125);
    assert.equal(r30.durationSeconds, 30);
    assert.equal(r22.durationSeconds, 22);
    assert.equal(rBroken.detected, false);
    assert.equal(rBroken.durationSeconds, null);
  });

  it('locks video durations (25s, 45s, 90s) across Content, Playlist, and /api/v1/player/playlist with zero 15s fallback', async () => {
    const suffix = Date.now();
    const [vid25, vid45, vid90, vidUnknown, imageDoc] = await Promise.all([
      Content.create({
        title: 'Spot 25s',
        originalFileName: 'spot_25s.mp4',
        fileName: 'spot_25s.mp4',
        fileType: 'video',
        mimeType: 'video/mp4',
        fileSize: 256000,
        storageKey: `test/dur-25-${suffix}.mp4`,
        duration: 25,
        durationExact: 25.0,
        durationDetected: true,
        orientation: 'landscape',
        uploadedBy: admin._id,
      }),
      Content.create({
        title: 'Spot 45s',
        originalFileName: 'spot_45s.mp4',
        fileName: 'spot_45s.mp4',
        fileType: 'video',
        mimeType: 'video/mp4',
        fileSize: 512000,
        storageKey: `test/dur-45-${suffix}.mp4`,
        duration: 45,
        durationExact: 45.2,
        durationDetected: true,
        orientation: 'landscape',
        uploadedBy: admin._id,
      }),
      Content.create({
        title: 'Spot 90s',
        originalFileName: 'spot_90s.mp4',
        fileName: 'spot_90s.mp4',
        fileType: 'video',
        mimeType: 'video/mp4',
        fileSize: 900000,
        storageKey: `test/dur-90-${suffix}.mp4`,
        duration: 90,
        durationExact: 90.0,
        durationDetected: true,
        orientation: 'landscape',
        uploadedBy: admin._id,
      }),
      Content.create({
        title: 'Spot Unknown',
        originalFileName: 'spot_unknown.mp4',
        fileName: 'spot_unknown.mp4',
        fileType: 'video',
        mimeType: 'video/mp4',
        fileSize: 128000,
        storageKey: `test/dur-unk-${suffix}.mp4`,
        duration: null,
        durationExact: null,
        durationDetected: false,
        orientation: 'landscape',
        uploadedBy: admin._id,
      }),
      Content.create({
        title: 'Promo Banner',
        originalFileName: 'banner.png',
        fileName: 'banner.png',
        fileType: 'image',
        mimeType: 'image/png',
        fileSize: 102400,
        storageKey: `test/dur-img-${suffix}.png`,
        duration: 10,
        durationDetected: false,
        orientation: 'landscape',
        uploadedBy: admin._id,
      }),
    ]);
    createdIds.contents.push(vid25._id, vid45._id, vid90._id, vidUnknown._id, imageDoc._id);

    // Reject manual duration edit on video
    const badVidEdit = await agent
      .patch(`/api/v1/content/${vid45._id}`)
      .set('X-CSRF-Token', csrf)
      .send({ duration: 15 });
    assert.equal(badVidEdit.status, 400);
    assert.equal(badVidEdit.body.error.code, 'VIDEO_DURATION_READONLY');

    // Allow manual duration edit on image
    const okImgEdit = await agent
      .patch(`/api/v1/content/${imageDoc._id}`)
      .set('X-CSRF-Token', csrf)
      .send({ duration: 18 });
    assert.equal(okImgEdit.status, 200);
    assert.equal(okImgEdit.body.data.content.duration, 18);

    // Create screen and pair player to inspect /api/v1/player/playlist output
    const scrRes = await agent
      .post('/api/v1/screens')
      .set('X-CSRF-Token', csrf)
      .send({ screenName: 'Duration Verify Screen', orientation: 'landscape' });
    assert.equal(scrRes.status, 201);
    const scr = scrRes.body.data.screen;
    createdIds.screens.push(scr.id);
    if (scr.assignedPlaylist?.id) createdIds.playlists.push(scr.assignedPlaylist.id);

    const pairRes = await request(app)
      .post('/api/v1/player/verify-code')
      .send({ code: scrRes.body.data.verificationCode.code, deviceId: 'DEV-DUR-TEST' });
    assert.equal(pairRes.status, 200);
    const deviceToken = pairRes.body.data.deviceCredentials.deviceToken;

    // Playlist enforces actual video durations (25, 45, 90, null), ignoring spoofed 15s / 999s
    const plRes = await agent
      .post('/api/v1/playlists')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Duration Lock Loop',
        assignedScreens: [scr.id],
        items: [
          { contentId: String(vid25._id), order: 1, duration: 15 },
          { contentId: String(vid45._id), order: 2, duration: 999 },
          { contentId: String(vid90._id), order: 3, duration: 15 },
          { contentId: String(vidUnknown._id), order: 4, duration: 15 },
          { contentId: String(imageDoc._id), order: 5, duration: 22 },
        ],
      });
    assert.equal(plRes.status, 201);
    const pl = plRes.body.data.playlist;
    createdIds.playlists.push(pl.id);
    assert.equal(pl.items[0].duration, 25);
    assert.equal(pl.items[1].duration, 45);
    assert.equal(pl.items[1].durationExact, 45.2);
    assert.equal(pl.items[2].duration, 90);
    assert.equal(pl.items[3].duration, null);
    assert.equal(pl.items[3].durationDetected, false);
    assert.equal(pl.items[4].duration, 22);

    // Player API returns authoritative Content durations, never stale item duration or 15s
    const playerRes = await request(app)
      .get('/api/v1/player/playlist')
      .set('Authorization', `Bearer ${deviceToken}`);
    assert.equal(playerRes.status, 200);
    const playerItems = playerRes.body.data.playlist.items;
    assert.equal(playerItems[0].duration, 25);
    assert.equal(playerItems[1].duration, 45);
    assert.equal(playerItems[2].duration, 90);
    assert.equal(playerItems[3].duration, null);
    assert.equal(playerItems[4].duration, 22);

    // Reorder also preserves actual video durations
    const reorderRes = await agent
      .patch(`/api/v1/playlists/${pl.id}/reorder`)
      .set('X-CSRF-Token', csrf)
      .send({
        items: [
          { contentId: String(imageDoc._id), order: 1, duration: 12 },
          { contentId: String(vid90._id), order: 2, duration: 15 },
          { contentId: String(vid45._id), order: 3, duration: 5 },
          { contentId: String(vid25._id), order: 4, duration: 15 },
          { contentId: String(vidUnknown._id), order: 5, duration: 15 },
        ],
      });
    assert.equal(reorderRes.status, 200);
    assert.equal(reorderRes.body.data.playlist.items[0].duration, 12);
    assert.equal(reorderRes.body.data.playlist.items[1].duration, 90);
    assert.equal(reorderRes.body.data.playlist.items[2].duration, 45);
    assert.equal(reorderRes.body.data.playlist.items[3].duration, 25);
    assert.equal(reorderRes.body.data.playlist.items[4].duration, null);
  });

  it('sets X-Request-Id and isolates auth/me and player rate limiters from each other', async () => {
    const meRes = await agent.get('/api/v1/auth/me');
    assert.equal(meRes.status, 200);
    assert.ok(meRes.headers['x-request-id']);
    assert.ok(meRes.headers['ratelimit-limit']);

    const screensRes = await agent.get('/api/v1/screens');
    assert.equal(screensRes.status, 200);
    assert.ok(screensRes.headers['x-request-id']);
    // Different independent bucket limits: auth_me=180, admin_api=300
    assert.equal(Number(meRes.headers['ratelimit-limit']), 180);
    assert.equal(Number(screensRes.headers['ratelimit-limit']), 300);
  });
});
