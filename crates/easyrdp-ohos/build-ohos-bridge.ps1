# EasyRDP P0: easyrdp-ohos (NAPI bridge) 双架构构建脚本
# 用法: .\build-ohos-bridge.ps1 [-Arch aarch64|x86_64|both] [-Install] [-Hap]
# 依赖前置:
#   - rustup target add aarch64-unknown-linux-ohos x86_64-unknown-linux-ohos（已装）
#   - FreeRDP/OpenSSL ohos 静态库: %TEMP%\easyrdp-ohos-poc\（aarch64）与
#     %TEMP%\easyrdp-ohos-poc-x64\（x86_64）
#   - easyrdp-rdp 依赖路径 = %TEMP%\easyrdp-ohos-poc-x64\client-poc（最新补丁副本，
#     含 OHOS OpenSSL provider 成对加载 / register_static_addin_provider 统一 /
#     ensure_winsock_started 非 Windows 桩 / musl cuserid 守卫）
# 产物:
#   %TEMP%\easyrdp-ohos-poc\cargo-target\aarch64-unknown-linux-ohos\release\libeasyrdp_napi.so   (真机)
#   %TEMP%\easyrdp-ohos-poc-x64\cargo-target\x86_64-unknown-linux-ohos\release\libeasyrdp_napi.so (模拟器)
# -Install: 拷入 ..\..\easyrdp-client\harmony\entry\libs\{arm64-v8a,x86_64}\
# -Hap:     重建 HAP（harmony 工程，debug 签名）
param(
    [ValidateSet("aarch64", "x86_64", "both")]
    [string]$Arch = "both",
    [switch]$Install,
    [switch]$Hap
)

$ErrorActionPreference = "Continue"
$crate  = $PSScriptRoot
$LLVM   = "C:\PROGRA~1\Huawei\DEVECO~1\sdk\default\OPENHA~1\native\llvm\bin"
$LLVMF  = "C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\native\llvm\bin"
$SYSROOT = "C:/PROGRA~1/Huawei/DEVECO~1/sdk/default/OPENHA~1/native/sysroot"
$POCA   = Join-Path $env:TEMP "easyrdp-ohos-poc"        # aarch64 静态库/目标缓存
$POCX   = Join-Path $env:TEMP "easyrdp-ohos-poc-x64"    # x64 静态库/目标缓存
$arShort = "$LLVM\llvm-ar.exe"  # cc-rs AR 按空白拆分，必须短路径

$targets = if ($Arch -eq "both") { @("aarch64", "x86_64") } else { @($Arch) }

foreach ($a in $targets) {
    if ($a -eq "aarch64") {
        $tgt = "aarch64-unknown-linux-ohos"; $poc = $POCA
        $FR  = "$POCA\freerdp-ohos";         $SSL = "$POCA\openssl-ohos\install\lib"
        $linkTarget = "--target=aarch64-linux-ohos"
        $sysLib = "aarch64-linux-ohos"
        $env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_LINKER = "$LLVMF\clang.exe"
        $rfPath = "CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_RUSTFLAGS"
        $ccKey = "CC_aarch64_unknown_linux_ohos"; $cxxKey = "CXX_aarch64_unknown_linux_ohos"
        $arKey = "AR_aarch64_unknown_linux_ohos"; $cflagsKey = "CFLAGS_aarch64_unknown_linux_ohos"
    } else {
        $tgt = "x86_64-unknown-linux-ohos"; $poc = $POCX
        $FR  = "$POCX\freerdp-ohos-x64";    $SSL = "$POCX\openssl-ohos\install\lib64"
        $linkTarget = "--target=x86_64-linux-ohos"
        $sysLib = "x86_64-linux-ohos"
        $env:CARGO_TARGET_X86_64_UNKNOWN_LINUX_OHOS_LINKER = "$LLVMF\clang.exe"
        $rfPath = "CARGO_TARGET_X86_64_UNKNOWN_LINUX_OHOS_RUSTFLAGS"
        $ccKey = "CC_x86_64_unknown_linux_ohos"; $cxxKey = "CXX_x86_64_unknown_linux_ohos"
        $arKey = "AR_x86_64_unknown_linux_ohos"; $cflagsKey = "CFLAGS_x86_64_unknown_linux_ohos"
    }

    $rf = @(
        "-C", "link-arg=$linkTarget",
        "-C", "link-arg=--sysroot=$SYSROOT",
        "-C", "link-arg=-fuse-ld=lld",
        "-C", "link-arg=-Wl,--gc-sections",
        "-C", "link-arg=-Wl,-z,max-page-size=16384",
        "-L", "native=$FR\client\common",
        "-L", "native=$FR\libfreerdp",
        "-L", "native=$FR\winpr\libwinpr",
        "-L", "native=$FR\channels\cliprdr\client",
        "-L", "native=$FR\channels\drdynvc\client",
        "-L", "native=$FR\channels\rdpgfx\client",
        "-L", "native=$SSL",
        "-l", "static=rdpgfx-client", "-l", "static=drdynvc-client", "-l", "static=cliprdr-client",
        "-l", "static=freerdp-client2", "-l", "static=freerdp2", "-l", "static=winpr2",
        "-l", "static=ssl", "-l", "static=crypto",
        "-L", "native=$SYSROOT/usr/lib/$sysLib", "-l", "dylib=z"
    )
    Set-Item -Path "env:$rfPath" -Value ($rf -join " ")

    # freerdp2-sys system-deps 静态链接覆盖
    $env:SYSTEM_DEPS_LINK = "static"
    $env:SYSTEM_DEPS_FREERDP2_NO_PKG_CONFIG = "1";        $env:SYSTEM_DEPS_FREERDP2_LIB = "freerdp2"
    $env:SYSTEM_DEPS_FREERDP2_LIB_DIR = "$FR\libfreerdp"
    $env:SYSTEM_DEPS_WINPR2_NO_PKG_CONFIG = "1";          $env:SYSTEM_DEPS_WINPR2_LIB = "winpr2"
    $env:SYSTEM_DEPS_WINPR2_LIB_DIR = "$FR\winpr\libwinpr"
    $env:SYSTEM_DEPS_FREERDP_CLIENT2_NO_PKG_CONFIG = "1"; $env:SYSTEM_DEPS_FREERDP_CLIENT2_LIB = "freerdp-client2"
    $env:SYSTEM_DEPS_FREERDP_CLIENT2_LIB_DIR = "$FR\client\common"

    # cc crate -> OHOS clang（短路径 + --target；cc 按空白拆分 CC，绝不能用带空格路径）
    Set-Item -Path "env:$ccKey"    -Value "$LLVM\clang.exe --target=$sysLib --sysroot=$SYSROOT -D__MUSL__"
    Set-Item -Path "env:$cxxKey"   -Value "$LLVM\clang++.exe --target=$sysLib --sysroot=$SYSROOT -D__MUSL__"
    Set-Item -Path "env:$arKey"    -Value $arShort
    Set-Item -Path "env:$cflagsKey" -Value "-fPIC -ffunction-sections -fdata-sections"
    $env:OPENSSL_DIR = $null; $env:OPENSSL_LIB_DIR = $null; $env:OPENSSL_NO_VENDOR = $null

    $env:CARGO_TARGET_DIR = "$poc\cargo-target"
    $log = Join-Path $poc "cargo-napi-$($a.Substring(0,3)).log"

    $t0 = Get-Date
    Write-Host "=== cargo build ($tgt) -> $env:CARGO_TARGET_DIR ==="
    Push-Location $crate
    cargo build --target $tgt --release 2>&1 |
        Tee-Object -FilePath $log |
        Select-String -Pattern "^(error|   Compiling easyrdp|    Finished|error\[)" |
        Select-Object -First 40 | ForEach-Object { $_.Line }
    $code = $LASTEXITCODE
    Pop-Location
    Write-Host "cargo($tgt) exit=$code elapsed=$([int]((Get-Date) - $t0).TotalSeconds)s"
    if ($code -ne 0) {
        Write-Host "=== errors ==="
        Get-Content $log -Encoding UTF8 | Select-String -Pattern "^error" -Context 0, 14 |
            Select-Object -First 8 | ForEach-Object { $_.Line; $_.Context.PostContext }
        throw "cargo build failed for $tgt"
    }

    $so = "$env:CARGO_TARGET_DIR\$tgt\release\libeasyrdp_napi.so"
    Write-Host "=== NEEDED check: $so ==="
    & "$LLVMF\llvm-readelf.exe" -h $so | Select-String -Pattern "Class|Machine|Type"
    & "$LLVMF\llvm-readelf.exe" -d $so | Select-String -Pattern "NEEDED|SONAME"
    & "$LLVMF\llvm-nm.exe" -D $so 2>$null | Select-String -Pattern "napi_register_module_v1"
}

if ($Install) {
    $harmony = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\harmony\entry\libs"
    New-Item -ItemType Directory -Force -Path "$harmony\arm64-v8a" | Out-Null
    New-Item -ItemType Directory -Force -Path "$harmony\x86_64" | Out-Null
    $soA = "$POCA\cargo-target\aarch64-unknown-linux-ohos\release\libeasyrdp_napi.so"
    $soX = "$POCX\cargo-target\x86_64-unknown-linux-ohos\release\libeasyrdp_napi.so"
    if (Test-Path $soA) { Copy-Item -Force $soA "$harmony\arm64-v8a\libeasyrdp_napi.so"; Write-Host "installed aarch64 -> entry\libs\arm64-v8a" }
    if (Test-Path $soX) { Copy-Item -Force $soX "$harmony\x86_64\libeasyrdp_napi.so";   Write-Host "installed x86_64 -> entry\libs\x86_64" }
}

if ($Hap) {
    $env:JAVA_HOME = "C:\Program Files\Java\jdk-21.0.9+10"
    $env:PATH += ";C:\Program Files\Huawei\DevEco Studio\tools\hvigor\bin;C:\Program Files\Huawei\DevEco Studio\tools\ohpm\bin;C:\Program Files\Huawei\DevEco Studio\tools\node;C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\toolchains"
    Push-Location "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\harmony"
    hvigorw.bat --mode module -p module=entry@default -p product=default -p buildMode=debug assembleHap 2>&1 | Select-Object -Last 8
    Write-Host "HAP exit=$LASTEXITCODE"
    Pop-Location
}
Write-Host "BUILD_OHOS_BRIDGE_DONE"
