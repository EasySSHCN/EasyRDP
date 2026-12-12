# sync-pool-md.ps1 —— 人工池台账段自动生成(根治双池不一致 · 2026-12-08)
# 原则:机器池 reqpool\requirements-pool.json 是唯一权威数据源;
#       docs\需求变更记录池.md 中 <!-- POOL-TABLE:AUTO --> 标记段由本脚本全量生成,
#       人工禁止手改该段;标记段之外(头部规则/历史工作日志)为手工内容,脚本不触碰。
# 用法:
#   powershell -ExecutionPolicy Bypass -File scripts\sync-pool-md.ps1            # 重建生成段
#   powershell -File scripts\sync-pool-md.ps1 -Check                             # 仅校验,不一致 exit 1
# 钩子调用方:pool-add.ps1 / pool-update.ps1 / apply-review.ps1(写池成功后自动 rebuild)
#            release-check.ps1(巡检先 -Check,不一致自动 rebuild+告警,自愈兜底)
param(
    [switch]$Check,
    [string]$PoolPath,
    [string]$MdPath
)
$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if (-not $PoolPath) { $PoolPath = Join-Path $ScriptRoot '..\reqpool\requirements-pool.json' }
if (-not $MdPath)   { $MdPath   = Join-Path $ScriptRoot '..\docs\需求变更记录池.md' }
$ErrorActionPreference = 'Stop'

function Read-PoolJson {
    param([string]$Path)
    $raw = Get-Content $Path -Raw -Encoding UTF8
    try { return ($raw | ConvertFrom-Json) } catch {
        # PS5.1 大文件/特殊字符兜底:JavaScriptSerializer 解除 2MB 限制
        Add-Type -AssemblyName System.Web.Extensions | Out-Null
        $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $ser.MaxJsonLength = [int]::MaxValue
        return $ser.DeserializeObject($raw)
    }
}

# 统一把 Hashtable(兜底解析器产物)与 PSCustomObject(ConvertFrom-Json 产物)的取值统一
function Get-Prop($obj, [string]$name) {
    if ($null -eq $obj) { return $null }
    if ($obj -is [System.Collections.IDictionary]) {
        if ($obj.Contains($name)) { return $obj[$name] } else { return $null }
    }
    $p = $obj.PSObject.Properties[$name]
    if ($p) { return $p.Value } else { return $null }
}

function Escape-Md([string]$s) {
    if ($null -eq $s) { return '' }
    return ($s -replace '\r?\n', ' ' -replace '\|', '\|').Trim()
}

function New-TableLines {
    param($pool)
    $items = @(Get-Prop $pool 'items')
    if ($items.Count -eq 0) { throw '机器池 items 为空,拒绝生成空台账(疑似读池失败)' }
    # 按 id 升序(R-yyyymmdd-nnn 天然有序)
    $sorted = $items | Sort-Object { [string](Get-Prop $_ 'id') }
    $lines = New-Object System.Collections.Generic.List[string]
    $lines.Add("| 编号 | 日期 | 类型 | 标题 | 状态 | 实施版本 |")
    $lines.Add("|---|---|---|---|---|---|")
    foreach ($it in $sorted) {
        $id     = [string](Get-Prop $it 'id')
        $type   = Escape-Md ([string](Get-Prop $it 'type'))
        $title  = Escape-Md ([string](Get-Prop $it 'title'))
        $status = Escape-Md ([string](Get-Prop $it 'status'))
        $createdAt = [string](Get-Prop $it 'createdAt')
        $date = if ($createdAt.Length -ge 10) { $createdAt.Substring(0,10) } else { $createdAt }
        $ver = Get-Prop $it 'releaseVersion'
        $verS = if ($null -ne $ver -and ([string]$ver).Trim()) { [string]$ver } else { '—' }
        $lines.Add(("| {0} | {1} | {2} | {3} | {4} | {5} |" -f $id, $date, $type, $title, $status, $verS))
    }
    return $lines
}

$BEGIN = '<!-- POOL-TABLE:AUTO BEGIN(机器池自动投影,禁止手改;由 scripts\sync-pool-md.ps1 生成) -->'
$END   = '<!-- POOL-TABLE:AUTO END -->'

$pool = Read-PoolJson $PoolPath
$want = New-TableLines $pool
$nItems = $want.Count - 2   # 减去表头与分隔行
$wantBlock = @($BEGIN, '') + $want + @('', $END)

if (-not (Test-Path $MdPath)) { throw "人工池文档不存在: $MdPath" }
$md = Get-Content $MdPath -Encoding UTF8
$text = ($md -join "`n")
$iB = $text.IndexOf($BEGIN)
$iE = $text.IndexOf($END)

if ($iB -lt 0 -or $iE -lt 0 -or $iE -lt $iB) {
    if ($Check) {
        Write-Output "SYNC-CHECK-FAIL 生成段标记缺失($MdPath 中无 POOL-TABLE:AUTO 标记)——先运行 rebuild 模式自动补建"
        exit 1
    }
    # rebuild:标记缺失 → 文档末尾自动补建生成段
    $nl = if ($text.EndsWith("`n")) { '' } else { "`n" }
    $text = $text + $nl + "`n---`n`n## 需求台账(机器池自动投影)`n`n" + ($wantBlock -join "`n") + "`n"
    [IO.File]::WriteAllText($MdPath, $text, (New-Object System.Text.UTF8Encoding($true)))
    Write-Output ("SYNC-REBUILD-OK 标记缺失已补建:共 {0} 条投影" -f $nItems)
    exit 0
}

# 提取现有生成段文本做比对
$jE = $iE + $END.Length
$curBlock = $text.Substring($iB, $jE - $iB)
$wantText = $wantBlock -join "`n"
if ($curBlock -eq $wantText) {
    Write-Output ("SYNC-CHECK-OK 台账与机器池一致:共 {0} 条投影" -f $nItems)
    exit 0
}
if ($Check) {
    Write-Output "SYNC-CHECK-FAIL 台账段与机器池不一致,需运行 rebuild 修复"
    exit 1
}
$newText = $text.Substring(0, $iB) + $wantText + $text.Substring($jE)
[IO.File]::WriteAllText($MdPath, $newText, (New-Object System.Text.UTF8Encoding($true)))
Write-Output ("SYNC-REBUILD-OK 台账已按机器池重建:共 {0} 条投影(旧生成段 {1} 行 → 新 {2} 行)" -f $nItems, ($curBlock -split "`n").Count, ($wantText -split "`n").Count)
exit 0
