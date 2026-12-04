# replay.ps1: replay engine-presented full frames + delta batches in audit order,
# export the reconstructed frame near a target unix time, to decide whether the
# grid ghost is reproducible from the client-visible stream itself.
param(
    [Parameter(Mandatory=$true)][string]$Dir,
    [long]$TargetMs
)
$ErrorActionPreference = "Stop"
Add-Type -ReferencedAssemblies System.Drawing @'
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Collections.Generic;

public class RP {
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
    // returns report
    public static string Run(string dir, long targetMs) {
        string alog = Path.Combine(dir, "present-audit", "audit.log");
        var events = new List<string[]>(); // [kind, unix, filebase]
        foreach (var line in File.ReadAllLines(alog)) {
            if (line.StartsWith("FULL")) {
                events.Add(new string[] { "FULL", ParseAfterL(line, "unix_ms=").ToString(), ParseAfterS(line, "file=") });
            } else if (line.StartsWith("DELTA")) {
                string fb = ParseAfterS(line, "file=");
                events.Add(new string[] { "DELTA", ParseAfterL(line, "unix_ms=").ToString(), fb });
            }
        }
        int W = 0, H = 0; byte[] frame = null;
        long lastUnix = 0;
        var applied = new List<string>();
        string report = "";
        for (int i = 0; i < events.Count; i++) {
            var ev = events[i];
            long unix = long.Parse(ev[1]);
            if (unix > targetMs && frame != null && lastUnix <= targetMs && !File.Exists(Path.Combine(dir, "replay-at-" + lastUnix + ".png"))) { SavePng(frame, W, H, Path.Combine(dir, string.Format("replay-at-{0}.png", lastUnix))); }
            if (ev[0] == "FULL") {
                int w, h;
                byte[] px;
                try { px = LoadBmpTopDown(Path.Combine(dir, "present-audit", ev[2]), out w, out h); }
                catch { continue; }
                W = w; H = h; frame = px; lastUnix = unix;
                applied.Add("FULL " + unix);
            } else {
                string jsonPath = Path.Combine(dir, "present-audit", ev[2] + ".json");
                string binPath = Path.Combine(dir, "present-audit", ev[2] + ".bin");
                if (!File.Exists(jsonPath) || !File.Exists(binPath)) continue;
                var json = File.ReadAllText(jsonPath);
                var rects = new List<int[]>(); // x,y,w,h
                var m = System.Text.RegularExpressions.Regex.Matches(json, @"\{""x"":(\d+),""y"":(\d+),""w"":(\d+),""h"":(\d+)\}");
                foreach (System.Text.RegularExpressions.Match mm in m) {
                    rects.Add(new int[] { int.Parse(mm.Groups[1].Value), int.Parse(mm.Groups[2].Value), int.Parse(mm.Groups[3].Value), int.Parse(mm.Groups[4].Value) });
                }
                byte[] pixels = File.ReadAllBytes(binPath);
                int fw = (int)ParseAfterL(json, "\"fw\":");
                int fh = (int)ParseAfterL(json, "\"fh\":");
                if (frame == null || W != fw || H != fh) continue;
                int off = 0; int stride = W * 4;
                bool partial = false;
                foreach (var r in rects) {
                    int rb = r[2] * 4;
                    for (int row = 0; row < r[3]; row++) {
                        int dst = (r[1] + row) * stride + r[0] * 4;
                        if (off + rb > pixels.Length || dst + rb > frame.Length) { partial = true; break; }
                        Buffer.BlockCopy(pixels, off, frame, dst, rb);
                        off += rb;
                    }
                    if (partial) break;
                }
                lastUnix = unix;
                applied.Add("DELTA " + unix + (partial ? " PARTIAL" : ""));
            }
               if (lastUnix > targetMs) { break; }
            if (lastUnix == targetMs) { var fr = frame; SavePng(fr, W, H, Path.Combine(dir, string.Format("replay-at-{0}.png", lastUnix))); }
            if (lastUnix >= targetMs) {
                SavePng(frame, W, H, Path.Combine(dir, string.Format("replay-{0}.png", lastUnix)));
                report = string.Format("reconstructed at unix={0} (events applied={1}); frame saved replay-{0}.png", lastUnix, applied.Count);
                break;
            }
        }
        if (report == "") report = "target not reached; last=" + lastUnix;
        File.WriteAllLines(Path.Combine(dir, "replay.log"), applied);
        return report;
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
$msg = [RP]::Run((Resolve-Path $Dir).Path, $TargetMs)
Write-Host $msg
