# Flash Ads — Render Deployment Guide (Frontend + Backend)

This guide deploys **Flash Ads** on **Render** using two services from the same GitHub repository:

| Service | Render Type | Root Dir | Publish / Start |
| :--- | :--- | :--- | :--- |
| **`flashads-backend`** | Web Service (`node`) | `backend` | `npm start` (`GET /api/v1/health`) |
| **`flashads-frontend`** | Static Site (`static`) | *(repo root)* | `dist/` (SPA rewrite `/*` → `/index.html`) |

Media stays in your existing **private Cloudflare R2** bucket (`R2_PUBLIC_BASE_URL` blank) and data stays in **MongoDB Atlas**.

---

## 0. Prerequisites

Before creating services on Render:

1. **Push your latest code** to GitHub (currently on branch `security/backend-dependency-upgrade`, or merge it into `main` first).
2. **MongoDB Atlas → Network Access:**
   - Render Free/Starter instances use dynamic outbound IPs. Add `0.0.0.0/0` (or add your Render service's static outbound IPs if on a paid plan) so `flashads-backend` can connect.
   - Ensure your `MONGODB_URI` points to your target database (e.g. `.../flash_ads?retryWrites=true&w=majority`).
3. **Cloudflare R2:** Keep your existing private bucket and credentials ready (`CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`). Leave `R2_PUBLIC_BASE_URL` **blank**.
4. **Render Account:** Signed in and connected to GitHub repo `N-i-k-h/flashads`.

> **Security:** Never commit `.env` files or paste real secrets into `render.yaml` or GitHub. Enter all secrets directly in the Render Dashboard.

---

## Option A — Fast Blueprint Deploy (Using `render.yaml`)

This repository includes [render.yaml](../render.yaml) at the root.

1. In Render Dashboard, click **New + → Blueprint**.
2. Connect `N-i-k-h/flashads` and pick branch **`security/backend-dependency-upgrade`** (or `main` if merged).
3. Render automatically detects both services:
   - `flashads-backend`
   - `flashads-frontend`
4. Fill in the prompted `sync: false` values during creation:
   - On **`flashads-backend`**:
     - `MONGODB_URI` — your Atlas connection string
     - `CLIENT_URL` — temporary placeholder until frontend URL is created (update immediately in Step 5), e.g. `https://flashads-frontend.onrender.com`
     - `CLOUDFLARE_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`
     - Leave `PASSWORD_RESET_WEBHOOK_URL` and `PASSWORD_RESET_WEBHOOK_SECRET` blank if you don't use an email webhook yet (forgot-password will safely return `503` and you can use the CLI reset script).
   - On **`flashads-frontend`**:
     - `VITE_API_BASE_URL` — set to `https://<your-actual-backend-url>.onrender.com/api/v1` (no trailing slash).
   - `JWT_SECRET` and `TOKEN_HASH_PEPPER` are auto-generated securely by Render (`generateValue: true`).
5. **After both services are created**, verify their **exact assigned URLs** in Render:
   - Copy the exact **backend URL** → set `flashads-frontend` env var **`VITE_API_BASE_URL`** = `https://<backend-url>/api/v1` → click **Manual Deploy → Clear build cache & deploy** (Vite bakes `VITE_API_BASE_URL` at build time!).
   - Copy the exact **frontend URL** → set `flashads-backend` env var **`CLIENT_URL`** = `https://<frontend-url>` (no trailing slash) → Render redeploys automatically.

---

## Option B — Manual Deploy (Step by Step)

Use this if you prefer creating each service manually without Blueprints.

### Step 1 — Deploy Backend (`flashads-backend`)

1. Render Dashboard → **New + → Web Service**.
2. Select repository **`N-i-k-h/flashads`**.
3. Configure:
   - **Name:** `flashads-backend`
   - **Branch:** `security/backend-dependency-upgrade` (or `main`)
   - **Region:** Closest to your MongoDB Atlas region & users
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Build Command:** `npm ci --omit=dev`
   - **Start Command:** `npm start`
   - **Instance Type:** `Free` (or `Starter` to avoid idle sleep)
4. Click **Advanced** → set **Health Check Path:** `/api/v1/health`.
5. Add **Environment Variables**:

| Key | Value |
| :--- | :--- |
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `TRUST_PROXY` | `1` |
| `MONGODB_URI` | *(your MongoDB Atlas URI)* |
| `JWT_SECRET` | *(generate ≥ 32 random chars: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)* |
| `TOKEN_HASH_PEPPER` | *(different ≥ 32 random chars)* |
| `JWT_ISSUER` | `flashads-api` |
| `JWT_AUDIENCE` | `flashads-admin` |
| `JWT_ACCESS_EXPIRES_IN` | `15m` |
| `REFRESH_TOKEN_TTL_DAYS` | `7` |
| `COOKIE_SECURE` | `true` |
| `COOKIE_SAME_SITE` | `none` |
| `CLIENT_URL` | `https://flashads-frontend.onrender.com` *(update to exact frontend URL once Step 2 finishes — comma-separate multiple exact HTTPS origins if needed, no trailing slashes)* |
| `MAX_FAILED_LOGINS` | `5` |
| `ACCOUNT_LOCK_MINUTES` | `15` |
| `PASSWORD_RESET_TTL_MINUTES` | `30` |
| `MAX_UPLOAD_SIZE_MB` | `100` |
| `MAX_CONCURRENT_UPLOADS` | `1` *(safer on 512 MB Free RAM; use `2` on larger plans)* |
| `R2_SIGNED_URL_TTL_SECONDS` | `900` |
| `CLOUDFLARE_ACCOUNT_ID` | *(your Cloudflare Account ID)* |
| `R2_ACCESS_KEY_ID` | *(your R2 Access Key ID)* |
| `R2_SECRET_ACCESS_KEY` | *(your R2 Secret Access Key)* |
| `R2_BUCKET_NAME` | `flash-ads-media` |
| `R2_PUBLIC_BASE_URL` | *(leave blank to keep bucket private)* |

6. Click **Create Web Service** and wait until the deploy shows **Live**.
7. Test `https://<your-backend>.onrender.com/api/v1/health` in your browser — confirm:
   - `"success": true`
   - `"database": { "connected": true, ... }`
   - `"storage": { "provider": "cloudflare-r2", "configured": true }`

---

### Step 2 — Deploy Frontend (`flashads-frontend`)

1. Render Dashboard → **New + → Static Site**.
2. Select repository **`N-i-k-h/flashads`**.
3. Configure:
   - **Name:** `flashads-frontend`
   - **Branch:** `security/backend-dependency-upgrade` (or `main`)
   - **Root Directory:** *(leave blank — repo root)*
   - **Build Command:** `npm ci && npm run build`
   - **Publish Directory:** `dist`
4. Add **Environment Variables**:

| Key | Value |
| :--- | :--- |
| `NODE_VERSION` | `22` |
| `VITE_API_BASE_URL` | `https://<your-backend>.onrender.com/api/v1` *(exact backend HTTPS URL, no trailing slash)* |

   > Production builds intentionally fail if `VITE_API_BASE_URL` is missing, HTTP, localhost, or a placeholder domain.

5. Click **Create Static Site**.
6. After creation, open **Redirects/Rewrites** in `flashads-frontend` and add:
   - **Source:** `/*`
   - **Destination:** `/index.html`
   - **Action:** `Rewrite`
   *(Prevents 404 errors when refreshing routes like `/screens`, `/playlists`, `/content`, or `/login`.)*
7. Go back to **`flashads-backend` → Environment**, double-check **`CLIENT_URL`** equals the exact frontend URL (e.g. `https://flashads-frontend.onrender.com`), and save so the backend reloads CORS settings.

---

## Step 3 — Create Initial Admin Account

Render **Free** Web Services do not provide interactive Shell access. Run the seed script from your local machine against the same MongoDB Atlas database:

```bash
cd backend
npm run seed:admin -- --name="Admin User" --email="admin@yourdomain.com" --password="YourStrongPassword123!"
```

*(On paid Render plans, you can alternatively run the same command in Render's **Shell** tab.)*

---

## Step 4 — Verification Checklist

After both services are **Live**:

1. Open `https://<your-backend>.onrender.com/api/v1/health` → HTTP `200`, `database.connected: true`, `storage.configured: true`.
2. Open `https://<your-frontend>.onrender.com/login` → sign in with your seeded admin account.
3. Refresh `/screens` and `/playlists` directly (`F5`) → confirm SPA rewrite serves the dashboard (no 404).
4. Create a test screen → confirm a 6-digit pairing code appears (`POST`, checks CORS + CSRF).
5. Upload a small image & short video → confirm private R2 upload succeeds, video duration auto-detects, and playback preview works.
6. Test deleting the test content and test screen cleanly.

---

## Step 5 — Point the Android Player at Render

Debug APKs use `http://10.0.2.2:5000/api/v1` (local emulator). For production devices/TVs connected to your Render backend, build a signed release APK with:

```text
FLASHADS_PROD_API_URL=https://<your-backend>.onrender.com/api/v1
```

Follow [ANDROID_RELEASE_GUIDE.md](ANDROID_RELEASE_GUIDE.md) for keystore setup and release signing.

---

## Important Render Caveats & Troubleshooting

### 1. Same-Origin Cookies on `*.onrender.com` (Incognito, Safari, Brave, Firefox)
Because `onrender.com` is on the Public Suffix List, `flashads-fe.onrender.com` and `flashads-be.onrender.com` are treated as **cross-site**. Chrome Incognito, iPhone Safari, Brave, and Firefox Strict block third-party cookies even with `SameSite=None; Secure`, causing `401` + `"Refresh token missing."` right after login.

**Fix (works on `*.onrender.com` with zero custom domain, keeps full HTTP-only cookie security):**
1. On **`flashads-fe` → Redirects/Rewrites**, add this rule **above** `/*` → `/index.html`:
   - **Source:** `/api/v1/*`
   - **Destination:** `https://<your-backend>.onrender.com/api/v1/*`
   - **Action:** `Rewrite`
2. On **`flashads-fe` → Environment**, change `VITE_API_BASE_URL` to `/api/v1` and trigger **Manual Deploy → Clear build cache & deploy**.
3. On **`flashads-be` → Environment**, change `COOKIE_SAME_SITE` to `lax` (keep `COOKIE_SECURE=true` and `CLIENT_URL=https://<your-frontend>.onrender.com`).

**Alternative (best for 100 MB video uploads):** Attach custom subdomains on one domain you own (`admin.yourdomain.com` → Static Site and `api.yourdomain.com` → Backend Web Service) so cookies become **first-party** while large uploads still go straight to the Node service.

### 2. Free-Tier Cold Starts
- Render Free Web Services sleep after ~15 minutes of inactivity and take ~30–50 seconds to wake on the next request.
- Android Players handle transient timeouts gracefully (offline playback continues from SQLite cache + local storage), and the Admin Dashboard shows the loader without logging you out.
- Upgrade `flashads-backend` to **Starter** (always-on) for live commercial signage deployments.

### 3. Common Startup Errors

| Error in Render Logs | Fix |
| :--- | :--- |
| `No open ports detected` | Ensure `HOST=0.0.0.0` (auto-applied when `RENDER=true` or set explicitly in Env Vars). |
| `In production, JWT_SECRET must be...` | Ensure `JWT_SECRET` and `TOKEN_HASH_PEPPER` are ≥ 32 random characters and distinct. |
| `In production, CLIENT_URL origin must use HTTPS` | Use `https://...` with no `*` and no trailing slash. |
| `COOKIE_SAME_SITE=none requires COOKIE_SECURE=true` | Set both `COOKIE_SAME_SITE=none` and `COOKIE_SECURE=true`. |
| `ServerSelectionTimeoutError` / Mongo timeout | Add `0.0.0.0/0` (or Render outbound IPs) to **MongoDB Atlas → Network Access** and double-check URL-encoded password in `MONGODB_URI`. |
| `Origin ... not allowed by CORS` | Match `CLIENT_URL` exactly to your browser origin URL (scheme + host, no path). |
| Frontend build fails: `Missing VITE_API_BASE_URL` | Add `VITE_API_BASE_URL=https://<backend>.onrender.com/api/v1` in Static Site env vars and trigger **Clear build cache & deploy**. |

### 4. Password Reset Emails & Maintenance
- `POST /api/v1/auth/forgot-password` returns `503 EMAIL_DELIVERY_NOT_CONFIGURED` until `PASSWORD_RESET_WEBHOOK_URL` (HTTPS) and `PASSWORD_RESET_WEBHOOK_SECRET` are configured.
- To generate a one-time reset token without a webhook, run locally against Atlas:
  ```bash
  cd backend
  node src/scripts/createPasswordReset.js --email="admin@yourdomain.com"
  ```
- Remember to keep `R2_PUBLIC_BASE_URL` empty and plan MongoDB Atlas / R2 credential rotation by the account owner before full production cutover.
