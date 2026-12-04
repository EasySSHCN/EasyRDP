# run1.ps1：端到端取证总控（先录屏 → 再启动客户端 → 自动连接 → 场景驱动）
param([string]$Tag = "run1")
$ErrorActionPreference = "Continue"
$dir = Join-Path $env:TEMP "ghost-e2e-$Tag"
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Add-Type @'
using System; using System.Runtime.InteropServices;
public class Co { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern IntPtr FindWindow(string t, string c);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowW(string c, string t);
[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
public struct RECT { public int L,T,R,B; } }
'@
function Log($m) { $line = "{0} {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $m; Write-Host $line; Add-Content -Path (Join-Path $dir "coordinator.log") -Value $line }

# 1) 启动 HiCap（先于连接——满足"录屏从连接发起前开始"）
$hicapJob = Start-Process -FilePath powershell -ArgumentList "-ExecutionPolicy Bypass -File `"$PSScriptRoot\hicap.ps1`" -OutDir `"$dir`" -DurationSec 200 -MaxFps 200" -PassThru -WindowStyle Hidden
Log "hicap started pid=$($hicapJob.Id)"

# 2) 启动客户端（C: 路径副本；B: 路径下 WebView2 创建必败）；开呈现审计
$env:EASYRDP_PRESENT_AUDIT = '1'
$env:EASYRDP_PRESENT_AUDIT_DIR = Join-Path $dir 'present-audit'
$exe = "$env:TEMP\easyrdp-app.exe"
$appJob = Start-Process -FilePath $exe -PassThru
Log "app started pid=$($appJob.Id) audit=$env:EASYRDP_PRESENT_AUDIT_DIR"

# 3) 等主窗口出现（用进程 MainWindowHandle，须可见且尺寸>500x400，最长 90s）
$hw = [IntPtr]::Zero
for ($i = 0; $i -lt 180; $i++) {
    $p = Get-Process easyrdp-app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
    if ($p) {
        $r0 = New-Object Co+RECT
        [void][Co]::GetWindowRect($p.MainWindowHandle, [ref]$r0)
        if (($r0.R - $r0.L) -gt 500 -and ($r0.B - $r0.T) -gt 400) { $hw = $p.MainWindowHandle; break }
    }
    Start-Sleep -Milliseconds 500
}
if ($hw -eq [IntPtr]::Zero) { Log "main window not found"; exit 2 }
$r = New-Object Co+RECT; [void][Co]::GetWindowRect($hw, [ref]$r)
Log "main window rect L=$($r.L) T=$($r.T) R=$($r.R) B=$($r.B)"
# 连接卡片：窗口内相对 (~100, 265)（已保存连接列表第一项）；等前端渲染完再点
Start-Sleep -Seconds 5
$cx = $r.L + 100; $cy = $r.T + 265
$nativeHw = [IntPtr]::Zero
for ($try = 1; $try -le 3 -and $nativeHw -eq [IntPtr]::Zero; $try++) {
    [Co]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 300
    [Co]::mouse_event(0x02,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 50
    [Co]::mouse_event(0x04,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 120
    [Co]::mouse_event(0x02,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 50
    [Co]::mouse_event(0x04,0,0,0,[UIntPtr]::Zero)
    Log "connect card double-click attempt $try at ($cx,$cy)"
    # 连接成功信号：进程主窗口标题变为「EasyRDP — 远程桌面」（原生窗口成为主窗口）
    for ($i = 0; $i -lt 60 -and $nativeHw -eq [IntPtr]::Zero; $i++) {
        $np = Get-Process easyrdp-app -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -match '远程桌面' } | Select-Object -First 1
        if ($np) { $nativeHw = $np.MainWindowHandle; break }
        Start-Sleep -Milliseconds 500
    }
    if ($nativeHw -eq [IntPtr]::Zero) { Log "no native window after attempt $try" }
}
if ($nativeHw -eq [IntPtr]::Zero) { Log "connect FAILED - abort"; exit 3 }
Log "native window appeared"

# 4) 场景驱动（原生窗口等待/载入/拖动/悬停/光标）
$drvJob = Start-Process -FilePath powershell -ArgumentList "-ExecutionPolicy Bypass -File `"$PSScriptRoot\drive.ps1`"" -PassThru -WindowStyle Hidden
Log "driver started pid=$($drvJob.Id)"
# 等待 driver 完成（最长 160s）
if (-not $drvJob.WaitForExit(160000)) { Log "driver timeout" }
Log "driver exited=$($drvJob.ExitCode)"
Log "RUN COMPLETE — hicap finishing in background"
