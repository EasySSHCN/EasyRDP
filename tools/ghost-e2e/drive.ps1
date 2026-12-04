# drive.ps1：端到端场景驱动（R-20261116-023~026 取证）
# 步骤：等待原生窗口 → 载入期记录（由外部 HiCap 负责）→ Win+notepad → 拖动 → 按钮悬停 → 光标拖动
# 用法：powershell -ExecutionPolicy Bypass -File drive.ps1
$ErrorActionPreference = "Continue"
Add-Type @'
using System;
using System.Runtime.InteropServices;
public class Drive {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindowW(string cls, string title);
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr h, out RECT r);
    public delegate bool CB(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumWindows(CB cb, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, System.Text.StringBuilder s, int n);
    public static IntPtr FindNative() {
        IntPtr res = IntPtr.Zero;
        EnumWindows((h, l) => { var c = new System.Text.StringBuilder(64); GetClassNameW(h, c, 64); if (c.ToString().StartsWith("EasyRDP_NAT")) { res = h; return false; } return true; }, IntPtr.Zero);
        return res;
    }
    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")]
    public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    public struct RECT { public int L, T, R, B; }
    public const uint MOUSEEVENTF_LEFTDOWN = 0x02;
    public const uint MOUSEEVENTF_LEFTUP = 0x04;
    public const uint MOUSEEVENTF_MOVE = 0x01;
    public const uint KEYEVENTF_KEYUP = 0x02;

    public static void Click(int x, int y) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(60);
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
        System.Threading.Thread.Sleep(40);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }
    public static void DClick(int x, int y) { Click(x, y); System.Threading.Thread.Sleep(90); Click(x, y); }
    public static void Press(int x, int y) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(80);
        mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
    }
    public static void MoveTo(int x, int y) {
        SetCursorPos(x, y);
        mouse_event(MOUSEEVENTF_MOVE, 0, 0, 0, UIntPtr.Zero);
    }
    public static void Release(int x, int y) {
        SetCursorPos(x, y);
        System.Threading.Thread.Sleep(60);
        mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
    }
    public static void Key(byte vk, bool up) { keybd_event(vk, 0, up ? KEYEVENTF_KEYUP : 0u, UIntPtr.Zero); }
}
'@

function Log($m) { $line = "{0} {1}" -f (Get-Date -Format 'HH:mm:ss.fff'), $m; Write-Host $line; Add-Content -Path "$PSScriptRoot\drive.log" -Value $line }

# 等待原生窗口出现（最长 60s）
$hw = [IntPtr]::Zero
for ($i = 0; $i -lt 120; $i++) {
    $hw = [Drive]::FindNative()
    if ($hw -ne [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 500
}
if ($hw -eq [IntPtr]::Zero) { Log "NATIVE WINDOW NOT FOUND - abort"; exit 2 }
$r = New-Object Drive+RECT
[void][Drive]::GetWindowRect($hw, [ref]$r)
$winW = $r.R - $r.L; $winH = $r.B - $r.T
# 远端 1366x768 + 32px 自绘标题栏
$sx = $winW / 1366.0
$sy = ($winH - 32) / 768.0
function R2S($rx, $ry) { return ,@([int]($r.L + $rx * $sx), [int]($r.T + 32 + $ry * $sy)) }
Log "native window L=$($r.L) T=$($r.T) W=$winW H=$winH scale=($sx,$sy)"

# ---- 载入期：等待 14s（HiCap 已在录） ----
Start-Sleep -Seconds 14
Log "phase=load done"

# ---- 场景A：Win 键 + notepad ----
Log "phase=win-notepad start"
[Drive]::Key(0x5B, $false); Start-Sleep -Milliseconds 120; [Drive]::Key(0x5B, $true)
Start-Sleep -Milliseconds 1500
foreach ($vk in @(0x4E,0x4F,0x54,0x45,0x50,0x41,0x44)) { [Drive]::Key($vk, $false); Start-Sleep -Milliseconds 70; [Drive]::Key($vk, $true); Start-Sleep -Milliseconds 70 }
[Drive]::Key(0x0D, $false); Start-Sleep -Milliseconds 80; [Drive]::Key(0x0D, $true)
Log "phase=win-notepad keys sent"
Start-Sleep -Seconds 5
Log "phase=win-notepad done"

# ---- 场景B：拖动记事本窗口（标题栏 (660,100) -> (450,300) 远端坐标） ----
Log "phase=drag start"
$p1 = R2S 660 100
[Drive]::Press($p1[0], $p1[1])
Start-Sleep -Milliseconds 250
foreach ($pt in @(@(620,130),@(580,160),@(540,195),@(500,240),@(450,300))) {
    $s = R2S $pt[0] $pt[1]
    [Drive]::MoveTo($s[0], $s[1])
    Start-Sleep -Milliseconds 200
}
$p2 = R2S 450 300
[Drive]::Release($p2[0], $p2[1])
Log "phase=drag done"
Start-Sleep -Seconds 3

# ---- 场景C：按钮悬停扫掠（拖后记事本标题栏 ≈ 远端 y=300；右缘 ≈ x=970） ----
Log "phase=hover start"
foreach ($rx in @(970,940,910,880,860,880,910,940,965,940,900,870)) {
    $s = R2S $rx 300
    [Drive]::MoveTo($s[0], $s[1])
    Start-Sleep -Milliseconds 150
}
foreach ($rx in @(965,900,860,940,880,965)) {
    $s = R2S $rx 300
    [Drive]::MoveTo($s[0], $s[1])
    Start-Sleep -Milliseconds 150
}
Log "phase=hover done"
Start-Sleep -Seconds 2

# ---- 场景D：光标拖尾（远端桌面大范围移动，无按键） ----
Log "phase=cursor start"
foreach ($pt in @(@(200,600),@(600,650),@(1000,600),@(1200,400),@(800,200),@(400,300),@(900,500),@(600,650),@(1000,600),@(400,300),@(1200,400),@(600,650))) {
    $s = R2S $pt[0] $pt[1]
    [Drive]::MoveTo($s[0], $s[1])
    Start-Sleep -Milliseconds 180
}
Log "phase=cursor done"
Log "ALL PHASES COMPLETE"

