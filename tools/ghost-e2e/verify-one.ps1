# verify-one.ps1 v2 —— GHOSTFIX4/5 轻量验证：动态找窗口 + 1 次连接 + 交互 + present-audit（无屏幕抓帧）
$ErrorActionPreference = "Continue"
$dir = Join-Path $env:TEMP "ghost-verify-gf5"
Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Get-Process easyrdp-app -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3
$log = Join-Path $dir "coordinator.log"
function Log($m) { Add-Content -Path $log -Value ("{0} {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $m) }
$env:EASYRDP_PRESENT_AUDIT = '1'
$env:EASYRDP_PRESENT_AUDIT_DIR = Join-Path $dir 'present-audit'
Add-Type @'
using System; using System.Runtime.InteropServices;
public class VA {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out VR r);
  [DllImport("user32.dll")] public static extern bool EnumWindows(VCB cb, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder s, int n);
  public delegate bool VCB(IntPtr h, IntPtr l);
  public struct VR { public int L, T, Rt, B; }
  public static IntPtr FindClass(string prefix) {
    IntPtr res = IntPtr.Zero;
    EnumWindows((h, l) => { var c = new System.Text.StringBuilder(64); GetClassNameW(h, c, 64); if (c.ToString().StartsWith(prefix)) { res = h; return false; } return true; }, IntPtr.Zero);
    return res;
  }
}
'@
$appJob = Start-Process -FilePath "$env:TEMP\easyrdp-app.exe" -PassThru
Log "app started pid=$($appJob.Id)"
Start-Sleep -Seconds 8
$mw = [IntPtr]::Zero
for ($k = 0; $k -lt 60; $k++) {
    $pp = Get-Process easyrdp-app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($pp) {
        $r0 = New-Object VA+VR
        [void][VA]::GetWindowRect($pp.MainWindowHandle, [ref]$r0)
        if (($r0.Rt - $r0.L) -gt 500 -and ($r0.B - $r0.T) -gt 400) { $mw = $pp.MainWindowHandle; break }
    }
    Start-Sleep -Milliseconds 500
}
if ($mw -eq [IntPtr]::Zero) { Log "main window not found"; Get-Process easyrdp-app -EA SilentlyContinue | Stop-Process -Force; exit 1 }
$r1 = New-Object VA+VR
[void][VA]::GetWindowRect($mw, [ref]$r1)
$cx = $r1.L + 100; $cy = $r1.T + 265
Log "main window $($r1.L),$($r1.T); click connect at $cx,$cy"
[VA]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 300
foreach ($n in 1,2) {
    [VA]::mouse_event(0x02,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 50
    [VA]::mouse_event(0x04,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 120
}
Log "connect clicked"
Start-Sleep -Seconds 30
$hw = [VA]::FindClass("EasyRDP_NAT")
if ($hw -ne [IntPtr]::Zero) {
    $r = New-Object VA+VR
    [void][VA]::GetWindowRect($hw, [ref]$r)
    Log "native window $($r.L),$($r.T) w=$($r.Rt-$r.L) h=$($r.B-$r.T)"
    $bx = $r.Rt - 60; $by = $r.T + 20
    for ($i = 0; $i -lt 6; $i++) { [VA]::SetCursorPos($bx - $i*25, $by); Start-Sleep -Milliseconds 150 }
    Log "hover done"
    [VA]::SetCursorPos($r.L + 200, $r.T + 12); Start-Sleep -Milliseconds 200
    [VA]::mouse_event(0x02,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 80
    for ($i = 1; $i -le 12; $i++) { [VA]::SetCursorPos($r.L + 200 + $i*8, $r.T + 12 + $i*3); Start-Sleep -Milliseconds 40 }
    [VA]::mouse_event(0x04,0,0,0,[UIntPtr]::Zero)
    Log "drag done"
    for ($i = 0; $i -lt 20; $i++) { [VA]::SetCursorPos($r.L + 300 + $i*15, $r.T + 400 + ($i%2)*40); Start-Sleep -Milliseconds 60 }
    Log "cursor done"
} else { Log "native window NOT found" }
Start-Sleep -Seconds 5
Get-Process easyrdp-app -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Log "DONE"
"done: $dir"
