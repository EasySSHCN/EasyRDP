# bright.ps1：按序抽样检查引擎全帧 BMP 亮度（定位黑帧→内容帧边界）
param([string]$AuditDir, [string]$IdxList = "0,50,100,150,200,250,300,400,500,600,700")
Add-Type @'
using System; using System.IO;
public class BmpChk {
    public static string Check(string path) {
        byte[] f = File.ReadAllBytes(path);
        int W = BitConverter.ToInt32(f, 18); int H = BitConverter.ToInt32(f, 22);
        int offset = BitConverter.ToInt32(f, 10); int stride = ((W * 32 + 31) / 32) * 4;
        long sum = 0; int n = 0; int maxv = 0;
        for (int y = 0; y < H; y += 16) {
            for (int x = 0; x < W * 4; x += 64) {
                int b = f[offset + y * stride + x];
                sum += b; n++; if (b > maxv) maxv = b;
            }
        }
        return string.Format("{0} {1}x{2} avg={3:F1} max={4}", Path.GetFileName(path), W, H, (double)sum / n, maxv);
    }
}
'@
$c=[IO.File]::ReadAllText($PSCommandPath); [IO.File]::WriteAllText($PSCommandPath,$c,(New-Object Text.UTF8Encoding $true))
$files = Get-ChildItem $AuditDir -Filter 'full-*.bmp' | Sort-Object Name
$n = $files.Count
"total=$n"
$Idx = $IdxList -split ',' | ForEach-Object { [int]$_ }
foreach ($i in $Idx) { if ($i -lt $n) { "$i " + [BmpChk]::Check($files[$i].FullName) } }
