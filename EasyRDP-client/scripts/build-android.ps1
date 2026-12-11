#requires -Version 5.1
<#
.SYNOPSIS
EasyRDP Android aarch64 Rust engine link build (real FreeRDP native stack).

.DESCRIPTION
Android NDK twin of ohos build-ohos.ps1:
  -C link-arg NDK clang aarch64-linux-android24 + static channel/SSL libs into link line
  - SYSTEM_DEPS_* bypass pkg-config (freerdp2-sys system-deps static mode)
  - probe first (full link exposes link-line errors), then tauri build

Modes:
  -Mode probe  cargo build --example freerdp_probe (ELF, pushable to device /data/local/tmp)
  -Mode tauri  tauri android build --debug --apk --target aarch64 --features native
#>
[CmdletBinding()]
param(
    # check: 只做 Android 目标的类型检查（cargo check，无 LLVM codegen/链接），
    #        用于改完 Rust 后快速门禁（比 probe/tauri 快一个量级）
    [ValidateSet('probe', 'tauri', 'check', 'lib')]
    [string]$Mode = 'probe',
    [string]$ClientDir = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client',
    # Publish build: omit --debug so tauri/gradle produce a release APK
    # (uses the aarch64 release dependency cache warmed by -Mode probe).
    [switch]$ReleaseBuild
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

# --- dependency self-check ---
$frDirs = @(
    (Join-Path $FR 'libfreerdp'),
    (Join-Path $FR 'winpr\libwinpr'),
    (Join-Path $FR 'client\common'),
    (Join-Path $FR 'channels\cliprdr\client'),
    (Join-Path $FR 'channels\drdynvc\client'),
    (Join-Path $FR 'channels\rdpgfx\client'),
    (Join-Path $FR 'channels\remdesk\client')
)
$frLibs = @('libfreerdp-client2.a','libfreerdp2.a','libwinpr2.a',
    'libcliprdr-client.a','libdrdynvc-client.a','librdpgfx-client.a','libremdesk-client.a')
foreach ($lib in $frLibs) {
    $hit = $frDirs | Where-Object { Test-Path (Join-Path $_ $lib) } | Select-Object -First 1
    if (-not $hit) { Write-Host "[android] FATAL: missing static lib $lib (under $FR)"; exit 1 }
}
if (-not (Test-Path (Join-Path $SSL 'lib\libcrypto.a')) -or -not (Test-Path (Join-Path $SSL 'lib\libssl.a'))) {
    Write-Host "[android] FATAL: OpenSSL android static libs missing ($SSL\lib)"; exit 1
}

# --- env (process-level, desktop build untouched) ---
$prefix = 'AARCH64_LINUX_ANDROID'
function Set-Env([string]$n, [string]$v) { Set-Item -LiteralPath ("env:" + $n) -Value $v }
$sysWin = "$SYS".Replace('\', '/')

Set-Env 'CARGO_BUILD_JOBS' '4'
# P2-ANDROID isolation (same rule as ohos build-ohos.ps1): generic RUSTFLAGS (tauri-cli overrides
# CARGO_TARGET_<T>_RUSTFLAGS, only generic env works) change host build fingerprint - must use a dedicated
# CARGO_TARGET_DIR, otherwise desktop (default target) build-script cache gets polluted and
# triggers the tauri-build /MANIFESTINPUT relative-path bug (generic-array build script
# links at LNK1327). All Android artifacts go to target-android.
Set-Env 'CARGO_TARGET_DIR' (Join-Path $ClientDir 'target-android')
# linker: NDK bare clang.exe directly (no-space path); --target/--sysroot via RUSTFLAGS link-arg;
# fully avoids .cmd wrapper spawn issues; if tauri-cli overrides linker to the NDK wrapper
# it still works (wrapper already has target; duplicated link-args are harmless).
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
    '-l', 'static=remdesk-client',
    '-l', 'static=freerdp-client2', '-l', 'static=freerdp2', '-l', 'static=winpr2',
    '-l', 'static=ssl', '-l', 'static=crypto',
    '-l', 'dylib=z', '-l', 'dylib=log'
)
Set-Env "CARGO_TARGET_${prefix}_RUSTFLAGS" ($rf -join ' ')
# tauri-cli (Rust binary) resets CARGO_TARGET_<T>_RUSTFLAGS inside android build
# (binary strings @14627564 prove "CARGO_TARGET_?._LINKER..CARGO_TARGET_?._RUSTFLAGS"),
# same-name env gets overwritten -> -L/-l all lost (freerdp2-sys "could not find native static library").
# cargo precedence: generic RUSTFLAGS env wins over CARGO_TARGET_<T>_RUSTFLAGS -> full args via RUSTFLAGS,
# plus CARGO_TARGET_* fallback for non-tauri direct runs (probe). LINKER env is independent and unaffected.
Set-Env 'RUSTFLAGS' ($rf -join ' ')

# freerdp2-sys system-deps: static mode (bypass pkg-config)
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

# cc (ring asm etc): NDK bare clang with args (cc-rs splits args on spaces)
$ccT = 'aarch64_linux_android'
Set-Env "CC_$ccT"  "$LLVM\clang.exe --target=aarch64-linux-android$Api --sysroot=$sysWin"
Set-Env "CXX_$ccT" "$LLVM\clang++.exe --target=aarch64-linux-android$Api --sysroot=$sysWin"
Set-Env "AR_$ccT"  "$LLVM\llvm-ar.exe"
Set-Env "CFLAGS_$ccT" '-fPIC -ffunction-sections -fdata-sections'

Set-Location $ClientDir

if ($Mode -eq 'check') {
    # 快速门禁：Android 目标类型检查（含 #[cfg(target_os="android")] 分支），不 codegen/不链接
    Write-Host '=== [check] cargo check -p easyrdp-app --features custom-protocol,native --target aarch64-linux-android'
    $out = & cargo check -p easyrdp-app --features custom-protocol,native --target $TargetTriple 2>&1
    $out | Select-String -Pattern '^(error|error\[|    Finished|    Checking easyrdp)' | Select-Object -Last 25 |
        ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host '--- cargo output tail (diagnostics) ---'
        $out | Select-Object -Last 40 | ForEach-Object { Write-Host $_.ToString() }
        Write-Host "[android] FATAL: android-target check failed (exit=$LASTEXITCODE)"
        exit 1
    }
    Write-Host '=== [check] DONE exit=0（Android 目标类型检查通过）'
}
elseif ($Mode -eq 'lib') {
    # 只产原生库（不做 tauri-cli/gradle）：release codegen + 链接，产物直接落到 jniLibs，
    # 供随后 `gradlew :app:assembleUniversalRelease` 组装 APK（分离长耗时步骤便于排障）。
    Write-Host '=== [lib] cargo build -p easyrdp-app --features custom-protocol,native --target aarch64-linux-android --release'
    $out = & cargo build -p easyrdp-app --features custom-protocol,native --target $TargetTriple --release 2>&1
    $out | Select-String -Pattern '^(error|error\[|    Finished|   Compiling easyrdp)' | Select-Object -Last 20 |
        ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host '--- cargo output tail (diagnostics) ---'
        $out | Select-Object -Last 40 | ForEach-Object { Write-Host $_.ToString() }
        Write-Host "[android] FATAL: lib build failed (exit=$LASTEXITCODE)"
        exit 1
    }
    $so = Join-Path (Join-Path $ClientDir 'target-android') (Join-Path $TargetTriple 'release\libeasyrdp_app_lib.so')
    if (-not (Test-Path $so)) { Write-Host "[android] FATAL: lib artifact missing: $so"; exit 1 }
    $jni = Join-Path $ClientDir 'src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a'
    if (-not (Test-Path $jni)) { New-Item -ItemType Directory -Path $jni -Force | Out-Null }
    Copy-Item $so (Join-Path $jni 'libeasyrdp_app_lib.so') -Force
    $len = (Get-Item $so).Length
    $hash = (Get-FileHash $so -Algorithm SHA256).Hash
    Write-Host "=== [lib] DONE exit=0  so=$so  size=$([math]::Round($len/1MB,1))MB  sha256=$hash"
    Write-Host "=== [lib] 已复制到 jniLibs\arm64-v8a\libeasyrdp_app_lib.so"
}
elseif ($Mode -eq 'probe') {
    Write-Host '=== [probe] cargo build --example freerdp_probe --target aarch64-linux-android --release'
    $out = & cargo build -p easyrdp-rdp --example freerdp_probe --features native --target $TargetTriple --release 2>&1
    $out | Select-String -Pattern '^(error|error\[|warning: unused|    Finished|   Compiling easyrdp)' |
        Select-Object -First 40 | ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host '--- cargo output tail (diagnostics) ---'
        $out | Select-Object -Last 40 | ForEach-Object { Write-Host $_.ToString() }
        Write-Host "[android] FATAL: probe link failed (exit=$LASTEXITCODE)"
        exit 1
    }
    $elf = Join-Path $ClientDir "target\$TargetTriple\release\examples\freerdp_probe"
    if (-not (Test-Path $elf)) { Write-Host "[android] FATAL: probe artifact missing: $elf"; exit 1 }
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
    # Gradle 9 hard-fails when ANDROID_HOME and ANDROID_SDK_ROOT disagree
    # (system env may point elsewhere, e.g. B:\dev\android-sdk).
    Set-Env 'ANDROID_SDK_ROOT' (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
    Set-Env 'NDK_HOME' (Join-Path $env:LOCALAPPDATA 'Android\Sdk\ndk\android-ndk-r27c')
    # Strip debuginfo from the dev profile: rustc memory for the monolithic
    # easyrdp_app_lib crate drops from 9.4GB+ (starves a 32GB host) to a
    # fraction; the APK stays a debug build (installable on devices).
    $env:CARGO_PROFILE_DEV_DEBUG = '0'
    # DIRECT build path (P0 fix 2026-12-10): tauri-cli 2.13 android build does
    # NOT forward --features to the internal cargo invocation (fingerprint
    # features=[] proven) -> APK shipped a stub engine. So: cargo compiles the
    # app crate with --features native explicitly, then gradle assembles the APK.
    $profile = if ($ReleaseBuild) { 'release' } else { 'debug' }
    $cargoArgs = @('build', '-p', 'easyrdp-app', '--target', $TargetTriple, '--features', 'custom-protocol,native', '--offline')
    if ($ReleaseBuild) { $cargoArgs += '--release' }
    Write-Host ("[direct] cargo " + ($cargoArgs -join ' '))
    $out = & cargo @cargoArgs 2>&1
    $out | Select-Object -Last 30 | ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[android] FATAL: cargo build failed (exit=$LASTEXITCODE)"
        exit 1
    }
    $so = Join-Path $ClientDir "target-android\$TargetTriple\$profile\libeasyrdp_app_lib.so"
    if (-not (Test-Path $so)) { Write-Host "[android] FATAL: missing $so"; exit 1 }
    $jni = Join-Path $ClientDir 'src-tauri\gen\android\app\src\main\jniLibs'
    Get-ChildItem $jni -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'arm64-v8a' } | Remove-Item -Recurse -Force
    New-Item (Join-Path $jni 'arm64-v8a') -ItemType Directory -Force | Out-Null
    # jniLibs 里的 .so 可能是 tauri 插件创建的 SymbolicLink（写入穿透=0字节）——先删再写
    $soDst = Join-Path $jni 'arm64-v8a\libeasyrdp_app_lib.so'
    if (Test-Path $soDst) { Remove-Item $soDst -Force -ErrorAction SilentlyContinue }
    [IO.File]::WriteAllBytes($soDst, [IO.File]::ReadAllBytes($so))
    Write-Host "[direct] so -> $jni\arm64-v8a  ($([Math]::Round((Get-Item $soDst).Length/1MB,1))MB)"
    # 前端资产嵌入（直编 gradle 不经 tauri-cli 的嵌入步骤；release 运行时从 assets 根加载
    # http://tauri.localhost/，debug 构建仍会走 devUrl——发布必须用 -ReleaseBuild）
    $assets = Join-Path $ClientDir 'src-tauri\gen\android\app\src\main\assets'
    Get-ChildItem $assets -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'tauri.conf.json' } | Remove-Item -Recurse -Force
    Copy-Item (Join-Path $ClientDir 'src\*') $assets -Recurse -Force
    # 嵌入的 tauri.conf.json：从 src-tauri 源文件同步（版本号等），再置 devUrl=null。
    # mobile runtime 见到 devUrl 就加载 localhost:5173（dev server）而不读内嵌 assets；
    # tauri-cli 正式打包会自动 drop devUrl，直编路径必须自己做。同时同步
    # gen/android/app/tauri.properties 的 versionName/versionCode（tarui init 快照）。
    $confSrc = Join-Path $ClientDir 'src-tauri\tauri.conf.json'
    $confPath = Join-Path $assets 'tauri.conf.json'
    if (Test-Path $confSrc) {
        $confText = [IO.File]::ReadAllText($confSrc)
        $confText = [regex]::Replace($confText, '"devUrl"\s*:\s*"[^"]*"', '"devUrl":null')
        [IO.File]::WriteAllText($confPath, $confText, [Text.UTF8Encoding]::new($false))
        $verMatch = [regex]::Match($confText, '"version"\s*:\s*"([^"]+)"')
        $ver = if ($verMatch.Success) { $verMatch.Groups[1].Value } else { '0.0.0' }
        $parts = $ver -split '\.'
        $code = [int]$parts[0] * 100000 + [int]$parts[1] * 1000 + [int]$parts[2]
        $propsPath = Join-Path $ClientDir 'src-tauri\gen\android\app\tauri.properties'
        if (Test-Path $propsPath) {
            $pt = [IO.File]::ReadAllText($propsPath)
            $pt = [regex]::Replace($pt, 'tauri\.android\.versionName=[0-9.]+', "tauri.android.versionName=$ver")
            $pt = [regex]::Replace($pt, 'tauri\.android\.versionCode=[0-9]+', "tauri.android.versionCode=$code")
            [IO.File]::WriteAllText($propsPath, $pt, [Text.UTF8Encoding]::new($false))
        }
        Write-Host "[direct] tauri.conf synced (version=$ver, devUrl=null, gradle versionCode=$code)"
    }
    Write-Host "[direct] frontend assets embedded -> $assets"
    # npm-style frontend is embedded by the tauri gradle plugin from tauri.conf frontendDist.
    $gradle = Join-Path $ClientDir 'src-tauri\gen\android\gradlew.bat'
    $task = if ($ReleaseBuild) { 'assembleRelease' } else { 'assembleDebug' }
    # Skip ALL tauri rust plugin rust-build task variants (per-ABI + universal):
    # they re-invoke tauri-cli (features=[] known bug) and overwrite our so.
    $skip = if ($ReleaseBuild) {
        '-x', 'rustBuildArmRelease', '-x', 'rustBuildArm64Release', '-x', 'rustBuildUniversalRelease', '-x', 'rustBuildX86_64Release', '-x', 'rustBuildX86Release'
    } else {
        '-x', 'rustBuildArmDebug', '-x', 'rustBuildArm64Debug', '-x', 'rustBuildUniversalDebug', '-x', 'rustBuildX86_64Debug', '-x', 'rustBuildX86Debug'
    }
    Write-Host ("[direct] gradlew " + $task + ' ' + ($skip -join ' '))
    $out2 = & $gradle --project-dir (Join-Path $ClientDir 'src-tauri\gen\android') $task @skip 2>&1
    $out2 | Select-Object -Last 25 | ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[android] FATAL: gradle $task failed (exit=$LASTEXITCODE)"
        exit 1
    }
    $apk = Get-ChildItem (Join-Path $ClientDir 'src-tauri\gen\android\app\build\outputs\apk') -Recurse -Filter '*.apk' |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    Write-Host "=== [direct] DONE exit=0  APK: $($apk.FullName)  size=$($apk.Length)"
}
