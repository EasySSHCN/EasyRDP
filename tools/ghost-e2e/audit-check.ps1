# audit-check.ps1 —— 校验 PAINT 哈希新鲜度（GHOSTFIX5 验证）
param([Parameter(Mandatory)][string]$Dir)
$audit = Join-Path $Dir 'present-audit\audit.log'
$lastFull = ''
$pairs = @()
$stale = 0; $fresh = 0; $nFull = 0; $nPaint = 0; $nDelta = 0; $nDrop = 0
foreach ($line in Get-Content $audit) {
    if ($line.StartsWith('FULL') -or $line.StartsWith('ENGINE')) {
        if ($line -match 'hash=([0-9a-f]+)') { if ($line.StartsWith('FULL')) { $lastFull = $Matches[1]; $nFull++ } }
    } elseif ($line.StartsWith('PAINT')) {
        $nPaint++
        if ($line -match 'frame_hash=([0-9a-f]+)') {
            $h = $Matches[1]
            if ($h -eq $lastFull) { $fresh++ } else { $stale++; $pairs += "STALE paint_hash=$h lastFull=$lastFull : $line" }
        }
    } elseif ($line -match '^(delta|drop)') { $nDelta++ }
    if ($line -match '^drop') { $nDrop++ }
}
"FULL=$nFull PAINT=$nPaint delta-lines=$nDelta drop=$nDrop"
"PAINT fresh=$fresh stale=$stale"
$pairs | Select -First 10
