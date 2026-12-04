# audit-around.ps1: dump engine FULL audit frames around a target unix time as PNGs
param(
    [Parameter(Mandatory=$true)][string]$Dir,
    [Parameter(Mandatory=$true)][long]$TargetMs,
    [int]$SpanMs = 500
)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.Drawing @'
using System; using System.IO; using System.Drawing; using System.Drawing.Imaging;
public static class AA {
    public static byte[] LoadBmpTopDown(string path, out int W, out int H) {
        byte[] f = File.ReadAllBytes(path);
        W = BitConverter.ToInt32(f, 18); H = BitConverter.ToInt32(f, 22);
        int offset = BitConverter.ToInt32(f, 10);
        int stride = ((W * 32 + 31) / 32) * 4;
        byte[] outB = new byte[W * H * 4];
        bool bottomUp = BitConverter.ToInt32(f, 22) > 0;
        for (int y = 0; y < H; y++) { int srcY = bottomUp ? (H-1-y) : y; Buffer.BlockCopy(f, offset + srcY*stride, outB, y*W*4, W*4); }
        return outB;
    }
    public static void SavePng(byte[] bgra, int w, int h, string path) {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        var d = bmp.LockBits(new Rectangle(0,0,w,h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, d.Scan0, bgra.Length);
        bmp.UnlockBits(d); bmp.Save(path, ImageFormat.Png); bmp.Dispose();
    }
}
'@
$audit = Join-Path $Dir 'present-audit\audit.log'
$hits = @()
foreach ($line in Get-Content $audit) {
    if ($line -notmatch '^FULL') { continue }
    $unix = [long]([regex]::Match($line, 'unix_ms=(\d+)').Groups[1].Value)
    if ([Math]::Abs($unix - $TargetMs) -le $SpanMs) {
        $file = [regex]::Match($line, 'file=(\S+)').Groups[1].Value
        $hits += [PSCustomObject]@{ unix=$unix; file=$file; hash=[regex]::Match($line, 'hash=(\S+)').Groups[1].Value }
    }
}
$hits = $hits | Sort-Object unix
foreach ($h in $hits) {
    $src = Join-Path $Dir ("present-audit\" + $h.file)
    if (Test-Path $src) {
        $w=0; $h2=0
        $px = [AA]::LoadBmpTopDown($src, [ref]$w, [ref]$h2)
        $out = Join-Path $Dir ("eng-" + $h.unix + ".png")
        [AA]::SavePng($px, $w, $h2, $out)
    }
    "{0} {1} {2}" -f $h.unix, $h.hash, $h.file
}
"hits=$($hits.Count)"
