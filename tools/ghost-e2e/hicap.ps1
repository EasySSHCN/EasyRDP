# HiCap v3：毫秒级高速连续截帧取证（逐帧 BMP 文件版，异步写线程）
# 目标：>=50fps 连拍客户端窗口区域；只在画面变化时落盘；毫秒级时间戳（文件名内）。
# 用法：powershell -ExecutionPolicy Bypass -File hicap.ps1 -OutDir <dir> -DurationSec <sec> [-Class EasyRDP_NATVIEW] [-MaxFps 200]
param(
    [Parameter(Mandatory=$true)][string]$OutDir,
    [Parameter(Mandatory=$true)][int]$DurationSec,
    [string]$Class = "EasyRDP_NATVIEW",
    [int]$MaxFps = 200
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Drawing,System.Windows.Forms @'
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Drawing.Imaging;
using System.Text;
using System.Collections.Concurrent;
using System.Threading;

public struct FrameRec { public string Name; public byte[] Data; }

public static class HiCap {
    public delegate bool CB(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumWindows(CB cb, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
    public struct RECT { public int L, T, R, B; }

    public static IntPtr FindNativeClass(string prefix) {
        IntPtr res = IntPtr.Zero;
        EnumWindows((h, l) => { var c = new StringBuilder(64); GetClassNameW(h, c, 64); if (c.ToString().StartsWith(prefix)) { res = h; return false; } return true; }, IntPtr.Zero);
        return res;
    }

    // 差异检测：0=无变化；>0=变化块数（精确块计数）
    static int DiffBlocks(byte[] prev, byte[] cur, int W, int H) {
        int cols = (W + 15) / 16;
        int stride = W * 4;
        for (int y = 0; y < H; y += 4) {
            int baseOff = y * stride;
            for (int x = 0; x + 8 <= stride; x += 128) {
                if (BitConverter.ToInt64(prev, baseOff + x) != BitConverter.ToInt64(cur, baseOff + x)) {
                    int changed = 0;
                    for (int ty = 0; ty < (H + 15) / 16; ty++) {
                        int y0 = ty * 16, y1 = Math.Min(y0 + 16, H);
                        for (int tx = 0; tx < cols; tx++) {
                            int x0 = tx * 16, x1 = Math.Min(x0 + 16, W);
                            bool ch = false;
                            for (int yy = y0; yy < y1 && !ch; yy++) {
                                int o = yy * stride + x0 * 4;
                                int len = (x1 - x0) * 4;
                                int i2 = 0;
                                while (i2 + 8 <= len) {
                                    if (BitConverter.ToInt64(prev, o + i2) != BitConverter.ToInt64(cur, o + i2)) { ch = true; break; }
                                    i2 += 8;
                                }
                                while (i2 < len) {
                                    if (prev[o + i2] != cur[o + i2]) { ch = true; break; }
                                    i2++;
                                }
                            }
                            if (ch) changed++;
                        }
                    }
                    return changed;
                }
            }
        }
        return 0;
    }

    static void WriteI32(byte[] b, int off, int v) {
        b[off] = (byte)v; b[off + 1] = (byte)(v >> 8); b[off + 2] = (byte)(v >> 16); b[off + 3] = (byte)(v >> 24);
    }

    public static string Run(string outDir, int durationSec, string winClass, int maxFps) {
        string logPath = Path.Combine(outDir, "capture.log");
        var swTotal = Stopwatch.StartNew();
        long unix0 = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
        int frames = 0, savedFrames = 0, screenFrames = 0;
        double minDtMs = 1000.0 / maxFps;

        Bitmap bmpA = new Bitmap(1, 1, PixelFormat.Format32bppRgb);
        Bitmap bmpB = new Bitmap(1, 1, PixelFormat.Format32bppRgb);
        byte[] bufA = new byte[0], bufB = new byte[0];
        Bitmap pwBmp = new Bitmap(1, 1, PixelFormat.Format32bppRgb);
        byte[] pwBuf = new byte[0];
        int PW = 0, PH = 0;
        int W = 0, H = 0;
        var queue = new BlockingCollection<FrameRec>(2048);
        var writer = new Thread(() => {
            foreach (var rec in queue.GetConsumingEnumerable()) {
                try { File.WriteAllBytes(Path.Combine(outDir, rec.Name), rec.Data); } catch { }
            }
        });
        writer.IsBackground = true;
        writer.Start();

        var swFrame = Stopwatch.StartNew();
        int lastLoggedSec = -1;
        string result = "";

        try {
            while (swTotal.Elapsed.TotalSeconds < durationSec) {
                IntPtr hw = FindNativeClass("EasyRDP_NAT");
                int flag; int rx, ry, rw, rh;
                RECT rc = new RECT();
                bool winFound = hw != IntPtr.Zero && GetWindowRect(hw, out rc) && rc.R > rc.L && rc.B > rc.T;
                if (winFound) {
                    flag = 0; rx = rc.L; ry = rc.T; rw = rc.R - rc.L; rh = rc.B - rc.T;
                    if (swFrame.ElapsedMilliseconds < minDtMs) { continue; }
                } else {
                    var bounds = System.Windows.Forms.Screen.PrimaryScreen.Bounds;
                    if (swFrame.ElapsedMilliseconds < 1000) { System.Threading.Thread.Sleep(20); continue; }
                    flag = 2; rx = bounds.X; ry = bounds.Y; rw = bounds.Width; rh = bounds.Height;
                }
                if (rw != W || rh != H) {
                    bmpA = new Bitmap(rw, rh, PixelFormat.Format32bppRgb);
                    bmpB = new Bitmap(rw, rh, PixelFormat.Format32bppRgb);
                    bufA = new byte[rw * rh * 4];
                    bufB = new byte[rw * rh * 4];
                    W = rw; H = rh;
                }
                Bitmap curBmp = bmpA; byte[] curBuf = bufA;
                using (var g = Graphics.FromImage(curBmp)) {
                    g.CopyFromScreen(rx, ry, 0, 0, new Size(W, H), CopyPixelOperation.SourceCopy);
                }
                var d = curBmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
                Marshal.Copy(d.Scan0, curBuf, 0, curBuf.Length);
                curBmp.UnlockBits(d);

                long unixMs = unix0 + swTotal.ElapsedMilliseconds;
                bool havePrev = bufB.Length == curBuf.Length;
                bool changed = flag == 2 || !havePrev || DiffBlocks(bufB, curBuf, W, H) > 0;
                if (changed) {
                    int stride = ((W * 32 + 31) / 32) * 4;
                    var bmpBytes = new byte[54 + stride * H];
                    bmpBytes[0] = (byte)'B'; bmpBytes[1] = (byte)'M';
                    WriteI32(bmpBytes, 2, 54 + stride * H);
                    WriteI32(bmpBytes, 10, 54);
                    WriteI32(bmpBytes, 14, 40);
                    WriteI32(bmpBytes, 18, W);
                    WriteI32(bmpBytes, 22, H);
                    bmpBytes[26] = 1; bmpBytes[28] = 32;
                    WriteI32(bmpBytes, 34, stride * H);
                    for (int y = 0; y < H; y++) {
                        int srcY = H - 1 - y;
                        Buffer.BlockCopy(curBuf, y * W * 4, bmpBytes, 54 + srcY * stride, W * 4);
                    }
                    string tag = flag == 2 ? "screen" : "f";
                    var rec = new FrameRec();
                    rec.Name = string.Format("{0}-{1}-{2:D6}.bmp", tag, unixMs, frames);
                    rec.Data = bmpBytes;
                    queue.Add(rec);
                    savedFrames++;
                    if (flag == 2) screenFrames++;

                    // 双通道交叉验证：PrintWindow(PW_RENDERFULLCONTENT) 抓窗口自身表面
                    if (flag == 0 && frames % 2 == 0) {
                        try {
                            if (PW != W || PH != H) {
                                pwBmp = new Bitmap(W, H, PixelFormat.Format32bppRgb);
                                pwBuf = new byte[W * H * 4];
                                PW = W; PH = H;
                            }
                            using (var pg = Graphics.FromImage(pwBmp)) {
                                var hdc = pg.GetHdc();
                                PrintWindow(hw, hdc, 2u);
                                pg.ReleaseHdc(hdc);
                            }
                            var pd = pwBmp.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
                            Marshal.Copy(pd.Scan0, pwBuf, 0, pwBuf.Length);
                            pwBmp.UnlockBits(pd);
                            bool pwChanged = pwBuf.Length != bufB.Length;
                            if (!pwChanged) {
                                for (int y = 0; y < H && !pwChanged; y += 8) {
                                    int bo = y * W * 4;
                                    for (int x = 0; x + 8 <= W * 4; x += 128) {
                                        if (BitConverter.ToInt64(pwBuf, bo + x) != BitConverter.ToInt64(bufB, bo + x)) { pwChanged = true; break; }
                                    }
                                }
                            }
                            if (pwChanged) {
                                int pstride = ((W * 32 + 31) / 32) * 4;
                                var pbytes = new byte[54 + pstride * H];
                                pbytes[0] = (byte)'B'; pbytes[1] = (byte)'M';
                                WriteI32(pbytes, 2, 54 + pstride * H);
                                WriteI32(pbytes, 10, 54);
                                WriteI32(pbytes, 14, 40);
                                WriteI32(pbytes, 18, W);
                                WriteI32(pbytes, 22, H);
                                pbytes[26] = 1; pbytes[28] = 32;
                                WriteI32(pbytes, 34, pstride * H);
                                for (int y = 0; y < H; y++) {
                                    int srcY = H - 1 - y;
                                    Buffer.BlockCopy(pwBuf, y * W * 4, pbytes, 54 + srcY * pstride, W * 4);
                                }
                                var prec = new FrameRec();
                                prec.Name = string.Format("pw-{0}-{1:D6}.bmp", unixMs, frames);
                                prec.Data = pbytes;
                                queue.Add(prec);
                            }
                        } catch { }
                    }
                }
                var tb = bufA; bufA = bufB; bufB = tb;
                var tmb = bmpA; bmpA = bmpB; bmpB = tmb;
                frames++;

                int sec = (int)swTotal.Elapsed.TotalSeconds;
                if (sec != lastLoggedSec) {
                    lastLoggedSec = sec;
                    double fps = frames / Math.Max(0.001, swTotal.Elapsed.TotalSeconds);
                    File.AppendAllText(logPath, string.Format("sec={0} frames={1} saved={2} screen={3} avgfps={4:F1} q={5}\r\n", sec, frames, savedFrames, screenFrames, fps, queue.Count));
                }
                swFrame.Restart();
            }
        } finally {
            queue.CompleteAdding();
            writer.Join(60000);
        }
        double afps = frames / Math.Max(0.001, swTotal.Elapsed.TotalSeconds);
        result = string.Format("done frames={0} saved={1} screen={2} avgfps={3:F1} dir={4}", frames, savedFrames, screenFrames, afps, outDir);
        File.AppendAllText(logPath, result + "\r\n");
        return result;
    }
}
'@
Write-Host "HiCap v3 start: OutDir=$OutDir Duration=${DurationSec}s Class=$Class MaxFps=$MaxFps"
$msg = [HiCap]::Run($OutDir, $DurationSec, $Class, $MaxFps)
Write-Host $msg
