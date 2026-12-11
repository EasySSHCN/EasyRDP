# verify-realdevice.ps1 —— EasyRDP 鸿蒙真机自动验收 harness(2026-12-08)
# 依据:docs\真机验收清单-EasyRDP.md(§1 装机冒烟/§2 NLA 实连/§4 ARC/§5 剪贴板/§6 性能/§7 旋转/§8 多会话)
# 靶机:WSL2 xrdp(动态 IP:3390,账号 erdp-verify[2],TTL=验收后删除);真机侧经 hdc rport 反向转发 127.0.0.1:13389
# 用法:powershell -ExecutionPolicy Bypass -File scripts\verify-realdevice.ps1 [-Stage install|smoke|nla|rotate|multi|arc|perf|probe|all]
param(
    [string]$Stage = 'all',
    [string]$HapPath = (Join-Path $PSScriptRoot '..\easyrdp-client\harmony\entry\build\default\outputs\default\entry-default-signed.hap'),
    [string]$ResultPath = (Join-Path $PSScriptRoot '..\docs\真机验收结果-20261208.md')
)
$ErrorActionPreference = 'Continue'
$Bundle = 'cn.easyrdp.client'
$Ability = 'EntryAbility'
$User1 = 'erdp-verify';  $Pass1 = 'ErdpVerify2026x'
$User2 = 'erdp-verify2'; $Pass2 = 'ErdpVerify2026y'
$RPort = 13389
$results = New-Object System.Collections.Generic.List[string]

function Get-Device {
    $t = (hdc list targets 2>$null) | Where-Object { $_ -and $_ -notmatch 'Empty' } | Select-Object -First 1
    return $t
}
function Assert-Device {
    $d = Get-Device
    if (-not $d) { Write-Output 'FAIL 无 hdc 设备(真机 USB 调试未授权?)'; exit 2 }
    return $d
}
function Hi-Clear { hdc shell hilog -r 2>$null | Out-Null }
function Hi-Dump($pattern, $title) {
    Start-Sleep -Seconds 2
    $log = hdc shell hilog -x 2>$null | Out-String
    $m = ($log -split "`n") | Select-String -Pattern $pattern
    if ($m) { $m | Select-Object -First 5 | ForEach-Object { $results.Add("HIT $title :: $($_.Line.Trim())") }; return $m }
    $results.Add("MISS $title :: 未命中 /$pattern/")
    return $null
}
function Start-App {
    param([string[]]$PsArgs = @())
    $cmd = "aa start -b $Bundle -a $Ability"
    foreach ($a in $PsArgs) { $cmd += " --ps $a" }
    $out = hdc shell $cmd 2>&1 | Out-String
    $results.Add("CMD $cmd => $($out.Trim())")
    Start-Sleep -Seconds 4
}
function Get-WslIp {
    $ip = (wsl -u root hostname -I 2>$null).Trim().Split(' ')[0]
    if (-not $ip) { Write-Output 'FAIL WSL 未运行'; exit 3 }
    return $ip
}
function Save-Results {
    $head = "# EasyRDP 真机自动验收结果(2026-12-08 自动化 harness)`n`n| 项 | 结果 |`n|---|---|"
    $body = $results -join "`n"
    [IO.File]::WriteAllText($ResultPath, "$head`n$body`n", (New-Object System.Text.UTF8Encoding($true)))
    Write-Output "结果已写入 $ResultPath"
}

$dev = Assert-Device
Write-Output "设备: $dev"

if ($Stage -in @('install','all')) {
    hdc uninstall $Bundle 2>$null | Out-Null
    $r = hdc install $HapPath 2>&1 | Out-String
    $results.Add("== §1.1 安装 == $r")
    $dump = hdc shell "bm dump -n $Bundle" 2>$null | Out-String
    if ($dump -match 'versionName["\s:]*(0\.[0-9.]+)') { $results.Add("PASS §1.1 安装成功 versionName=$($Matches[1])") } else { $results.Add("FAIL §1.1 bm dump 未取到 versionName") }
}

if ($Stage -in @('smoke','all')) {
    $results.Add("== §1.2 so 加载冒烟 ==")
    Hi-Clear
    Start-App
    $pid1 = (hdc shell "pidof $Bundle" 2>$null | Out-String).Trim()
    $results.Add("APP-PID $pid1")
    Hi-Dump 'version: easyrdp-ohos|native=ok|napi-ohos' '§1.2 启动版本日志'
    if ($pid1) {
        $maps = hdc shell "cat /proc/$pid1/maps | grep libeasyrdp_napi | head -1" 2>$null | Out-String
        if ($maps -match 'libeasyrdp_napi') { $results.Add("PASS §1.2 libeasyrdp_napi.so 已映射进进程地址空间") } else { $results.Add("FAIL §1.2 maps 未发现 napi so") }
    }
}

if ($Stage -in @('rport','all')) {
    $ip = Get-WslIp
    hdc rport rmux tcp:$RPort 2>$null | Out-Null
    $r = hdc rport rmux "tcp:$RPort" "tcp:${ip}:3390" 2>&1 | Out-String
    $ls = hdc rport ls 2>&1 | Out-String
    $results.Add("== rport == $r | $ls")
    if ($ls -match "$RPort") { $results.Add("PASS rport 真机$RPort -> ${ip}:3390") } else { $results.Add("FAIL rport 建立失败") }
}

if ($Stage -in @('nla','all')) {
    $results.Add("== §2 NLA 实连(靶机 xrdp 经 rport) ==")
    $r = Get-Device; if ($r) { hdc rport rmux "tcp:$RPort" "tcp:$(Get-WslIp):3390" 2>$null | Out-Null }
    Hi-Clear
    Start-App @('poc','1',"pocHost",'127.0.0.1',"pocPort","$RPort",'pocUser',$User1,'pocPass',$Pass1,'autoConn','1')
    Start-Sleep -Seconds 22
    Hi-Dump "provider 'legacy' loaded = true" '§1.3 OpenSSL legacy provider'
    Hi-Dump '已连接|ACTIVE|first frame|首帧' '§2.1 连接建立'
    Hi-Dump 'STATS.*frames=([1-9])' '§2.1 STATS frames>=1'
    Hi-Dump 'Failed to load channel cliprdr' '§1.4 cliprdr 通道(应无此错)'
    hdc shell "snapshot_display -f /data/local/tmp/verify-nla.jpeg" 2>$null | Out-Null
    hdc file recv /data/local/tmp/verify-nla.jpeg "$env:TEMP\verify-nla.jpeg" 2>$null | Out-Null
    $results.Add("EVIDENCE 截屏 $env:TEMP\verify-nla.jpeg")
    # §2.2 错口令分类
    Hi-Clear
    Start-App @('poc','1',"pocHost",'127.0.0.1',"pocPort","$RPort",'pocUser',$User1,'pocPass','WrongPass999','autoConn','1')
    Start-Sleep -Seconds 12
    Hi-Dump 'classifyError|认证|NLA|credentials' '§2.2 错口令错误分类'
}

if ($Stage -in @('rotate','all')) {
    $results.Add("== §7 横竖屏旋转(forcePort=1) ==")
    Hi-Clear
    Start-App @('poc','1',"pocHost",'127.0.0.1',"pocPort","$RPort",'pocUser',$User1,'pocPass',$Pass1,'autoConn','1','forcePort','1')
    Start-Sleep -Seconds 12
    Hi-Dump 'orientation|landscape|portrait|mediaquery' '§7.2 forcePort 真实旋转'
    hdc shell "snapshot_display -f /data/local/tmp/verify-rotate.jpeg" 2>$null | Out-Null
    hdc file recv /data/local/tmp/verify-rotate.jpeg "$env:TEMP\verify-rotate.jpeg" 2>$null | Out-Null
}

if ($Stage -in @('multi','all')) {
    $results.Add("== §8 多会话并行 ==")
    Hi-Clear
    Start-App @('poc','1',"pocHost",'127.0.0.1',"pocPort","$RPort",'pocUser',$User1,'pocPass',$Pass1,'autoConn','1','pocUser2',$User2,'pocPass2',$Pass2)
    Start-Sleep -Seconds 30
    Hi-Dump 'rtStartSecond|rt\d STATS' '§8 双会话 STATS'
    # 第 5 会话拒绝:连续 4 个会话后再启动探查 cap 日志(由 App 侧 pocUser2 机制覆盖双会话,cap 用表单循环模拟由日志判据观察)
    Hi-Dump 'session cap 4 reached' '§8 RT_MAX cap'
}

if ($Stage -in @('arc','all')) {
    $results.Add("== §4 ARC 断网自动恢复(靶机侧停/启 xrdp) ==")
    Hi-Clear
    Start-App @('poc','1',"pocHost",'127.0.0.1',"pocPort","$RPort",'pocUser',$User1,'pocPass',$Pass1,'autoConn','1','autoRe','1')
    Start-Sleep -Seconds 18
    wsl -u root bash -c "service xrdp stop" 2>$null | Out-Null
    Start-Sleep -Seconds 8
    Hi-Dump 's:closed|ARC schedule' '§4.1 断连触发 ARC'
    wsl -u root bash -c "service xrdp start" 2>$null | Out-Null
    Start-Sleep -Seconds 12
    Hi-Dump 'arcAttempt=0|已连接|ACTIVE' '§4.2 ARC 重连恢复'
}

if ($Stage -in @('perf','all')) {
    $results.Add("== §6 1080p 性能基线(远端 xterm 持续负载) ==")
    wsl -u root bash -c "sed -i 's|^openbox-session$|(xterm -e bash -c \"while true; do echo LOAD_\$(date +%N); sleep 0.2; done\") \&\nopenbox-session|' /home/$User1/.xsession; cat /home/$User1/.xsession" 2>$null | Out-Null
    Hi-Clear
    Start-App @('poc','1',"pocHost",'127.0.0.1',"pocPort","$RPort",'pocUser',$User1,'pocPass',$Pass1,'autoConn','1','pocRes','1920x1080')
    Start-Sleep -Seconds 65
    Hi-Dump 'STATS.*fps' '§6 fps 统计'
}

if ($Stage -in @('probe','all')) {
    $results.Add("== §3 手势注入能力探测 ==")
    $u = hdc shell "uitest uiInput" 2>&1 | Out-String
    $results.Add("UITEST-HELP $($u.Trim().Substring(0,[Math]::Min(600,$u.Trim().Length)))")
    Hi-Dump 'click|swipe|pinch|multi' 'uitest 子命令'
}

Save-Results
Write-Output ($results -join "`n")
