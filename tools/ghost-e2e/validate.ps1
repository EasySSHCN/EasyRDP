# validate.ps1：校验 capture.bin 记录流，报告第一条坏记录
param([string]$Bin)
Add-Type @'
using System; using System.IO;
public class Vld {
    public static string Run(string binPath) {
        var fs = new FileStream(binPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        var br = new BinaryReader(fs);
        long len = fs.Length; long off = 0; int n = 0;
        while (off + 40 <= len) {
            br.ReadInt64(); br.ReadInt64();
            int tick = br.ReadInt32(); int flag = br.ReadInt32(); br.ReadInt32();
            int w = br.ReadInt32(); int h = br.ReadInt32(); int nb = br.ReadInt32();
            off += 40;
            if (w <= 0 || h <= 0 || w > 8192 || h > 8192 || (long)w * h * 4 > 2147483000) {
                fs.Dispose();
                return string.Format("BAD at rec={0} hdrOff={1} w={2} h={3} flag={4} nb={5} unix={6}", n, off - 40, w, h, flag, nb, 0);
            }
            long payload = 0;
            if (flag == 0) {
                for (int i = 0; i < nb; i++) {
                    int tx = br.ReadUInt16(); int ty = br.ReadUInt16(); off += 4;
                    int y0 = ty * 16; int y1 = Math.Min(y0 + 16, h);
                    int x0 = tx * 16; int x1 = Math.Min(x0 + 16, w);
                    payload += (long)(x1 - x0) * 4 * (y1 - y0);
                }
            } else {
                payload = (long)w * h * 4;
            }
            if (off + payload > len) { fs.Dispose(); return string.Format("TRUNCATED rec={0} off={1} need={2} len={3}", n, off, payload, len); }
            br.ReadBytes((int)payload);
            off += payload; n++;
        }
        fs.Dispose();
        return string.Format("OK records={0} off={1}/{2} leftover={3}", n, off, len, len - off);
    }
}
'@
$c=[IO.File]::ReadAllText($PSCommandPath); [IO.File]::WriteAllText($PSCommandPath,$c,(New-Object Text.UTF8Encoding $true))
Write-Host ([Vld]::Run($Bin))
