import { S3Client } from '@aws-sdk/client-s3';

export function getR2Config() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || '';
  const bucketName = process.env.R2_BUCKET_NAME?.trim() || '';
  const publicBaseUrl = process.env.R2_PUBLIC_BASE_URL?.trim() || '';

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    publicBaseUrl,
    isConfigured: Boolean(accountId && accessKeyId && secretAccessKey && bucketName),
  };
}

let cachedClient = null;
let cachedEndpoint = null;

/**
 * Returns a configured S3Client pointing at Cloudflare R2, or null if credentials are missing.
 */
export function getR2Client() {
  const cfg = getR2Config();
  if (!cfg.isConfigured) {
    return null;
  }

  const endpoint = `https://${cfg.accountId}.r2.cloudflarestorage.com`;
  if (!cachedClient || cachedEndpoint !== endpoint) {
    cachedClient = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
    cachedEndpoint = endpoint;
  }

  return cachedClient;
}
