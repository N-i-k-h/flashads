import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Content } from '../models/Content.js';
import { Playlist } from '../models/Playlist.js';
import { getFileUrl } from '../services/storageService.js';
import { extractVideoDurationFromFile } from '../utils/videoDuration.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const forceAll = process.argv.includes('--force');

async function backfillVideoDurations() {
  await connectDatabase();
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'flashads-backfill-'));

  try {
    const query = forceAll
      ? { fileType: 'video', deletionStatus: { $ne: 'pending_storage_delete' } }
      : {
          fileType: 'video',
          deletionStatus: { $ne: 'pending_storage_delete' },
          $or: [
            { durationDetected: { $ne: true } },
            { durationExact: null },
            { durationExact: { $exists: false } },
            { duration: null },
          ],
        };

    const videos = await Content.find(query);
    console.log(`[Backfill] Found ${videos.length} video(s) to inspect.`);

    let updatedContents = 0;
    let updatedPlaylists = 0;

    for (const video of videos) {
      if (!video.storageKey) {
        console.log(`[Backfill] Skipping ${video.fileName} (no storageKey).`);
        continue;
      }

      const tempFile = path.join(tmpDir, `${String(video._id)}.video.tmp`);
      try {
        const url = await getFileUrl(video.storageKey);
        const res = await fetch(url);
        if (!res.ok || !res.body) {
          console.warn(`[Backfill] Failed to download ${video.fileName}: HTTP ${res.status}`);
          continue;
        }
        const fh = await fs.open(tempFile, 'w');
        try {
          await pipeline(Readable.fromWeb(res.body), fh.createWriteStream());
        } finally {
          await fh.close().catch(() => {});
        }

        const probed = await extractVideoDurationFromFile(tempFile, video.mimeType);
        const previousDuration = video.duration;

        if (probed.detected && probed.durationSeconds !== null) {
          video.duration = probed.durationSeconds;
          video.durationExact = probed.durationExact;
          video.durationDetected = true;
          await video.save();
          updatedContents += 1;

          const playlists = await Playlist.find({ 'items.contentId': video._id });
          for (const pl of playlists) {
            let changed = false;
            pl.items = pl.items.map((item) => {
              if (String(item.contentId) === String(video._id) && item.duration !== probed.durationSeconds) {
                changed = true;
                return {
                  _id: item._id,
                  contentId: item.contentId,
                  order: item.order,
                  duration: probed.durationSeconds,
                  createdAt: item.createdAt,
                };
              }
              return item;
            });
            if (changed) {
              await pl.save();
              updatedPlaylists += 1;
            }
          }

          console.log(
            `[Backfill] Updated "${video.fileName}": ${previousDuration}s -> ${probed.durationSeconds}s (exact: ${probed.durationExact}s)`
          );
        } else {
          video.duration = null;
          video.durationExact = null;
          video.durationDetected = false;
          await video.save();
          console.warn(
            `[Backfill] Duration unavailable for "${video.fileName}"; marked duration=null (no fake 15s fallback).`
          );
        }
      } finally {
        await fs.unlink(tempFile).catch(() => {});
      }
    }

    console.log(
      `[Backfill] Complete. Updated ${updatedContents} content record(s) and ${updatedPlaylists} playlist(s).`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    await disconnectDatabase();
  }
}

backfillVideoDurations().catch((err) => {
  console.error('[Backfill] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
