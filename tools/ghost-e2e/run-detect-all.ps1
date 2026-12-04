# run-detect-all.ps1
$root = Split-Path -Parent $PSCommandPath
foreach ($n in 2..10) {
    $d = '{0}\ghost-e2e-gd{1:D2}' -f $env:TEMP, $n
    if (Test-Path $d) {
        powershell -ExecutionPolicy Bypass -File (Join-Path $root 'detect-grid.ps1') -Dir $d -TopN 8 2>&1 | Select-Object -Last 1
    }
}
