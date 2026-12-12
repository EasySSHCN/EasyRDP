# pool-status-20261204.ps1 - R-20261203-003 状态推进：待开发 → 已开发未发布（测试 exe manifest 修复完成）
# 机制同 pool-update.ps1：脚本化 JSON 修改（禁手工内联），PS5.1 兼容（cmdlet only，含中文须带 BOM），
# 写后读回复核，日志入 reqpool\pool-add.log
$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$PoolFile = Join-Path (Split-Path -Parent $ScriptRoot) 'reqpool\requirements-pool.json'
$LOG      = Join-Path (Split-Path -Parent $ScriptRoot) 'reqpool\pool-add.log'

$Id = 'R-20261203-003'
$pool = Get-Content $PoolFile -Raw -Encoding UTF8 | ConvertFrom-Json
$item = $pool.items | Where-Object { $_.id -eq $Id } | Select-Object -First 1
if (-not $item) { Write-Output "ERR 未找到条目 $Id"; exit 1 }
if ($item.status -ne '待开发') { Write-Output "WARN 条目当前状态为 $($item.status)（预期 待开发），仍执行推进" }

$item.status = '已开发未发布'
$now = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
$note = '实现完成并验证（双轨互补机制）：①构建期 tests/ 目标——build.rs 注入 cargo:rustc-link-arg-tests=/MANIFEST:EMBED+/MANIFESTINPUT:<src-tauri/windows/tests.manifest>，新增 src-tauri/tests/smoke.rs 使包有 tests target（rustc-link-arg-tests 只按 kind=Test 匹配，cargo#10937 实证，lib 单测不在其范围）；②运行期 lib 单测 harness——.cargo/config.toml [target."cfg(windows)"] runner=.cargo/test-runner.cmd（%~dp0 自定位，ConfigRelativePath 相对 config 目录解析与 cwd 无关）→ test-runner.ps1：exe 无嵌入 manifest（检索 <assembly 特征）时写外部 <exe>.manifest 再启动，-Force 幂等（每次自仓内源刷新，残留不 shadow），已嵌 bins 直通；③弃用记录：config rustflags 全局 /MANIFESTINPUT 炸第三方 crate build script 链接（LNK1327 实证）、pwsh7 本机 PATH 缺失改 OS 自带 powershell.exe 5.1、cargo 1.99 CARGO_CFG_WINDOWS 为空串改用 CARGO_CFG_TARGET_OS。验证（lead 亲跑全绿 exit=0）：裸 cargo test -p easyrdp-app 于 workspace root 与 src-tauri（CI 模拟 cwd）双路全绿（lib 74/0/1 + smoke 3/0）；回归 core 130/0、rdp 37/0、gateway 122/0；bins easyrdp-app.exe 嵌入校验 Common-Controls token True/<assembly True/仓内 tests.manifest 特征文本零泄漏（tauri manifest 完好）。已知限制：rust-analyzer/IDE 直点单测不经 cargo runner 仍崩（文档化）；target/deps 下 <exe>.manifest 残留属构建缓存无害。留痕 release-log.md（新建）。'
$newHist = @($item.statusHistory) + @([pscustomobject]@{ status = '已开发未发布'; at = $now; note = $note })
$item.statusHistory = $newHist

ConvertTo-Json $pool -Depth 12 | Set-Content $PoolFile -Encoding UTF8
Add-Content -Path $LOG -Value ("{0} pool-status R-20261203-003 待开发->已开发未发布 (测试 exe manifest 双轨修复，lead 亲验四路全绿)" -f $now) -Encoding UTF8

$chk = Get-Content $PoolFile -Raw -Encoding UTF8 | ConvertFrom-Json
$it2 = $chk.items | Where-Object { $_.id -eq $Id } | Select-Object -First 1
Write-Output ("{0} -> {1} | statusHistory: {2} 条" -f $it2.id, $it2.status, @($it2.statusHistory).Count)
