# scanhdr.ps1：扫描 capture.bin 中所有 [W=1366][H=800] 头部出现位置，检查记录间隔规律
param([string]$Bin, [long]$Max = 200000000)
$bytes = [IO.File]::ReadAllBytes($Bin)
$pat = [byte[]](0x56,0x05,0x00,0x00,0x20,0x03,0x00,0x00)
$hits = New-Object System.Collections.Generic.List[long]
for ($i = 0; $i -lt [Math]::Min($bytes.Length - 8, $Max); $i++) {
    if ($bytes[$i] -eq 0x56 -and $bytes[$i+1] -eq 0x05 -and $bytes[$i+2] -eq 0 -and $bytes[$i+3] -eq 0 -and $bytes[$i+4] -eq 0x20 -and $bytes[$i+5] -eq 0x03 -and $bytes[$i+6] -eq 0 -and $bytes[$i+7] -eq 0) {
        $hits.Add($i)
    }
}
"total hits: $($hits.Count)"
$prev = -100
$deltaList = New-Object System.Collections.Generic.List[long]
for ($k = 0; $k -lt [Math]::Min($hits.Count, 40); $k++) {
    $d = if ($prev -lt 0) { $hits[$k] } else { $hits[$k] - $prev }
    "hit$k off=$($hits[$k]) delta=$d"
    $prev = $hits[$k]
}
