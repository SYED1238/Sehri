param(
  [Parameter(Mandatory = $true, HelpMessage = "Deployed HTTPS domain without protocol (e.g. sehri.markaz.org)")]
  [string]$Domain,

  [string]$KeystoreAlias = "markaz-sehri",
  [string]$OutputDir = "android-twa"
)

$ErrorActionPreference = "Stop"

# Strip leading https:// or trailing slash if passed accidentally
$CleanDomain = $Domain.Trim() -replace '^https?://', '' -replace '/+$', ''
if ([string]::IsNullOrWhiteSpace($CleanDomain) -or $CleanDomain -eq '<MY_DEPLOYED_DOMAIN>') {
  Write-Error "Please provide your real deployed HTTPS domain, e.g.: .\scripts\build-aab.ps1 -Domain sehri.markaz.org"
  exit 1
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$TwaPath = Join-Path $RepoRoot $OutputDir
$ManifestUrl = "https://$CleanDomain/manifest.json"
$KeystoreFile = Join-Path $TwaPath "upload-keystore.jks"

Write-Host "==> Markaz Sehri TWA (.aab) Builder" -ForegroundColor Cyan
Write-Host "    Domain:     $CleanDomain"
Write-Host "    Manifest:   $ManifestUrl"
Write-Host "    Package ID: in.foodbliz.sehri"
Write-Host "    Start URL:  /?app=android"
Write-Host "    Output Dir: $TwaPath"
Write-Host ""

# Ensure Bubblewrap CLI is available
$bubblewrapCmd = Get-Command bubblewrap -ErrorAction SilentlyContinue
if (-not $bubblewrapCmd) {
  Write-Host "Installing @bubblewrap/cli globally..." -ForegroundColor Yellow
  npm install -g @bubblewrap/cli
  if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to install @bubblewrap/cli."
    exit $LASTEXITCODE
  }
}

if (-not (Test-Path $TwaPath)) {
  New-Item -ItemType Directory -Path $TwaPath | Out-Null
}

Push-Location $TwaPath
try {
  if (-not (Test-Path "twa-manifest.json")) {
    Write-Host "==> Initializing Android TWA project with Bubblewrap..." -ForegroundColor Yellow
    Write-Host "    Suggested answers when prompted:" -ForegroundColor DarkGray
    Write-Host "      Package ID:   in.foodbliz.sehri" -ForegroundColor DarkGray
    Write-Host "      Start URL:    /?app=android" -ForegroundColor DarkGray
    Write-Host "      Display mode: standalone" -ForegroundColor DarkGray
    Write-Host "      Keystore:     $KeystoreFile (alias: $KeystoreAlias)" -ForegroundColor DarkGray
    bubblewrap init --manifest="$ManifestUrl"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } else {
    Write-Host "==> Existing twa-manifest.json found; syncing web manifest..." -ForegroundColor Yellow
    bubblewrap update
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  # Enforce required Play Store / TWA fields inside twa-manifest.json
  $twaJson = Get-Content "twa-manifest.json" -Raw | ConvertFrom-Json
  $twaJson.packageId = "in.foodbliz.sehri"
  $twaJson.host = $CleanDomain
  $twaJson.startUrl = "/?app=android"
  $twaJson.display = "standalone"
  $twaJson.iconUrl = "https://$CleanDomain/icons/icon-512.png"
  $twaJson.maskableIconUrl = "https://$CleanDomain/icons/icon-512-maskable.png"
  $twaJson | ConvertTo-Json -Depth 10 | Set-Content "twa-manifest.json" -Encoding UTF8

  Write-Host "==> Building signed Play Store bundle (app-release-bundle.aab)..." -ForegroundColor Yellow
  bubblewrap build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  $aabPath = Join-Path $TwaPath "app-release-bundle.aab"
  if (Test-Path $aabPath) {
    Write-Host ""
    Write-Host "SUCCESS! Signed Play Store bundle built:" -ForegroundColor Green
    Write-Host "  $aabPath" -ForegroundColor White
    Write-Host ""
    Write-Host "NEXT STEP — Verify your Digital Asset Links SHA-256 fingerprint:" -ForegroundColor Cyan
    Write-Host "  1. Upload $aabPath to Google Play Console (Internal Testing or Production)."
    Write-Host "  2. In Play Console -> Release -> Setup -> App integrity -> App signing key certificate,"
    Write-Host "     copy the SHA-256 certificate fingerprint."
    Write-Host "  3. Replace REPLACE_WITH_PLAY_CONSOLE_SHA256 inside:"
    Write-Host "     public\.well-known\assetlinks.json"
    Write-Host "  4. Redeploy your web app so https://$CleanDomain/.well-known/assetlinks.json is live."
    Write-Host ""
    Write-Host "Optional (for local keystore SHA-256 testing before Play Console signing):" -ForegroundColor DarkGray
    Write-Host "  keytool -list -v -keystore android-twa\upload-keystore.jks -alias $KeystoreAlias" -ForegroundColor DarkGray
  } else {
    Write-Warning "Build finished; check $TwaPath for the generated .aab file."
  }
} finally {
  Pop-Location
}
