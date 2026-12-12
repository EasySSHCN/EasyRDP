# lint-mobile-ui.ps1 —— EasyRDP 移动端 UI 结构门禁的 Windows 包装（2026-12-12）
#
# 为什么需要这层包装：
#   门禁本体是 Node ESM 脚本（同目录 lint-mobile-ui.mjs），Windows 侧提交前/发布前统一用
#   PowerShell 调用；包装只做两件事 —— 定位 node、**原样透传退出码**，绝不把失败吞成 0。
# 判据：node scripts/lint-mobile-ui.mjs 的退出码 0=通过 / 1=违规，本脚本照抄返回。
# 编码：本文件含中文注释，必须 UTF-8 **带 BOM**（PowerShell 5.1 对无 BOM 文件按 GBK 解码，
#   多字节序列会吞掉行尾换行；scripts/check-ps1-bom.ps1 就是拦这个回归的）。
#
# 用法（在 easyrdp-client 目录）：
#   powershell -ExecutionPolicy Bypass -File scripts\lint-mobile-ui.ps1
param()

$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$mjs = Join-Path $here 'lint-mobile-ui.mjs'
if (-not (Test-Path $mjs)) {
    Write-Host ("lint-mobile-ui: FAIL 找不到门禁本体 {0}" -f $mjs)
    exit 1
}
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    Write-Host "lint-mobile-ui: FAIL 找不到 node（需 Node 18+；本机 v24.22.2）"
    exit 1
}
& $node.Source $mjs
$code = $LASTEXITCODE
Write-Host ("lint-mobile-ui.ps1: node 退出码 {0}" -f $code)
exit $code
