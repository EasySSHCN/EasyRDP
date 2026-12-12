# EasyRDP 第 6 窗（CH-A）—— D1/D4/D5 终验（新 .so 已内嵌新前端）
# 前置：顶栏必须显示 v0.7.0+b1211e；否则说明 so 未更新，立即停止并回报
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

"=== 1) 全新安装 ==="
& $adb -s $dev uninstall cn.easyrdp.client 2>&1 | Select-Object -Last 1
& $adb -s $dev install $apk 2>&1 | Select-Object -Last 1
& $adb -s $dev shell dumpsys package cn.easyrdp.client | Select-String 'versionName|firstInstallTime' | ForEach-Object { "  " + $_.Line.Trim() }
& $adb -s $dev shell mkdir -p $gal | Out-Null

"=== 2) 冷启 + 标记（必须 b1211e）==="
& $adb -s $dev shell am start -n cn.easyrdp.client/.MainActivity | Out-Null
Start-Sleep -Seconds 5
Shot "K01-marker"

"=== 3) 新建连接 ==="
& $adb -s $dev shell input tap 1043 2033
Start-Sleep -Milliseconds 900
& $adb -s $dev shell input tap 576 781;  Start-Sleep -Milliseconds 350; & $adb -s $dev shell input text "192.168.200.26"
& $adb -s $dev shell input tap 576 1243; Start-Sleep -Milliseconds 350; & $adb -s $dev shell input text "xmmaster"
& $adb -s $dev shell input tap 576 1487; Start-Sleep -Milliseconds 350; & $adb -s $dev shell input text "1qaz.xsw2.3edc"
& $adb -s $dev shell input keyevent KEYCODE_BACK | Out-Null
Start-Sleep -Milliseconds 400
& $adb -s $dev shell input swipe 576 1900 576 600 250 | Out-Null
Start-Sleep -Milliseconds 600
Shot "K02-form-bottom"

"=== 4) 保存并连接 → 首进画布判据（3s/6s/10s）==="
& $adb -s $dev shell input tap 861 2190
Start-Sleep -Seconds 3
Shot "K03-canvas-3s"
"  tcp=" + ((& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'") -join '')
Start-Sleep -Seconds 3
Shot "K04-canvas-6s"
Start-Sleep -Seconds 4
Shot "K05-canvas-10s"
"  tcp=" + ((& $adb -s $dev shell "cat /proc/net/tcp /proc/net/tcp6 | grep -c ':0D3D'") -join '')

"=== 5) D4：HOME 后前台服务/通知 ==="
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Seconds 3
"  services:"; & $adb -s $dev shell dumpsys activity services 2>&1 | Select-String 'EasyRdpFgService' | Select-Object -First 2 | ForEach-Object { "    " + $_.Line.Trim() }
"  notif:"; & $adb -s $dev shell dumpsys notification 2>&1 | Select-String 'cn.easyrdp.client' | Select-Object -First 2 | ForEach-Object { "    " + $_.Line.Trim() }
Shot "K06-background"
& $adb -s $dev shell am start -n cn.easyrdp.client/.MainActivity | Out-Null
Start-Sleep -Seconds 2

"=== 6) 收尾三步 ==="
& $adb -s $dev shell am force-stop cn.easyrdp.client
& $adb -s $dev shell input keyevent KEYCODE_HOME
Start-Sleep -Milliseconds 600
& $adb -s $dev shell pm clear cn.easyrdp.client
"  pid=" + (((& $adb -s $dev shell pidof cn.easyrdp.client) 2>$null) -join '')
