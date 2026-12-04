# pairdiff.ps1：截屏帧 vs 指定引擎帧 全帧像素一致性
param(
    [Parameter(Mandatory=$true)][string]$CapPng,
    [Parameter(Mandatory=$true)][string]$AuditDir,
    [Parameter(Mandatory=$true)][string]$EngineFiles  # 逗号分隔文件名
)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;

public class PD {
    public static byte[] LoadPngTopDown(string png, out int W, out int H) {
        var bmp = new Bitmap(png);
        W = bmp.Width; H = bmp.Height;
        var rect = new Rectangle(0, 32, W, H - 32); // 裁掉 32px 标题栏
        var crop = bmp.Clone(rect, PixelFormat.Format32bppRgb);
        var d = crop.LockBits(new Rectangle(0, 0, W, H - 32), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
        var outB = new byte[W * (H - 32) * 4];
        System.Runtime.InteropServices.Marshal.Copy(d.Scan0, outB, 0, outB.Length);
        crop.UnlockBits(d);
        crop.Dispose(); bmp.Dispose();
        return outB;
    }
    public static byte[] LoadBmpTopDown(string path, out int W, out int H) {
        byte[] f = File.ReadAllBytes(path);
        W = BitConverter.ToInt32(f, 18); H = Math.Abs(BitConverter.ToInt32(f, 22));
        int offset = BitConverter.ToInt32(f, 10);
        int stride = ((W * 32 + 31) / 32) * 4;
        byte[] outB = new byte[W * H * 4];
        bool bottomUp = BitConverter.ToInt32(f, 22) > 0;
        for (int y = 0; y < H; y++) {
            int srcY = bottomUp ? (H - 1 - y) : y;
            Buffer.BlockCopy(f, offset + srcY * stride, outB, y * W * 4, W * 4);
        }
        return outB;
    }
    // 返回 BGR 不同的像素比率（千分比）
    public static double DiffPct(byte[] a, byte[] b) {
        int n = Math.Min(a.Length, b.Length); int diff = 0, samples = 0;
        for (int i = 0; i + 4 <= n; i += 16) {
            samples++;
            if (a[i] != b[i] || a[i+1] != b[i+1] || a[i+2] != b[i+2]) diff++;
        }
        return samples == 0 ? 100 : (double)diff / samples * 1000;
    }
}
'@
$c=[IO.File]::ReadAllText($PSCommandPath); [IO.File]::WriteAllText($PSCommandPath,$c,(New-Object Text.UTF8Encoding $true))
$capB = [PD]::LoadPngTopDown((Resolve-Path $CapPng).Path, [ref]$null, [ref]$null)
foreach ($ef in ($EngineFiles -split ',')) {
    $p = Join-Path $AuditDir $ef.Trim()
    if (-not (Test-Path $p)) { "missing: $ef"; continue }
    $eb = [PD]::LoadBmpTopDown($p, [ref]$null, [ref]$null)
    $pct = [PD]::DiffPct($capB, $eb)
    "$ef  diffPct=$([math]::Round($pct,2))permille"
}
