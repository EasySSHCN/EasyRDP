# EasyRDP i18n 字典 -> 鸿蒙 rawfile JSON 生成脚本（gen-i18n-ets.ps1）
#
# 方案: docs/方案-手机版UI设计.md §4.6 / §8.3 —— 鸿蒙字典由桌面字典脚本生成，保证双端零漂移。
# 输入: easyrdp-client/src/ui/i18n-dict-{zh-CN,zh-TW,en,ko}.js（export default { "key": "value", ... }）
# 输出: easyrdp-client/harmony/entry/src/main/resources/rawfile/i18n/<lang>.json
#       扁平 key -> value，UTF-8 无 BOM。
# 用法: powershell -ExecutionPolicy Bypass -File easyrdp-client\scripts\gen-i18n-ets.ps1
# 兼容: Windows PowerShell 5.1（无 PS7 专有语法）。
#
# 解析策略：逐行正则提取词条，容忍单双引号与尾逗号；"// " 注释行自动跳过；
# JS 字符串转义（\" \\ \/ \b \f \n \r \t \uXXXX）先还原，再按 JSON 规则转义落盘。

$ErrorActionPreference = "Stop"
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

# ---- 路径定位（与当前工作目录无关：脚本位于 <client>\scripts 下）----
$scriptDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$clientRoot = Split-Path -Parent $scriptDir
$uiDir      = Join-Path $clientRoot "src\ui"
$outDir     = Join-Path $clientRoot "harmony\entry\src\main\resources\rawfile\i18n"
$langs      = @("zh-CN", "zh-TW", "en", "ko")

# ---- 词条行正则：双引号 / 单引号 两套（值内转义安全，行尾逗号可无）----
$rxDouble = '^\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:\\.|[^"\\])*)"\s*,?\s*$'
$rxSingle = "^\s*'((?:[^'\\]|\\.)*)'\s*:\s*'((?:\\.|[^'\\])*)'\s*,?\s*$"

function Unescape-Js([string]$s) {
  # 还原 JS 字符串转义；其余字符原样保留
  $sb = New-Object System.Text.StringBuilder
  $i = 0
  while ($i -lt $s.Length) {
    $c = $s[$i]
    if ($c -eq [char]92 -and ($i + 1) -lt $s.Length) {
      $n = [string]$s[$i + 1]; $i += 2
      if     ($n -eq '"') { [void]$sb.Append('"') }
      elseif ($n -eq '\') { [void]$sb.Append('\') }
      elseif ($n -eq '/') { [void]$sb.Append('/') }
      elseif ($n -eq 'b') { [void]$sb.Append([char]8) }
      elseif ($n -eq 'f') { [void]$sb.Append([char]12) }
      elseif ($n -eq 'n') { [void]$sb.Append([char]10) }
      elseif ($n -eq 'r') { [void]$sb.Append([char]13) }
      elseif ($n -eq 't') { [void]$sb.Append([char]9) }
      elseif ($n -eq 'u') {
        if (($i + 4) -le $s.Length) {
          $hex = $s.Substring($i, 4); $i += 4
          [void]$sb.Append([char][Convert]::ToInt32($hex, 16))
        }
      }
      else { [void]$sb.Append($n) }
    } else {
      [void]$sb.Append($c); $i++
    }
  }
  return $sb.ToString()
}

function Escape-Json([string]$s) {
  # JSON 转义（仅必转字符；非 ASCII 保持 UTF-8 原样输出，文件可读）
  $s = $s.Replace('\', '\\')                                    # \ -> \\
  $s = $s.Replace('"', '\"')                                    # " -> \"
  $s = $s.Replace(([string][char]8),  '\b')
  $s = $s.Replace(([string][char]12), '\f')
  $s = $s.Replace(([string][char]10), '\n')
  $s = $s.Replace(([string][char]13), '\r')
  $s = $s.Replace(([string][char]9),  '\t')
  return $s
}

function Parse-Dict([string]$path) {
  $lines = [System.IO.File]::ReadAllLines($path, [System.Text.Encoding]::UTF8)
  $map = [ordered]@{}
  foreach ($line in $lines) {
    $m = [regex]::Match($line, $rxDouble)
    if (-not $m.Success) { $m = [regex]::Match($line, $rxSingle) }
    if ($m.Success) {
      $k = Unescape-Js $m.Groups[1].Value
      $v = Unescape-Js $m.Groups[2].Value
      if (-not $map.Contains($k)) { $map[$k] = $v }   # 重复 key 以首次出现为准
    }
  }
  return $map
}

# ---- 解析四份字典，汇总全量 key 集（以 zh-CN 基准包最先遍历定序）----
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }

$allKeys = [ordered]@{}
$dicts   = @{}
foreach ($lang in $langs) {
  $src = Join-Path $uiDir ("i18n-dict-{0}.js" -f $lang)
  if (-not (Test-Path $src)) { throw ("缺少字典文件: {0}" -f $src) }
  $map = Parse-Dict $src
  $dicts[$lang] = $map
  foreach ($k in $map.Keys) { if (-not $allKeys.Contains($k)) { $allKeys[$k] = $true } }
}

# ---- 生成四份扁平 JSON（UTF-8 无 BOM）----
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$mobCount   = @{}
$totalCount = @{}
$warned     = $false

foreach ($lang in $langs) {
  $map = $dicts[$lang]
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("{`n")
  $first = $true
  $missing = @()
  foreach ($k in $allKeys.Keys) { if (-not $map.Contains($k)) { $missing += $k } }
  foreach ($k in $allKeys.Keys) {
    # 该语言缺失的 key 不落盘：ArkTS 侧 i18n 按「当前语言 -> zh-CN -> key」回退链兜底，
    # 落空串会短路回退链，故跳过（是否补词条以 [warn] 为准）。
    if (-not $map.Contains($k)) { continue }
    $v = $map[$k]
    if (-not $first) { [void]$sb.Append(",`n") }
    [void]$sb.Append('  "' + (Escape-Json $k) + '": "' + (Escape-Json $v) + '"')
    $first = $false
  }
  [void]$sb.Append("`n}`n")

  $dest = Join-Path $outDir ("{0}.json" -f $lang)
  [System.IO.File]::WriteAllText($dest, $sb.ToString(), $utf8NoBom)

  $mob = 0
  foreach ($k in $map.Keys) { if ($k.StartsWith("mob.")) { $mob++ } }
  $mobCount[$lang]   = $mob
  $totalCount[$lang] = $map.Count

  if ($missing.Count -gt 0) {
    $warned = $true
    $head = ($missing | Select-Object -First 5) -join ", "
    Write-Host ("[warn] {0}: 缺 {1} 个 key（未落盘，运行时走 zh-CN 回退；建议补词条）: {2}" -f $lang, $missing.Count, $head)
  }
}

# ---- 统计输出 ----
Write-Host "== gen-i18n-ets 完成 =="
foreach ($lang in $langs) {
  $destPath = Join-Path $outDir ("{0}.json" -f $lang)
  Write-Host ("{0}: 总条数 {1}，mob.* {2} 条 -> {3}" -f $lang, $totalCount[$lang], $mobCount[$lang], $destPath)
}
$base = $dicts[$langs[0]].Count
$sameKeys = $true
foreach ($lang in $langs) { if ($dicts[$lang].Count -ne $base) { $sameKeys = $false } }
if (-not $warned -and $sameKeys) {
  Write-Host "key 集一致性: 四语完全一致 ✓"
} else {
  Write-Host "key 集一致性: 存在缺失/不一致，请检查上方 [warn] ✗"
}
