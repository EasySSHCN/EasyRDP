#requires -Version 5.1
<#
.SYNOPSIS
EasyRDP 鸿蒙（HarmonyOS）HAP 构建 + 归档脚本 —— 发布流水线鸿蒙章节（HARMONY-REL 20261203）。

.DESCRIPTION
封装 DevEco 环境变量 + hvigorw assembleHap（工程目录调用），产物校验
（signed HAP 存在 + 大小 > 1MB）后归一命名 EasyRDP-<versionName>-harmony.hap
复制到 -OutDir（默认 网站端\current\产物\harmony\ 归档位）。

设计给发布主链调用（release.sh 第 2.5 步经 powershell.exe -File 调用）：
  - 任何失败：日志落盘 + Write-Host FAIL + exit 1，绝不抛未处理异常；
  - 调用方（release.sh）用 `|| echo` 降级——鸿蒙构建失败不阻塞主发布链。
日志：scripts\harmony-build.log（追加式）。
版本号唯一来源：harmony\AppScope\app.json5（versionName；versionCode 只读校验，勿动）。

.PARAMETER OutDir
产物输出目录（自动创建）。默认 <EasyRDP>\网站端\current\产物\harmony\。

.PARAMETER ProjectDir
harmony 工程根（含 build-profile.json5 / hvigorw 工程）。默认 <EasyRDP>\easyrdp-client\harmony\。

.PARAMETER SkipBuild
跳过 hvigorw 构建，直接复用工程 outputs 里已有 signed HAP 做校验+归档
（发布复跑 --skip-build 场景幂等省时；产物不存在仍会 Fail）。

.EXAMPLE
powershell -ExecutionPolicy Bypass -File scripts\build-harmony.ps1
powershell -File scripts\build-harmony.ps1 -OutDir "$env:TEMP\easyrdp-hap-test"
powershell -File scripts\build-harmony.ps1 -SkipBuild
#>
param(
    [string]$OutDir = '',
    [string]$ProjectDir = '',
    [switch]$SkipBuild
)
$ErrorActionPreference = 'Continue'
$t0 = Get-Date

# $PSScriptRoot 在参数默认值求值阶段不可用（PS5.1），脚本体内解析
$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$EasyRoot = Split-Path -Parent $ScriptRoot

# 中文目录名经 char codes 构建（与 publish-win-gwconsole.ps1 同款兜底，防执行环境按 ANSI 读源）
$wzdl = -join [char[]](0x7F51, 0x7AD9, 0x7AEF)   # 网站端
$cpw  = -join [char[]](0x4EA7, 0x7269)           # 产物
if (-not $OutDir)     { $OutDir     = Join-Path $EasyRoot "$wzdl\current\$cpw\harmony" }
if (-not $ProjectDir) { $ProjectDir = Join-Path $EasyRoot 'easyrdp-client\harmony' }
$LogFile = Join-Path $ScriptRoot 'harmony-build.log'

function Log([string]$m) { Add-Content -Path $LogFile -Value ("$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m") -Encoding UTF8 }
function Fail([string]$m) {
    Log "FAIL $m"
    Write-Host "[build-harmony] FAIL: $m"
    exit 1
}

Log "==== build-harmony 开始 OutDir=$OutDir ProjectDir=$ProjectDir SkipBuild=$($SkipBuild.IsPresent)"

# ---------------------------------------------------------------------------
# [1] 工程与版本自检
# ---------------------------------------------------------------------------
if (-not (Test-Path (Join-Path $ProjectDir 'build-profile.json5'))) {
    Fail "harmony 工程根不正确（缺 build-profile.json5）: $ProjectDir"
}
$appJson5 = Join-Path $ProjectDir 'AppScope\app.json5'
if (-not (Test-Path $appJson5)) { Fail "找不到版本来源 $appJson5" }
$raw = Get-Content $appJson5 -Raw -Encoding UTF8
$versionName = $null; $versionCode = $null
if ($raw -match '"versionName"\s*:\s*"([^"]+)"') { $versionName = $Matches[1] }
if ($raw -match '"versionCode"\s*:\s*(\d+)')     { $versionCode = $Matches[1] }
if (-not $versionName) { Fail "无法从 app.json5 提取 versionName（正则未命中）" }
Log "版本来源 app.json5: versionName=$versionName versionCode=$($versionCode -as [string])（versionCode 只读，勿动）"

# ---------------------------------------------------------------------------
# [2] DevEco 环境变量 + hvigorw assembleHap
# ---------------------------------------------------------------------------
$hapOut = Join-Path $ProjectDir 'entry\build\default\outputs\default'
$hap = Join-Path $hapOut 'entry-default-signed.hap'

if (-not $SkipBuild) {
    $env:DEVECO_SDK_HOME = 'C:\Program Files\Huawei\DevEco Studio\sdk'
    $env:JAVA_HOME = 'C:\Program Files\Java\jdk-21.0.9+10'
    $env:PATH += ';C:\Program Files\Huawei\DevEco Studio\tools\hvigor\bin;C:\Program Files\Huawei\DevEco Studio\tools\ohpm\bin;C:\Program Files\Huawei\DevEco Studio\tools\node'

    # DevEco 安装根 = SDK 路径上两级（...\sdk → ...\DevEco Studio）；tools\hvigor\bin 固定布局
    $devecoRoot = Split-Path -Parent (Split-Path -Parent $env:DEVECO_SDK_HOME)
    $hvigorw = @(
        (Join-Path $devecoRoot 'tools\hvigor\bin\hvigorw.bat'),
        'C:\Program Files\Huawei\DevEco Studio\tools\hvigor\bin\hvigorw.bat'
    ) | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $hvigorw) { $hvigorw = Get-Command hvigorw.bat -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source }
    if (-not $hvigorw) { Fail "找不到 hvigorw.bat（检查 DevEco Studio 安装路径 tools\hvigor\bin）" }
    Log "hvigorw: $hvigorw"

    Write-Host "[build-harmony] hvigorw assembleHap --mode module -p product=default --no-daemon（增量约 1-3 分钟）…"
    Push-Location $ProjectDir
    $out = & $hvigorw assembleHap --mode module '-p' 'product=default' --no-daemon 2>&1
    $code = $LASTEXITCODE
    Pop-Location
    # 日志全文落盘；控制台只回显错误/结果行（PS5.1：cargo/hvigor stderr 多行，EAP=Continue + 显式 exit code）
    $out | ForEach-Object { $_.ToString() } | Add-Content -Path $LogFile -Encoding UTF8
    if ($code -ne 0) {
        ($out | Select-Object -Last 30 | ForEach-Object { $_.ToString() }) | ForEach-Object { Write-Host "  | $_" }
        Fail "hvigorw assembleHap exit=$code（详见 $LogFile 尾部）"
    }
    Log "hvigorw assembleHap exit=0"
}
else {
    Log "SkipBuild=1 跳过 hvigorw，复用已有产物"
    if (-not (Test-Path $hap)) { Fail "SkipBuild 但产物不存在: $hap" }
}

# ---------------------------------------------------------------------------
# [3] 产物校验（存在 + >1MB）+ 归一命名归档
# ---------------------------------------------------------------------------
if (-not (Test-Path $hap)) {
    Fail "signed HAP 不存在: $hap（hvigorw 显示成功但产物缺失，检查 signingConfigs/构建模式）"
}
$srcLen = (Get-Item $hap).Length
if ($srcLen -le 1MB) { Fail "signed HAP 大小 $srcLen bytes ≤ 1MB，疑似残包" }

if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Force -Path $OutDir | Out-Null }
$dst = Join-Path $OutDir ("EasyRDP-{0}-harmony.hap" -f $versionName)
Copy-Item $hap $dst -Force
$dstItem = Get-Item $dst
if ($dstItem.Length -ne $srcLen) { Fail "归档后大小不一致 src=$srcLen dst=$($dstItem.Length)" }
$sha = (Get-FileHash $dst -Algorithm SHA256).Hash.ToLowerInvariant()
$elapsed = [int]((Get-Date) - $t0).TotalSeconds
Log "OK 产物=$dst size=$($dstItem.Length) sha256=$sha elapsed=${elapsed}s"
Write-Host ("[build-harmony] OK: {0}  {1:N1} MB  sha256={2}  ({3}s)" -f $dst, ($dstItem.Length / 1MB), $sha, $elapsed)
exit 0
