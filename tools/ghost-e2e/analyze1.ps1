# analyze1.ps1：残影取证分析器（R-20261116-023~026）
# 输入：capture.bin（HiCap 高速截帧）+ present-audit/audit.log + full-*.bmp
# 输出：match.csv（每个截屏帧 vs 引擎呈现帧的最佳匹配与年龄）+ 可疑帧 PNG
# 判定逻辑：截屏帧内容 = 某个【旧】引擎帧（age>250ms 且距离小）→ 呈现层画了旧帧（呈现层问题）
#          截屏帧内容 = 当时最新引擎帧（age<250ms）→ 呈现同步正常（该帧本身就是引擎所发）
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
using System.Text;

public static class Ana {
    // 采样哈希：每 12 行、每 96 字节取一个 u64 异或累积 → 128 个 u64
    public static ulong[] SampleHash(byte[] bgra, int W, int H) {
        var outH = new List<ulong>();
        int stride = W * 4;
        for (int y = 0; y < H; y += 12) {
            ulong acc = 0;
            byte[] row = bgra;
            int baseOff = y * stride;
            for (int x = 0; x + 8 <= stride; x += 96) {
                acc ^= BitConverter.ToUInt64(row, baseOff + x);
            }
            outH.Add(acc);
        }
        return outH.ToArray();
    }

    public static int Hamming(ulong[] a, ulong[] b) {
        int n = Math.Min(a.Length, b.Length); int d = 0;
        for (int i = 0; i < n; i++) { ulong x = a[i] ^ b[i]; while (x != 0) { d++; x &= x - 1; } }
        return d;
    }

    // BMP(BGRA top-down 或 bottom-up) → BGRA bytes（统一 top-down）
    public static byte[] LoadBmp(string path, out int W, out int H) {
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

    public static void SavePng(byte[] bgra, int W, int H, string path) {
        var bmp = new Bitmap(W, H, PixelFormat.Format32bppRgb);
        var d = bmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, d.Scan0, bgra.Length);
        bmp.UnlockBits(d);
        bmp.Save(path, ImageFormat.Png);
        bmp.Dispose();
    }

    public static string Run(string dir, long loadStartMs, long loadEndMs) {
        // 1) audit.log 解析
        var auditTimes = new List<long>(); var auditFiles = new List<string>(); var auditKinds = new List<string>();
        foreach (var line in File.ReadAllLines(Path.Combine(dir, "present-audit", "audit.log"))) {
            if (!line.StartsWith("FULL")) continue;
            long unix = ParseAfter(line, "unix_ms=");
            string file = ParseAfterStr(line, "file=");
            auditTimes.Add(unix); auditFiles.Add(file); auditKinds.Add("FULL");
        }
        // 2) 引擎帧采样哈希表（读全部 FULL BMP，慢但精确）
        var engineHashes = new List<ulong[]>();
        var engineIdx = new List<int>();
        for (int i = 0; i < auditFiles.Count; i++) {
            if (auditTimes[i] < loadStartMs || auditTimes[i] > loadEndMs) continue;
            int w, h;
            byte[] px;
            try { px = LoadBmp(Path.Combine(dir, "present-audit", auditFiles[i]), out w, out h); }
            catch { continue; }
            engineHashes.Add(SampleHash(px, w, h)); engineIdx.Add(i);
        }
        // 3) capture.bin 重建（窗口期帧）
        byte[] cap = File.ReadAllBytes(Path.Combine(dir, "capture.bin"));
        int off = 0; int W = 0, H = 0; byte[] frame = null;
        var rows = new List<string>();
        var suspicious = new List<int>();
        int frameNo = 0;
        int total = 0;
        long lastUnix = 0;
        while (off + 40 <= cap.Length) {
            long unixMs = BitConverter.ToInt64(cap, off);
            int flag = BitConverter.ToInt32(cap, off + 20);
            int w = BitConverter.ToInt32(cap, off + 28);
            int h = BitConverter.ToInt32(cap, off + 32);
            int nblocks = BitConverter.ToInt32(cap, off + 36);
            off += 40;
            if (w <= 0 || h <= 0 || w > 8192 || h > 8192 || (long)w * h * 4 > 2147483000 || (lastUnix > 0 && (unixMs < lastUnix - 1000 || unixMs > lastUnix + 120000))) {
                // 失步：向前扫描重同步（已知 hicap 在屏幕→窗口切换处会丢 24 字节头）
                long scan = off - 40 + 1; long found = -1;
                while (scan + 40 <= cap.Length) {
                    long u = BitConverter.ToInt64(cap, (int)scan);
                    int fw = BitConverter.ToInt32(cap, (int)scan + 24);
                    int fh = BitConverter.ToInt32(cap, (int)scan + 28);
                    int fflag = BitConverter.ToInt32(cap, (int)scan + 16);
                    if (u >= lastUnix - 1000 && u <= lastUnix + 120000 && fw >= 100 && fw <= 8192 && fh >= 100 && fh <= 8192 && (fflag == 0 || fflag == 1 || fflag == 2)) {
                        long pay = (fflag == 0) ? -1 : (long)fw * fh * 4;
                        if (fflag == 0) {
                            // 块记录 payload 需解析；先信任并交给主循环，仅粗校验 nb 合理
                            int fnb = BitConverter.ToInt32(cap, (int)scan + 32);
                            if (fnb > 0 && fnb <= 65536) { found = scan; break; }
                        } else if (scan + 40 + pay <= cap.Length) { found = scan; break; }
                    }
                    scan++;
                }
                if (found < 0) { rows.Add(string.Format("RESYNC-FAILED frame={0} off={1}", total, off)); break; }
                off = (int)found;
                rows.Add(string.Format("RESYNC at off={0}", off));
                unixMs = BitConverter.ToInt64(cap, off);
                flag = BitConverter.ToInt32(cap, off + 20);
                w = BitConverter.ToInt32(cap, off + 28);
                h = BitConverter.ToInt32(cap, off + 32);
                nblocks = BitConverter.ToInt32(cap, off + 36);
                off += 40;
            }
            if (w != W || h != H) { W = w; H = h; frame = new byte[w * h * 4]; }
            if (flag == 0) {
                for (int i = 0; i < nblocks; i++) {
                    int tx = BitConverter.ToUInt16(cap, off);
                    int ty = BitConverter.ToUInt16(cap, off + 2);
                    off += 4;
                    int y0 = ty * 16, y1 = Math.Min(y0 + 16, H);
                    int x0 = tx * 16, x1 = Math.Min(x0 + 16, W);
                    int rowBytes = (x1 - x0) * 4;
                    for (int y = y0; y < y1; y++) {
                        int dst = (y * W + x0) * 4;
                        Buffer.BlockCopy(cap, off, frame, dst, rowBytes);
                        off += rowBytes;
                    }
                }
            } else {
                Buffer.BlockCopy(cap, off, frame, 0, frame.Length);
                off += frame.Length;
            }
            frameNo++;
            total++;
            lastUnix = unixMs;
            if (flag == 2 || unixMs < loadStartMs || unixMs > loadEndMs) continue;
            // 裁掉 32px 标题栏 → 与引擎帧 1366x768 对齐
            if (H != 800 || W != 1366) continue;
            byte[] remote = new byte[W * 768 * 4];
            Buffer.BlockCopy(frame, 32 * W * 4, remote, 0, remote.Length);
            var sh = SampleHash(remote, W, 768);
            // 只在邻近时间窗 [t-800ms, t+800ms] 内找最佳匹配
            int best = -1, bestD = int.MaxValue;
            for (int i = 0; i < engineHashes.Count; i++) {
                long dt = unixMs - auditTimes[engineIdx[i]];
                if (dt < -800 || dt > 800) continue;
                int d = Hamming(sh, engineHashes[i]);
                if (d < bestD) { bestD = d; best = i; }
            }
            if (best < 0) {
                rows.Add(string.Format("frame={0} unixMs={1} bestEngine=none verdict=nomatch", frameNo, unixMs));
                if (suspicious.Count <= 20) { suspicious.Add(frameNo); SavePng(remote, W, 768, Path.Combine(dir, string.Format("nomatch-{0}-cap.png", frameNo))); }
                continue;
            }
            long age = unixMs - auditTimes[engineIdx[best]];
            // 近期 250ms 内是否存在可匹配帧（<60）？没有且老帧可匹配 → 真陈旧
            bool nearSync = false;
            for (int i = 0; i < engineHashes.Count; i++) {
                long dt = unixMs - auditTimes[engineIdx[i]];
                if (dt < -150 || dt > 250) continue;
                if (Hamming(sh, engineHashes[i]) <= 60) { nearSync = true; break; }
            }
            string verdict2 = (bestD <= 40 && !nearSync && age > 250) ? "STALE" : ((bestD <= 60) ? "sync" : "nomatch");
            rows.Add(string.Format("frame={0} unixMs={1} bestEngine={2}({3}ms) dist={4} verdict={5}", frameNo, unixMs, auditTimes[engineIdx[best]], age, bestD, verdict2));
            if (verdict2 == "STALE") suspicious.Add(frameNo);
            if (verdict2 != "sync" && suspicious.Count <= 24) {
                SavePng(remote, W, 768, Path.Combine(dir, string.Format("sus-{0}-cap.png", frameNo)));
                int bi = engineIdx[best];
                int bw, bh;
                byte[] bpx = LoadBmp(Path.Combine(dir, "present-audit", auditFiles[bi]), out bw, out bh);
                SavePng(bpx, bw, bh, Path.Combine(dir, string.Format("sus-{0}-engine.png", frameNo)));
            }
        }
        File.WriteAllLines(Path.Combine(dir, "match.csv"), rows);
        return string.Format("engineHashes={0} capFrames={1} rows={2} suspicious={3}", engineHashes.Count, frameNo, rows.Count, suspicious.Count);
    }

    static long ParseAfter(string s, string key) {
        int i = s.IndexOf(key); if (i < 0) return 0;
        int j = i + key.Length; int k = j;
        while (k < s.Length && (char.IsDigit(s[k]))) k++;
        return long.Parse(s.Substring(j, k - j));
    }

    static string ParseAfterStr(string s, string key) {
        int i = s.IndexOf(key); if (i < 0) return "";
        int j = i + key.Length;
        return s.Substring(j).Trim();
    }
}
'@
$msg = [Ana]::Run((Resolve-Path $Dir).Path, $StartMs, $EndMs)
Write-Host $msg
