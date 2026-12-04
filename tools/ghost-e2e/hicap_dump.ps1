# HicapDump：从 capture.bin 重建帧并导出 PNG + 残影筛查辅助
# 用法：powershell -ExecutionPolicy Bypass -File hicap_dump.ps1 -Bin <capture.bin> -OutDir <dir> [-Ticks "12,15,20"] [-AllChanged]
#   默认导出全部"保存帧"（含块差量合并后的完整重建帧）为 PNG；
#   -Step N 仅每 N 个保存帧导出一张（概览）；不指定 -Ticks/-AllChanged 时导出全部。
param(
    [Parameter(Mandatory=$true)][string]$Bin,
    [Parameter(Mandatory=$true)][string]$OutDir,
    [string]$Ticks = "",
    [int]$Step = 0
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;

public static class HicapDump {
    public const int BLOCK = 16;

    // 重建全部保存帧；返回 "total=.. exported=.."
    public static string Run(string binPath, string outDir, HashSet<int> ticks, int step) {
        var fs = new FileStream(binPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        var br = new BinaryReader(fs);
        long fileLen = fs.Length;
        long off = 0;
        int total = 0, exported = 0;
        int W = 0, H = 0;
        byte[] frame = null;
        var texts = new List<string>();
        var outRoot = outDir;
        while (off + 40 <= fileLen) {
            long unixMs = br.ReadInt64();
            long elapsedUs = br.ReadInt64();
            int tick = br.ReadInt32();
            int flag = br.ReadInt32();
            br.ReadInt32(); // reserved
            int w = br.ReadInt32();
            int h = br.ReadInt32();
            int nblocks = br.ReadInt32();
            off += 40;
            if (w != W || h != H) { W = w; H = h; frame = new byte[w * h * 4]; }
            if (flag == 0) {
                for (int i = 0; i < nblocks; i++) {
                    int tx = br.ReadUInt16();
                    int ty = br.ReadUInt16();
                    off += 4;
                    int y0 = ty * BLOCK, y1 = Math.Min(y0 + BLOCK, H);
                    int x0 = tx * BLOCK, x1 = Math.Min(x0 + BLOCK, W);
                    int rowBytes = (x1 - x0) * 4;
                    for (int y = y0; y < y1; y++) {
                        int dst = (y * W + x0) * 4;
                        br.Read(frame, dst, rowBytes);
                        off += rowBytes;
                    }
                }
            } else {
                br.Read(frame, 0, frame.Length);
                off += frame.Length;
            }
            total++;
            bool want = (ticks != null && ticks.Contains(tick))
                || (ticks == null && step <= 0)
                || (step > 0 && total % step == 0);
            if (want && frame != null) {
                ExportPng(frame, W, H, Path.Combine(outRoot, string.Format("f{0:D6}-tick{1}-{2}ms.png", total, tick, unixMs)));
                exported++;
            }
            texts.Add(string.Format("frame={0} tick={1} unixMs={2} elapsedUs={3} flag={4} blocks={5}", total, tick, unixMs, elapsedUs, flag, nblocks));
        }
        fs.Dispose();
        File.WriteAllLines(Path.Combine(outDir, "frames.csv"), texts);
        return string.Format("total={0} exported={1} (off_end={2}/{3})", total, exported, off, fileLen);
    }

    static void ExportPng(byte[] bgra, int w, int h, string path) {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, d.Scan0, bgra.Length);
        bmp.UnlockBits(d);
        bmp.Save(path, ImageFormat.Png);
        bmp.Dispose();
    }
}
'@
# 重建：逐条读帧头（头长 40：unixMs(8)+elapsedUs(8)+tick(4)+flag(4)+reserved(4)+W(4)+H(4)+nblocks(4)）
$sel = $null
if ($Ticks -ne "") { $sel = New-Object 'System.Collections.Generic.HashSet[int]'; $Ticks -split ',' | ForEach-Object { [void]$sel.Add([int]$_) } }
$msg = [HicapDump]::Run($Bin, $OutDir, $sel, $Step)
Write-Host $msg
