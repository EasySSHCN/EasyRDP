# complete-client-rename.ps1 —— 完成 easyrdp-client → EasyRDP-client 大小写重命名
# 背景：2026-11-28 批量品牌目录统一时，本目录被某进程 CWD 句柄锁定（子项可改名、
# 目录自身 rename 被拒）。Crates 三目录、Cargo members、活跃脚本引用均已改为
# EasyRDP-client / EasyRDP-* 新名，仅剩本目录大小写未落（Windows 大小写不敏感，
# 期间一切构建/发布不受影响）。
# 用法（在无进程占用 easyrdp-client 时执行，如重启机器后）：
#   powershell -ExecutionPolicy Bypass -File scripts\complete-client-rename.ps1
param()
$ErrorActionPreference = 'Stop'
$parent = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$old = Join-Path $parent 'easyrdp-client'
$new = Join-Path $parent 'EasyRDP-client'
if (-not (Test-Path $old)) {
    if (Test-Path $new) { Write-Host "✅ 已是 EasyRDP-client，无需操作"; exit 0 }
    throw "找不到 $old"
}
# 临时移除工作区防误删 deny（Everyone: DC, S）→ 两步改名 → 恢复
$ws = Split-Path -Parent $parent
icacls $ws /remove:d Everyone | Out-Null
# 2026-12-04 修复：Everyone:(CI)(S,DC) 裸 token 被 PS 解析器当表达式，必须加引号；
# 并增加中间态回滚（第一步改名成功第二步失败时改回原名）
try {
    Rename-Item -LiteralPath $old -NewName 'rdp-tmp-rename' -ErrorAction Stop
    try {
        Rename-Item -LiteralPath (Join-Path $parent 'rdp-tmp-rename') -NewName 'EasyRDP-client' -ErrorAction Stop
        Write-Host "✅ easyrdp-client → EasyRDP-client 完成"
    } catch {
        Rename-Item -LiteralPath (Join-Path $parent 'rdp-tmp-rename') -NewName 'easyrdp-client' -ErrorAction SilentlyContinue
        throw
    }
} finally {
    icacls $ws /deny 'Everyone:(CI)(S,DC)' | Out-Null
}
