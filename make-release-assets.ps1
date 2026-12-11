# Build EasyRDP release assets (ASCII-only). Version-driven (v0.1.1+).
# Usage: powershell -ExecutionPolicy Bypass -File make-release-assets.ps1 [-Version 0.1.1]
#   Version defaults to easyrdp-client\src-tauri\tauri.conf.json "version".
# Outputs:
#   EasyRDP-client\dist\EasyRDP-<V>-portable.exe
#   EasyRDP-client\dist\EasyRDP-<V>-win32-x64-portable.zip
#   dist-gateway\EasyRDP-Gateway-<V>-win-x64.zip   (built if missing)
#   EasyRDP-src-<V>.tar.gz                          (sanitized, secrets gate)
#   EasyRDP-client\dist\SHA256SUMS.txt
param(
    [string]$Version = '',
    [string]$VcpkgRoot = 'B:\tools\EasyRDP\vcpkg'
)
$ErrorActionPreference = 'Stop'
$WS   = 'B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP'
$DIST = "$WS\EasyRDP-client\dist"
$CONF = "$WS\easyrdp-client\src-tauri\tauri.conf.json"
if (-not $Version) {
    $Version = ((Get-Content $CONF -Raw -Encoding UTF8 | ConvertFrom-Json).version)
    if (-not $Version) { throw 'cannot resolve version from tauri.conf.json; pass -Version' }
}
$V = $Version
Write-Output "Asset version: $V (from $CONF)"

# 0) portable exe: copy freshly built binary to versioned name
# HOTFIX-20261123 (OTA-LOOP): $Built 必须感知 CARGO_TARGET_DIR——CI/发布流程统一用
# 短路径 target dir（规避 MSVC D8050；20261206 C 盘清理后为 B:\dev\targets\er-target，
# 旧 C:\er-target junction 兜底），旧实现硬编码 target\release 会拿到陈旧
# 旧版本二进制（实证：v0.5.1 资产内容是 0.5.0，用户 OTA 升级死循环）。并加
# FileVersion 硬校验：拷贝源的 PE 版本资源必须等于本次发布版本，否则终止。
$BuiltCandidates = @()
if ($env:CARGO_TARGET_DIR) { $BuiltCandidates += (Join-Path $env:CARGO_TARGET_DIR 'release\easyrdp-app.exe') }
$BuiltCandidates += 'B:\dev\targets\er-target\release\easyrdp-app.exe'
$BuiltCandidates += 'C:\er-target\release\easyrdp-app.exe'
$BuiltCandidates += "$WS\easyrdp-client\target\release\easyrdp-app.exe"
$Built = $null
foreach ($c in $BuiltCandidates) {
    if ((Test-Path $c) -and ((Get-Item $c).LastWriteTime -gt (Get-Date).AddHours(-24))) { $Built = $c; break }
}
if (-not $Built) { foreach ($c in $BuiltCandidates) { if (Test-Path $c) { $Built = $c; break } } }
if (-not $Built) { throw "missing easyrdp-app.exe in any candidate target dir (run package-release.ps1 first)" }
Write-Output "Portable source: $Built (LastWrite=$((Get-Item $Built).LastWriteTime.ToString('s')))"
$fv = (Get-Item $Built).VersionInfo.FileVersion
if ($fv -ne $V) {
    throw ("VERSION MISMATCH GUARD: {0} FileVersion={1} != release version {2} — stale build, aborting (OTA-LOOP hotfix)" -f $Built, $fv, $V)
}
$Exe = "$DIST\EasyRDP-$V-portable.exe"
Copy-Item $Built $Exe -Force
$fv2 = (Get-Item $Exe).VersionInfo.FileVersion
if ($fv2 -ne $V) { throw "post-copy verify failed: $Exe FileVersion=$fv2 != $V" }

# 1) portable zip
$Stage = "$DIST\EasyRDP-$V-win32-x64-portable"
if (Test-Path $Stage) { Remove-Item $Stage -Recurse -Force }
New-Item $Stage -ItemType Directory -Force | Out-Null
Copy-Item $Exe $Stage
Copy-Item "$DIST\LICENSE-FreeRDP.txt" $Stage -ErrorAction SilentlyContinue
$Zip = "$DIST\EasyRDP-$V-win32-x64-portable.zip"
if (Test-Path $Zip) { Remove-Item $Zip -Force }
Compress-Archive -Path "$Stage\*" -DestinationPath $Zip
Remove-Item $Stage -Recurse -Force

# 2) gateway zip (build if missing)
$GwZip = "$WS\dist-gateway\EasyRDP-Gateway-$V-win-x64.zip"
if (-not (Test-Path $GwZip)) {
    Write-Output "Building gateway $V ..."
    Push-Location "$WS\easyrdp-gateway"
    cargo build --release
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw 'gateway build failed' }
    Pop-Location
    # GATEWAY-TARGET FIX 20261204：gateway/.cargo/config.toml target-dir 对
    # cargo build 同样生效，旧实现固定取 easyrdp-gateway\target\release 会拿到陈旧二进制
    # （与客户端 OTA-LOOP 同型隐患——0.6.4 发布前实锤：target\release 残留 11-18 旧 exe）。
    # 改为候选序列 + 新鲜度优先（对齐客户端 $Built 的 CARGO_TARGET_DIR 感知模式）。
    # 20261206 C 盘清理：target-dir 已迁 B:\dev\targets\erdp-tgt（C:\erdp-tgt junction 兜底）。
    $GwExeCand = @('B:\dev\targets\erdp-tgt\release\easyrdp-gateway.exe', 'C:\erdp-tgt\release\easyrdp-gateway.exe', "$WS\easyrdp-gateway\target\release\easyrdp-gateway.exe")
    $GwExe = $null
    foreach ($c in $GwExeCand) { if ((Test-Path $c) -and ((Get-Item $c).LastWriteTime -gt (Get-Date).AddHours(-6))) { $GwExe = $c; break } }
    if (-not $GwExe) { foreach ($c in $GwExeCand) { if (Test-Path $c) { $GwExe = $c; break } } }
    if (-not $GwExe) { throw "missing easyrdp-gateway.exe in any candidate target dir (per .cargo/config.toml target-dir)" }
    Write-Output "Gateway source: $GwExe (LastWrite=$((Get-Item $GwExe).LastWriteTime.ToString('s')))"
    $GwStage = "$WS\dist-gateway\EasyRDP-Gateway-$V-win-x64"
    if (Test-Path $GwStage) { Remove-Item $GwStage -Recurse -Force }
    New-Item $GwStage -ItemType Directory -Force | Out-Null
    Copy-Item $GwExe $GwStage
    Copy-Item "$WS\easyrdp-gateway\README.md" $GwStage -ErrorAction SilentlyContinue
    Copy-Item "$WS\easyrdp-gateway\config.example.toml" $GwStage -ErrorAction SilentlyContinue
    if (Test-Path $GwZip) { Remove-Item $GwZip -Force }
    Compress-Archive -Path "$GwStage\*" -DestinationPath $GwZip
    Remove-Item $GwStage -Recurse -Force
}

# 3) source tarball (written outside the tree to avoid self-inclusion; MUST exclude secrets)
#    TILEGHOST-20261116 fix: SrcTar was written inside $WS (tar self-included, 6.7GB).
#    Now written to the parent dir of EasyRDP.
$SrcTar = "$WS\..\EasyRDP-src-$V.tar.gz"
if (Test-Path $SrcTar) { Remove-Item $SrcTar -Force }
# SRC-WHITELIST 20261204 —— 打包模型反转（彻底解决"无关大数据量吸入源码包"系列问题）：
# 背景链：2026-11-15 secrets-vault 泄漏 → 0.5.1 陈旧二进制（OTA-LOOP）→ 0.6.4 三端产物
# 归档 .enc 撞脱敏门禁 + .wsl-vendor 201MB 依赖镜像将超 Gitee 单附件 100MB 上限——全部
# 同属「全仓打包+黑名单排除」模式的必然产物：任何新增目录都会被自动吸入，只能事后拦截。
# 新规则：源码包只收显式白名单（发布权威源码目录+根文件）；新增无关目录自动不进包；
# 新增需发布的源码目录必须显式修改本清单（发布评审动作）。配套三道门禁：
#   ① 清单 diff：与上一版本源码包顶级条目比对，新增条目=终止（防白名单外吸入）
#   ② 体积硬门禁：源码包 >100MB（Gitee 单附件上限）=终止；较上版 +50% 告警
#   ③ 脱敏扫描（原有，保留并收紧）
$Parent = Split-Path -Parent $WS
$WhiteDirs = @(
    'EasyRDP/.github', 'EasyRDP/crates', 'EasyRDP/deploy-gateway', 'EasyRDP/docs',
    'EasyRDP/EasyRDP-agent', 'EasyRDP/EasyRDP-client', 'EasyRDP/EasyRDP-gateway',
    'EasyRDP/EasyRDP-site', 'EasyRDP/scripts', 'EasyRDP/tools'
)
$WhiteFiles = @(
    'EasyRDP/.gitignore', 'EasyRDP/BUILD-WARNINGS.md', 'EasyRDP/CHANGELOG.md',
    'EasyRDP/HANDOFF-NATIVE-INPUT.md', 'EasyRDP/LICENSE', 'EasyRDP/README.md',
    'EasyRDP/STRUCTURE.md', 'EasyRDP/dr-zip.ps1', 'EasyRDP/make-dr-package.ps1',
    'EasyRDP/make-dr-package-v2.ps1', 'EasyRDP/make-release-assets.ps1', 'EasyRDP/release-log.md'
)
$Excludes = @(
    '--exclude', 'EasyRDP/EasyRDP-client/target',
    '--exclude', 'EasyRDP/EasyRDP-client/target-android',
    '--exclude', 'EasyRDP/EasyRDP-client/target-win',
    '--exclude', 'EasyRDP/EasyRDP-client/dist',
    '--exclude', 'EasyRDP/EasyRDP-client/frames-debug',
    '--exclude', 'EasyRDP/EasyRDP-client/node_modules',
    '--exclude', 'EasyRDP/EasyRDP-client/crates/*/target',
    '--exclude', 'EasyRDP/EasyRDP-client/src-tauri/target',
    '--exclude', 'EasyRDP/EasyRDP-client/src-tauri/gen/android',
    '--exclude', 'EasyRDP/EasyRDP-client/src-tauri/gen/apple',
    '--exclude', 'EasyRDP/EasyRDP-client/harmony/build',
    '--exclude', 'EasyRDP/EasyRDP-client/harmony/.hvigor',
    '--exclude', 'EasyRDP/EasyRDP-client/harmony/oh_modules',
    '--exclude', 'EasyRDP/crates/*/target',
    '--exclude', 'EasyRDP/EasyRDP-gateway/target',
    '--exclude', 'EasyRDP/EasyRDP-agent/target',
    '--exclude', 'EasyRDP/tools/ghost-e2e',
    '--exclude', 'EasyRDP/EasyRDP-site/downloads',
    '--exclude', 'EasyRDP/EasyRDP-site/.backup',
    '--exclude', 'EasyRDP/EasyRDP-site/id_ed25519*',
    '--exclude', 'EasyRDP/EasyRDP-site/*.pem',
    '--exclude', 'EasyRDP/EasyRDP-site/id_*',
    '--exclude', '*/node_modules/*',
    '--exclude', '*/.idea',
    '--exclude', '*/.vscode'
)
# prevTar 基线从仓内（$WS）找历史发布 tar——default-workspace 层曾有 alpha 时代残留
# tar（0.1.0，2026-12-04 实证会让清单 diff 门禁拿错基线误报，残留已清理）
$prevTar = Get-ChildItem (Join-Path $WS 'EasyRDP-src-*.tar.gz') -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -ne "EasyRDP-src-$V.tar.gz" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1
tar -czf $SrcTar -C $Parent @Excludes @WhiteDirs @WhiteFiles
if ($LASTEXITCODE -ne 0) { throw "src tar failed (exit $LASTEXITCODE)" }
# ① 清单 diff 门禁：与上一版本源码包顶级条目比对（小写归一——品牌化大小写改名不算新增；
#    knownAdds=本次发布会话已确认的预期新增，随版本更新）
$KnownAdds = @('easyrdp/crates', 'easyrdp/release-log.md', 'easyrdp/structure.md')
if ($prevTar) {
    $curTop = tar -tzf $SrcTar | ForEach-Object { ($_ -split '/')[0..1] -join '/' } | Sort-Object -Unique
    $prevTop = @(tar -tzf $prevTar.FullName | ForEach-Object { ($_ -split '/')[0..1] -join '/' }) | ForEach-Object { $_.ToLower() } | Sort-Object -Unique
    $added = @($curTop | Where-Object { $l = $_.ToLower(); $l -notin $prevTop -and $l -notin $KnownAdds -and $l -notin @('easyrdp/', 'easyrdp') })
    if ($added.Count -gt 0) { throw "SRC-WHITELIST GATE FAILED: 源码包出现上一版本没有的顶级条目: $($added -join ', ') — 新目录进包必须先更新白名单/豁免集并经发布会话确认" }
}
# ② 体积硬门禁（Gitee 单附件 100MB 上限）
$szMB = [math]::Round((Get-Item $SrcTar).Length / 1MB, 1)
if ($szMB -gt 100) { throw "SRC-SIZE GATE FAILED: 源码包 ${szMB}MB 超 Gitee 单附件 100MB 上限，终止发布" }
if ($prevTar) {
    $prevMB = [math]::Round($prevTar.Length / 1MB, 1)
    if ($szMB -gt ($prevMB * 1.5)) { Write-Warning "源码包 ${szMB}MB 较上版 ${prevMB}MB 增长超 50%——请确认发布内容" }
}
Write-Output "src tar: EasyRDP-src-$V.tar.gz = ${szMB}MB (whitelist mode; prev=$($prevTar.Name))"
# ③ Sanitization gate: fail if secrets/signing/credentials appear in the tar
$leak = tar -tzf $SrcTar | Select-String -Pattern 'secrets-vault|signing/|\.enc$|/key$|id_ed25519|\.pem$' | Select-Object -First 1
if ($leak) { throw "SANITIZATION GATE FAILED: source tarball contains $($leak.Line)" }
# Move back to project root (path convention) and sanity-check size (<200MB)
$FinalTar = "$WS\EasyRDP-src-$V.tar.gz"
Move-Item $SrcTar $FinalTar -Force
$tarSize = (Get-Item $FinalTar).Length
if ($tarSize -gt 200MB) { throw "source tarball abnormally huge ($([math]::Round($tarSize/1MB))MB) - possible self-inclusion, abort" }
Write-Output "src tar: $([math]::Round($tarSize/1MB,1))MB"

# 4) SHA256SUMS
$files = @($Exe, $Zip, $GwZip, "$WS\EasyRDP-src-$V.tar.gz")
$lines = foreach ($f in $files) {
    $h = (Get-FileHash $f -Algorithm SHA256).Hash.ToLower()
    "$h  $(Split-Path -Leaf $f)"
}
$lines | Set-Content -Encoding ASCII "$DIST\SHA256SUMS.txt"
Get-Content "$DIST\SHA256SUMS.txt"
Get-ChildItem $Exe, $Zip, $GwZip, "$WS\EasyRDP-src-$V.tar.gz" | Select Name, Length
