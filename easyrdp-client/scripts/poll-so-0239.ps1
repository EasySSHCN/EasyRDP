param([int]$IntervalSec = 75, [int]$MaxIter = 60)
$so = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\src\main\jniLibs\arm64-v8a\libeasyrdp_app_lib.so"
$log = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\poll-so-20261212-0239.log"
$cut = [datetime]"2026-12-12 02:39:00"
$zeroStreak = 0
$prevLibCpu = -1.0
$stall = 0
for ($i = 1; $i -le $MaxIter; $i++) {
    $f = Get-Item $so -ErrorAction SilentlyContinue
    $procs = Get-CimInstance Win32_Process -Filter "Name='cargo.exe' or Name='rustc.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -like '*easyrdp-app*' -or $_.CommandLine -like '*easyrdp_app_lib*' }
    $cargo = @($procs | Where-Object { $_.Name -eq 'cargo.exe' }).Count
    $libCpu = 0.0
    foreach ($p in ($procs | Where-Object { $_.Name -eq 'rustc.exe' })) {
        $cp = (Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue).CPU
        if ($cp) { $libCpu += [double]$cp }
    }
    $line = "{0}  so {1}  {2}  cargo={3} rustcCpu={4}" -f (Get-Date -Format "HH:mm:ss"), $f.LastWriteTime.ToString("HH:mm:ss"), $f.Length.ToString("N0"), $cargo, [math]::Round($libCpu,1)
    Add-Content -Path $log -Value $line -Encoding UTF8
    Write-Output $line
    if ($f.LastWriteTime -gt $cut -and $f.Length -gt 24000000) { Write-Output "VERDICT=READY"; break }
    if ($cargo -eq 0) { $zeroStreak++ } else { $zeroStreak = 0 }
    if ($zeroStreak -ge 2) { Write-Output "VERDICT=STALLED"; break }
    if ($libCpu -gt 0) {
        if ($prevLibCpu -ge 0 -and ($libCpu - $prevLibCpu) -lt 3.0) { $stall++ } else { $stall = 0 }
        $prevLibCpu = $libCpu
        if ($stall -ge 3) { Write-Output "VERDICT=HANG"; break }
    }
    Start-Sleep -Seconds $IntervalSec
}
