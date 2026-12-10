$ErrorActionPreference = "Stop"

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$androidRoot = Join-Path $projectRoot "android"
$viteEntry = Join-Path $projectRoot "node_modules\vite\bin\vite.js"
$gradleWrapper = Join-Path $androidRoot "gradlew.bat"

if (-not (Test-Path -LiteralPath $viteEntry)) {
  throw "Vite is missing. Restore the project's npm dependencies before building Android."
}
if (-not (Test-Path -LiteralPath $gradleWrapper)) {
  throw "The Android Gradle wrapper is missing from $androidRoot."
}

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  throw "Node.js was not found on PATH. Install Node.js to build the web bundle."
}

if (-not $env:JAVA_HOME -or -not (Test-Path -LiteralPath (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
  $toolRoot = Join-Path $env:LOCALAPPDATA "WayoraAndroidBuildTools"
  $bundledJdk = Get-ChildItem -LiteralPath $toolRoot -Directory -Filter "jdk-17*" -ErrorAction SilentlyContinue |
    Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName "bin\java.exe") } |
    Select-Object -First 1
  if (-not $bundledJdk) {
    throw "Java 17 or newer is required. Set JAVA_HOME to a JDK, then rerun this build."
  }
  $env:JAVA_HOME = $bundledJdk.FullName
}

$androidSdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
if (-not (Test-Path -LiteralPath (Join-Path $androidSdk "platforms\android-36"))) {
  throw "Android SDK platform 36 is missing. Install it with the Android CLI before building."
}
$env:ANDROID_HOME = $androidSdk
$env:ANDROID_SDK_ROOT = $androidSdk
$env:PATH = "$(Join-Path $env:JAVA_HOME 'bin');$(Join-Path $androidSdk 'platform-tools');$env:PATH"

Push-Location $projectRoot
try {
  & $nodeCommand.Source $viteEntry build
  if ($LASTEXITCODE -ne 0) {
    throw "The Vite production build failed with exit code $LASTEXITCODE."
  }

  & $gradleWrapper --project-dir $androidRoot assembleDebug --console=plain --no-daemon
  if ($LASTEXITCODE -ne 0) {
    throw "The Android debug build failed with exit code $LASTEXITCODE."
  }

  $apk = Join-Path $androidRoot "app\build\outputs\apk\debug\app-debug.apk"
  if (-not (Test-Path -LiteralPath $apk)) {
    throw "Gradle finished without producing the expected debug APK."
  }
  $gradleText = Get-Content -LiteralPath (Join-Path $androidRoot "app\build.gradle.kts") -Raw
  $vName = if ($gradleText -match 'versionName\s*=\s*"([^"]+)"') { $Matches[1] } else { "1.0.0" }
  $vCode = if ($gradleText -match 'versionCode\s*=\s*(\d+)') { $Matches[1] } else { "1" }
  $stamp = Get-Date -Format "yyyyMMdd-HHmm"
  $versionedName = "WAYORA-v$vName-b$vCode-$stamp.apk"
  $apkDir = Split-Path -Parent $apk
  Get-ChildItem -LiteralPath $apkDir -Filter "WAYORA-*.apk" -File -ErrorAction SilentlyContinue | Remove-Item -Force
  $versionedApk = Join-Path $apkDir $versionedName
  Copy-Item -LiteralPath $apk -Destination $versionedApk -Force
  $publicDownloads = Join-Path $projectRoot "public\downloads"
  if (-not (Test-Path -LiteralPath $publicDownloads)) {
    New-Item -ItemType Directory -Path $publicDownloads -Force | Out-Null
  }
  Copy-Item -LiteralPath $apk -Destination (Join-Path $publicDownloads "WAYORA-latest.apk") -Force
  Get-Item -LiteralPath $apk, $versionedApk | Select-Object FullName, Length, LastWriteTime
}
finally {
  Pop-Location
}
