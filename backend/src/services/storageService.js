import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { getR2Client, getR2Config } from '../config/cloudflare.js';
import { getSecurityConfig } from '../config/env.js';
import { AppError } from '../utils/apiResponse.js';
import { logSecurityEvent } from '../utils/securityLogger.js';

function sanitizeExtension(originalName, verifiedMimeType) {
  const mimeToExt = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
  };
  if (verifiedMimeType && mimeToExt[verifiedMimeType]) {
    return mimeToExt[verifiedMimeType];
  }
  const ext = path.extname(originalName || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
  return ext || '';
}

export function ensureStorageConfigured() {
  const cfg = getR2Config();
  if (!cfg.isConfigured) {
    throw new AppError(
      'Media storage service is unavailable.',
      503,
      'STORAGE_UNAVAILABLE'
    );
  }
  return cfg;
}

/**
 * Streams a verified media file (or buffer) to Cloudflare R2 under an opaque UUID storage key.
 */
export async function uploadFile({ buffer, filePath, fileSize, originalName, mimeType, folder = 'content' }) {
  const cfg = ensureStorageConfigured();
  const client = getR2Client();
  const safeExt = sanitizeExtension(originalName, mimeType);
  const safeFolder = folder.replace(/[^a-z0-9/_-]/gi, '');
  const storageKey = `${safeFolder}/${crypto.randomUUID()}${safeExt}`;

  const body = filePath ? fs.createReadStream(filePath) : buffer;
  const contentLength = typeof fileSize === 'number' ? fileSize : buffer?.length;

  try {
    await client.send(
      new PutObjectCommand({
        Bucket: cfg.bucketName,
        Key: storageKey,
        Body: body,
        ContentType: mimeType,
        ContentLength: contentLength,
        ContentDisposition: 'inline',
        CacheControl: 'private, max-age=900',
      })
    );

    const fileUrl = await getFileUrl(storageKey);
    return {
      storageKey,
      fileUrl,
    };
  } catch (err) {
    logSecurityEvent('STORAGE_UPLOAD_ERROR', { errorName: err?.name || 'Error' }, 'error');
    throw new AppError('Failed to store uploaded media file.', 502, 'STORAGE_UPLOAD_FAILED');
  }
}

/**
 * Deletes an object from Cloudflare R2 by its database-owned storageKey.
 */
export async function deleteFile(storageKey) {
  if (!storageKey) return;
  const cfg = ensureStorageConfigured();
  const client = getR2Client();

  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: cfg.bucketName,
        Key: storageKey,
      })
    );
  } catch (err) {
    logSecurityEvent('STORAGE_DELETE_ERROR', { errorName: err?.name || 'Error' }, 'error');
    throw new AppError('Failed to remove media object from storage.', 502, 'STORAGE_DELETE_FAILED');
  }
}

/**
 * Generates a short-lived pre-signed URL for private R2 bucket access.
 */
export async function getSignedFileUrl(storageKey, expiresInSeconds) {
  const cfg = ensureStorageConfigured();
  const client = getR2Client();
  const ttl = Math.min(604800, Math.max(60, expiresInSeconds || getSecurityConfig().signedUrlTtlSeconds));

  const command = new GetObjectCommand({
    Bucket: cfg.bucketName,
    Key: storageKey,
  });

  return getSignedUrl(client, command, { expiresIn: ttl });
}

/**
 * Resolves a short-lived signed URL for private R2 objects without silently falling back to public URLs.
 */
export async function getFileUrl(storageKey) {
  if (!storageKey) return '';
  const cfg = getR2Config();
  if (!cfg.isConfigured) {
    return '';
  }
  try {
    return await getSignedFileUrl(storageKey);
  } catch (err) {
    logSecurityEvent('STORAGE_SIGN_ERROR', { errorName: err?.name || 'Error' }, 'error');
    return '';
  }
}
