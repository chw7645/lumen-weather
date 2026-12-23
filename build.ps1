#requires -Version 7.0
# Lumen Weather 一键构建脚本
# 用法：
#   .\build.ps1            仅编译可执行文件（release），构建缓存位于 ..\build\lumen-target，产物发布到 ..\release\windows
#   .\build.ps1 bundle     编译并打出 Windows 安装包（NSIS，需要 tauri-cli）
$ErrorActionPreference = 'Stop'

$root  = Split-Path -Parent $PSScriptRoot          # D:\Workspace\DouBaoWorkSpace\Lumen Weather
$tools = Join-Path $root 'tools'
$build = Join-Path $root 'build'
$tc    = Join-Path $tools 'rustup\toolchains\stable-x86_64-pc-windows-gnu'

New-Item -ItemType Directory -Force -Path $build | Out-Null
$env:RUSTUP_HOME       = Join-Path $tools 'rustup'
$env:CARGO_HOME        = Join-Path $tools 'cargo'
$env:CARGO_TARGET_DIR  = Join-Path $build 'lumen-target'
$env:RUSTUP_TOOLCHAIN  = 'stable-x86_64-pc-windows-gnu'
$env:Path = @(
  (Join-Path $tools 'mingw-binutils\mingw64\bin'),
  (Join-Path $tools 'cargo\bin'),
  (Join-Path $tc 'lib\rustlib\x86_64-pc-windows-gnu\bin\self-contained'),
  (Join-Path $tc 'bin'),
  $env:Path
) -join ';'

Set-Location $PSScriptRoot

if ($args -contains 'bundle') {
  & (Join-Path $tools 'tauri-cli\cargo-tauri.exe') build
} else {
  cargo build --release
}
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# 发布：把 exe 连同 WebView2Loader.dll（GNU 工具链动态链接必需）复制到交付目录
$out = Join-Path $env:CARGO_TARGET_DIR 'release'
$dst = Join-Path $root 'release\windows'
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Copy-Item (Join-Path $out 'lumen-weather.exe') (Join-Path $dst 'Lumen Weather.exe') -Force
Copy-Item (Join-Path $out 'WebView2Loader.dll') (Join-Path $dst 'WebView2Loader.dll') -Force
Copy-Item (Join-Path $PSScriptRoot '使用说明.txt') (Join-Path $dst '使用说明.txt') -Force
Write-Host "已发布到 $dst"

# 可选：若设置了 LUMEN_SYNC_DIR 且目录存在，则把构建结果同步覆盖到该目录
$userDir = $env:LUMEN_SYNC_DIR
if ($userDir -and (Test-Path -LiteralPath $userDir)) {
  Copy-Item (Join-Path $out 'lumen-weather.exe') (Join-Path $userDir 'Lumen Weather.exe') -Force
  Copy-Item (Join-Path $out 'WebView2Loader.dll') (Join-Path $userDir 'WebView2Loader.dll') -Force
  Copy-Item (Join-Path $PSScriptRoot '使用说明.txt') (Join-Path $userDir '使用说明.txt') -Force
  Write-Host "已同步覆盖到 $userDir"
}