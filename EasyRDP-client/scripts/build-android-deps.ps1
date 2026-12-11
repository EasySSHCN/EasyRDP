#requires -Version 5.1
<#
.SYNOPSIS
Rebuild EasyRDP Android aarch64 static deps (FreeRDP 2.11.2 + OpenSSL 3.6.5).

.DESCRIPTION
Rebuilds the wiped %TEMP%\easyrdp-android-ndk tree. Recipe mirrors the verified
HarmonyOS path (docs\HARMONY-DESIGN.md section 4.1), android deltas:
  - OpenSSL: WSL(Ubuntu) perl+make drives a CC wrapper that interops to the
    Windows NDK clang.exe (android-arm64 no-asm no-shared no-module, API 24)
  - FreeRDP: DevEco cmake.exe+ninja.exe with the official NDK
    android.toolchain.cmake (arm64-v8a, android-24), targets winpr/freerdp/freerdp-client
  - Output layout matches the self-check paths of scripts\build-android.ps1 -Mode probe

Output root: <TEMP>\easyrdp-android-ndk\
NOTE: keep this file ASCII-only (Windows PowerShell 5.1 misreads UTF-8 without
BOM and breaks CJK strings - same rule as package-release.ps1).
#>
[CmdletBinding()]
param(
    [string]$Ndk    = "$env:LOCALAPPDATA\Android\Sdk\ndk\android-ndk-r27c",
    [string]$Cmake  = 'C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\native\build-tools\cmake\bin\cmake.exe',
    [string]$Ninja  = 'C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\native\build-tools\cmake\bin\ninja.exe',
    [string]$OpensslSrc = 'B:\tools\EasyRDP\vcpkg\buildtrees\openssl\src\nssl-3.6.5-c2a478abe6.clean',
    [string]$FreerdpSrc = 'B:\tools\EasyRDP\vcpkg\buildtrees\freerdp\src\2.11.2-88e305a3a0.clean',
    [switch]$SkipOpenssl,
    [switch]$SkipFreerdp
)
$ErrorActionPreference = 'Stop'
$Work = Join-Path $env:TEMP 'easyrdp-android-ndk'
New-Item $Work -ItemType Directory -Force | Out-Null

foreach ($p in @($Ndk, $Cmake, $Ninja, $OpensslSrc, $FreerdpSrc)) {
    if (-not (Test-Path $p)) { throw "missing path: $p" }
}
$LLVM = Join-Path $Ndk 'toolchains\llvm\prebuilt\windows-x86_64\bin'
$SYS  = Join-Path $Ndk 'toolchains\llvm\prebuilt\windows-x86_64\sysroot'
foreach ($exe in 'clang.exe','llvm-ar.exe','llvm-ranlib.exe') {
    if (-not (Test-Path (Join-Path $LLVM $exe))) { throw "NDK llvm missing $exe" }
}
function Convert-ToWslPath([string]$winPath) {
    return ('/mnt/' + $winPath.Substring(0,1).ToLower() + ($winPath.Substring(2)).Replace('\','/'))
}
$wslNdk = Convert-ToWslPath $Ndk
# clang.exe is a Windows binary: path-like args need Windows form (C:/...);
# only the -c/-o build files resolve through the WSL cwd mapping.
$sysWin = $SYS.Replace('\', '/')

# ---------- [1] OpenSSL android-arm64 via WSL perl + Windows clang interop ----------
# Build tree lives in WSL-native ext4 (~/) - DrvFs (/mnt/c) IO is 10-50x slower.
# Artifacts are copied back to <TEMP>\easyrdp-android-ndk\openssl-android afterwards.
if (-not $SkipOpenssl) {
    $osslOut = Join-Path $Work 'openssl-android'   # final Windows-side location
    New-Item (Join-Path $osslOut 'install') -ItemType Directory -Force | Out-Null
    $wslOpensslSrc = Convert-ToWslPath $OpensslSrc
    $wslOut = Convert-ToWslPath $osslOut
    $bash = @"
set -e
set -o pipefail
export ANDROID_NDK_ROOT='$wslNdk'
WS=`$HOME/easyrdp-android-ndk
rm -rf "`$WS/openssl-src" "`$WS/install"
mkdir -p "`$WS"
cp -r '$wslOpensslSrc' "`$WS/openssl-src"
cd "`$WS/openssl-src"
cat > android-clang.sh <<'WRAPEOF'
#!/bin/bash
exec "$wslNdk/toolchains/llvm/prebuilt/windows-x86_64/bin/clang.exe" --target=aarch64-linux-android24 --sysroot="$sysWin" "`$@"
WRAPEOF
chmod +x android-clang.sh
CC="`$WS/openssl-src/android-clang.sh" AR="$wslNdk/toolchains/llvm/prebuilt/windows-x86_64/bin/llvm-ar.exe" RANLIB="$wslNdk/toolchains/llvm/prebuilt/windows-x86_64/bin/llvm-ranlib.exe" perl Configure android-arm64 no-asm no-shared no-tests no-docs no-engine no-dso no-module --prefix="`$WS/install" 2>&1 | tail -40
make -j8 build_libs 2>&1 | tail -30
make install_sw 2>&1 | tail -10
cp -r "`$WS/install/lib" '$wslOut/install/'
cp -r "`$WS/install/include" '$wslOut/install/'
ls -la '$wslOut/install/lib/'
"@
    # Execute via script file (NOT stdin pipe): long make runs under a piped
    # stdin lose output and produce 0-byte redirected files; a script file is
    # reliable. LF endings, UTF-8 no BOM.
    $shPath = Join-Path $Work 'openssl-build.sh'
    [IO.File]::WriteAllText($shPath, ($bash -replace "`r`n", "`n"), [Text.UTF8Encoding]::new($false))
    Write-Host '[deps] OpenSSL android-arm64: WSL ext4 build start'
    wsl -e bash (Convert-ToWslPath $shPath)
    if ($LASTEXITCODE -ne 0) { throw "OpenSSL android build failed (exit $LASTEXITCODE)" }
    foreach ($l in 'libcrypto.a','libssl.a') {
        if (-not (Test-Path (Join-Path $osslOut "install\lib\$l"))) { throw "OpenSSL output missing $l" }
    }
    Write-Host "[deps] OpenSSL OK: $osslOut\install\lib"
}

# ---------- [2] FreeRDP 2.11.2 android via NDK toolchain + DevEco cmake/ninja ----------
if (-not $SkipFreerdp) {
    $frSrc = Join-Path $Work 'freerdp-src'
    $frBld = Join-Path $Work 'freerdp-build'
    $frOut = Join-Path $Work 'freerdp-android'
    if (Test-Path $frBld) { Remove-Item $frBld -Recurse -Force }
    if (-not (Test-Path $frSrc)) { Copy-Item $FreerdpSrc $frSrc -Recurse }
    New-Item $frOut -ItemType Directory -Force | Out-Null

    # PS 5.1 pitfall: with ErrorActionPreference=Stop, any native stderr output
    # (even harmless CMake deprecation warnings) becomes a terminating error.
    $oldEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    # Channel set mirrors the verified HarmonyOS recipe (HARMONY-DESIGN 4.1):
    # only cliprdr/drdynvc/rdpgfx ON - every other channel explicitly OFF, or
    # BUILTINChannels pulls them into libfreerdp-client2.a's static addin table
    # and the engine link fails on audin/ainput DVC entry symbols.
    $chanOff = @('URBDRC','RDPDR','PRINTER','REDIRECT','RAIL','VIDEO','DISP','RDPSI',
        'TSMF','ECHO','AUDIN','AINPUT','ENCOMSP','LOCATION','RDPWEB','PARALLEL',
        'SERIAL','DRIVE','SCARD','SAMPLES','COMSCRIPT','ALTDOOR','MAC_AUDIO',
        'RDP2TCP','GEOMETRY','RDPSND','RDPEI','SMARTCARD','RDPAPP')
    # NOTE: remdesk stays compiled - client/common tables.c references its
    # VirtualChannelEntryEx unconditionally (ifdef-style macro), so the only
    # way through is to link libremdesk-client.a (added to build-android.ps1).
    $chanArgs = @()
    foreach ($c in $chanOff) { $chanArgs += "-DCHANNEL_$c=OFF" }
    & $Cmake -S $frSrc -B $frBld -G Ninja `
        "-DCMAKE_MAKE_PROGRAM=$Ninja" `
        "-DCMAKE_TOOLCHAIN_FILE=$Ndk\build\cmake\android.toolchain.cmake" `
        -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-24 `
        -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF `
        -DWITH_CLIENT=OFF -DWITH_SERVER=OFF -DWITH_CLIENT_COMMON=ON `
        -DWITH_CHANNELS=ON -DBUILTIN_CHANNELS=ON `
        -DCHANNEL_CLIPRDR=ON -DCHANNEL_DRDYNVC=ON -DCHANNEL_RDPGFX=ON `
        -DWITH_X11=OFF -DWITH_WAYLAND=OFF -DWITH_MANPAGES=OFF -DWITH_GSSAPI=OFF `
        -DWITH_FFMPEG=OFF -DWITH_OPENH264=OFF -DWITH_WINPR_TOOLS=OFF `
        -DWITH_SSE2=OFF -DWITH_CCACHE=OFF -DBUILD_TESTING=OFF `
        -DWITH_INTERNAL_MD4=ON `
        "-DOPENSSL_ROOT_DIR=$Work\openssl-android\install" -DOPENSSL_USE_STATIC_LIBS=TRUE `
        "-DZLIB_LIBRARY=$SYS\usr\lib\aarch64-linux-android\libz.so" `
        "-DZLIB_INCLUDE_DIR=$SYS\usr\include" @chanArgs 2>&1 | Select-Object -Last 6
    $ErrorActionPreference = $oldEap
    if ($LASTEXITCODE -ne 0) { throw "FreeRDP configure failed" }

    & $Ninja -C $frBld winpr freerdp freerdp-client 2>&1 | Select-Object -Last 6
    if ($LASTEXITCODE -ne 0) { throw "FreeRDP build failed" }

    $targets = @(
        @{ leaf = 'libfreerdp2.a';       dest = 'libfreerdp\libfreerdp2.a' },
        @{ leaf = 'libwinpr2.a';         dest = 'winpr\libwinpr\libwinpr2.a' },
        @{ leaf = 'libfreerdp-client2.a';dest = 'client\common\libfreerdp-client2.a' },
        @{ leaf = 'libcliprdr-client.a'; dest = 'channels\cliprdr\client\libcliprdr-client.a' },
        @{ leaf = 'libdrdynvc-client.a'; dest = 'channels\drdynvc\client\libdrdynvc-client.a' },
        @{ leaf = 'librdpgfx-client.a';  dest = 'channels\rdpgfx\client\librdpgfx-client.a' },
        @{ leaf = 'libremdesk-client.a'; dest = 'channels\remdesk\client\libremdesk-client.a' }
    )
    foreach ($t in $targets) {
        $from = Get-ChildItem $frBld -Recurse -Filter $t.leaf -ErrorAction SilentlyContinue | Select-Object -First 1
        if (-not $from) { throw "FreeRDP output missing $($t.leaf)" }
        $to = Join-Path $frOut $t.dest
        New-Item (Split-Path $to -Parent) -ItemType Directory -Force | Out-Null
        Copy-Item $from.FullName $to -Force
    }
    Write-Host "[deps] FreeRDP OK: $frOut"
}

Write-Host '[deps] all done. Next: scripts\build-android.ps1 -Mode probe'
