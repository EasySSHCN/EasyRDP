# check-ps1-bom.ps1 —— PowerShell 脚本 BOM 门禁（EasyRDP，2026-12-11）
#
# 为什么要这个门禁：PowerShell 5.1 用系统 ANSI（本机 GBK）解码**无 BOM** 的脚本文件。
# 一旦脚本里有中文注释，多字节序列会吞掉行尾换行、把下一行代码并进注释——
# 实测 `shot-fill.ps1` 因此把「百分比赋值」整行吞掉，判据恒真、静默给出错误结果。
# 光"这一次改对"不够，必须在门禁里拦住回归。
#
# 判据：扫描指定目录下 *.ps1，前 3 字节必须是 EF BB BF（UTF-8 BOM）。
#   - 默认只对「含非 ASCII 字符」的脚本强制（纯 ASCII 脚本无 BOM 也能安全运行）；
#   - -Strict 时对所有 *.ps1 强制。
#
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts\check-ps1-bom.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\check-ps1-bom.ps1 -Path .. -Recurse -Strict
# 退出码：0 = 通过；1 = 发现缺 BOM（并逐条列出文件与建议修法）。
param(
    [string]$Path = $PSScriptRoot,
    [switch]$Recurse,
    [switch]$Strict,
    [string[]]$Exclude = @()
)

$ErrorActionPreference = 'Stop'
if (-not $Path) { $Path = (Get-Location).Path }
$files = if ($Recurse) { Get-ChildItem -Path $Path -Filter *.ps1 -Recurse -File }
         else { Get-ChildItem -Path $Path -Filter *.ps1 -File }

$bad = @()
$checked = 0
foreach ($f in $files) {
    if ($Exclude -contains $f.Name) { continue }
    $bytes = [IO.File]::ReadAllBytes($f.FullName)
    if ($bytes.Length -lt 3) { continue }
    $hasBom = ($bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    # 非 ASCII 检测：跳过前 3 字节（若是 BOM）
    $scanFrom = if ($hasBom) { 3 } else { 0 }
    $nonAscii = $false
    for ($i = $scanFrom; $i -lt $bytes.Length; $i++) { if ($bytes[$i] -gt 0x7F) { $nonAscii = $true; break } }
    $checked++
    $need = if ($Strict) { $true } else { $nonAscii }
    if ($need -and -not $hasBom) {
        $bad += [pscustomobject]@{ File = $f.FullName; NonAscii = $nonAscii; Size = $bytes.Length }
    }
}

Write-Host ("check-ps1-bom: 扫描 {0} 个 .ps1（Strict={1}），缺 BOM 需修 {2} 个" -f $checked, [bool]$Strict, $bad.Count)
if ($bad.Count -gt 0) {
    $bad | ForEach-Object { Write-Host ("  MISSING-BOM  {0}  (含非ASCII={1}, {2} 字节)" -f $_.File, $_.NonAscii, $_.Size) }
    Write-Host "修法：powershell -ExecutionPolicy Bypass -File scripts\fix-ps1-bom.ps1   （或手动以 UTF-8 带 BOM 重存）"
    exit 1
}
Write-Host "check-ps1-bom: PASS"
exit 0
