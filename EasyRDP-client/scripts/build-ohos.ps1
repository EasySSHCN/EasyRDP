#requires -Version 5.1
<#
.SYNOPSIS
EasyRDP OHOS（HarmonyOS）Rust 引擎交叉构建脚本 —— 产品化 P0 固化（2026-12-03）。

.DESCRIPTION
把 HARMONY-DESIGN.md §4.1 已验证的构建链（POC 蓝本：
  %TEMP%\easyrdp-ohos-poc-x64\build-rust-native-x64.ps1  （x86_64）
  %TEMP%\easyrdp-ohos-poc\build-rust-native-ohos.ps1     （aarch64））
固化为产品仓脚本。全部覆盖均为环境变量（linker / RUSTFLAGS / system-deps / cc），
不修改任何仓库构建配置；EasyRDP-rdp/build.rs 在非 Windows 目标自动旁路
（CARGO_CFG_WINDOWS 检查），静态通道库由 -l static= 直接进链接行。

流程（每个架构）：
  [1] 依赖静态库与工具链自检（缺失即报错，指向 HARMONY-DESIGN.md §4.1）
  [2] cargo build -p easyrdp-rdp --features native（rlib）
  [3] cargo build --example freerdp_probe（全量链接探针）
  [4] llvm-strip + readelf 自检（Machine/NEEDED）+ 符号抽查
产物：<ClientDir>\target\ohos-artifacts\freerdp_probe.<arch>.elf（strip 后）

.PARAMETER Arch
目标架构：x64（x86_64-unknown-linux-ohos，模拟器）/ aarch64（真机）/ both。

.PARAMETER ClientDir
easyrdp-client 工作区根。默认：脚本所在目录的上一级。

.PARAMETER FreerdpDir
FreeRDP ohos 静态库根（须含 client\common、libfreerdp、winpr\libwinpr、
channels\{cliprdr,drdynvc,rdpgfx}\client）。默认取 POC 产物位置。

.PARAMETER OpensslDir
OpenSSL ohos 静态库根（须含 libcrypto.a / libssl.a）。默认取 POC 产物位置
（OpenSSL 安装目录按架构不同：x64=lib64，aarch64=lib，脚本自动探测）。

.PARAMETER TargetDir
cargo CARGO_TARGET_DIR。默认 <ClientDir>\target（target 级 RUSTFLAGS 只作用于
ohos 目标，与桌面构建互不污染）。

.PARAMETER Example
探针 example 名。默认 freerdp_probe。传空串或 -NoProbe 跳过探针（只编 rlib）。

.EXAMPLE
powershell -File scripts\build-ohos.ps1 -Arch x64      # 模拟器探针验证
powershell -File scripts\build-ohos.ps1 -Arch aarch64  # 真机/HAP 用
powershell -File scripts\build-ohos.ps1 -Arch both
#>
[CmdletBinding()]
param(
    [ValidateSet('both', 'x64', 'aarch64')]
    [string]$Arch = 'both',
    [string]$ClientDir = '',
    [string]$FreerdpDir = '',
    [string]$OpensslDir = '',
    [string]$TargetDir = '',
    [string]$Example = 'freerdp_probe',
    [switch]$NoProbe
)

# PS5.1 注意：cargo 把进度写 stderr，2>&1 下 EAP=Stop 会把每行 stderr 变
# terminating error 中断脚本（POC 蓝本即用 Continue + 显式 exit code 检查）。
$ErrorActionPreference = 'Continue'

# ---------------------------------------------------------------------------
# 路径解析
# ---------------------------------------------------------------------------
if (-not $ClientDir) {
    $ClientDir = Split-Path -Parent (Split-Path -Parent $PSCommandPath)
}
$ClientDir = (Resolve-Path $ClientDir).Path
if (-not (Test-Path (Join-Path $ClientDir 'Cargo.toml'))) {
    Write-Host "[build-ohos] FATAL: -ClientDir 下没有 Cargo.toml：$ClientDir"
    exit 1
}

# DevEco OHOS native 根：优先环境变量，其次默认安装位置；含空格时转 8.3 短路径
# （踩坑 §4.1：cmake/ninja/OpenSSL Makefile 不转义含空格的 --sysroot/AR）。
$ndkEnv = $env:OHOS_NDK_HOME
if ($ndkEnv) { $ndkEnv = (Join-Path $ndkEnv 'native') }
$NDK = @($ndkEnv, 'C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\native') |
    Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $NDK) {
    Write-Host '[build-ohos] FATAL: 找不到 DevEco OHOS native 根（llvm/sysroot）。'
    Write-Host '  设 OHOS_NDK_HOME=<...openharmony> 或安装 DevEco Studio 默认路径。'
    exit 1
}
function Get-ShortPath([string]$p) {
    if ($p -notmatch '\s') { return $p }
    $s = & cmd.exe /c "for %I in (`"$p`") do @echo %~sI" 2>$null
    if ($LASTEXITCODE -eq 0 -and $s) { return ($s | Select-Object -Last 1).Trim() }
    return $p
}
$NDK_SHORT = Get-ShortPath $NDK
$LLVM_BIN  = Join-Path $NDK 'llvm\bin'
# cc-rs/cargo 对 CC/LINKER 一律按空格切词 → 编译器路径必须无空格（8.3 短路径，
# §4.1 踩坑同源）；llvm-strip 等由 pwsh & 调用可继续用完整路径。
$LLVM_BIN_SHORT = Join-Path $NDK_SHORT 'llvm\bin'
$SYSROOT   = (Join-Path $NDK_SHORT 'sysroot') -replace '\\', '/'
if (-not (Test-Path (Join-Path $LLVM_BIN 'clang.exe'))) {
    Write-Host "[build-ohos] FATAL: clang 不存在：$(Join-Path $LLVM_BIN 'clang.exe')"
    exit 1
}

# 静态库根默认值 = POC 产物（本轮已验证；未来产物迁入正式目录后用参数覆盖）
$PocA64 = Join-Path $env:TEMP 'easyrdp-ohos-poc'
$PocX64 = Join-Path $env:TEMP 'easyrdp-ohos-poc-x64'

# 每架构参数表
$ARCHS = @{
    x64 = @{
        triple      = 'x86_64-unknown-linux-ohos'
        clangtarget = 'x86_64-linux-ohos'
        sysrootlib  = "$SYSROOT/usr/lib/x86_64-linux-ohos"
        poc         = $PocX64
        opensslsub  = 'install\lib64'
        frsub       = 'freerdp-ohos-x64'
    }
    aarch64 = @{
        triple      = 'aarch64-unknown-linux-ohos'
        clangtarget = 'aarch64-linux-ohos'
        sysrootlib  = "$SYSROOT/usr/lib/aarch64-linux-ohos"
        poc         = $PocA64
        opensslsub  = 'install\lib'
        frsub       = 'freerdp-ohos'
    }
}
$selected = if ($Arch -eq 'both') { @('x64', 'aarch64') } else { @($Arch) }

if (-not $TargetDir) { $TargetDir = Join-Path $ClientDir 'target' }
$Artifacts = Join-Path $TargetDir 'ohos-artifacts'

# 动态环境变量赋值（$env:"name" 不是合法语法，走 Set-Item）
function Set-Env([string]$name, [string]$value) {
    Set-Item -LiteralPath ("env:" + $name) -Value $value
}
function Remove-Env([string]$name) {
    Remove-Item -LiteralPath ("env:" + $name) -ErrorAction SilentlyContinue
}

# ---------------------------------------------------------------------------
# 依赖自检：FreeRDP/OpenSSL 静态库
# ---------------------------------------------------------------------------
function Resolve-LibDirs([string]$archName) {
    $a = $ARCHS[$archName]

    $fr = $FreerdpDir
    if (-not $fr) { $fr = Join-Path $a.poc $a.frsub }
    if (-not (Test-Path $fr)) {
        Write-Host "[build-ohos] FATAL [$archName]: FreeRDP ohos 静态库根不存在：$fr"
        Write-Host '  构建方法：docs\HARMONY-DESIGN.md §4.1 步骤 2（SDK cmake + ninja +'
        Write-Host '  ohos.toolchain.cmake，ninja winpr freerdp freerdp-client）。'
        Write-Host '  或用 -FreerdpDir 指向已有产物（POC: %TEMP%\easyrdp-ohos-poc*\freerdp-ohos*）。'
        exit 1
    }
    $frDirs = @(
        (Join-Path $fr 'client\common'),
        (Join-Path $fr 'libfreerdp'),
        (Join-Path $fr 'winpr\libwinpr'),
        (Join-Path $fr 'channels\cliprdr\client'),
        (Join-Path $fr 'channels\drdynvc\client'),
        (Join-Path $fr 'channels\rdpgfx\client')
    )
    # cmake/ninja 产出的静态库带 lib 前缀（Unix 约定），lld -l static=<name> 按 lib<name>.a 解析
    $frLibs = @('libfreerdp-client2.a', 'libfreerdp2.a', 'libwinpr2.a',
        'libcliprdr-client.a', 'libdrdynvc-client.a', 'librdpgfx-client.a')
    foreach ($lib in $frLibs) {
        $hit = $frDirs | Where-Object { Test-Path (Join-Path $_ $lib) } | Select-Object -First 1
        if (-not $hit) {
            Write-Host "[build-ohos] FATAL [$archName]: 缺少静态库 $lib（在 $fr 之下）"
            Write-Host '  构建方法：docs\HARMONY-DESIGN.md §4.1 步骤 2；'
            Write-Host '  通道库需 -DCHANNEL_CLIPRDR/DRDYNVC/RDPGFX=ON -DBUILTIN_CHANNELS=ON。'
            exit 1
        }
    }

    $ssl = $OpensslDir
    if (-not $ssl) { $ssl = Join-Path (Join-Path $a.poc 'openssl-ohos') $a.opensslsub }
    if ((-not (Test-Path (Join-Path $ssl 'libcrypto.a'))) -or (-not (Test-Path (Join-Path $ssl 'libssl.a')))) {
        Write-Host "[build-ohos] FATAL [$archName]: OpenSSL ohos 静态库缺失（$ssl 下须有 libcrypto.a/libssl.a）"
        Write-Host '  构建方法：docs\HARMONY-DESIGN.md §4.1 步骤 1（WSL perl + make，'
        Write-Host '  linux-aarch64 no-asm no-shared no-module，clang.exe interop 包装）。'
        Write-Host '  或用 -OpensslDir 指向已有产物。'
        exit 1
    }
    return @{ fr = $fr; frDirs = $frDirs; ssl = $ssl }
}

# ---------------------------------------------------------------------------
# 单架构构建
# ---------------------------------------------------------------------------
function Build-Arch([string]$archName) {
    $a = $ARCHS[$archName]
    $libs = Resolve-LibDirs $archName
    $fr = $libs.fr; $frDirs = $libs.frDirs; $ssl = $libs.ssl
    $triple = $a.triple
    $t0 = Get-Date
    Write-Host "=== [$archName] target=$triple"
    Write-Host "    FreeRDP=$fr"
    Write-Host "    OpenSSL=$ssl"
    Write-Host "    SYSROOT=$SYSROOT"

    # -- 环境（target 级 RUSTFLAGS 只作用该目标；system-deps 关 pkg-config） --
    $prefix = $triple.ToUpperInvariant() -replace '-', '_'
    Set-Env 'CARGO_TARGET_DIR' $TargetDir
    Set-Env "CARGO_TARGET_${prefix}_LINKER" "$LLVM_BIN_SHORT\clang.exe"
    $rf = @(
        '-C', "link-arg=--target=$($a.clangtarget)",
        '-C', "link-arg=--sysroot=$SYSROOT",
        '-C', 'link-arg=-fuse-ld=lld',
        '-C', 'link-arg=-Wl,--gc-sections',
        '-C', 'link-arg=-Wl,-z,max-page-size=16384'
    )
    foreach ($d in $frDirs) { $rf += @('-L', "native=$d") }
    $rf += @(
        '-L', "native=$ssl",
        '-l', 'static=rdpgfx-client', '-l', 'static=drdynvc-client', '-l', 'static=cliprdr-client',
        '-l', 'static=freerdp-client2', '-l', 'static=freerdp2', '-l', 'static=winpr2',
        '-l', 'static=ssl', '-l', 'static=crypto',
        '-L', "native=$($a.sysrootlib)", '-l', 'dylib=z'
    )
    Set-Env "CARGO_TARGET_${prefix}_RUSTFLAGS" ($rf -join ' ')
    Set-Env 'SYSTEM_DEPS_LINK' 'static'
    Set-Env 'SYSTEM_DEPS_FREERDP2_NO_PKG_CONFIG' '1'
    Set-Env 'SYSTEM_DEPS_FREERDP2_LIB' 'freerdp2'
    Set-Env 'SYSTEM_DEPS_FREERDP2_LIB_DIR' "$fr\libfreerdp"
    Set-Env 'SYSTEM_DEPS_WINPR2_NO_PKG_CONFIG' '1'
    Set-Env 'SYSTEM_DEPS_WINPR2_LIB' 'winpr2'
    Set-Env 'SYSTEM_DEPS_WINPR2_LIB_DIR' "$fr\winpr\libwinpr"
    Set-Env 'SYSTEM_DEPS_FREERDP_CLIENT2_NO_PKG_CONFIG' '1'
    Set-Env 'SYSTEM_DEPS_FREERDP_CLIENT2_LIB' 'freerdp-client2'
    Set-Env 'SYSTEM_DEPS_FREERDP_CLIENT2_LIB_DIR' "$fr\client\common"
    # cc（ring asm / EasyRDP-core vendor libfko）；cc 环境变量用下划线 target 名
    $ccTarget = $triple.ToLowerInvariant() -replace '-', '_'
    Set-Env "CC_$ccTarget"  "$LLVM_BIN_SHORT\clang.exe --target=$($a.clangtarget) --sysroot=$SYSROOT -D__MUSL__"
    Set-Env "CXX_$ccTarget" "$LLVM_BIN_SHORT\clang++.exe --target=$($a.clangtarget) --sysroot=$SYSROOT -D__MUSL__"
    Set-Env "AR_$ccTarget"  "$LLVM_BIN_SHORT\llvm-ar.exe"
    Set-Env "CFLAGS_$ccTarget" '-fPIC -ffunction-sections -fdata-sections'
    Remove-Env 'OPENSSL_DIR'; Remove-Env 'OPENSSL_LIB_DIR'; Remove-Env 'OPENSSL_NO_VENDOR'

    Set-Location $ClientDir

    # -- [2] rlib --
    Write-Host "=== [$archName] cargo build -p easyrdp-rdp --features native（rlib）"
    $out = & cargo build -p easyrdp-rdp --features native --target $triple --release 2>&1
    $out | Select-String -Pattern '^(error|error\[|    Finished|   Compiling easyrdp)' |
        Select-Object -First 40 | ForEach-Object { Write-Host $_.ToString() }
    if ($LASTEXITCODE -ne 0) {
        Write-Host '--- cargo 输出尾部（诊断） ---'
        $out | Select-Object -Last 40 | ForEach-Object { Write-Host $_.ToString() }
        Write-Host "[build-ohos] FATAL [$archName]: rlib 编译失败（exit=$LASTEXITCODE）"
        exit 1
    }

    # -- [3] 探针全量链接 --
    if ($Example -and -not $NoProbe) {
        Write-Host "=== [$archName] cargo build --example $Example（全量链接）"
        $out = & cargo build -p easyrdp-rdp --example $Example --features native --target $triple --release 2>&1
        $out | Select-String -Pattern '^(error|error\[|    Finished|   Compiling easyrdp)' |
            Select-Object -First 40 | ForEach-Object { Write-Host $_.ToString() }
        if ($LASTEXITCODE -ne 0) {
            Write-Host '--- cargo 输出尾部（诊断） ---'
            $out | Select-Object -Last 40 | ForEach-Object { Write-Host $_.ToString() }
            Write-Host "[build-ohos] FATAL [$archName]: 探针链接失败（exit=$LASTEXITCODE）"
            exit 1
        }

        # -- [4] strip + readelf 自检 --
        $rel = Join-Path $TargetDir "$triple\release\examples"
        $exe = Join-Path $rel $Example
        if (-not (Test-Path $exe)) { $exe = Join-Path $rel "$Example.exe" }
        if (-not (Test-Path $exe)) {
            Write-Host "[build-ohos] FATAL [$archName]: 探针产物不存在：$rel"
            exit 1
        }
        New-Item -ItemType Directory -Force -Path $Artifacts | Out-Null
        $outElf = Join-Path $Artifacts "$Example.$archName.elf"
        Copy-Item $exe $outElf -Force
        & "$LLVM_BIN\llvm-strip.exe" $outElf
        Write-Host "=== [$archName] 产物（strip 后 $((Get-Item $outElf).Length) bytes）：$outElf"
        & "$LLVM_BIN\llvm-readelf.exe" -h $outElf | Select-String -Pattern 'Machine|Type' | ForEach-Object { Write-Host ('    ' + $_.ToString().Trim()) }
        $needed = & "$LLVM_BIN\llvm-readelf.exe" -d $outElf | Select-String -Pattern 'NEEDED'
        Write-Host ("    NEEDED: " + (($needed | ForEach-Object { $_.ToString().Trim() }) -join ' | '))
        & "$LLVM_BIN\llvm-nm.exe" $outElf 2>$null |
            Select-String -Pattern ' (T|t) (freerdp_connect|nla_client_begin|OSSL_PROVIDER_load|freerdp_register_addin_provider)' |
            Select-Object -First 6 | ForEach-Object { Write-Host ('    ' + $_.ToString().Trim()) }
    }
    Write-Host "=== [$archName] DONE exit=0  elapsed=$([int]((Get-Date) - $t0).TotalSeconds)s"
}

foreach ($archName in $selected) { Build-Arch $archName }
Write-Host '[build-ohos] ALL DONE'
