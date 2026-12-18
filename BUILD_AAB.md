# Markaz Sehri — Play Store `.aab` (Trusted Web Activity) Build Guide

This repository is pre-configured as an installable Progressive Web App (`public/manifest.json`, `public/sw.js`, `192x192` & `512x512` `any` + `maskable` icons, and `public/.well-known/assetlinks.json`) with Android Trusted Web Activity (TWA) build scripts so you can compile and upload **`app-release-bundle.aab`** to Google Play Console.

---

## Configuration Summary

| Setting | Value |
| --- | --- |
| **Package ID** | `in.foodbliz.sehri` |
| **Start URL** | `/?app=android` |
| **Display Mode** | `standalone` |
| **Web Manifest** | `/manifest.json` |
| **Service Worker** | `/sw.js` |
| **Asset Links Path** | `/.well-known/assetlinks.json` |

---

## Step 1: Deploy the Web App to HTTPS

Bubblewrap validates the live PWA manifest over HTTPS before packaging `.aab`:

```powershell
npm run build
```

Deploy `dist/` to Vercel, Cloudflare Pages, Netlify, or your HTTPS host (for example `https://<MY_DEPLOYED_DOMAIN>`), and confirm:
1. `https://<MY_DEPLOYED_DOMAIN>/manifest.json` returns `200 OK`.
2. `https://<MY_DEPLOYED_DOMAIN>/.well-known/assetlinks.json` returns `200 OK` (`Content-Type: application/json`).

---

## Step 2: Prerequisites on Windows

1. **Node.js 18+** (`node -v`)
2. **JDK 17** + **Android SDK** (Bubblewrap CLI can automatically download and configure JDK + Android SDK command-line tools on first run if not already installed).
3. Install Bubblewrap CLI (also handled automatically by `scripts/build-aab.ps1`):

```powershell
npm install -g @bubblewrap/cli
```

---

## Step 3: Initialize & Build Signed `app-release-bundle.aab`

Run the included PowerShell helper from the project root:

```powershell
.\scripts\build-aab.ps1 -Domain <MY_DEPLOYED_DOMAIN>
```

Or run the Bubblewrap commands manually inside `android-twa/`:

```powershell
mkdir android-twa
cd android-twa
bubblewrap init --manifest=https://<MY_DEPLOYED_DOMAIN>/manifest.json
bubblewrap build
```

When prompted by `bubblewrap init`:
- **Package ID:** `in.foodbliz.sehri`
- **Start URL:** `/?app=android`
- **Display mode:** `standalone`
- **Signing Key Path / Alias:** `./upload-keystore.jks` / `markaz-sehri`

When `bubblewrap build` finishes, your signed bundle is located at:
- `android-twa/app-release-bundle.aab`
- Keep `android-twa/android.keystore` and its passwords backed up securely! Never commit `.keystore` files to public Git repositories.

---

## Step 4: Remove the Android Chrome URL Bar (`assetlinks.json`)

To open the TWA in true fullscreen standalone mode (no browser address bar):

1. Upload `android-twa/app-release-bundle.aab` to **Google Play Console** (Internal Testing track or Production).
2. In Play Console, open **Release → Setup → App integrity → App signing**.
3. Copy the **SHA-256 certificate fingerprint** under **App signing key certificate**.
4. Open [`public/.well-known/assetlinks.json`](public/.well-known/assetlinks.json) and replace `REPLACE_WITH_PLAY_CONSOLE_SHA256` with that SHA-256 fingerprint:

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "in.foodbliz.sehri",
      "sha256_cert_fingerprints": [
        "AA:BB:CC:DD:..."
      ]
    }
  }
]
```

5. Run `npm run build` and redeploy your web app.

*(For local USB sideloading tests of `app-release-signed.apk` before Play Console re-signing, you can temporarily include your local keystore SHA-256 from `keytool -list -v -keystore android-twa/upload-keystore.jks -alias markaz-sehri` alongside the Play Console SHA-256.)*

---

## Step 5: Enabling the Android Browser Gate (Optional)

In **Admin Portal (`/admin`) → Settings**:
- **Enable Android Browser Gate** defaults to **`false`** so students and coordinators can test directly in mobile Chrome.
- Toggle it **`true`** once your app is live on Google Play and set your **Google Play Store URL** (`https://play.google.com/store/apps/details?id=in.foodbliz.sehri`).
- Android browsers will then prompt for the Play Store app, while the installed Play Store TWA (`/?app=android`), iOS Safari (`Add to Home Screen`), desktop browsers, and dev previews (`?preview=true`) continue opening normally.
