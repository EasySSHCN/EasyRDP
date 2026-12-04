# regiontrace.ps1：把残影帧的指定区域与所有引擎帧同区域比对（判定残影内容是否源自引擎）
param(
    [Parameter(Mandatory=$true)][string]$CapPng,     # 残影截屏 PNG（1366x768）
    [Parameter(Mandatory=$true)][string]$AuditDir,
    [int]$X = 560, [int]$Y = 420, [int]$W = 220, [int]$H = 110
)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;

public class RT {
    public static byte[] CropPng(string png, int X, int Y, int W, int H) {
        var bmp = new Bitmap(png);
        var rect = new Rectangle(X, Y, W, H);
        var crop = bmp.Clone(rect, PixelFormat.Format32bppRgb);
        var d = crop.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        var outB = new byte[W * H * 4];
        System.Runtime.InteropServices.Marshal.Copy(d.Scan0, outB, 0, outB.Length);
        crop.UnlockBits(d);
        crop.Dispose(); bmp.Dispose();
        return outB;
    }
    public static byte[] CropBmpRegion(string bmpPath, int X, int Y, int W, int H) {
        byte[] f = File.ReadAllBytes(bmpPath);
        int BW = BitConverter.ToInt32(f, 18); int BH = BitConverter.ToInt32(f, 22);
        int offset = BitConverter.ToInt32(f, 10);
        int stride = ((BW * 32 + 31) / 32) * 4;
        bool bottomUp = BitConverter.ToInt32(f, 22) > 0;
        var outB = new byte[W * H * 4];
        for (int y = 0; y < H; y++) {
            int srcY = bottomUp ? (BH - 1 - (Y + y)) : (Y + y);
            int srcOff = offset + srcY * stride + X * 4;
            Buffer.BlockCopy(f, srcOff, outB, y * W * 4, W * 4);
        }
        return outB;
    }
    public static int AbsDiff(byte[] a, byte[] b) {
        long s = 0;
        int n = Math.Min(a.Length, b.Length);
        for (int i = 0; i < n; i += 16) { s += Math.Abs(a[i] - b[i]); }
        return (int)(s / (n / 16));
    }
    public static string Scan(string capRegionBytesFile, string auditDir, int X, int Y, int W, int H) {
        byte[] target = File.ReadAllBytes(capRegionBytesFile);
        var files = Directory.GetFiles(auditDir, "full-*.bmp");
        Array.Sort(files);
        var results = new List<string>();
        int best = int.MaxValue; string bestF = "";
        foreach (var f in files) {
            byte[] reg;
            try { reg = CropBmpRegion(f, X, Y, W, H); } catch { continue; }
            int d = AbsDiff(target, reg);
            if (d < best) { best = d; bestF = Path.GetFileName(f); }
            if (d <= 2) results.Add(string.Format("EXACT {0}", Path.GetFileName(f)));
        }
        results.Add(string.Format("BEST avgDiff={0} file={1} (scanned {2} engine frames)", best, bestF, files.Length));
        return string.Join("\r\n", results);
    }
}
'@
$c=[IO.File]::ReadAllText($PSCommandPath); [IO.File]::WriteAllText($PSCommandPath,$c,(New-Object Text.UTF8Encoding $true))
# 1) 从 PNG 裁剪区域并存原始字节
Add-Type -AssemblyName System.Drawing
$bytes = [RT]::CropPng((Resolve-Path $CapPng).Path, $X, $Y, $W, $H)
$tmp = Join-Path $AuditDir "_capregion.bin"
[IO.File]::WriteAllBytes($tmp, $bytes)
Write-Host ([RT]::Scan($tmp, (Resolve-Path $AuditDir).Path, $X, $Y, $W, $H))
Remove-Item $tmp -ErrorAction SilentlyContinue
