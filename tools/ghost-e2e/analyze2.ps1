# analyze2.ps1 - ghost forensics analyzer v2 (per-frame BMP files, tolerant matching)
# Input: Dir with f-<unix>-<tick>.bmp + present-audit/audit.log + full-*.bmp
# Output: match.csv + nomatch PNGs. STALE = cap matches only an old engine frame.
param(
    [Parameter(Mandatory=$true)][string]$Dir,
    [long]$StartMs = 0,
    [long]$EndMs = 0
)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;

public static class Ana2 {
    public static int AbsDiffSampled(byte[] a, byte[] b) {
        int n = Math.Min(a.Length, b.Length); long s = 0; int samples = 0;
        for (int i = 0; i + 4 <= n; i += 64) {
            int d = Math.Abs(a[i] - b[i]) + Math.Abs(a[i+1] - b[i+1]) + Math.Abs(a[i+2] - b[i+2]);
            s += d; samples++;
        }
        return samples == 0 ? 255 : (int)(s / samples);
    }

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

    public static void SavePng(byte[] bgra, int w, int h, string path) {
        var bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb);
        var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, d.Scan0, bgra.Length);
        bmp.UnlockBits(d);
        bmp.Save(path, ImageFormat.Png);
        bmp.Dispose();
    }

    public static string Run(string dir, long startMs, long endMs) {
        var auditTimes = new List<long>(); var auditFiles = new List<string>();
        foreach (var line in File.ReadAllLines(Path.Combine(dir, "present-audit", "audit.log"))) {
            if (!line.StartsWith("FULL")) continue;
            auditTimes.Add(ParseAfterL(line, "unix_ms="));
            auditFiles.Add(ParseAfterS(line, "file="));
        }
        var engRaw = new List<byte[]>(); var engT = new List<long>();
        for (int i = 0; i < auditFiles.Count; i++) {
            long t = auditTimes[i];
            if ((startMs > 0 && t < startMs) || (endMs > 0 && t > endMs)) continue;
            int w, h; byte[] px;
            try { px = LoadBmpTopDown(Path.Combine(dir, "present-audit", auditFiles[i]), out w, out h); }
            catch { continue; }
            engRaw.Add(px); engT.Add(t);
        }
        var caps = Directory.GetFiles(dir, "f-*.bmp");
        Array.Sort(caps);
        var rows = new List<string>();
        int nomatch = 0, stale = 0, sync = 0;
        foreach (var cap in caps) {
            string name = Path.GetFileNameWithoutExtension(cap);
            long unix = long.Parse(name.Split('-')[1]);
            if ((startMs > 0 && unix < startMs) || (endMs > 0 && unix > endMs)) continue;
            int w, h;
            byte[] px;
            try { px = LoadBmpTopDown(cap, out w, out h); } catch { continue; }
            if (w != 1366 || h != 800) continue;
            byte[] remote = new byte[w * 768 * 4];
            Buffer.BlockCopy(px, 32 * w * 4, remote, 0, remote.Length);
            int best = -1, bestD = int.MaxValue;
            for (int i = 0; i < engRaw.Count; i++) {
                long dt = unix - engT[i];
                if (dt < -800 || dt > 800) continue;
                int dd = AbsDiffSampled(remote, engRaw[i]);
                if (dd < bestD) { bestD = dd; best = i; }
            }
            if (best < 0) {
                nomatch++;
                rows.Add(string.Format("unix={0} verdict=NOMATCH-noengine", unix));
                if (nomatch <= 15) SavePng(remote, w, 768, Path.Combine(dir, string.Format("nomatch-{0}.png", unix)));
                continue;
            }
            long age = unix - engT[best];
            bool nearSync = false;
            bool engineAdvanced = false;
            for (int i = 0; i < engRaw.Count; i++) {
                long dt = unix - engT[i];
                if (dt < -250 || dt > 250) continue;
                if (AbsDiffSampled(remote, engRaw[i]) <= 6) { nearSync = true; break; }
            }
            // engineAdvanced: 冻结期间引擎内容确实前进了（否则为静默期，非残影）
            for (int i = 0; i < engRaw.Count; i++) {
                long dt = unix - engT[i];
                if (dt < 0 || dt > age) continue;
                if (AbsDiffSampled(engRaw[best], engRaw[i]) > 6) { engineAdvanced = true; break; }
            }
            string verdict = (bestD <= 6 && !nearSync && engineAdvanced && age > 250) ? "STALE" : ((bestD <= 6) ? "sync" : "NOMATCH");
            if (verdict == "NOMATCH") {
                nomatch++;
                rows.Add(string.Format("unix={0} best={1}({2}ms) avgdiff={3} verdict=NOMATCH", unix, engT[best], age, bestD));
                if (nomatch <= 15) {
                    SavePng(remote, w, 768, Path.Combine(dir, string.Format("nomatch-{0}.png", unix)));
                    int bw, bh;
                    byte[] bpx = LoadBmpTopDown(Path.Combine(dir, "present-audit", auditFiles[best]), out bw, out bh);
                    SavePng(bpx, bw, bh, Path.Combine(dir, string.Format("nomatch-{0}-engine.png", unix)));
                }
            } else {
                if (verdict == "STALE") {
                    stale++;
                    if (stale <= 15) {
                        SavePng(remote, w, 768, Path.Combine(dir, string.Format("stale-{0}.png", unix)));
                        int bw, bh;
                        byte[] bpx = LoadBmpTopDown(Path.Combine(dir, "present-audit", auditFiles[best]), out bw, out bh);
                        SavePng(bpx, bw, bh, Path.Combine(dir, string.Format("stale-{0}-engine.png", unix)));
                    }
                } else sync++;
                rows.Add(string.Format("unix={0} best={1}({2}ms) avgdiff={3} verdict={4}", unix, engT[best], age, bestD, verdict));
            }
        }
        File.WriteAllLines(Path.Combine(dir, "match.csv"), rows);
        return string.Format("engineFrames={0} capFrames={1} rows={2} sync={3} stale={4} nomatch={5}", engRaw.Count, caps.Length, rows.Count, sync, stale, nomatch);
    }

    static long ParseAfterL(string s, string key) {
        int i = s.IndexOf(key); if (i < 0) return 0;
        int j = i + key.Length; int k = j;
        while (k < s.Length && char.IsDigit(s[k])) k++;
        return long.Parse(s.Substring(j, k - j));
    }
    static string ParseAfterS(string s, string key) {
        int i = s.IndexOf(key); if (i < 0) return "";
        return s.Substring(i + key.Length).Trim();
    }
}
'@
$msg = [Ana2]::Run((Resolve-Path $Dir).Path, $StartMs, $EndMs)
Write-Host $msg
