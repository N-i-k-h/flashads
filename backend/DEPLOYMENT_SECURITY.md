# Flash Ads — Security & Production Hardening Checklist

> Full step-by-step VPS deployment instructions live in [`../docs/DEPLOYMENT_HOSTINGER_VPS.md`](../docs/DEPLOYMENT_HOSTINGER_VPS.md). This document summarizes security controls and secret rotation steps.

## 1. Pre-Deployment Secret Rotation
1. Rotate `JWT_SECRET` and `TOKEN_HASH_PEPPER` using >= 32 bytes (64 hex chars) of cryptographic randomness:
   ```bash
   openssl rand -hex 32
   ```
2. Rotate the MongoDB Atlas database user password manually (URL-encode special characters in `MONGODB_URI`, update `backend/.env` and `/var/www/flashads/backend/.env` with `chmod 600`, then run `pm2 reload flashads-api --update-env` and verify `/api/v1/health`), and restrict **Atlas → Network Access** to your VPS static IP (remove `0.0.0.0/0`).
3. Create a least-privilege Atlas DB user (`readWrite` on `flash_ads` only).
4. **Pending external setup:** Activate Cloudflare R2, create a private bucket, and generate a bucket-scoped R2 API token (`Object Read & Write`). Do not enable public bucket access.

## 2. Production Key Controls
- `HOST=127.0.0.1`, `TRUST_PROXY=1`, `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`.
- Same-origin Nginx reverse proxy (`/api/v1` on `admin.<your-domain>`) so HTTP-only auth cookies and CSRF cookies stay strictly first-party.
- PM2 managed via `deploy/ecosystem.config.cjs --env production` (`max_memory_restart: 768M`).
- Disk-spooled streaming uploads (`MAX_CONCURRENT_UPLOADS=2`, temp files under `os.tmpdir()/flashads-uploads`) prevent VPS RAM exhaustion.
- Password reset webhook requires HTTPS in production, blocks private/loopback/metadata IPs (SSRF protection), disables redirects, times out after 5s, and signs payloads with HMAC-SHA256 (`X-FlashAds-Timestamp`, `X-FlashAds-Signature`).
- Device-token rate limits key by hashed device token so venues sharing one NAT IP do not throttle each other.
- `ActivityLog` enforces a 90-day TTL index.

## 3. VPS Firewall (UFW) & SSH Hardening
```bash
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw enable
```
- Never expose port `5000` publicly.
- Disable SSH root login (`PermitRootLogin no`) and password auth (`PasswordAuthentication no`) only after confirming key-based login works.

## 4. Backups & Monitoring
- Enable MongoDB Atlas Continuous/Scheduled Backups.
- Enable Cloudflare R2 Object Versioning / lifecycle rules.
- Monitor structured JSON `SECURITY` logs (`pm2 logs flashads-api`) for `ADMIN_ACCOUNT_LOCKED`, `REFRESH_TOKEN_REUSE_DETECTED`, `NOSQL_INJECTION_ATTEMPT`, `SUSPICIOUS_UPLOAD_REJECTED`, and `PASSWORD_RESET_WEBHOOK_FAILED`.
