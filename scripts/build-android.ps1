<#
.SYNOPSIS
  Compila INVENTARIO 360 para Android (web + sincronización Capacitor + Gradle).

.EXAMPLE
  .\scripts\build-android.ps1 -Target debug     # APK de depuración
  .\scripts\build-android.ps1 -Target release   # APK de producción (firmado si existe android\keystore.properties)
  .\scripts\build-android.ps1 -Target bundle    # AAB para Google Play
  .\scripts\build-android.ps1 -Target all       # los tres

  Requiere JDK 21 (JAVA_HOME) y Android SDK (ANDROID_HOME). Ver README.md.
#>
param(
  [ValidateSet('debug', 'release', 'bundle', 'all')]
  [string]$Target = 'debug'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $env:JAVA_HOME) {
  $candidate = Get-ChildItem "$env:USERPROFILE\devtools\jdk" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($candidate) { $env:JAVA_HOME = $candidate.FullName }
}
if (-not $env:ANDROID_HOME -and (Test-Path "$env:USERPROFILE\devtools\android-sdk")) {
  $env:ANDROID_HOME = "$env:USERPROFILE\devtools\android-sdk"
}
if (-not $env:JAVA_HOME) { throw 'Define JAVA_HOME con un JDK 21.' }
if (-not $env:ANDROID_HOME) { throw 'Define ANDROID_HOME con la ruta del Android SDK.' }
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:Path = "$env:JAVA_HOME\bin;$env:Path"

# Gradle necesita saber dónde está el SDK (el archivo local.properties no se versiona).
$sdkPath = $env:ANDROID_HOME -replace '\\', '/'
"sdk.dir=$sdkPath" | Set-Content (Join-Path $root 'android\local.properties') -Encoding ascii

Write-Host '==> Compilando aplicación web (producción)' -ForegroundColor Cyan
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Falló la compilación web.' }

Write-Host '==> Sincronizando con Android' -ForegroundColor Cyan
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw 'Falló cap sync.' }

$tasks = switch ($Target) {
  'debug'   { @('assembleDebug') }
  'release' { @('assembleRelease') }
  'bundle'  { @('bundleRelease') }
  'all'     { @('assembleDebug', 'assembleRelease', 'bundleRelease') }
}

Push-Location (Join-Path $root 'android')
try {
  $ErrorActionPreference = 'Continue'
  foreach ($t in $tasks) {
    Write-Host "==> Gradle $t" -ForegroundColor Cyan
    & .\gradlew.bat $t
    if ($LASTEXITCODE -ne 0) { throw "Falló Gradle ($t)." }
  }
} finally {
  Pop-Location
}

$hasKey = Test-Path (Join-Path $root 'android\keystore.properties')
Write-Host ''
Write-Host 'Archivos generados:' -ForegroundColor Green
Get-ChildItem (Join-Path $root 'android\app\build\outputs') -Recurse -Include *.apk, *.aab | ForEach-Object { Write-Host "  $($_.FullName)" }
if (-not $hasKey -and $Target -ne 'debug') {
  Write-Host ''
  Write-Host 'AVISO: no existe android\keystore.properties; los artefactos release NO están firmados.' -ForegroundColor Yellow
  Write-Host 'Consulta README.md (sección Firma de producción) para crear la llave y firmar.' -ForegroundColor Yellow
}
