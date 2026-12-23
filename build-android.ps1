#requires -Version 7.0
# Lumen Weather · Android APK 一键构建脚本
# 用法： .\build-android.ps1           构建 release 签名 APK（arm64-v8a）
#        .\build-android.ps1 -Debug    构建 debug APK
# 所有工具链 / 缓存 / 构建产物均位于 D:\Workspace\DouBaoWorkSpace\Lumen Weather，不写入 C 盘。
param([switch]$Debug)

$ErrorActionPreference = 'Stop'
$root  = Split-Path -Parent $PSScriptRoot        # D:\Workspace\DouBaoWorkSpace\Lumen Weather
$tools = Join-Path $root 'tools'
$build = Join-Path $root 'build'
$tc    = Join-Path $tools 'rustup\toolchains\stable-x86_64-pc-windows-gnu'

New-Item -ItemType Directory -Force -Path $build | Out-Null
$env:RUSTUP_HOME      = Join-Path $tools 'rustup'
$env:CARGO_HOME       = Join-Path $tools 'cargo'
$env:CARGO_TARGET_DIR = Join-Path $build 'lumen-target'
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-gnu'
$env:JAVA_HOME        = Join-Path $tools 'jdk'
$env:ANDROID_HOME     = Join-Path $tools 'android-sdk'
$env:ANDROID_SDK_ROOT = Join-Path $tools 'android-sdk'
$env:NDK_HOME         = Join-Path $tools 'android-sdk\ndk\27.2.12479018'
$env:ANDROID_USER_HOME = Join-Path $build 'android-user'
$env:GRADLE_USER_HOME  = Join-Path $build 'gradle'
$env:Path = @(
  (Join-Path $tools 'mingw-binutils\mingw64\bin'),
  (Join-Path $tools 'cargo\bin'),
  (Join-Path $tools 'jdk\bin'),
  (Join-Path $tools 'tauri-cli'),
  (Join-Path $tools 'android-sdk\cmdline-tools\latest\bin'),
  (Join-Path $tc 'lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained'),
  (Join-Path $tc 'bin'),
  $env:Path
) -join ';'

Set-Location $PSScriptRoot

$argsList = @('android', 'build', '--ci', '--apk', '--target', 'aarch64')
if ($Debug) { $argsList += '--debug' }
& (Join-Path $tools 'tauri-cli\cargo-tauri.exe') @argsList
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$variant = if ($Debug) { 'debug' } else { 'release' }
$apk = Join-Path $PSScriptRoot "gen\android\app\build\outputs\apk\universal\$variant\app-universal-$variant.apk"
if (-not $Debug) {
  $dst = Join-Path $root 'release\android'
  New-Item -ItemType Directory -Force -Path $dst | Out-Null
  Copy-Item $apk (Join-Path $dst 'Lumen Weather.apk') -Force
  $doc = Join-Path $PSScriptRoot 'Android 使用说明.txt'
  if (Test-Path -LiteralPath $doc) { Copy-Item $doc (Join-Path $dst 'Android 使用说明.txt') -Force }
  Write-Host "已发布到 $dst"
} else {
  Write-Host "APK: $apk"
}