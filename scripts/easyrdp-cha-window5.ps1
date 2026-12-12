# EasyRDP 第 5 窗（CH-A）—— D1 复验：首进画布应直接出画面（fps>0）
$ErrorActionPreference = 'Continue'
$adb = "C:\Users\ZhenAn\AppData\Local\Temp\ptools\platform-tools\adb.exe"
$dev = "192.168.200.161:5555"
$apk = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk"
$out = "B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP\verification\mobile-ui-20261211"
$gal = "/sdcard/Pictures/EasyRDP-Jiance"

function Shot($name) {
    & $adb -s $dev shell screencap -p /sdcard/s.png | Out-Null
    & $adb -s $dev pull /sdcard/s.png "$out\$name.png" 2>&1 | Out-Null
    & $adb -s $dev push "$out\$name.png" "$gal/$name.png" 2>&1 | Out-Null
    "  shot $name ($((Get-Item "$out\$name.png").Length) B)"
}

"=== 1) 卸载 → 全新安装（绕数据恢复）==="
& $adb -s $dev uninstall cn.easyrdp.client 2>&1 | Select-Object -Last 1
& $adb -s $dev install $apk 2>&1 | Select-Object -Last 1
& $adb -s $dev shell dumpsys package cn.easyrdp.client | Select-String 'versionName|firstInstallTime' | ForEach-Object { "  " + $_.Line.Trim() }
& $adb -s $dev shell mkdir -p $gal | Out-Null

"=== 2) 冷启 + 标记判定（须见 v0.7.0+b1211d）==="
& $adb -s $dev shell am start -n cn.easyrdp.client/.MainActivity | Out-Null
Start-Sleep -Seconds 5
Shot "G01-marker"

"=== 3) 新建连接（表单无 Tab 栏，按钮位于底部）==="
& $adb -s $dev shell input tap 1043 2033
Start-Sleep -Milliseconds 900
& $adb -s $dev shell input tap 576 781;  Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "192.168.200.26"
& $adb -s $dev shell input tap 576 1243; Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "xmmaster"
& $adb -s $dev shell input tap 576 1487; Start-Sleep -Milliseconds 400; & $adb -s $dev shell input text "1qaz.xsw2.3edc"
& $adb -s $dev shell input keyevent KEYCODE_BACK | Out-Null
Start-Sleep -Milliseconds 500
& $adb -s $dev shell input swipe 576 1900 576 600 250 | Out-Null
Start-Sleep -Milliseconds 700
Shot "G02-form-bottom"

"=== 4) 保存并连接 → 3s / 6s / 10s 三拍判据 ==="
& $adb -s $dev shell input tap 861 2190
Start-Sleep -Seconds 3
Shot "G03-canvas-3s"
Start-Sleep -Seconds 3
Shot "G04-canvas-6s"
"  tcp3389(3-6s)=" + (& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'")
Start-Sleep -Seconds 4
Shot "G05-canvas-10s"
"  tcp3389(10s)=" + (& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'")

"=== 5) HOME 前台服务/通知（D4）==="
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Seconds 3
"  services:"; & $adb -s $dev shell dumpsys activity services 2>&1 | Select-String 'EasyRdpFgService' | Select-Object -First 2 | ForEach-Object { "    " + $_.Line.Trim() }
"  notif:"; & $adb -s $dev shell dumpsys notification 2>&1 | Select-String 'cn.easyrdp.client' | Select-Object -First 3 | ForEach-Object { "    " + $_.Line.Trim() }
Shot "G06-background"

"=== 6) 收尾三步 ==="
& $adb -s $dev shell am force-stop cn.easyrdp.client
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Milliseconds 600
& $adb -s $dev shell pm clear cn.easyrdp.client
"  pid=" + (((& $adb -s $dev shell pidof cn.easyrdp.client) 2>$null) -join '')
"  pkg=" + ((& $adb -s $dev shell "pm list packages | grep easyrdp") -join '')
