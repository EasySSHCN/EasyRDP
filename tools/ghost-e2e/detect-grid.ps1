# detect-grid.ps1：登录→桌面转换期瞬态异常帧检测
# 网格残影特征：只存在极短时间（约1帧），与前一帧和后一帧都差异大。
# 输出：每 cycle 的 anomaly.csv + 前 12 张异常帧 PNG（含前后参照帧）。
param(
    [Parameter(Mandatory=$true)][string]$Dir,
    [int]$TopN = 12,
    [double]$MinDiff = 8.0
)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;

public static class DG {
    public static byte[] LoadBmpTopDown(string path, out int W, out int H) {
        byte[] f = File.ReadAllBytes(path);
        W = BitConverter.ToInt32(f, 18); H = BitConverter.ToInt32(f, 22);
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
    public static int AvgDiff(byte[] a, byte[] b) {
        int n = Math.Min(a.Length, b.Length); if (n == 0) return 255;
        long s = 0; int samples = 0;
        for (int i = 0; i + 4 <= n; i += 64) {
            s += Math.Abs(a[i]-b[i]) + Math.Abs(a[i+1]-b[i+1]) + Math.Abs(a[i+2]-b[i+2]);
            samples++;
        }
        return samples == 0 ? 255 : (int)(s / samples);
    }
    public static void SavePng(byte[] bgra, int w, int h, string path) {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, d.Scan0, bgra.Length);
        bmp.UnlockBits(d);
        bmp.Save(path, ImageFormat.Png);
        bmp.Dispose();
    }
    public static string Run(string dir, int topN, double minDiff) {
        var caps = Directory.GetFiles(dir, "f-*.bmp");
        Array.Sort(caps);
        var times = new List<long>(); var bufs = new List<byte[]>(); var ws = new List<int>(); var hs = new List<int>();
        foreach (var c in caps) {
            int w, h; byte[] px;
            try { px = LoadBmpTopDown(c, out w, out h); } catch { continue; }
            long unix = long.Parse(Path.GetFileNameWithoutExtension(c).Split('-')[1]);
            times.Add(unix); bufs.Add(px); ws.Add(w); hs.Add(h);
        }
        var rows = new List<string>();
        // 按与前后帧差异打分，取 topN
        var scored = new List<int[]>();
        for (int i = 1; i < bufs.Count - 1; i++) {
            if (ws[i] != ws[i-1] || ws[i] != ws[i+1] || hs[i] != hs[i-1] || hs[i] != hs[i+1]) continue;
            int dPrev = AvgDiff(bufs[i], bufs[i-1]);
            int dNext = AvgDiff(bufs[i], bufs[i+1]);
            int dSpan = AvgDiff(bufs[i-1], bufs[i+1]);
            // 瞬态异常：自身与前后差都大，且前后彼此接近（说明它孤立出现）
            int score = Math.Min(dPrev, dNext) - dSpan;
            if (Math.Min(dPrev, dNext) >= minDiff && dSpan < minDiff) scored.Add(new int[]{ score, i, dPrev, dNext, dSpan });
        }
        scored.Sort((a, b) => b[0].CompareTo(a[0]));
        int saved = 0;
        foreach (var s in scored) {
            int i = s[1];
            rows.Add(string.Format("unix={0} dPrev={1} dNext={2} dSpan={3} score={4}", times[i], s[2], s[3], s[4], s[0]));
            if (saved < topN) {
                DG.SavePng(bufs[i], ws[i], hs[i], Path.Combine(dir, string.Format("anom-{0}.png", times[i])));
                DG.SavePng(bufs[i-1], ws[i-1], hs[i-1], Path.Combine(dir, string.Format("anom-{0}-prev.png", times[i])));
                DG.SavePng(bufs[i+1], ws[i+1], hs[i+1], Path.Combine(dir, string.Format("anom-{0}-next.png", times[i])));
                saved++;
            }
        }
        File.WriteAllLines(Path.Combine(dir, "anomaly.csv"), rows);
        return string.Format("frames={0} anomalies={1} saved={2} dir={3}", bufs.Count, rows.Count, saved, dir);
    }
}
'@
$msg = [DG]::Run((Resolve-Path $Dir).Path, $TopN, $MinDiff)
Write-Host $msg
