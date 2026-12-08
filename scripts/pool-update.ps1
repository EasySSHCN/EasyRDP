# pool-update.ps1 - 按条目 id 更新机器池 detail(追加防坑备注)与状态流转(唯一正规入口),带校验与写后读回
# 用法:
#   .\pool-update.ps1 -Id R-20261119-005 -DetailAppend "备注文本" [-Note "statusHistory note"]
#   .\pool-update.ps1 -Id R-xxx -Status 已开发未发布 [-Note "备注"]            # 状态流转
#   .\pool-update.ps1 -Id R-xxx -Status 完成发布 -ReleaseVersion 0.6.5        # 发布收口
# 【双池一致性根治 2026-12-08】状态流转一律走本脚本(受控词表+releaseVersion 联动+留痕),
#   禁止再现写一次性脚本直改 requirements-pool.json;写成功后自动同步人工池台账(sync-pool-md.ps1)。
# PS5.1 兼容：仅用 cmdlet，不用 .NET 静态方法；Set-Content -Encoding UTF8 在 PS5.1 下写带 BOM UTF-8
param(
    [Parameter(Mandatory=$true)][string]$Id,
    [string]$DetailAppend = '',
    [string]$Note = '',
    [string]$Status = '',
    [string]$ReleaseVersion = ''
)
$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$PoolFile = Join-Path (Split-Path -Parent $ScriptRoot) 'reqpool\requirements-pool.json'
$LOG  = Join-Path (Split-Path -Parent $ScriptRoot) 'reqpool\pool-add.log'

if (-not $DetailAppend -and -not $Status) { Write-Output "ERR -DetailAppend 与 -Status 至少提供一个"; exit 1 }
$ALLOWED_STATUS = @('记录','待开发','已实现','已开发未发布','暂缓','已关闭','完成发布','已完成')
if ($Status -and $Status -notin $ALLOWED_STATUS) { Write-Output "ERR 非法状态词「$Status」;仅允许: $($ALLOWED_STATUS -join ' / ')"; exit 1 }

$pool = Get-Content $PoolFile -Raw -Encoding UTF8 | ConvertFrom-Json
$item = $pool.items | Where-Object { $_.id -eq $Id } | Select-Object -First 1
if (-not $item) { Write-Output "ERR 未找到条目 $Id"; exit 1 }

# —— 状态流转(受控词表 + releaseVersion 联动,对齐 release-check 防过期护栏口径)
if ($Status) {
    $oldStatus = $item.status
    if ($Status -in @('记录','待开发')) {
        if ($item.PSObject.Properties['releaseVersion']) {
            $item.PSObject.Properties.Remove('releaseVersion')
            Write-Output "WARN 已移除原 releaseVersion(记录/待开发 不得携带版本)"
        }
    }
    if ($Status -in @('完成发布','已完成')) {
        if ($ReleaseVersion) {
            $item | Add-Member -NotePropertyName releaseVersion -NotePropertyValue $ReleaseVersion -Force
        } elseif (-not $item.PSObject.Properties['releaseVersion']) {
            Write-Output "ERR 状态=$Status 必须携带 -ReleaseVersion(发布版本号)"; exit 1
        }
    } elseif ($ReleaseVersion) {
        $item | Add-Member -NotePropertyName releaseVersion -NotePropertyValue $ReleaseVersion -Force
    }
    if (@($item.PSObject.Properties.Name) -notcontains 'statusHistory') {
        $item | Add-Member -NotePropertyName statusHistory -NotePropertyValue @() -Force
    }
    $autoNote = "status: $oldStatus → $Status$(if ($ReleaseVersion) { "(v$ReleaseVersion)" })"
    $histNote = if ($Note) { $Note } else { $autoNote }
    $item.statusHistory = @($item.statusHistory) + @([pscustomobject]@{
        status = $Status
        at     = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
        note   = $histNote
    })
    $item.status = $Status
    $Note = ''   # 留痕已并入状态流转记录,避免重复追加
}

if (-not (@($item.PSObject.Properties.Name) -contains 'detail')) { Write-Output "ERR 条目无 detail 字段"; exit 1 }
if ($DetailAppend) {
    $item.detail = $item.detail + "`n【防坑备注 $((Get-Date).ToString('yyyy-MM-dd'))】$DetailAppend"
}
if ($Note -and @($item.PSObject.Properties.Name) -contains 'statusHistory') {
    $newHist = @($item.statusHistory) + @([pscustomobject]@{
        status = $item.status
        at     = (Get-Date).ToString('yyyy-MM-ddTHH:mm:sszzz')
        note   = $Note
    })
    $item.statusHistory = $newHist
}

$json = ConvertTo-Json $pool -Depth 12
ConvertTo-Json $pool -Depth 12 | Set-Content $PoolFile -Encoding UTF8

# 写后读回复核
$check = Get-Content $PoolFile -Raw -Encoding UTF8 | ConvertFrom-Json
$checkItem = $check.items | Where-Object { $_.id -eq $Id } | Select-Object -First 1
$probe = if ($DetailAppend) { $DetailAppend.Substring(0, [Math]::Min(40, $DetailAppend.Length)) } else { '' }
$detailOk = ($checkItem -and $checkItem.detail.Contains($probe))
$statusOk = (-not $Status) -or ($checkItem -and $checkItem.status -eq $Status)
if ($detailOk -and $statusOk) {
    # 双池一致性钩子:机器池变化后自动同步人工池台账
    & (Join-Path $ScriptRoot 'sync-pool-md.ps1') | Out-Null
    Add-Content -Path $LOG -Value "$(Get-Date -Format s) [pool-update] $Id 更新成功$(if ($Status) { "(status→$Status)" })$(if ($DetailAppend) { " (detail+$($DetailAppend.Length)字)" }),人工池台账已同步" -Encoding UTF8
    Write-Output "OK $Id 更新已复核通过$(if ($Status) { ",状态→$Status" }),人工池台账已自动同步"
} else {
    Write-Output "ERR 读回复核失败，请检查 $PoolFile"
    exit 1
}


