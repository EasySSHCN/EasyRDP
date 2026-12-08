#requires -Version 5.1
<#
.SYNOPSIS
EasyRDP Android aarch64 Rust 引擎链接构建（真 FreeRDP native 栈）。

.DESCRIPTION
ohos build-ohos.ps1 的 Android NDK 同构版：
  -C link-arg NDK clang aarch64-linux-android24 + 静态通道/SSL 库进链接行
  - SYSTEM_DEPS_* 绕过 pkg-config（freerdp2-sys system-deps 静态口径）
  - 探针先行（freerdp_probe 全量链接暴露链接行错误），tauri 构建随后

模式：
  -Mode probe  cargo build --example freerdp_probe（ELF，可 push 真机 /data/local/tmp 直跑）
  -Mode tauri  tauri android build --debug --apk --target aarch64 --features native
#>
[CmdletBinding()]
param(
    [ValidateSet('probe', 'tauri')]
    [string]$Mode = 'probe',
    [string]$ClientDir = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client'
)
$ErrorActionPreference = 'Continue'

$POC   = Join-Path $env:TEMP 'easyrdp-android-ndk'
$NDK   = Join-Path $env:LOCALAPPDATA 'Android\Sdk\ndk\android-ndk-r27c'
$LLVM  = Join-Path $NDK 'toolchains\llvm\prebuilt\windows-x86_64\bin'
$SYS   = Join-Path $NDK 'toolchains\llvm\prebuilt\windows-x86_64\sysroot'
$FR    = Join-Path $POC 'freerdp-android'
$SSL   = Join-Path $POC 'openssl-android\install'
$TargetTriple = 'aarch64-linux-android'
$Api   = 24

# --- 依赖自检 ---
$frDirs = @(
    (Join-Path $FR 'libfreerdp'),
    (Join-Path $FR 'winpr\libwinpr'),
    (Join-Path $FR 'client\common'),
    (Join-Path $FR 'channels\cliprdr\client'),
    (Join-Path $FR 'channels\drdynvc\client'),
    (Join-Path $FR 'channels\rdpgfx\client')
)
$frLibs = @('libfreerdp-client2.a','libfreerdp2.a','libwinpr2.a',
    'libcliprdr-client.a','libdrdynvc-client.a','librdpgfx-client.a')
foreach ($lib in $frLibs) {
    $hit = $frDirs | Where-Object { Test-Path (Join-Path $_ $lib) } | Select-Object -First 1
    if (-not $hit) { Write-Host "[android] FATAL: 缺少静态库 $lib（$FR 之下）"; exit 1 }
}
if (-not (Test-Path (Join-Path $SSL 'lib\libcrypto.a')) -or -not (Test-Path (Join-Path $SSL 'lib\libssl.a'))) {
    Write-Host "[android] FATAL: OpenSSL android 静态库缺失（$SSL\lib）"; exit 1
}

# --- 环境（进程级，不污染桌面构建） ---
$prefix = 'AARCH64_LINUX_ANDROID'
function Set-Env([string]$n, [string]$v) { Set-Item -LiteralPath ("env:" + $n) -Value $v }
$sysWin = "$SYS".Replace('\', '/')

Set-Env 'CARGO_BUILD_JOBS' '4'
# P2-ANDROID 隔离（ohos build-ohos.ps1 同款原则）：通用 RUSTFLAGS（tauri-cli 会覆盖
# CARGO_TARGET_<T>_RUSTFLAGS，只能走通用 env）会改变 host 构建指纹——必须用独立
# CARGO_TARGET_DIR，否则桌面构建（默认 target）的 build-script 缓存被污染，
# 触发 tauri-build 的 /MANIFESTINPUT 相对路径老 bug（generic-array build script
# 链接时 LNK1327）。Android 全部产物进 target-android。
Set-Env 'CARGO_TARGET_DIR' (Join-Path $ClientDir 'target-android')
# linker：直接用 NDK 裸 clang.exe（无空格路径），--target/--sysroot 走 RUSTFLAGS link-arg，
# 完全规避 .cmd wrapper 的 spawn 兼容性问题；tauri-cli 若覆盖 linker 为 NDK wrapper
# 也兼容（wrapper 已含 target，link-arg 重复无害）。
Set-Env "CARGO_TARGET_${prefix}_LINKER" "$LLVM\clang.exe"
$rf = @(
    '-C', "link-arg=--target=aarch64-linux-android$Api",
    '-C', "link-arg=--sysroot=$sysWin",
    '-C', 'link-arg=-fuse-ld=lld',
    '-C', 'link-arg=-Wl,--gc-sections',
    '-C', 'link-arg=-Wl,-z,max-page-size=16384'
)
foreach ($d in $frDirs) { $rf += @('-L', "native=$d") }
$rf += @(
    '-L', "native=$SSL\lib",
    '-L', "native=$SYS\usr\lib\aarch64-linux-android\$Api",
    '-l', 'static=rdpgfx-client', '-l', 'static=drdynvc-client', '-l', 'static=cliprdr-client',
    '-l', 'static=freerdp-client2', '-l', 'static=freerdp2', '-l', 'static=winpr2',
    '-l', 'static=ssl', '-l', 'static=crypto',
    '-l', 'dylib=z', '-l', 'dylib=log'
)
Set-Env "CARGO_TARGET_${prefix}_RUSTFLAGS" ($rf -join ' ')
# tauri-cli（Rust 二进制）在 android build 内部会重设 CARGO_TARGET_<T>_RUSTFLAGS
# （二进制字符串 @14627564 实证 "CARGO_TARGET_?._LINKER..CARGO_TARGET_?._RUSTFLAGS"），
# 同名 env 被覆盖 → -L/-l 全丢（freerdp2-sys "could not find native static library"）。
# cargo 优先级：通用 RUSTFLAGS env 压倒 CARGO_TARGET_<T>_RUSTFLAGS → 完整参数改走 RUSTFLAGS，
# 同时保底 CARGO_TARGET_* 供非 tauri 直跑（probe）场景。LINKER env 是独立变量不受影响。
Set-Env 'RUSTFLAGS' ($rf -join ' ')

# freerdp2-sys system-deps：静态口径（绕 pkg-config）
Set-Env 'SYSTEM_DEPS_LINK' 'static'
Set-Env 'SYSTEM_DEPS_FREERDP2_NO_PKG_CONFIG' '1'
Set-Env 'SYSTEM_DEPS_FREERDP2_LIB' 'freerdp2'
Set-Env 'SYSTEM_DEPS_FREERDP2_LIB_DIR' (Join-Path $FR 'libfreerdp')
Set-Env 'SYSTEM_DEPS_WINPR2_NO_PKG_CONFIG' '1'
Set-Env 'SYSTEM_DEPS_WINPR2_LIB' 'winpr2'
Set-Env 'SYSTEM_DEPS_WINPR2_LIB_DIR' (Join-Path $FR 'winpr\libwinpr')
Set-Env 'SYSTEM_DEPS_FREERDP_CLIENT2_NO_PKG_CONFIG' '1'
Set-Env 'SYSTEM_DEPS_FREERDP_CLIENT2_LIB' 'freerdp-client2'
Set-Env 'SYSTEM_DEPS_FREERDP_CLIENT2_LIB_DIR' (Join-Path $FR 'client\common')

# cc（ring asm 等）：NDK 裸 clang 带参数（cc-rs 按空格切词）
$ccT = 'aarch64_linux_android'
Set-Env "CC_$ccT"  "$LLVM\clang.exe --target=aarch64-linux-android$Api --sysroot=$sysWin"
Set-Env "CXX_$ccT" "$LLVM\clang++.exe --target=aarch64-linux-android$Api --sysroot=$sysWin"
Set-Env "AR_$ccT"  "$LLVM\llvm-ar.exe"
Set-Env "CFLAGS_$ccT" '-fPIC -ffunction-sections -fdata-sections'

Set-Location $ClientDir

if ($Mode -eq 'probe') {
    Write-Host '=== [probe] cargo build --example freerdp_probe --target aarch64-linux-android --release'
    $out = & cargo build -p easyrdp-rdp --example freerdp_probe --features native --target $TargetTriple --release 2>&1
    $out | Select-String -Pattern '^(error|error\[|warning: unused|    Finished|   Compiling easyrdp)' |
        Select-Object -First 40 | ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host '--- cargo 输出尾部（诊断） ---'
        $out | Select-Object -Last 40 | ForEach-Object { Write-Host $_.ToString() }
        Write-Host "[android] FATAL: 探针链接失败（exit=$LASTEXITCODE）"
        exit 1
    }
    $elf = Join-Path $ClientDir "target\$TargetTriple\release\examples\freerdp_probe"
    if (-not (Test-Path $elf)) { Write-Host "[android] FATAL: 探针产物不存在：$elf"; exit 1 }
    & "$LLVM\llvm-readelf.exe" -h $elf | Select-String -Pattern 'Machine|Type|Entry' | ForEach-Object { Write-Host ('  ' + $_.ToString().Trim()) }
    $needed = & "$LLVM\llvm-readelf.exe" -d $elf | Select-String -Pattern 'NEEDED'
    Write-Host ("  NEEDED: " + (($needed | ForEach-Object { $_.ToString().Trim() }) -join ' | '))
    & "$LLVM\llvm-nm.exe" $elf 2>$null |
        Select-String -Pattern ' (T|t) (freerdp_connect|freerdp_new|OSSL_PROVIDER_load|freerdp_register_addin_provider)' |
        Select-Object -First 6 | ForEach-Object { Write-Host ('  ' + $_.ToString().Trim()) }
    Write-Host "=== [probe] DONE exit=0  ELF: $elf"
}
else {
    Write-Host '=== [tauri] tauri android build --debug --apk --target aarch64 --features native'
    $env:JAVA_HOME = 'C:\Program Files\Java\jdk-21.0.9+10'
    Set-Env 'ANDROID_HOME' (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
    Set-Env 'NDK_HOME' (Join-Path $env:LOCALAPPDATA 'Android\Sdk\ndk\android-ndk-r27c')
    $out = & tauri android build --debug --apk --target aarch64 --features native 2>&1
    $out | Select-Object -Last 60 | ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[android] FATAL: tauri android build 失败（exit=$LASTEXITCODE）"
        exit 1
    }
    $apk = Get-ChildItem (Join-Path $ClientDir 'src-tauri\gen\android\app\build\outputs\apk') -Recurse -Filter '*.apk' |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    Write-Host "=== [tauri] DONE exit=0  APK: $($apk.FullName)  size=$($apk.Length)"
}
