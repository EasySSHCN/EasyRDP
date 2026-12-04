# rundelta.ps1：载入->桌面转换 10 连接专项取证（每次连接前开始录屏）
param([int]$Cycles = 10)
$ErrorActionPreference = "Continue"
$root = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\tools\ghost-e2e"
Add-Type @'
using System; using System.Runtime.InteropServices;
public class RCo { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
public struct RECT { public int L,T,R,B; } }
'@
for ($i = 1; $i -le $Cycles; $i++) {
    $tag = "gd$('{0:D2}' -f $i)"
    $dir = Join-Path $env:TEMP "ghost-e2e-$tag"
    Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Get-Process easyrdp-app -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
    $log = Join-Path $dir "coordinator.log"
    function Log($m) { $line = "{0} {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $m; Add-Content -Path $log -Value $line }
    # 录屏先于连接
    $hicapJob = Start-Process -FilePath powershell -ArgumentList "-ExecutionPolicy Bypass -File `"$root\hicap.ps1`" -OutDir `"$dir`" -DurationSec 45 -MaxFps 200" -PassThru -WindowStyle Hidden
    Log "hicap started pid=$($hicapJob.Id)"
    Start-Sleep -Seconds 2
    $env:EASYRDP_PRESENT_AUDIT = '1'
    $env:EASYRDP_PRESENT_AUDIT_DIR = Join-Path $dir 'present-audit'
    $appJob = Start-Process -FilePath "$env:TEMP\easyrdp-app.exe" -PassThru
    Log "app started pid=$($appJob.Id)"
    $hw = [IntPtr]::Zero
    for ($k = 0; $k -lt 180; $k++) {
        $p = Get-Process easyrdp-app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
        if ($p) {
            $r0 = New-Object RCo+RECT
            [void][RCo]::GetWindowRect($p.MainWindowHandle, [ref]$r0)
            if (($r0.R - $r0.L) -gt 500 -and ($r0.B - $r0.T) -gt 400) { $hw = $p.MainWindowHandle; break }
        }
        Start-Sleep -Milliseconds 500
    }
    if ($hw -eq [IntPtr]::Zero) { Log "main window not found"; Stop-Process -Id $hicapJob.Id -Force -ErrorAction SilentlyContinue; continue }
    $r = New-Object RCo+RECT; [void][RCo]::GetWindowRect($hw, [ref]$r)
    Log "main window $($r.L),$($r.T)"
    Start-Sleep -Seconds 5
    $cx = $r.L + 100; $cy = $r.T + 265
    [RCo]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 300
    foreach ($n in 1,2) {
        [RCo]::mouse_event(0x02,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 50
        [RCo]::mouse_event(0x04,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 120
    }
    Log "connect clicked attempt"
    # 等原生窗口
    $ok = $false
    for ($k = 0; $k -lt 60; $k++) {
        $np = Get-Process easyrdp-app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match '远程桌面' } | Select-Object -First 1
        if ($np) { $ok = $true; break }
        Start-Sleep -Milliseconds 500
    }
    if (-not $ok) { Log "native window timeout"; Get-Process easyrdp-app -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 3; Stop-Process -Id $hicapJob.Id -Force -ErrorAction SilentlyContinue; continue }
    Log "native window up - recording load->desktop transition"
    Start-Sleep -Seconds 25
    Log "cycle $i done"
    Get-Process easyrdp-app -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
    Stop-Process -Id $hicapJob.Id -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
}
"ALL CYCLES DONE"
