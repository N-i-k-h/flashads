import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import multer from 'multer';
import { AppError } from '../utils/apiResponse.js';
import { getSecurityConfig } from '../config/env.js';
import { detectMediaSignature } from '../utils/fileSignature.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export const ALLOWED_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export const UPLOAD_TEMP_DIR = path.join(os.tmpdir(), 'flashads-uploads');

function ensureUploadTempDir() {
  fs.mkdirSync(UPLOAD_TEMP_DIR, { recursive: true, mode: 0o700 });
}

export async function removeTempFile(filePath) {
  if (!filePath) return;
  try {
    await fs.promises.unlink(filePath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      logSecurityEvent('UPLOAD_TEMP_CLEANUP_FAILED', { errorCode: err?.code || 'ERR' }, 'warn');
    }
  }
}

export async function cleanupStaleUploadTempFiles(maxAgeMs = 60 * 60 * 1000) {
  try {
    ensureUploadTempDir();
    const entries = await fs.promises.readdir(UPLOAD_TEMP_DIR);
    const cutoff = Date.now() - maxAgeMs;
    await Promise.all(
      entries.map(async (name) => {
        const fullPath = path.join(UPLOAD_TEMP_DIR, name);
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.isFile() && stat.mtimeMs < cutoff) {
            await fs.promises.unlink(fullPath);
          }
        } catch {
          // Best-effort startup cleanup
        }
      })
    );
  } catch {
    // Best-effort startup cleanup
  }
}

async function readFileHeader(filePath, byteCount = 512) {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(byteCount);
    const { bytesRead } = await fh.read(buffer, 0, byteCount, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

let activeUploads = 0;

export function getActiveUploadCount() {
  return activeUploads;
}

export function limitConcurrentUploads(req, res, next) {
  const { maxConcurrentUploads } = getSecurityConfig();
  if (activeUploads >= maxConcurrentUploads) {
    res.setHeader('Retry-After', '5');
    logSecurityEvent(
      'UPLOAD_CONCURRENCY_LIMIT',
      { ip: req.ip, adminId: req.admin ? String(req.admin._id) : null },
      'warn'
    );
    return next(
      new AppError(
        'Too many concurrent uploads in progress. Please retry shortly.',
        429,
        'TOO_MANY_CONCURRENT_UPLOADS'
      )
    );
  }

  activeUploads += 1;
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      activeUploads = Math.max(0, activeUploads - 1);
    }
  };
  res.on('finish', release);
  res.on('close', release);
  next();
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      ensureUploadTempDir();
      cb(null, UPLOAD_TEMP_DIR);
    } catch (err) {
      cb(err, UPLOAD_TEMP_DIR);
    }
  },
  filename(_req, _file, cb) {
    cb(null, `${crypto.randomUUID()}.upload.tmp`);
  },
});

function fileFilter(req, file, cb) {
  if (ALLOWED_IMAGE_MIMES.has(file.mimetype) || ALLOWED_VIDEO_MIMES.has(file.mimetype)) {
    return cb(null, true);
  }
  logSecurityEvent(
    'SUSPICIOUS_UPLOAD_REJECTED',
    { ip: req.ip, reason: 'DISALLOWED_MIME', mimeType: file.mimetype },
    'warn'
  );
  return cb(
    new AppError(
      'Unsupported file type. Allowed formats: PNG, JPG, WEBP, GIF, MP4, WEBM, MOV.',
      400,
      'INVALID_FILE_TYPE'
    ),
    false
  );
}

export function uploadMediaSingle(req, res, next) {
  const { maxUploadSizeBytes } = getSecurityConfig();
  const uploader = multer({
    storage,
    fileFilter,
    limits: {
      fileSize: maxUploadSizeBytes,
      files: 1,
      fields: 10,
    },
  }).single('file');

  uploader(req, res, async (err) => {
    if (err) {
      if (req.file?.path) {
        await removeTempFile(req.file.path);
      }
      return next(err);
    }
    if (!req.file) return next();

    const tempPath = req.file.path;
    let cleaned = false;
    const cleanupOnce = () => {
      if (!cleaned) {
        cleaned = true;
        void removeTempFile(tempPath);
      }
    };
    res.on('finish', cleanupOnce);
    res.on('close', cleanupOnce);

    try {
      // Inspect only leading 512 bytes so large videos are never buffered into RAM
      const headerBuffer = await readFileHeader(tempPath, 512);
      const sig = detectMediaSignature(headerBuffer);
      if (!sig.valid) {
        logSecurityEvent(
          'SUSPICIOUS_UPLOAD_REJECTED',
          {
            ip: req.ip,
            adminId: req.admin ? String(req.admin._id) : null,
            reason: sig.reason,
            claimedMime: req.file.mimetype,
            fileSize: req.file.size,
          },
          'warn'
        );
        cleanupOnce();
        return next(new AppError(sig.reason, 400, 'INVALID_FILE_SIGNATURE'));
      }

      const claimedIsImage = ALLOWED_IMAGE_MIMES.has(req.file.mimetype);
      if (
        (claimedIsImage && sig.fileType !== 'image') ||
        (!claimedIsImage && sig.fileType !== 'video')
      ) {
        logSecurityEvent(
          'SUSPICIOUS_UPLOAD_REJECTED',
          {
            ip: req.ip,
            adminId: req.admin ? String(req.admin._id) : null,
            reason: 'MIME_SIGNATURE_MISMATCH',
            claimedMime: req.file.mimetype,
            detectedMime: sig.detectedMime,
          },
          'warn'
        );
        cleanupOnce();
        return next(
          new AppError(
            'Uploaded file content does not match the declared media type.',
            400,
            'MIME_SIGNATURE_MISMATCH'
          )
        );
      }

      req.verifiedMimeType = sig.detectedMime;
      req.verifiedFileType = sig.fileType;
      return next();
    } catch (readErr) {
      cleanupOnce();
      return next(readErr);
    }
  });
}
