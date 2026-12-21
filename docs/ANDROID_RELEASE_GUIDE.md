# Flash Ads Android Player — Signed Release Build & Android TV USB Guide

## 1. Prerequisites
- JDK 17 (`JAVA_HOME` pointing to your Eclipse Adoptium / Temurin 17 installation)
- Android SDK 35 & Build Tools 35.0.0 (`ANDROID_HOME` / `ANDROID_SDK_ROOT`)
- Real production HTTPS API URL (`https://api.your-real-domain.com/api/v1`)

> **Never commit `*.keystore`, `*.jks`, `*.p12`, or `keystore.properties` to Git.** Release builds fail immediately if the keystore file is missing or if `FLASHADS_PROD_API_URL` is missing, non-HTTPS, localhost/loopback, or a placeholder domain (`yourdomain.com`, `example.com`, etc.).

## 2. Generate a Dedicated Release Keystore (one-time)
```powershell
keytool -genkeypair -v -storetype PKCS12 `
  -keystore player/android/app/release.keystore `
  -alias flashads-release `
  -keyalg RSA -keysize 2048 -validity 10000
```
Back up `release.keystore` and its passwords in your secure password manager — losing it prevents future in-place app updates on deployed TVs.

## 3. Configure Release Signing Locally (Gitignored)
Copy `player/android/keystore.properties.example` to `player/android/keystore.properties`:
```properties
storeFile=release.keystore
storePassword=<STRONG_STORE_PASSWORD>
keyAlias=flashads-release
keyPassword=<STRONG_KEY_PASSWORD>
```
Or supply them via CI/environment variables: `FLASHADS_RELEASE_STORE_FILE`, `FLASHADS_RELEASE_STORE_PASSWORD`, `FLASHADS_RELEASE_KEY_ALIAS`, `FLASHADS_RELEASE_KEY_PASSWORD`.

## 4. Bump Version Before Every Release
Update both values in `player/android/app/build.gradle`:
```gradle
defaultConfig {
    applicationId "com.flashads.player"
    versionCode 2        // Increment by 1 for every APK shipped to TVs
    versionName "1.1.0"  // Semantic human-readable release version
}
```
Never ship two different release APKs with the same `versionCode`.

## 5. Build Signed Release APK (ProGuard/R8 Enabled)
```powershell
$env:JAVA_HOME = '<PATH_TO_JDK_17>'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:FLASHADS_PROD_API_URL = 'https://api.your-real-domain.com/api/v1'
cd player\android
.\gradlew.bat assembleRelease --no-daemon
```
Outputs:
- APK: `player/android/app/build/outputs/apk/release/app-release.apk`
- R8/ProGuard de-obfuscation map: `player/android/app/build/outputs/mapping/release/mapping.txt`

> **Archive `mapping.txt` per release** (labeled with `versionCode` and `versionName`) in private artifact storage so future crash stack traces can be de-obfuscated.

## 6. Verify Signature
```powershell
& "$env:ANDROID_HOME\build-tools\35.0.0\apksigner.bat" verify --print-certs `
  player\android\app\build\outputs\apk\release\app-release.apk
```

## 7. Install on Android TV via USB
1. Copy `app-release.apk` to the root of a FAT32/exFAT USB drive.
2. On the Android TV / TV Box, enable **Install unknown apps** for your file manager.
3. Plug in the USB drive, open the file manager, select `app-release.apk`, and install **Flash Ads**.
4. Open **Flash Ads**, enter the 6-digit pairing code from the Admin Dashboard, click **Download Advertisements**, and verify playback starts automatically.
5. Reboot the TV and verify **Flash Ads** auto-starts (if enabled by the TV manufacturer's boot permissions / autostart settings) and resumes offline cached playback cleanly.

## 8. Security & Reliability Checklist
- `debuggable false`, `minifyEnabled true`, `shrinkResources true`, with keep rules in `player/android/app/proguard-rules.pro` (including `FlashAdsDisplayModule` and `BootReceiver`).
- `usesCleartextTraffic="false"` in `src/main/AndroidManifest.xml` (HTTPS enforced in release).
- `allowBackup="false"` prevents Keystore/cache extraction via backup.
- Device credentials stored strictly in Android Keystore (`react-native-keychain`) with automatic 24h token rotation and 5-minute idempotent grace-window recovery (`X-Rotation-Idempotency-Key` on `POST /api/v1/player/rotate-token`).
- Screen wake lock (`FLAG_KEEP_SCREEN_ON`), immersive fullscreen, and assigned orientation are active during playback and released on exit.
- Proxy/WAF HTML `401`/`403` responses never wipe Keystore credentials or offline media cache; only structured backend auth rejections do.
- Zero Cloudflare R2 credentials exist inside the Android player.
