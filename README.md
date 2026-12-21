<div align="center">

<img src="public/flash-ads-logo.png" alt="Flash Ads" width="240" />

<h1>Flash Ads — Digital Signage Platform</h1>

<p>
  End-to-end digital signage management and offline-first playback for <strong>Android Phones</strong>, <strong>Android TVs</strong>, and <strong>commercial displays</strong>.
</p>

<p>
  <strong>React 19 + TypeScript + Vite</strong> &nbsp;·&nbsp;
  <strong>Node.js + Express + MongoDB Atlas</strong> &nbsp;·&nbsp;
  <strong>Cloudflare R2 (Private)</strong> &nbsp;·&nbsp;
  <strong>React Native 0.79 + Kotlin</strong>
</p>

<p>
  <a href="https://github.com/N-i-k-h/flashads">Repository</a> &nbsp;·&nbsp;
  <a href="#visual-showcase">Screenshots</a> &nbsp;·&nbsp;
  <a href="#authentication--security-architecture">Auth &amp; Security</a> &nbsp;·&nbsp;
  <a href="#api-reference">API Reference</a> &nbsp;·&nbsp;
  <a href="docs/DEPLOYMENT_HOSTINGER_VPS.md">VPS Deployment</a> &nbsp;·&nbsp;
  <a href="docs/ANDROID_RELEASE_GUIDE.md">Android Release</a>
</p>

</div>

---

## Overview

**Flash Ads** is a full-stack digital signage platform designed to manage screens, upload high-resolution image and video advertisements to private object storage, organize playlists with accurate automatic video durations, and deliver reliable, offline-capable playback to Android Phone and Android TV devices.

It consists of three integrated applications in a single repository:

| Component | Location | Stack | Purpose |
| :--- | :--- | :--- | :--- |
| **Admin Web Dashboard** | `src/` (root) | React 19, TypeScript, Vite 8, Tailwind CSS, React Router 7, `@dnd-kit`, Recharts, Axios | Manage screens, upload media, build playlists, monitor online/offline status, and pair displays |
| **Backend API** | `backend/` | Node.js ≥ 20.19 (ESM), Express 4, Mongoose 9, Zod 4, AWS SDK v3 (R2), Helmet, Multer | Auth, RBAC, CSRF, device pairing, signed R2 URLs, video duration extraction, heartbeat, rate limiting |
| **Android Player** | `player/` | React Native 0.79.7, TypeScript, Kotlin native modules, Android Keystore, SQLite WAL, `react-native-video` | Six-digit pairing, D-pad TV keypad, offline caching, atomic playlist sync, full-screen playback |

---

## Visual Showcase

Verified captures from the Flash Ads Android Phone and Android TV player builds running the official **FA** brand identity (`#F36B32` orange & `#FFFFFF` white):

<table>
  <tr>
    <th align="center">Android Phone — Splash</th>
    <th align="center">Android Phone — Startup Check</th>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/phone-splash.png" alt="Flash Ads Android Phone Splash Screen" width="240" />
      <br />
      <sub>Branded FA monogram launch screen</sub>
    </td>
    <td align="center">
      <img src="docs/images/phone-boot.png" alt="Flash Ads Android Phone Startup Verification" width="240" />
      <br />
      <sub>Keystore credential &amp; local SQLite manifest check</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <th align="center">Android TV — Pairing Screen (1080p)</th>
    <th align="center">Android TV — Live Full-Screen Playback (1080p)</th>
  </tr>
  <tr>
    <td align="center">
      <img src="docs/images/tv-pairing.png" alt="Flash Ads Android TV Pairing Screen with On-Screen Numeric Keypad" width="440" />
      <br />
      <sub>Six-digit shared input + D-pad focusable numeric keypad</sub>
    </td>
    <td align="center">
      <img src="docs/images/tv-playback.png" alt="Flash Ads Android TV Full-Screen Video Playback" width="440" />
      <br />
      <sub>Offline-cached 1080p video loop with HUD status overlay</sub>
    </td>
  </tr>
</table>

> **Note:** Web Admin Dashboard screenshots are not bundled yet because live browser automation is not connected in this environment; all dashboard screens share the same `#F36B32` / `#FFF1E9` / `#FFFFFF` design system defined in `src/index.css`.

---

## Key Features

### Admin Web Dashboard (`src/`)
- **Navigation order:** `Screens` → `Content / Library` → `Playlists` (plus Overview Dashboard).
- **Screen-Centric Direct Upload:** Upload images and videos directly from **Screen Details** (`Upload Content` button). Each upload writes once to private Cloudflare R2, creates one `Content` record visible in the central Content Library, and attaches it to that screen's playlist (creating a screen playlist if none exists). If assignment fails after upload, the file stays safely in the library with a **Retry Assignment** action.
- **Screen Management:** Add screens with admin-assigned device category and orientation, generate/refresh expiring six-digit pairing codes, monitor online/offline status with last-seen timestamps, revoke device credentials, and safely delete screens with confirmation modals.
- **Playlist Editor:** Drag-and-drop item reordering (`@dnd-kit`), multi-screen assignment, ordered playback previews (videos advance on `<video onEnded />`), and automatic duration handling:
  - **Images:** Manually editable display duration (`MM:SS` / seconds).
  - **Videos:** Automatically populated from server-extracted media duration and locked **read-only / disabled** (never hardcoded to `15s`).
- **Real-Time Dashboard:** Summary cards (total/online/offline screens, total media, active playlists), status distribution charts (`Recharts`), recent content, recently updated playlists, and backend-backed `ActivityLog`.
- **Resilient UX & Branded Loader:** TV-style `FlashAdsLoader` with `prefers-reduced-motion` support, inline background spinners, non-overlapping visibility-aware polling, request cancellation, and HTTP 429 cooldown handling.

### Backend API (`backend/`)
- **Automatic Video Duration Extraction:** Pure Node.js seek-based binary parser (`backend/src/utils/videoDuration.js`) reads MP4/MOV (`moov`/`mvhd` v0 and v1, including `moov`-after-`mdat`) and WebM (EBML `Info`) headers without loading full videos into RAM. Stores `duration` (rounded seconds), `durationExact` (float seconds), and `durationDetected`. Unparseable videos store `null` instead of a fake `15s` fallback. Manual overrides on video durations are rejected (`400 VIDEO_DURATION_READONLY`).
- **Private Cloudflare R2 Storage:** Uses `@aws-sdk/client-s3` with `region: "auto"`. Keeps `R2_PUBLIC_BASE_URL` blank so objects remain private and serves short-lived presigned GET URLs (`R2_SIGNED_URL_TTL_SECONDS`, default `900s`). Expiring URLs are never stored in MongoDB.
- **Disk-Spooled Safe Uploads:** Streams multipart uploads through `multer.diskStorage` (`os.tmpdir()/flashads-uploads`) with `MAX_CONCURRENT_UPLOADS=2`, 100 MB cap, MIME validation, leading 512-byte magic-byte signature verification (`png`, `jpg`, `webp`, `gif`, `mp4`, `webm`, `mov`), and guaranteed temp-file cleanup.
- **Atomic Safe Deletion:** Detaches playlist references and marks `pending_storage_delete` in MongoDB **before** deleting R2 objects. If R2 deletion fails, the backend responds with a retryable `202` state instead of silently losing track of orphaned files.
- **Schema Validation & Correlation:** Strict Zod v4 request/query validators, ObjectId parameter validation, MongoDB operator sanitization, HPP query normalization, `X-Request-Id` response correlation headers, and secret-scrubbing structured logging (`securityLogger.js`).

### Android Phone & TV Player (`player/`)
- **Dual Input Six-Digit Pairing:** Works simultaneously with physical/USB/Bluetooth keyboards, native mobile numeric keyboards, and an always-visible D-pad focusable on-screen numeric keypad (`1–9`, `Clear`, `0`, `Backspace`, `Connect Screen`) sharing a single code state.
- **Post-Pairing Download Flow:** Shows **Device Connected Successfully** with a **Download Advertisements** button, streams media directly into app-private storage with file-count and percentage progress, verifies downloaded file headers, shows **Download Completed**, and automatically starts full-screen playback.
- **Subsequent Launches:** Skips the download screen when a valid cached playlist and all referenced media files are intact; downloads only missing/corrupted files when online; keeps playing the last complete cached playlist when offline.
- **Offline-First SQLite WAL Manifest:** Custom Kotlin native module (`FlashAdsManifestDbModule.kt`) stores playlist manifests in SQLite with WAL mode (`PRAGMA busy_timeout = 5000`) and verifies magic bytes (`verifyMediaHeader`). New manifests are activated atomically only after all required downloads pass verification; obsolete files are deleted only after confirming they are unreferenced.
- **Stable Background Sync & Heartbeat:** Single session-scoped `setTimeout` schedulers (`30s` heartbeat, `45s` playlist sync), `NetInfo` 2s debounce, `AppState` minimum gaps, HTTP 429 `Retry-After` backoff, and silent background checks that never reset `currentIndex` unless the active playlist actually changes.
- **Signage Display Lifecycle:** Kotlin `FlashAdsDisplay` (`FLAG_KEEP_SCREEN_ON` wake lock, immersive fullscreen, orientation handling) and `BootReceiver.kt` auto-launch support.
- **Release URL Guardrail:** `player/src/config/env.ts` reads `FLASHADS_PROD_API_URL` from Android `BuildConfig` via `FlashAdsEnv` and refuses to run a release build with HTTP, localhost/loopback, or placeholder domains (`yourdomain.com`, `example.com`, etc.).

---

## System Architecture

```mermaid
flowchart LR
    Admin["Admin Browser (React 19 + Vite)"]
    Nginx["Nginx Reverse Proxy (HTTPS + Same-Origin /api/v1)"]
    API["Express 4 API (127.0.0.1:5000)"]
    Mongo[("MongoDB Atlas (flash_ads)")]
    R2[("Cloudflare R2 (Private Bucket)")]
    Phone["Android Phone Player (com.flashads.player)"]
    TV["Android TV Player (1080p + D-pad)"]

    Admin -->|"HTTP-only Cookies + X-CSRF-Token"| Nginx
    Nginx -->|"Static dist/ assets"| Admin
    Nginx -->|"/api/v1 proxy"| API
    API -->|"Mongoose 9 (TLS)"| Mongo
    API -->|"S3 SDK Upload / Delete / Presign"| R2
    Phone -->|"X-Device-Token (Keystore)"| Nginx
    TV -->|"X-Device-Token (Keystore)"| Nginx
    Phone -.->|"Presigned GET (900s TTL)"| R2
    TV -.->|"Presigned GET (900s TTL)"| R2
```

---

## How It Works

1. **Provisioning & Login:** An initial `superadmin` is created via `npm run seed:admin` (there is no public signup route). Admins sign in via HTTP-only JWT cookies with refresh rotation and CSRF protection.
2. **Screen Registration:** Admin adds a screen in **Screens**, assigns its display category and orientation, and receives a one-time six-digit pairing code (valid for 10 minutes).
3. **Device Pairing:** On the Android Phone or TV player, the operator enters the six-digit code (keyboard or on-screen D-pad keypad). The backend atomically verifies and consumes the code and returns an opaque 32-byte `deviceToken`, which the player stores in **Android Keystore**.
4. **Media Upload & Automatic Video Duration:** Admin uploads images or videos either via **Content / Library** or directly inside **Screen Details**. The backend validates file magic bytes on disk, extracts true video length via `videoDuration.js`, uploads to private Cloudflare R2 under a UUID key, and stores metadata in MongoDB.
5. **Playlist Assignment:** Admin adds media to playlists, drags items to reorder, adjusts image durations (video durations remain read-only), and assigns the playlist to one or more screens.
6. **Offline Sync & Caching:** Every `45s` (or on foreground/reconnect), the player calls `GET /api/v1/player/playlist` with its `deviceToken`, receives short-lived presigned R2 URLs, downloads only new/changed files into app-private storage, validates magic bytes, and atomically swaps the active SQLite WAL manifest.
7. **Continuous Playback & Heartbeat:** The player loops images and videos from local disk (immune to Wi-Fi outages), holds `FLAG_KEEP_SCREEN_ON`, and sends a lightweight `POST /api/v1/player/heartbeat` every `30s`.

---

## Authentication & Security Architecture

Flash Ads enforces two completely separate trust domains: **Admin Sessions** and **Player Device Credentials**. Admin JWTs are never sent to Android players, and device tokens cannot access admin endpoints.

### 1. Admin Session Flow (JWT Cookies, Refresh Rotation & CSRF)

```mermaid
sequenceDiagram
    participant Browser as Admin Dashboard
    participant API as Express API
    participant DB as MongoDB Atlas

    Browser->>API: POST /api/v1/auth/login (email, password)
    API->>DB: Verify bcrypt hash & atomic failed-login counter
    DB-->>API: Admin valid (lockout cleared)
    API->>DB: Store hashed RefreshToken
    API-->>Browser: Set-Cookie flashads_access_token (HttpOnly, 15m)<br/>Set-Cookie flashads_refresh_token (HttpOnly, 7d)<br/>Set-Cookie flashads_csrf (readable) + X-CSRF-Token header

    Browser->>API: POST/PATCH/DELETE /api/v1/* (Cookie + X-CSRF-Token)
    API->>API: Verify HS256 JWT (iss, aud, tv) + timingSafeEqual CSRF
    API->>DB: Check RevokedAccessToken (jti) & Admin.tokenVersion
    API-->>Browser: 200 OK (JSON response)

    Browser->>API: POST /api/v1/auth/refresh (on 401, deduplicated)
    API->>DB: Rotate RefreshToken atomically
    API-->>Browser: New access, refresh & CSRF cookies
```

#### Admin Auth & Hardening Details
- **JWT Verification:** HS256 signed with `JWT_SECRET` (production requires ≥ 32 chars and rejects placeholders), verified with `issuer` (`flashads-api`), `audience` (`flashads-admin`), `jti` blacklist lookup (`RevokedAccessToken`), and `tokenVersion` (`tv`) invalidation against `Admin`.
- **Cookies & Split-Subdomain Support:** `flashads_access_token` (HTTP-only, `15m` default), `flashads_refresh_token` (HTTP-only, `7d` default), and `flashads_csrf` (double-submit cookie). The backend also accepts `Authorization: Bearer <token>` and exposes `X-CSRF-Token` for cross-subdomain deployments (same-origin Nginx `/api/v1` proxy is recommended).
- **CSRF Protection (`csrfProtection`):** Enforced on mutating requests (`POST`, `PATCH`, `DELETE`) whenever the `flashads_access_token` cookie is present, compared in constant time via `crypto.timingSafeEqual`.
- **Atomic Account Lockout:** Tracks failed logins atomically (`MAX_FAILED_LOGINS=5`, `ACCOUNT_LOCK_MINUTES=15`) and returns `423 ACCOUNT_LOCKED` during cooldown.
- **Password Reset:** Single-use expiring hashed tokens (`PasswordResetToken`, `PASSWORD_RESET_TTL_MINUTES=30`). When no webhook is configured, the API honestly returns `503 EMAIL_DELIVERY_NOT_CONFIGURED` (operators can generate a reset link via `backend/src/scripts/createPasswordReset.js`). When configured, delivery uses an SSRF-blocked HTTPS webhook signed with timestamped HMAC (`PASSWORD_RESET_WEBHOOK_SECRET`).
- **RBAC & Resource Ownership:** `requireRole(...)` and `assertResourceOwnership()` (`superadmin` has full scope; `admin` is scoped to owned resources).

### 2. Device Pairing & Keystore Auth Flow (Grace-Window Rotation)

```mermaid
sequenceDiagram
    participant Admin as Admin Dashboard
    participant API as Express API
    participant DB as MongoDB Atlas
    participant Player as Android Player (Keystore)

    Admin->>API: POST /api/v1/screens (or /generate-code)
    API->>DB: Store HMAC pairingCodeHash (10m TTL, max 5 attempts)
    API-->>Admin: Plain 6-digit code (shown once)

    Player->>API: POST /api/v1/player/verify-code (code, deviceId)
    API->>DB: Atomic findOneAndUpdate check & consume code
    API->>DB: Save HMAC deviceTokenHash, clear pairingCodeHash
    API-->>Player: 32-byte opaque deviceToken + screen metadata
    Player->>Player: Persist deviceToken in Android Keystore

    Player->>API: GET /api/v1/player/playlist (X-Device-Token)
    API-->>Player: Playlist + short-lived R2 presigned URLs (900s)

    Note over Player,API: 24h Token Rotation with Idempotent Recovery
    Player->>Player: Save pendingRotationKey + old token in Keystore
    Player->>API: POST /api/v1/player/rotate-token (X-Rotation-Idempotency-Key)
    API->>DB: Rotate hash, keep previousDeviceTokenHash (5m grace)
    API-->>Player: New 32-byte deviceToken
    Player->>Player: Commit new token & clear pending rotation state
```

#### Device Auth & Storage Details
- **Pairing Code Hardening:** Cryptographically random 6-digit code, stored only as HMAC-SHA256 hash (`pairingCodeHash`) using `TOKEN_HASH_PEPPER`. Single-use (`pairingCodeUsed`), 10-minute TTL (`PAIRING_CODE_TTL_MS`), max 5 attempts (`MAX_PAIRING_ATTEMPTS`). Atomic `findOneAndUpdate` prevents concurrent replay races.
- **Android Keystore Storage:** Device tokens are stored exclusively via `react-native-keychain` (`AES_GCM_NO_AUTH`, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) — never in plain `AsyncStorage` and never logged.
- **Device Revocation:** `requireDeviceAuth` accepts `X-Device-Token` or `Authorization: Bearer <deviceToken>` and blocks `pending` (`403 SCREEN_UNAUTHENTICATED`) and `revoked` (`403 DEVICE_REVOKED`) screens immediately.
- **Captive-Portal / Proxy Safety:** The player never wipes Keystore credentials or cached advertisements on arbitrary HTML/proxy `401`/`403` responses — it only unpairs on explicit backend JSON auth error codes (`DEVICE_UNAUTHORIZED`, `DEVICE_REVOKED`, `SCREEN_REVOKED`, `SCREEN_UNAUTHENTICATED`).
- **Rotation Grace Window:** If a network drop loses a `rotate-token` response, the player retries with the same `X-Rotation-Idempotency-Key` within the 5-minute grace window (`previousDeviceTokenHash`), preventing permanent device lockout.

### 3. Independent Rate-Limit Policies

Configured in `backend/src/middleware/rateLimiters.js` so player heartbeat bursts or media uploads never lock out administrators. All limiters return JSON `429` with `Retry-After` and log a hashed `clientKey` (never tokens, passwords, or cookies):

| Category | Window | Limit | Keyed By |
| :--- | :--- | :--- | :--- |
| `auth_login` | 15 min | 15 | Client IP |
| `auth_refresh` | 15 min | 60 | Client IP |
| `auth_password_reset` | 15 min | 10 | Client IP |
| `auth_me` | 15 min | 180 | Verified `admin._id` (IP fallback) |
| `admin_api` | 5 min | 300 | Verified `admin._id` (IP fallback) |
| `content_upload` | 15 min | 60 (+ max 2 concurrent) | Verified `admin._id` (IP fallback) |
| `sensitive_admin_action` | 15 min | 60 | Verified `admin._id` (IP fallback) |
| `player_verify_ip` | 15 min | 30 | Client IP |
| `player_verify_target` | 15 min | 8 | Client IP + hashed code |
| `player_heartbeat` | 1 min | 30 (120 IP fallback) | Hashed `X-Device-Token` |
| `player_playlist` | 1 min | 30 (120 IP fallback) | Hashed `X-Device-Token` |
| `player_rotate_token` | 15 min | 20 (60 IP fallback) | Hashed `X-Device-Token` |

> Default `express-rate-limit` storage is in-memory per Node process. For multi-instance horizontal scaling, attach a shared Redis store (such as `rate-limit-redis`).

### 4. Additional Security Controls
- **HTTP Headers & CORS:** `helmet` CSP (`defaultSrc 'self'`, `objectSrc 'none'`, `frameAncestors 'none'`) + production HSTS (1 year, `includeSubDomains`). Strict `CLIENT_URL` HTTPS origin allowlist (wildcards rejected in production). `trust proxy` enabled when `TRUST_PROXY=1` or `NODE_ENV=production`.
- **Body & Input Sanitization:** `express.json({ limit: '512kb' })`, `normalizeQueryParams` (HPP), `sanitizeMongoInput` (strips `$`/dotted keys), and Zod v4 strict validation.
- **Secret-Scrubbing Logger:** `backend/src/utils/securityLogger.js` redacts passwords, JWTs, bearer headers, URIs, cookies, and API keys from logs.
- **Production Startup Guard:** `backend/src/config/env.js` refuses to boot in `production` if `JWT_SECRET` / `TOKEN_HASH_PEPPER` are weak/short, `CLIENT_URL` uses HTTP or `*`, `COOKIE_SECURE=false`, or `PASSWORD_RESET_WEBHOOK_URL` is non-HTTPS.

---

## Repository Structure

```text
ablesign/
├── src/                          # Admin Web Dashboard (React 19 + TypeScript + Vite)
│   ├── components/               # layout/Navbar, dialogs/PairingModal, ui/FlashAdsLoader, etc.
│   ├── context/                  # AuthContext, AppContext (coordinated polling & session state)
│   ├── features/                 # auth, dashboard, screens, content, playlists, player, legal
│   ├── services/                 # api.ts (Axios + 429 cooldown + CSRF), domain service modules
│   ├── utils/                    # formatDuration.ts
│   └── __tests__/                # Vitest + Testing Library suites (7 files)
├── backend/                      # Express 4 + MongoDB + Cloudflare R2 API
│   ├── src/
│   │   ├── config/               # env.js, db.js, cloudflare.js
│   │   ├── controllers/          # auth, content, screen, playlist, dashboard, player
│   │   ├── middleware/           # auth, deviceAuth, security, rateLimiters, upload, validate, error
│   │   ├── models/               # Admin, Content, Screen, Playlist, ActivityLog, RefreshToken,
│   │   │                         # RevokedAccessToken, PasswordResetToken
│   │   ├── routes/               # /api/v1 route modules
│   │   ├── scripts/              # seedAdmin.js, backfillVideoDurations.js, createPasswordReset.js
│   │   ├── services/             # pairingService.js, storageService.js
│   │   ├── utils/                # videoDuration.js, fileSignature.js, hashToken.js, securityLogger.js
│   │   └── validators/           # Zod v4 schemas
│   └── tests/                    # node:test + Supertest suites (5 files, isolated flash_ads_test DB)
├── player/                       # React Native 0.79.7 Android Phone & TV Player
│   ├── src/
│   │   ├── assets/brand/         # Official FA monogram logos & marks
│   │   ├── components/           # FlashAdsHeader
│   │   ├── config/env.ts         # BuildConfig URL resolution & release HTTPS validation
│   │   ├── screens/              # PairingScreen, PairingSuccessScreen, AuthenticatedReadyScreen, PlaybackScreen
│   │   ├── services/             # secureStorage, playerApi, playlistSync, mediaCache, manifestStore,
│   │   │                         # deviceDetection, displayControl
│   │   └── theme/colors.ts       # #F36B32 / #FFF1E9 / #FFFFFF tokens
│   ├── android/app/src/main/java/com/flashads/player/
│   │   ├── MainActivity.kt       # Display flags & lifecycle
│   │   ├── FlashAdsEnvPackage.kt # Exposes BuildConfig API URL & debug flag
│   │   ├── FlashAdsManifestDbModule.kt # SQLite WAL manifest store & magic-byte verifier
│   │   └── BootReceiver.kt       # Boot auto-start receiver
│   └── __tests__/                # Jest suites (App, offlineCache, stability)
├── deploy/                       # nginx.flashads.conf, ecosystem.config.cjs (PM2)
├── docs/
│   ├── images/                   # Verified Phone & TV screenshots referenced in this README
│   ├── DEPLOYMENT_HOSTINGER_VPS.md
│   └── ANDROID_RELEASE_GUIDE.md
├── public/                       # Web favicon, apple-touch-icon, SVG & PNG FA logos
├── .env.example                  # Frontend dev template
└── .env.production.example       # Frontend production template (same-origin /api/v1)
```

---

## Environment Variables

> Never commit `.env`, `.env.production`, keystores, signing passwords, or real credentials. Only variable names and safe placeholders are listed below.

### Frontend (`/.env` & `/.env.production`)

| Variable | Example | Description |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `http://localhost:5000/api/v1` (dev)<br/>`/api/v1` (prod recommended) | Backend API base URL. Production builds require an explicit valid URL (no silent localhost fallback). |

### Backend (`/backend/.env`)

| Group | Variables | Notes |
| :--- | :--- | :--- |
| **Server** | `PORT`, `HOST`, `NODE_ENV`, `TRUST_PROXY` | Default `PORT=5000`, `HOST=127.0.0.1` (behind Nginx). Set `TRUST_PROXY=1` behind a reverse proxy. |
| **Database** | `MONGODB_URI`, `MONGODB_TEST_DB_NAME`, `DNS_SERVERS` | Tests use isolated `flash_ads_test` (never production DB). |
| **JWT & Tokens** | `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_ACCESS_EXPIRES_IN`, `REFRESH_TOKEN_TTL_DAYS`, `TOKEN_HASH_PEPPER` | Production requires distinct `JWT_SECRET` & `TOKEN_HASH_PEPPER` (≥ 32 random chars each). |
| **Cookies & CORS** | `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `CLIENT_URL` | `CLIENT_URL` takes comma-separated exact HTTPS origins in production (no `*`). |
| **Lockout & Reset** | `MAX_FAILED_LOGINS`, `ACCOUNT_LOCK_MINUTES`, `PASSWORD_RESET_TTL_MINUTES`, `PASSWORD_RESET_WEBHOOK_URL`, `PASSWORD_RESET_WEBHOOK_SECRET` | Webhook must use HTTPS in production; blank returns `503 EMAIL_DELIVERY_NOT_CONFIGURED`. |
| **Uploads & R2** | `MAX_UPLOAD_SIZE_MB`, `MAX_CONCURRENT_UPLOADS`, `R2_SIGNED_URL_TTL_SECONDS`, `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_BASE_URL` | Keep `R2_PUBLIC_BASE_URL` blank to keep the Cloudflare R2 bucket private. |

### Android Release Build

Set `FLASHADS_PROD_API_URL=https://your-api-domain/api/v1` and signing properties following [docs/ANDROID_RELEASE_GUIDE.md](docs/ANDROID_RELEASE_GUIDE.md). Debug builds automatically target `http://10.0.2.2:5000/api/v1` on Android emulators.

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js** `>= 20.19.0` and `npm`
- **MongoDB Atlas** cluster (or local MongoDB instance)
- **Cloudflare R2** private bucket & API token (Object Read & Write)
- **Android Studio** + SDK 35 + JDK 17 (for building/running `player/`)

### 1. Start the Backend API

```bash
cd backend
cp .env.example .env      # Fill in MONGODB_URI, JWT_SECRET, TOKEN_HASH_PEPPER, and R2 vars
npm install
npm run seed:admin -- --name="Admin User" --email="admin@example.com" --password="ChangeMe123!"
npm run dev
```

Verify health: `GET http://127.0.0.1:5000/api/v1/health`

### 2. Start the Admin Web Dashboard

From the repository root:

```bash
cp .env.example .env      # Sets VITE_API_BASE_URL=http://localhost:5000/api/v1
npm install
npm run dev
```

Open `http://localhost:5173`.

### 3. Run or Build the Android Player

```bash
cd player
npm install
npx react-native start --reset-cache
```

In a second terminal (with an Android emulator or device attached):

```bash
cd player
npx react-native run-android
```

To build a standalone debug APK:

```bash
cd player/android
./gradlew assembleDebug    # On Windows: .\gradlew.bat assembleDebug
```

Output: `player/android/app/build/outputs/apk/debug/app-debug.apk` (package `com.flashads.player`, `versionName 1.0`, `minSdk 24`, `targetSdk 35`).

> For signed production APKs, see [docs/ANDROID_RELEASE_GUIDE.md](docs/ANDROID_RELEASE_GUIDE.md).

---

## API Reference

All endpoints are prefixed with `/api/v1`.

### Health
| Method | Route | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Database connectivity, environment, and R2 configuration status (no secrets). |

### Authentication (`/auth`)
| Method | Route | Auth | Limiter | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/auth/login` | Public | `auth_login` | Authenticate admin, issue HTTP-only access/refresh cookies & CSRF token. |
| `POST` | `/auth/refresh` | Refresh Cookie | `auth_refresh` | Rotate refresh token and issue fresh session cookies. |
| `POST` | `/auth/forgot-password` | Public | `auth_password_reset` | Request reset token via configured HMAC webhook (`503` if unset). |
| `POST` | `/auth/reset-password` | Public | `auth_password_reset` | Consume single-use reset token and update password. |
| `POST` | `/auth/logout` | Admin + CSRF | — | Revoke active access token `jti` and refresh token; clear cookies. |
| `GET` | `/auth/me` | Admin | `auth_me` | Return active admin profile. |
| `PATCH` | `/auth/me` | Admin + CSRF | `auth_me` | Update active admin profile / password. |

### Content (`/content`)
| Method | Route | Auth | Limiter | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/content/upload` | Admin + CSRF | `content_upload` | Disk-spooled single image/video upload to R2 + magic-byte check + video duration extraction. |
| `GET` | `/content` | Admin | `admin_api` | List/filter/sort/paginate content with short-lived signed preview URLs. |
| `GET` | `/content/:id` | Admin | `admin_api` | Retrieve single content record with signed URL. |
| `PATCH` | `/content/:id` | Admin + CSRF | `admin_api` | Rename content or update metadata (video duration is read-only). |
| `DELETE` | `/content/:id` | Admin + CSRF | `sensitive_admin_action` | Safe deletion (`?force=true` detaches playlist refs first; `202` retryable on R2 failure). |

### Screens (`/screens`)
| Method | Route | Auth | Limiter | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/screens` | Admin + CSRF | `admin_api` | Create screen and issue initial 6-digit pairing code (10m TTL). |
| `GET` | `/screens` | Admin | `admin_api` | List/search/filter/sort screens and online/offline status. |
| `GET` | `/screens/:id` | Admin | `admin_api` | Get screen details, assigned playlist, and status. |
| `PATCH` | `/screens/:id` | Admin + CSRF | `admin_api` | Update screen metadata, category, or orientation. |
| `DELETE` | `/screens/:id` | Admin + CSRF | `sensitive_admin_action` | Delete screen, revoke credentials, invalidate codes, clean playlist refs. |
| `POST` | `/screens/:id/generate-code` | Admin + CSRF | `sensitive_admin_action` | Generate fresh 6-digit pairing code. |
| `POST` | `/screens/:id/revoke` | Admin + CSRF | `sensitive_admin_action` | Revoke active device token and disconnect screen. |

### Playlists (`/playlists`)
| Method | Route | Auth | Limiter | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/playlists` | Admin + CSRF | `admin_api` | Create playlist (video durations enforced from `Content.duration`). |
| `GET` | `/playlists` | Admin | `admin_api` | List all playlists with item counts and assigned screens. |
| `GET` | `/playlists/:id` | Admin | `admin_api` | Get playlist details and ordered media items. |
| `PATCH` | `/playlists/:id` | Admin + CSRF | `admin_api` | Update playlist name/items. |
| `DELETE` | `/playlists/:id` | Admin + CSRF | `sensitive_admin_action` | Delete playlist (`?force=true` clears screen assignments safely). |
| `POST` | `/playlists/:id/items` | Admin + CSRF | `admin_api` | Append content item to playlist. |
| `DELETE` | `/playlists/:id/items/:contentId` | Admin + CSRF | `admin_api` | Remove item from playlist (keeps central Content Library record & R2 object). |
| `PATCH` | `/playlists/:id/reorder` | Admin + CSRF | `admin_api` | Persist drag-and-drop order and image durations. |
| `PATCH` | `/playlists/:id/assign` | Admin + CSRF | `admin_api` | Atomically assign playlist across one or more screens. |

### Dashboard (`/dashboard`)
| Method | Route | Auth | Limiter | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/dashboard/summary` | Admin | `admin_api` | Live counts, screen status distribution, recent media/playlists, and `ActivityLog`. |

### Player (`/player`)
| Method | Route | Auth | Limiter | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/player/verify-code` | Public | `player_verify_ip` + `player_verify_target` | Atomically verify 6-digit code and issue opaque `deviceToken`. |
| `POST` | `/player/heartbeat` | Device Token | `player_heartbeat` | Record screen liveness, runtime metadata, and playback health. |
| `POST` | `/player/rotate-token` | Device Token | `player_rotate_token` | Rotate `deviceToken` with 5-minute idempotent recovery window. |
| `GET` | `/player/playlist` | Device Token | `player_playlist` | Fetch assigned playlist with refreshed presigned R2 URLs. |
| `POST` | `/player/revoke` | Admin (+ CSRF) or Device | `sensitive_admin_action` | Revoke screen credentials from either the admin console or the player. |

---

## Maintenance Scripts

Run from `backend/`:

| Script | Command | Purpose |
| :--- | :--- | :--- |
| `seedAdmin.js` | `npm run seed:admin -- --name="..." --email="..." --password="..."` | Provision the initial `superadmin` (or update credentials explicitly). |
| `backfillVideoDurations.js` | `node src/scripts/backfillVideoDurations.js` | Re-extract accurate durations from stored R2 videos and update referencing playlists. |
| `createPasswordReset.js` | `node src/scripts/createPasswordReset.js --email="..."` | Generate a CLI single-use password reset token when no email webhook is configured. |

---

## Testing & Verification Status

Latest verified suite results across all three packages:

| Package | Command | Result |
| :--- | :--- | :--- |
| **Backend API** (`flash_ads_test` DB) | `npm --prefix backend test` | **5/5 suites, 33/33 passed** |
| **Admin Dashboard (Vitest)** | `npm test` | **7/7 files, 18/18 passed** |
| **Admin Dashboard (Lint)** | `npm run lint` | **0 errors** (2 pre-existing `react(purity)` warnings on `ScreenDetailPage.tsx`) |
| **Admin Dashboard (Build)** | `VITE_API_BASE_URL=/api/v1 npm run build` | **Passed** |
| **Android Player (TypeScript)** | `npx --prefix player tsc --noEmit -p player/tsconfig.json` | **0 errors** |
| **Android Player (ESLint)** | `npm --prefix player run lint` | **0 errors, 0 warnings** |
| **Android Player (Jest)** | `npm --prefix player test -- --watchAll=false` | **3/3 suites, 20/20 passed** |
| **Android Debug APK** | `player/android/gradlew.bat assembleDebug` | **BUILD SUCCESSFUL** (`com.flashads.player`, verified live on `FlashAds_TV_1080p`) |

> **Still pending before full production cutover:** real Hostinger VPS staging cutover, physical Android TV hardware soak testing, signed release keystore generation, and MongoDB/Cloudflare R2 credential rotation by the account owner.

---

## Deployment & Release Documentation

- **Render Cloud Deployment (Frontend + Backend):** [docs/DEPLOYMENT_RENDER.md](docs/DEPLOYMENT_RENDER.md) + Blueprint [render.yaml](render.yaml)
- **Hostinger VPS (Ubuntu + Nginx + PM2 + HTTPS):** [docs/DEPLOYMENT_HOSTINGER_VPS.md](docs/DEPLOYMENT_HOSTINGER_VPS.md)
- **Nginx Reverse Proxy Template:** [deploy/nginx.flashads.conf](deploy/nginx.flashads.conf)
- **PM2 Process Config:** [deploy/ecosystem.config.cjs](deploy/ecosystem.config.cjs)
- **Backend Security Checklist:** [backend/DEPLOYMENT_SECURITY.md](backend/DEPLOYMENT_SECURITY.md)
- **Backend Module Guide:** [backend/README.md](backend/README.md)
- **Android Signed Release APK Guide:** [docs/ANDROID_RELEASE_GUIDE.md](docs/ANDROID_RELEASE_GUIDE.md)

---

## Security Notice

- Rotate any credentials exposed outside version control (such as MongoDB Atlas database passwords or Cloudflare R2 API tokens) via the account owner before production cutover.
- Never place backend secrets or Cloudflare R2 credentials in frontend `VITE_*` variables or Android client code.
- Always keep `R2_PUBLIC_BASE_URL` blank so media remains served exclusively via short-lived presigned URLs.
