# window-check.ps1 —— 启动 exe 并枚举窗口可见性（输出写文件避免管道挂起）
param([string]$ExePath, [string]$OutFile, [int]$WaitSec = 15)
$ErrorActionPreference = 'Continue'
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices; using System.Collections.Generic;
public class EWX {
  public delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(CB cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public static string Dump(uint pid) {
    var sb = new List<string>();
    EnumWindows((h,l)=>{ uint p; GetWindowThreadProcessId(h,out p); if(p==pid){ var t=new StringBuilder(128); GetWindowTextW(h,t,128); var c=new StringBuilder(64); GetClassNameW(h,c,64); sb.Add(string.Format("vis={0} class={1} title='{2}'", IsWindowVisible(h), c, t)); } return true; }, IntPtr.Zero);
    return string.Join(" | ", sb.ToArray());
  }
}
'@
$p = Start-Process $ExePath -PassThru
Start-Sleep -Seconds $WaitSec
$lines = @("pid=$($p.Id) hasExited=$($p.HasExited)")
try { $p.Refresh(); $lines += [EWX]::Dump($p.Id) } catch { $lines += "dump failed: $_" }
Get-Process easyrdp-app -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Set-Content -Path $OutFile -Value $lines -Encoding UTF8
