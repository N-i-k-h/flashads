# Flash Ads — Hostinger KVM 2 VPS Staging & Production Deployment Guide

> Replace placeholders (`<ADMIN_DOMAIN>`, `<API_DOMAIN>`, `<VPS_IP>`, `<REPO_URL>`) with your real values. Never commit `.env` files, API tokens, or Android keystores.

## Required DNS Records
Create these DNS records before requesting TLS certificates:

| Type | Host / Name | Value | Purpose |
|---|---|---|---|
| `A` | `<ADMIN_SUBDOMAIN>` (e.g. `admin`) | `<VPS_IP>` | Admin Web Dashboard SPA + same-origin `/api/v1` proxy |
| `A` | `<API_SUBDOMAIN>` (e.g. `api`) | `<VPS_IP>` | Dedicated HTTPS API host for Android TV / Phone Players |
| `AAAA` | Same hosts *(optional)* | `<VPS_IPV6>` | Only if IPv6 is enabled on your VPS |

---

## Step 1 — Prepare the Hostinger KVM 2 VPS
```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ca-certificates ufw

# Firewall: allow only SSH, HTTP (ACME/redirect), and HTTPS
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable

# Create web, log, and Certbot challenge directories
sudo mkdir -p /var/www/flashads /var/log/flashads /var/www/certbot
sudo chown -R "$USER":"$USER" /var/www/flashads /var/log/flashads
```
> Keep port `5000` closed externally; Node binds only to `127.0.0.1:5000`. Disable root SSH password login only after verifying SSH key authentication works.

---

## Step 2 — Install Node.js 22 LTS, Nginx, PM2 & Certbot
Mongoose 9 requires **Node.js `>=20.19.0`**. Install Node.js 22 LTS:
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs nginx certbot python3-certbot-nginx
sudo npm install -g pm2

# Verify versions
node -v   # must be >= 20.19.0 (22.x recommended)
npm -v
nginx -v
```

---

## Step 3 — Clone the Repository
```bash
cd /var/www
git clone <REPO_URL> flashads
cd /var/www/flashads
# If deploying the upgraded branch before merge:
# git checkout security/backend-dependency-upgrade
```

---

## Step 4 — Install Dependencies
```bash
# Backend production dependencies only
cd /var/www/flashads/backend
npm ci --omit=dev

# Root frontend dependencies (needed for Vite build)
cd /var/www/flashads
npm ci
```

---

## Step 5 — Configure Backend Environment (`backend/.env`)
> **Pending account-owner actions:** MongoDB Atlas password rotation and Cloudflare R2 API token (`flash-ads-backend`) regeneration are pending account-owner access. Leave existing R2 configuration unchanged for controlled staging, and rotate both credentials into `/var/www/flashads/backend/.env` before public production cutover.

```bash
cd /var/www/flashads/backend
cp .env.example .env
chmod 600 .env
nano .env
```

Generate fresh secrets (`>= 32` bytes / 64 hex chars, distinct values):
```bash
openssl rand -hex 32   # use for JWT_SECRET
openssl rand -hex 32   # use for TOKEN_HASH_PEPPER
```

Required and optional environment variables (`backend/.env`):

| Variable | Required | Production / Staging Value |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `HOST` | Yes | `127.0.0.1` |
| `PORT` | Yes | `5000` |
| `TRUST_PROXY` | Yes | `1` |
| `MONGODB_URI` | Yes | Atlas SRV URI with URL-encoded rotated password (restrict Atlas Network Access to `<VPS_IP>`) |
| `MONGODB_TEST_DB_NAME` | Tests only | `flash_ads_test` |
| `DNS_SERVERS` | No | Optional fallback IPv4 DNS resolvers (default `8.8.8.8,1.1.1.1`) |
| `JWT_SECRET` | Yes | Distinct random `>=32`-char secret |
| `TOKEN_HASH_PEPPER` | Yes | Distinct random `>=32`-char secret |
| `JWT_ISSUER` | No | `flashads-api` |
| `JWT_AUDIENCE` | No | `flashads-admin` |
| `JWT_ACCESS_EXPIRES_IN` | No | `15m` |
| `REFRESH_TOKEN_TTL_DAYS` | No | `7` |
| `COOKIE_SECURE` | Yes | `true` (startup rejects `false` in production) |
| `COOKIE_SAME_SITE` | No | `lax` (recommended with same-origin `/api/v1` proxy) |
| `CLIENT_URL` | Yes | `https://<ADMIN_DOMAIN>` (exact HTTPS origin; never `*`) |
| `MAX_FAILED_LOGINS` | No | `5` |
| `ACCOUNT_LOCK_MINUTES` | No | `15` |
| `PASSWORD_RESET_TTL_MINUTES` | No | `30` |
| `PASSWORD_RESET_WEBHOOK_URL` | Optional | Public HTTPS endpoint (SSRF/private IPs blocked); returns `503` if unset |
| `PASSWORD_RESET_WEBHOOK_SECRET` | Optional | HMAC secret signing `${timestamp}.${rawBody}` |
| `MAX_UPLOAD_SIZE_MB` | No | `100` (matches Nginx `client_max_body_size 110M`) |
| `MAX_CONCURRENT_UPLOADS` | No | `2` (disk-spooled under `os.tmpdir()/flashads-uploads`) |
| `CLOUDFLARE_ACCOUNT_ID` | Yes | Cloudflare Account ID (32 hex chars) |
| `R2_ACCESS_KEY_ID` | Yes | Rotated bucket-scoped R2 Access Key ID |
| `R2_SECRET_ACCESS_KEY` | Yes | Rotated bucket-scoped R2 Secret Access Key |
| `R2_BUCKET_NAME` | Yes | `flash-ads-media` (private bucket) |
| `R2_SIGNED_URL_TTL_SECONDS` | No | `900` (clamped `60..604800`) |
| `R2_PUBLIC_BASE_URL` | Leave blank | Keep empty so bucket remains strictly private |

---

## Step 6 — Build the Frontend
```bash
cd /var/www/flashads
cp .env.production.example .env.production
# Confirm .env.production contains:
#   VITE_API_BASE_URL=/api/v1
npm run build
ls -la dist/index.html dist/assets/
```
Production `vite build` fails automatically if `VITE_API_BASE_URL` is missing, non-HTTPS, localhost/loopback, or a placeholder domain. Using `/api/v1` keeps cookies and CSRF tokens strictly same-origin.

---

## Step 7 — Start the Backend with PM2
```bash
cd /var/www/flashads
pm2 start deploy/ecosystem.config.cjs --env production
pm2 save
pm2 startup   # run the command PM2 prints
```
Verify loopback-only binding and health:
```bash
ss -tlnp | grep 5000     # must show 127.0.0.1:5000, NOT 0.0.0.0:5000
curl -f http://127.0.0.1:5000/api/v1/health
pm2 logs flashads-api --lines 50 --nostream
```

---

## Step 8 — Issue TLS Certificates FIRST (Step 9 Prep)
Do not run `nginx -t` on `deploy/nginx.flashads.conf` until certificates exist. Issue certs first via standalone mode (while Nginx is stopped) or webroot mode:
```bash
sudo systemctl stop nginx
sudo certbot certonly --standalone -d <ADMIN_DOMAIN> -d <API_DOMAIN>
sudo systemctl start nginx
```
Verify renewal timer:
```bash
sudo certbot renew --dry-run
```

---

## Step 9 — Configure Nginx & Enable HTTPS
```bash
sudo cp /var/www/flashads/deploy/nginx.flashads.conf /etc/nginx/sites-available/flashads
sudo sed -i "s/admin.yourdomain.com/<ADMIN_DOMAIN>/g; s/api.yourdomain.com/<API_DOMAIN>/g" /etc/nginx/sites-available/flashads

# Ubuntu 24.04 ships Nginx 1.24; replace `http2 on;` with `listen 443 ssl http2;` if nginx -t complains:
sudo nginx -t
sudo ln -sf /etc/nginx/sites-available/flashads /etc/nginx/sites-enabled/flashads
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```
Notes:
- Flash Ads uses REST + polling (no WebSockets), so `Upgrade`/`Connection` WebSocket headers are intentionally omitted.
- `location /api/` disables `proxy_request_buffering` and sets `180s` read/send timeouts for up to 100 MB media uploads.
- `location /` sets `Cache-Control: no-cache` on `index.html`; `location /assets/` caches hashed bundles for 1 year and repeats all security headers.

---

## Step 10 — Initial Superadmin, Indexes, Backups & Staging Smoke Tests

### 10a. Initial Superadmin (no password in CLI history)
Mongoose builds schema indexes automatically on startup (`Admin`, `Content`, `Screen`, `Playlist`, `ActivityLog` 90-day TTL, `RefreshToken`, `PasswordResetToken`, `RevokedAccessToken`). Create the first superadmin safely via env var prompt:
```bash
cd /var/www/flashads/backend
read -rsp "Superadmin password (min 8 chars): " ADMIN_PASSWORD; echo
export ADMIN_PASSWORD
npm run seed:admin -- --name="Flash Ads Admin" --email="<ADMIN_EMAIL>"
unset ADMIN_PASSWORD
```
Manual single-use password reset CLI (if no reset webhook is configured):
```bash
node src/scripts/createPasswordReset.js --email="<ADMIN_EMAIL>"
```

### 10b. MongoDB Backups
- Enable **MongoDB Atlas Continuous/Scheduled Backups** on your cluster (recommended daily snapshots + point-in-time recovery).
- Enable **Cloudflare R2 Object Versioning** or retention policy on `flash-ads-media`.
- Optional manual logical export (never pass password inline on CLI):
  ```bash
  mongodump --uri="$MONGODB_URI" --out="/backups/flashads-$(date +%F)"
  ```

### 10c. End-to-End Staging Verification Checklist
```bash
# 1) External HTTPS health on both hosts
curl -fsS https://<ADMIN_DOMAIN>/api/v1/health
curl -fsS https://<API_DOMAIN>/api/v1/health
# Confirm: database.connected=true, storage.configured=true, no secrets leaked

# 2) Confirm HTTP redirects to HTTPS
curl -I http://<ADMIN_DOMAIN>/

# 3) Confirm security headers on HTML and hashed assets
curl -sI https://<ADMIN_DOMAIN>/ | grep -iE 'strict-transport|x-frame|x-content-type|cache-control'

# 4) Confirm port 5000 is unreachable from outside the VPS
# From your local PC: curl --max-time 5 http://<VPS_IP>:5000/api/v1/health  -> must fail/timeout
```
Browser & device smoke tests:
1. Open `https://<ADMIN_DOMAIN>/login`, sign in, refresh `/dashboard`, `/screens`, `/playlists`, and `/content` (all must load without 404).
2. Create a screen, verify the 6-digit pairing code appears, update screen settings, and confirm CSRF-protected `POST`/`PATCH`/`DELETE` requests succeed.
3. Upload one real image and one real video (`>5 MB`), preview both, add to playlist, assign to screen, delete test items, and confirm deletion succeeds with `0` lingering test objects in R2.
4. Build the signed Android APK per [`ANDROID_RELEASE_GUIDE.md`](./ANDROID_RELEASE_GUIDE.md) using `FLASHADS_PROD_API_URL=https://<API_DOMAIN>/api/v1`, install on Android TV via USB, pair, download ads, and test >45s continuous playback + offline reboot recovery.

---

## Ongoing Operations
- **Reload after `.env` changes (e.g. credential rotation):** `pm2 reload flashads-api --update-env`
- **View logs:** `pm2 logs flashads-api --lines 100`
- **Update MongoDB password:** Update `MONGODB_URI` (URL-encoding reserved chars) in `/var/www/flashads/backend/.env`, then run `pm2 reload flashads-api --update-env` and re-check `/api/v1/health`.
- **Update R2 credentials:** Update `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` in `/var/www/flashads/backend/.env`, then run `pm2 reload flashads-api --update-env`.
