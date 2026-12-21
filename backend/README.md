# Flash Ads — Backend API

Production-ready Node.js + Express + MongoDB + Cloudflare R2 backend for the Flash Ads Digital Signage platform.

## Architecture

- **Runtime:** Node.js (ESM) + Express.js
- **Database:** MongoDB Atlas via Mongoose (`flash_ads` database)
- **Media Storage:** Cloudflare R2 via AWS SDK S3-compatible client (`@aws-sdk/client-s3` + signed URLs)
- **Authentication:**
  - Admin console: HTTP-only JWT cookies + CSRF double-submit protection + `bcryptjs` password hashing
  - Player devices: Opaque 32-byte device token (`X-Device-Token` header), stored as HMAC-SHA256 hash in MongoDB with 5-minute idempotent rotation recovery
- **Validation & Security:** `zod`, `helmet`, `cors`, `express-rate-limit`, disk-spooled `multer` upload filter (100 MB limit, `MAX_CONCURRENT_UPLOADS=2`)

---

## 1. Environment Variables

Copy `backend/.env.example` to `backend/.env` and fill in your credentials:

```env
PORT=5000
NODE_ENV=development

MONGODB_URI=mongodb+srv://<db_username>:<url_encoded_password>@<your-cluster>.mongodb.net/flash_ads?retryWrites=true&w=majority

JWT_SECRET=<generate_32+_byte_random_hex>
TOKEN_HASH_PEPPER=<generate_distinct_32+_byte_random_hex>
JWT_ACCESS_EXPIRES_IN=15m

CLIENT_URL=http://localhost:5173

CLOUDFLARE_ACCOUNT_ID=
R2_ACCESS_KEY_ID=
R2_SECRET_ACCESS_KEY=
R2_BUCKET_NAME=
R2_PUBLIC_BASE_URL=
```

Frontend `.env` (at repository root):

```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
```

### MongoDB Atlas Setup

1. Ensure your database user exists in **Atlas → Database Access** and has read/write permissions on `flash_ads`.
2. Ensure your IP (or `0.0.0.0/0` during development) is allowlisted in **Atlas → Network Access**.
3. If your database password contains special characters (`@`, `:`, `/`, `?`, `#`, `%`), URL-encode it in `MONGODB_URI`.
4. The backend **will not start** unless MongoDB connects successfully.

### Cloudflare R2 Setup

1. Create a private R2 bucket in Cloudflare Dashboard.
2. Generate an R2 API token with **Object Read & Write** permissions for that bucket.
3. Set `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_NAME` in `backend/.env`.
4. Media access defaults to **pre-signed URLs** (`getSignedFileUrl`, 1-hour expiry) so the bucket can stay private.

---

## 2. Installation & Running Together

### Backend

```bash
cd backend
npm install
npm run seed:admin -- --name="Admin User" --email="admin@flashads.io" --password="StrongPassword123!"
npm run dev
```

### Frontend (Repository Root)

```bash
npm install
npm run dev
```

- Admin Dashboard: `http://localhost:5173`
- Player Setup Preview: `http://localhost:5173/player/setup`
- Backend Health Check: `http://localhost:5000/api/v1/health`

---

## 3. Flows

### Admin Authentication Flow
1. Admin accounts are provisioned via `npm run seed:admin` (no public registration endpoint).
2. `POST /api/v1/auth/login` validates credentials and returns a signed JWT.
3. All admin routes require `Authorization: Bearer <token>`.
4. `POST /api/v1/auth/logout` invalidates the active token until expiry.

### Content Upload Flow (Multer + Cloudflare R2 + MongoDB)
1. `POST /api/v1/content/upload` accepts `multipart/form-data` with field `file`.
2. Multer validates MIME type (`png`, `jpg`, `webp`, `gif`, `mp4`, `webm`, `mov`) and max size (100 MB).
3. `storageService.uploadFile()` uploads to Cloudflare R2 under a unique `content/<type>/<uuid>-<safeName>` key.
4. Only metadata (`storageKey`, `fileSize`, `mimeType`, `uploadedBy`) is stored in MongoDB. If DB save fails, the R2 object is cleaned up.
5. `DELETE /api/v1/content/:id` prevents deleting media currently assigned to playlists unless `?force=true` is passed (which safely detaches and re-orders referencing playlists first, then deletes the R2 object and MongoDB record).

### Six-Digit Screen Pairing Flow
1. Admin creates a screen via `POST /api/v1/screens` (or refreshes via `POST /api/v1/screens/:id/generate-code`).
2. Backend generates a unique 6-digit numeric code (`100000–999999`), hashes it with HMAC-SHA256 (`pairingCodeHash`), sets a **10-minute expiration**, and returns the plain 6-digit code once to the admin.
3. Player submits `{ "code": "482910" }` to `POST /api/v1/player/verify-code`.
4. Backend verifies hash, single-use status (`pairingCodeUsed === false`), 10-minute TTL, and attempt limit (max 5 attempts).
5. On success, backend marks `pairingStatus = "verified"`, issues a 32-byte opaque `deviceToken`, and saves `deviceTokenHash` in MongoDB.
6. Player sends periodic `POST /api/v1/player/heartbeat` and fetches `GET /api/v1/player/playlist` using `Authorization: Bearer <deviceToken>`.
7. Revoking (`POST /api/v1/screens/:id/revoke` or `POST /api/v1/player/revoke`) clears `deviceTokenHash` and blocks all player playlist/heartbeat requests (`401`/`403`).

---

## 4. API Reference

### Health
- `GET /api/v1/health`

```json
{
  "success": true,
  "status": "ok",
  "service": "flashads-backend",
  "environment": "development",
  "database": { "connected": true, "state": "connected", "name": "flash_ads" },
  "storage": { "provider": "cloudflare-r2", "configured": true }
}
```

### Auth
- `POST /api/v1/auth/login`
  - Body: `{ "email": "admin@flashads.io", "password": "StrongPassword123!" }`
  - Response `200`: `{ "success": true, "data": { "token": "<jwt>", "admin": { "id": "...", "name": "...", "email": "...", "role": "superadmin" } } }`
- `POST /api/v1/auth/logout` (Bearer JWT)
- `GET /api/v1/auth/me` (Bearer JWT)

### Content
- `POST /api/v1/content/upload` (`multipart/form-data`, `file`)
- `GET /api/v1/content?q=&fileType=all&sort=newest&page=1&limit=50`
- `GET /api/v1/content/:id`
- `PATCH /api/v1/content/:id` — Body: `{ "fileName": "Promo_Banner.jpg" }`
- `DELETE /api/v1/content/:id` (append `?force=true` to detach from playlists before deleting)

### Screens
- `POST /api/v1/screens`
  - Body: `{ "screenName": "Lobby Display", "description": "Ground floor", "orientation": "landscape" }`
  - Response `201`: `{ "success": true, "data": { "screen": { ... }, "verificationCode": { "code": "482910", "expiresAt": "..." } } }`
- `GET /api/v1/screens?q=&deviceStatus=all&pairingStatus=all&sort=name-asc`
- `GET /api/v1/screens/:id`
- `PATCH /api/v1/screens/:id`
- `DELETE /api/v1/screens/:id`
- `POST /api/v1/screens/:id/generate-code`
- `POST /api/v1/screens/:id/revoke`

### Player (Device Endpoints)
- `POST /api/v1/player/verify-code`
  - Body: `{ "code": "482910", "deviceId": "PLAYER-01" }`
  - Response `200`: `{ "success": true, "data": { "screen": { ... }, "deviceCredentials": { "screenId": "...", "deviceId": "PLAYER-01", "deviceToken": "<opaque-token>" } } }`
- `POST /api/v1/player/heartbeat` (`Authorization: Bearer <deviceToken>`)
- `GET /api/v1/player/playlist` (`Authorization: Bearer <deviceToken>`)
- `POST /api/v1/player/revoke` (Admin JWT with `{ "screenId": "..." }` or Player device token)

### Playlists
- `POST /api/v1/playlists` — `{ "name": "Morning Loop", "items": [{ "contentId": "...", "duration": 10 }] }`
- `GET /api/v1/playlists`
- `GET /api/v1/playlists/:id`
- `PATCH /api/v1/playlists/:id`
- `DELETE /api/v1/playlists/:id`
- `POST /api/v1/playlists/:id/items` — `{ "contentId": "...", "duration": 10 }`
- `DELETE /api/v1/playlists/:id/items/:contentId`
- `PATCH /api/v1/playlists/:id/reorder` — `{ "items": [{ "contentId": "...", "order": 1, "duration": 12 }] }`
- `PATCH /api/v1/playlists/:id/assign` — `{ "screenIds": ["..."] }`

### Dashboard Summary
- `GET /api/v1/dashboard/summary`
  - Response `200`: `{ "success": true, "data": { "totalContent": 0, "totalImages": 0, "totalVideos": 0, "totalScreens": 0, "onlineScreens": 0, "offlineScreens": 0, "pairedScreens": 0, "pendingScreens": 0, "revokedScreens": 0, "totalPlaylists": 0 } }`
