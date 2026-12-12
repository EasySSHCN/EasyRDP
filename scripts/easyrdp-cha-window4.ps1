# EasyRDP 第 4 窗（CH-A）—— 绕系统数据恢复，先验证「新代码是否真在跑」，再跑判据
# 用法：在项目目录执行  & .\scripts\easyrdp-cha-window4.ps1
$ErrorActionPreference = 'Continue'
$adb = "C:\Users\ZhenAn\AppData\Local\Temp\ptools\platform-tools\adb.exe"
$dev = "192.168.200.161:5555"
$apk = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
$out = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\verification\mobile-ui-20261211"
$gal = "/sdcard/Pictures/EasyRDP-Jiance"

function Shot($name) {
    & $adb -s $dev shell screencap -p /sdcard/s.png | Out-Null
    & $adb -s $dev pull /sdcard/s.png "$out\$name.png" 2>&1 | Out-Null
    & $adb -s $dev shell cp /sdcard/s.png "$gal/$name.png" | Out-Null
    "  shot $name ($((Get-Item "$out\$name.png").Length) B)"
}

"=== 1) 卸载（断开数据/缓存恢复链）→ 全新安装 ==="
& $adb -s $dev uninstall cn.easyrdp.client 2>&1 | Select-Object -Last 1
& $adb -s $dev install $apk 2>&1 | Select-Object -Last 1
& $adb -s $dev shell dumpsys package cn.easyrdp.client | Select-String 'versionName|firstInstallTime|lastUpdateTime' | ForEach-Object { "  " + $_.Line.Trim() }
& $adb -s $dev shell mkdir -p $gal | Out-Null

"=== 2) 冷启 + 取证标记判定（必须看到 v0.7.0+b1211c）==="
& $adb -s $dev shell am start -n cn.easyrdp.client/.MainActivity | Out-Null
Start-Sleep -Seconds 5
Shot "E01-marker"
& $adb -s $dev logcat -d 2>&1 | Select-String -Pattern 'frontend:', '\[mob\]', 'EasyRdpBridge' | Select-Object -Last 10 | ForEach-Object { "  LOG " + $_.Line }

"=== 3) 新建连接 ==="
& $adb -s $dev shell input tap 1043 2033
Start-Sleep -Milliseconds 900
Shot "E02-form"
& $adb -s $dev shell input tap 576 781;  Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "192.168.200.26"
& $adb -s $dev shell input tap 576 1247; Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "xmmaster"
& $adb -s $dev shell input tap 576 1490; Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "1qaz.xsw2.3edc"
& $adb -s $dev shell input keyevent KEYCODE_BACK | Out-Null
Start-Sleep -Milliseconds 500
& $adb -s $dev shell input swipe 576 1900 576 700 250 | Out-Null
Start-Sleep -Milliseconds 700
Shot "E03-form-bottom"

"=== 4) 保存并连接 + 首帧判据 ==="
& $adb -s $dev shell input tap 861 1975
Start-Sleep -Seconds 2
Shot "E04-after-save"
& $adb -s $dev shell input tap 751 1280   # 若弹蜂窝提醒则点「完成」
Start-Sleep -Seconds 5
Shot "E05-canvas-5s"
Start-Sleep -Seconds 4
Shot "E06-canvas-9s"
"  tcp3389=" + (& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'")

"=== 5) JS 日志取证 ==="
& $adb -s $dev logcat -d 2>&1 | Select-String -Pattern 'frontend:', '\[mob\]', 'EasyRdpBridge', 'EasyRdpFgService' | ForEach-Object { $_.Line } | Set-Content "$out\E-logcat.txt" -Encoding UTF8
"  log lines=" + ((Get-Content "$out\E-logcat.txt" -Encoding UTF8 -ErrorAction SilentlyContinue) | Measure-Object -Line).Lines
Get-Content "$out\E-logcat.txt" -Encoding UTF8 -ErrorAction SilentlyContinue | Select-Object -Last 25

"=== 6) HOME 前台服务/通知 ==="
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Seconds 3
"  services:"; & $adb -s $dev shell dumpsys activity services 2>&1 | Select-String 'EasyRdpFgService' | ForEach-Object { "    " + $_.Line.Trim() }
"  notifications:"; & $adb -s $dev shell dumpsys notification 2>&1 | Select-String 'easyrdp' -SimpleMatch | Select-Object -First 3 | ForEach-Object { "    " + $_.Line.Trim() }
Shot "E07-background"

"=== 7) 收尾三步 ==="
& $adb -s $dev shell am force-stop cn.easyrdp.client
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Milliseconds 600
& $adb -s $dev shell pm clear cn.easyrdp.client
"  pid=" + (((& $adb -s $dev shell pidof cn.easyrdp.client) 2>$null) -join '')
"  pkg=" + ((& $adb -s $dev shell "pm list packages | grep easyrdp") -join '')
