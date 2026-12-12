# EasyRDP 第 3 窗（CH-A）真机取证脚本 —— 一键跑完 install→首页→新建→连接→日志→HOME 前台服务→收尾
# 用法：pwsh -File scripts\easyrdp-cha-window3.ps1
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

"=== 1) install ==="
& $adb -s $dev install -r $apk 2>&1 | Select-Object -Last 1
& $adb -s $dev shell dumpsys package cn.easyrdp.client | Select-String 'versionName|lastUpdateTime' | ForEach-Object { "  " + $_.Line.Trim() }
& $adb -s $dev logcat -c
& $adb -s $dev shell mkdir -p $gal | Out-Null

"=== 2) launch + home ==="
& $adb -s $dev shell am start -n cn.easyrdp.client/.MainActivity | Out-Null
Start-Sleep -Seconds 4
Shot "C01-home"

"=== 3) new connection form ==="
& $adb -s $dev shell input tap 1043 2033
Start-Sleep -Milliseconds 900
Shot "C02-form"
& $adb -s $dev shell input tap 576 781;  Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "192.168.200.26"
& $adb -s $dev shell input tap 576 1247; Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "xmmaster"
& $adb -s $dev shell input tap 576 1490; Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "1qaz.xsw2.3edc"
& $adb -s $dev shell input keyevent KEYCODE_BACK | Out-Null
Start-Sleep -Milliseconds 500
& $adb -s $dev shell input swipe 576 1900 576 700 250 | Out-Null
Start-Sleep -Milliseconds 700
Shot "C03-form-bottom"

"=== 4) save & connect ==="
& $adb -s $dev shell input tap 861 1975
Start-Sleep -Seconds 2
Shot "C04-after-save"
"  tcp3389=" + (& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'")

"=== 5) 若出现蜂窝提醒则点完成 ==="
& $adb -s $dev shell input tap 751 1280
Start-Sleep -Seconds 5
Shot "C05-canvas-5s"
Start-Sleep -Seconds 4
Shot "C06-canvas-9s"
"  tcp3389=" + (& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'")

"=== 6) JS 日志（[frontend:mob]）==="
& $adb -s $dev logcat -d 2>&1 | Select-String -Pattern 'frontend:|\[mob\]|EasyRdpBridge|EasyRdpFgService' | ForEach-Object { $_.Line } | Set-Content "$out\C-logcat-js.txt" -Encoding UTF8
Get-Content "$out\C-logcat-js.txt" -Encoding UTF8 | Select-Object -Last 40

"=== 7) HOME 后前台服务/通知 ==="
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Seconds 3
& $adb -s $dev shell dumpsys activity services 2>&1 | Select-String -Pattern 'EasyRdpFgService' | ForEach-Object { "  " + $_.Line.Trim() }
& $adb -s $dev shell dumpsys notification 2>&1 | Select-String -Pattern 'easyrdp' -SimpleMatch | Select-Object -First 3 | ForEach-Object { "  " + $_.Line.Trim() }
Shot "C07-background"

"=== 8) 收尾三步 ==="
& $adb -s $dev shell am force-stop cn.easyrdp.client
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Milliseconds 600
& $adb -s $dev shell pm clear cn.easyrdp.client
"  pid=" + (((& $adb -s $dev shell pidof cn.easyrdp.client) 2>$null) -join '')
"  gallery:"; & $adb -s $dev shell ls $gal
