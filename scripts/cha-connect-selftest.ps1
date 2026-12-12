<#
.SYNOPSIS
    cha-connect.ps1 离线单测（假 adb + fixture XML，不连任何真机）。

.DESCRIPTION
    用一份"假 adb"（同名 .ps1，由本脚本生成到运行目录）回放 uiautomator XML 与输入命令，
    端到端跑真实的 cha-connect.ps1，断言三件事：

      1) **含符号字段不用 input text 整串注入**：所有 `input text '<串>'` 里不得出现
         任何非字母数字字符（`.`/`@`/`:`/`-` 必须走 keyevent / keycombination）；
      2) **逐字符全等回读**：正确 fixture → 继续；末尾多一个 `.`（IT14 现场）→ 触发重填，
         fixture 仍错 → `RESULT=FAIL:FIELD_MISMATCH:password expected=14 got=15 tail=*|PERIOD`；
         中间少一字符 → 同上（got=13），且**不点「保存并连接」**；
      3) **点击前后各 dump 一次**：session.log 里有 CLICK-PRE / CLICK-POST，并有 CLICK-SIG 一行写清
         "点击前后 dump 编号 + 签名异同"（区分「没点中」与「点了没反应」）；
      4) **装包校验**（第 15 窗缺陷 1）：-ExpectMarker 与顶栏标记不符 → **强制 install -r**；
         重装后仍不符 → `RESULT=FAIL:MARKER_MISMATCH` 且不继续 IME/填值（不跑无效整轮）；
         标记一致 → 跳过 install 且 adb 日志里没有任何 INSTALL#；
      5) **外来权限弹窗归属**（第 15 窗缺陷 2）：dump 里出现
         `package="com.android.permissioncontroller"` 的「是否允许"Jmail 捷妹儿"发送通知？」框 →
         只打 `WARN:E3_FOREIGN_DIALOG package=<pkg>` 并继续，**不判 FAIL:E3_***，也不点它「允许」。

    另有门禁：scripts\*.ps1 里不得出现 `adb reverse --remove-all`（只许删自己端口）。

    运行结束后打印 `cha-connect-selftest: ALL PASS (n) in X.Xs`（退出码 0）或
    `cha-connect-selftest: FAILURES (f/total) in X.Xs`（退出码 1）；每个 case 另有一行
    `case N (...): PASS|FAIL 断言 a 通过 / b 失败，用时 Xs`。

    快速态（固定，无需开关）——2026-12-12 卡死修复：
      · 注入 CHA_SLEEP_MS=0 → cha-connect.ps1 内所有 Start-Wait 短路（原本 12s 的采样等待直接归零）；
      · -PollTimeoutSec 2 / -MaxPollRounds 3 → 画布轮询最多 2 秒 3 轮；
      · -SampleShots 1 → 截图采样只跑一拍（每次采样都要走真实采集链，多拍会拖长门禁）；
      · 假 adb 是 .ps1 → 截图层 2（exec-out）由被测脚本用 `powershell -File` 起子进程，
        stdout 仍是二进制管道；层 1（shell 落盘 + pull）完全在 runspace 内，零进程开销；
      · 门禁：**每个 case ≤ 8s**（与机器负载弱相关）、全程不弹记事本窗口、每个 case 一行 PASS/FAIL；
        整轮墙钟**只打印不判定**：`WALL=<n>s (informational)`。2026-12-12 审核返工 B 之前的
        「整轮总耗时 < 20s」判据作废——它测的是机器负载不是代码正确性（满载时同一份代码
        20.97/21.37/23.49/23.92/30.44s，功能断言仍 121/121 全 PASS），详见
        verification\mobile-ui-20261212\GATES-R3R5.txt 末尾的 [SUPERSEDED] 标注。

    截图采集链用例（2026-12-12 第 13 窗：IT12 起 screencap 0 字节、shots=0）：
      · case 6 `shot-chain`：**真源函数 harness**（AST 从 cha-connect.ps1 抽 Save-Screencap 全套，
        不复制实现；假 adb 是 .cmd，起进程 ~70ms）：
          - 层 1 返 0 字节 → 断言 shell try=1/2 → 重试 → try=2/2 → FALLBACK → 层 2 exec-out 成功
            （png=True、落盘字节/SHA 与 fixture 完全一致、计数 +1）；
          - 层 2 也 0 字节 → 断言 SCREENCAP_FAILED + SHOT-UNAVAILABLE + 计数 0 + 不抛异常且后续代码仍执行；
          - 两条都断言执行顺序（层 1 先、层 2 后）与设备端落盘/清理。零 powershell 子进程。
      · case 7 `shot-fail`：**E2E 一遍真实主流程**（层 2 起 1 次 powershell 子进程）：
        两层都 0 字节 → 断言 `RESULT-META … shots=0 … screencap=SCREENCAP_FAILED`、退出码 0、
        `RESULT=OK`（截图不可用不影响判定、不中断）、三份诊断落盘、0 字节残片不入 shots\。
      （分两个 case 的理由：层 2 的 .ps1 启动器每次要起 powershell，本机实测 1.2~4.5s，
        两次就把 20s 门禁吃穿；harness 用 .cmd 假 adb 覆盖同样的断言，E2E 只留一次子进程。）

    第 17 窗（真值：verification\cha-run-it17\）三个用例——权限框 / 按钮优先级 / 判据禁区：      · case 8 `perm-allow`：假 adb 回放"点顶部兜底 → 弹**本包**通知权限框（package=com.android.permissioncontroller，
        文案「是否允许“EasyRDP”发送通知？」，前台 mCurrentFocus 也是 permissioncontroller）→ 点「允许」→ 画布出现"。
        断言 `RESULT=OK`、日志有 `PERM_DIALOG owner=cn.easyrdp.client tapped=允许` 与 `CANVAS_ENTERED`、
        「允许」按 dump bounds 中心 (828,2220) 点击、只点顶部不点底部、**不报** CANVAS_TIMEOUT / PERMISSION_DENIED。
        （it13~it16 的 CANVAS_TIMEOUT 就是被这个框挡住——脚本从不点允许。）
      · case 9 `topact-first`：顶部兜底点了没反应（fixture 留在表单）→ 脚本必须回退点底部。
        断言 adb 日志里 `input tap 576 612`（顶部）先于 `input tap 84[78] 2220`（底部），
        且有 `CLICK-PRIORITY` / `CLICK-FALLBACK`、`RESULT-META … submit=top+bottom`、最终 `CANVAS_ENTERED`。
      · case 10 `no-bottom-judgement`：AST 断言（注释不计）——
        代码 token 里没有 `2256`，且没有「`bottom` + 数值阈值（2256/ScreenH/2xxx）」同处一行的组合判据；
        同时断言注释里保留了第 17 窗证据链接、区分两个按钮用的是 `TopSaveMaxY2`。
        （真机：uiautomator 把 WebView 裁到 2256，底部按钮 dump 报 [591,2184][1104,2256]，
          截图实测 2184..2351 → 按 dump bottom 判"贴底/压扁"从根上就是错的。）

    2026-12-12 复审返工（R5，证据卫生）——两个新判据：
      · case 11 `dump-help`：`adb shell uiautomator dump` 没真正执行时 adb 会把 **help/usage 文本**
        打到 stdout（退出码 0），旧实现只匹配 ERROR/Exception → 继续 pull 并 `[xml]` 解析 help，
        复审在 offset.log 里看到的 `RESULT=OFFSET_FAIL` 就是这么来的。本用例两条识别路径各覆盖一次：
          第 1 拍 → dump stdout 假装成功，**pull 落地的是 help 文本**（内容侧守卫）；
          第 2 拍 → dump **stdout 直接就是 help**（输出侧守卫）。
        断言：dump 恰好尝试 2 次（识别后重试 1 次）→ `DUMP-UNAVAILABLE` → `RESULT=FAIL:DUMP_UNAVAILABLE`
        → 退出码 1、无 DUMP-FAIL 兜底、无 XmlException、不抛异常。
      · UTF-8 无 BOM（R5.2）：session.log 首行必须是 `# encoding=utf-8` 且无 BOM；
        Write-EvidenceText 产出的诊断 txt 无 BOM；整轮 run 目录内所有 .txt/.log/.xml/.json
        一律无 BOM（复审发现 dynamic-fps.txt 混编码 → 同一轮证据两种编码，无法逐字节复算）。

    2026-12-12 审核返工 B（设备侧 APK 哈希闸门）——case 12 `apk-sha`（三个子跑，同一 verdict 行）：
      审核「未验证与风险 1」：it19 只记 `INSTALL 已安装且标记匹配，跳过 install`，安装闸门只比顶栏
      标记串，**设备上那枚 APK 与本版产物没有哈希绑定**。被测脚本新增 `-ExpectApkSha <sha256 前 16 或全量>`：
        · `pm path` → 取 base.apk → 探测 `sha256sum`（不可用退 `md5sum`，两者都不可用 →
          `WARN:DEVICE_HASH_UNAVAILABLE` 并继续，**不判 FAIL**）；
        · 不符 → 强制 `install -r` → 回读仍不符 → `RESULT=FAIL:APK_SHA_MISMATCH device=<...> expect=<...>` 退出；
        · 相符 → 跳过 install；无论哪种，session.log 必有一行
          `INSTALL device_sha256=<...> expect=<...> match=True/False`。
      三个子跑：
        12a `apk-sha-mismatch`：设备侧 sha 不符 → 触发 `install -r` → 重装后仍不符 → FAIL:APK_SHA_MISMATCH
            （断言：INSTALL#≥1、`INSTALL device_sha256=… match=False`、RESULT 精确、**不继续 IME/填值**）；
        12b `apk-sha-match`：设备侧 sha 相符 → 跳过 install（adb 日志无 INSTALL#）→
            `INSTALL device_sha256=… match=True` → 整轮 RESULT=OK；
        12c `apk-sha-nohash`：设备上 sha256sum/md5sum 都没有 → `WARN:DEVICE_HASH_UNAVAILABLE` 且
            **不判 FAIL**（仍 RESULT=OK），日志留证。

.PARAMETER ChaConnect
    被测脚本路径，默认同目录 cha-connect.ps1。

.PARAMETER KeepRun
    保留运行目录（默认也保留：证据要给人看；此开关仅用于显式说明，不影响行为）。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\cha-connect-selftest.ps1
.NOTES
    编码：UTF-8 **带 BOM**（PS 5.1 用 ANSI 解码无 BOM 脚本会把中文注释后的代码吞掉）。
    生成物：
      verification\cha-selftest\fixtures\{home,form-ok,form-dot,form-short,canvas}.xml   （UTF-8 无 BOM）
      verification\cha-selftest\run-<时间戳>\fake-adb.ps1 + <case>\{state.json,adb-calls.log,console.log,out\}
#>
[CmdletBinding()]
param(
    [string]$ChaConnect = '',
    [switch]$KeepRun
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$script:Pass = 0
$script:Fail = 0
$script:FailedNames = New-Object System.Collections.ArrayList
# 每个 case 的耗时（门禁口径：**单 case 上限**，2026-12-12 审核返工 B；整轮墙钟只打印不判定）
$script:CaseSecs = New-Object System.Collections.ArrayList

function Assert-True {
    param([bool]$Cond, [string]$Name)
    if ($Cond) {
        $script:Pass++
        Write-Output ("  PASS  " + $Name)
    } else {
        $script:Fail++
        [void]$script:FailedNames.Add($Name)
        Write-Output ("  FAIL  " + $Name)
    }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Text)
    [IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

function Write-Utf8Bom {
    param([string]$Path, [string]$Text)
    [IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($true)))
}

# =============================================================================
# 0. 路径
# =============================================================================
if (-not $ChaConnect) { $ChaConnect = Join-Path $PSScriptRoot 'cha-connect.ps1' }
$ChaConnect = [IO.Path]::GetFullPath($ChaConnect)
if (-not (Test-Path $ChaConnect)) { throw ("找不到被测脚本：" + $ChaConnect) }

$repo = Split-Path $PSScriptRoot -Parent
$fixDir = Join-Path $repo 'verification\cha-selftest\fixtures'
$runDir = Join-Path $repo ('verification\cha-selftest\run-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
foreach ($p in @($fixDir, $runDir)) {
    if (-not (Test-Path $p)) { New-Item -ItemType Directory -Path $p -Force | Out-Null }
}

Write-Output '============================================================'
Write-Output ' cha-connect 离线单测（假 adb + fixture XML，不连真机）'
Write-Output '============================================================'
Write-Output ('被测脚本   = ' + $ChaConnect)
Write-Output ('fixtures   = ' + $fixDir)
Write-Output ('运行目录   = ' + $runDir)
Write-Output ''

# =============================================================================
# 1. fixtures（结构取自 IT14 真机 dump：verification\cha-run-it14\dumps\008-scroll-1.xml）
# =============================================================================
$HomeXml = @'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" focusable="false" focused="false" password="false" bounds="[0,0][1152,2376]">
    <node index="0" text="EasyRDP" class="android.webkit.WebView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[0,0][1152,2256]" />
    <node index="1" text="EasyRDP" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[132,405][348,468]" />
    <node index="2" text="v0.7.0+b1212f" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[375,411][651,462]" />
    <node index="3" text="暂无连接" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[120,1041][1032,1092]" />
    <node index="4" text="＋" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[936,1992][1104,2160]" />
  </node>
</hierarchy>
'@

$FormTemplate = @'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" focusable="false" focused="false" password="false" bounds="[0,0][1152,2376]">
    <node index="0" text="EasyRDP" class="android.webkit.WebView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[0,0][1152,2256]" />
    <node index="1" text="←" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[48,375][168,498]" />
    <node index="2" text="新建连接" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[198,405][405,468]" />
    <node index="3" text="基本" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[48,552][1104,630]" />
    <node index="4" text="计算机 *" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,666][1098,714]" />
    <node index="5" text="192.168.200.26" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[48,729][1104,864]" />
    <node index="6" text="端口" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,897][1098,945]" />
    <node index="7" text="3389" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[48,960][1104,1095]" />
    <node index="8" text="用户名" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,1128][1098,1176]" />
    <node index="9" text="xmmaster" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[48,1194][1104,1326]" />
    <node index="10" text="密码" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,1362][1098,1410]" />
    <node index="11" text="__PW__" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="true" password="true" bounds="[48,1425][1104,1560]" />
    <node index="12" text="连接名称" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,1593][1098,1641]" />
    <node index="13" text="" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[48,1656][1104,1791]" />
    <node index="14" text="跟随屏幕" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" bounds="[48,2121][1104,2256]" />
    <node index="15" text="保存" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[48,2184][561,2256]" />
    <node index="16" text="保存并连接" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="false" password="false" bounds="[591,2184][1104,2256]" />
  </node>
</hierarchy>
'@

$CanvasXml = @'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[0,0][1152,2376]">
    <node index="0" text="EasyRDP" class="android.webkit.WebView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[0,0][1152,2256]" />
    <node index="1" text="192.168.200.26" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[24,120][600,180]" />
    <node index="2" text="fill=100% pull#37 frames=412 fps=30 size=1280x720 st=5 scale=1.00 ox=0 oy=0" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[24,24][1104,96]" />
  </node>
</hierarchy>
'@

# 外来权限弹窗 fixture（逐字取自第 15 窗真机 dump：verification\cha-run-it15b\dumps\015-canvas-poll-1.xml）
# 现场：appops POST_NOTIFICATION 已是 ignore，弹出的却是**别的应用**（Jmail）的通知权限框 →
# package="com.android.permissioncontroller"、文案「是否允许“Jmail 捷妹儿”发送通知？」。
# 旧脚本只看"有「允许」按钮"就判 FAIL:E3_PERMISSION_DIALOG，把小程序的弹窗记成我们的 E-3 回归。
$ForeignDialogXml = @'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="com.android.permissioncontroller" content-desc="" clickable="false" enabled="true" focusable="false" focused="false" password="false" bounds="[0,667][1152,2256]">
    <node index="0" text="" resource-id="com.android.permissioncontroller:id/grant_dialog" class="android.widget.RelativeLayout" package="com.android.permissioncontroller" content-desc="" clickable="true" enabled="true" bounds="[0,667][1152,2256]" />
    <node index="1" text="是否允许“Jmail 捷妹儿”发送通知？" class="android.widget.TextView" package="com.android.permissioncontroller" content-desc="" clickable="false" enabled="true" bounds="[108,1954][1044,2019]" />
    <node index="2" text="包括横幅、锁屏、铃声等。可前往“设置”&gt;“通知和状态栏”更改。" class="android.widget.TextView" package="com.android.permissioncontroller" content-desc="" clickable="false" enabled="true" bounds="[108,2025][1044,2136]" />
    <node index="3" text="禁止" class="android.widget.Button" package="com.android.permissioncontroller" content-desc="" clickable="true" enabled="true" focusable="true" bounds="[84,2184][563,2256]" />
    <node index="4" text="允许" class="android.widget.Button" package="com.android.permissioncontroller" content-desc="" clickable="true" enabled="true" focusable="true" bounds="[589,2184][1068,2256]" />
  </node>
</hierarchy>
'@

# -----------------------------------------------------------------------------
# 第 17 窗真值 fixture（verification\cha-run-it17\ui-form-READY.xml 逐字结构）：
#   表单顶部有**兜底按钮**「保存并连接」bounds=[48,540][1104,684]（doSave(true)），底部还有一个
#   [591,2184][1104,2256]。四个 EditText 依次是 计算机 / 端口 / 用户名 / 密码（y 升序）。
#   __FA__~__FD__ 为"当前焦点落在第几个输入框"，用来验证"只点一次 + KEYEVENT_TAB(61) 推进"。
# -----------------------------------------------------------------------------
$FormTopTemplate = @'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" focusable="false" focused="false" password="false" bounds="[0,0][1152,2376]">
    <node index="0" text="EasyRDP" class="android.webkit.WebView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[0,0][1152,2256]" />
    <node index="1" text="←" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" bounds="[48,375][168,498]" />
    <node index="2" text="新建连接" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[198,405][405,468]" />
    <node index="3" text="保存并连接" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" bounds="[48,540][1104,684]" />
    <node index="4" text="基本" class="android.widget.TextView" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[48,744][1104,822]" />
    <node index="5" text="计算机 *" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,858][1098,906]" />
    <node index="6" text="192.168.200.26" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="__FA__" password="false" bounds="[48,921][1104,1056]" />
    <node index="7" text="端口" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,1089][1098,1137]" />
    <node index="8" text="3389" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="__FB__" password="false" bounds="[48,1152][1104,1287]" />
    <node index="9" text="用户名" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,1320][1098,1368]" />
    <node index="10" text="xmmaster" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="__FC__" password="false" bounds="[48,1386][1104,1518]" />
    <node index="11" text="密码" class="android.view.View" package="cn.easyrdp.client" content-desc="" clickable="false" enabled="true" bounds="[54,1554][1098,1602]" />
    <node index="12" text="__PW__" class="android.widget.EditText" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" focusable="true" focused="__FD__" password="true" bounds="[48,1617][1104,1752]" />
    <node index="13" text="保存" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" bounds="[48,2184][561,2256]" />
    <node index="14" text="保存并连接" class="android.widget.Button" package="cn.easyrdp.client" content-desc="" clickable="true" enabled="true" bounds="[591,2184][1104,2256]" />
  </node>
</hierarchy>
'@

# 本包通知权限框（逐字取自第 17 窗真机 dump：verification\cha-run-it17\ui-post-tap-1.xml）
# 现场：点「保存并连接」后弹的是**本包**的通知权限框 —— 包名是系统弹窗 com.android.permissioncontroller，
# 但文案是「是否允许“EasyRDP”发送通知？」，点「允许」后 2s 内进画布（it13~it16 就是被它挡住）。
$PermDialogXml = @'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" class="android.widget.FrameLayout" package="com.android.permissioncontroller" content-desc="" clickable="false" enabled="true" focusable="false" focused="false" password="false" bounds="[0,667][1152,2256]">
    <node index="0" text="" resource-id="com.android.permissioncontroller:id/grant_dialog" class="android.widget.RelativeLayout" package="com.android.permissioncontroller" content-desc="" clickable="true" enabled="true" bounds="[0,667][1152,2256]" />
    <node index="1" text="是否允许“EasyRDP”发送通知？" class="android.widget.TextView" package="com.android.permissioncontroller" content-desc="" clickable="false" enabled="true" bounds="[108,1954][1044,2019]" />
    <node index="2" text="包括横幅、锁屏、铃声等。可前往“设置”&gt;“通知和状态栏”更改。" class="android.widget.TextView" package="com.android.permissioncontroller" content-desc="" clickable="false" enabled="true" bounds="[108,2025][1044,2136]" />
    <node index="3" text="禁止" class="android.widget.Button" package="com.android.permissioncontroller" content-desc="" clickable="true" enabled="true" focusable="true" bounds="[84,2184][563,2256]" />
    <node index="4" text="允许" class="android.widget.Button" package="com.android.permissioncontroller" content-desc="" clickable="true" enabled="true" focusable="true" bounds="[589,2184][1068,2256]" />
  </node>
</hierarchy>
'@

$PasswordOk = '1qaz.xsw2.3edc'          # 14：期望值
$PasswordDot = '1qaz.xsw2.3edc.'        # 15：IT14 现场（末尾多一个点）
$PasswordShort = '1qaz.xsw23edc'        # 13：中间少一个字符（去掉第 2 个点）

# 装包校验（第 15 窗缺陷）：真机上是旧包 b1212f，本轮构建是 b12131；fixture 顶栏固定回旧的
$MarkerOld = 'b1212f'                   # fixture 顶栏 v0.7.0+b1212f（= 设备上实际跑的旧包）
$MarkerExpect = 'b12131'                # 本轮期望标记 → 与 fixture 不符 → 必须触发 install -r

Write-Utf8NoBom (Join-Path $fixDir 'home.xml') $HomeXml
Write-Utf8NoBom (Join-Path $fixDir 'canvas.xml') $CanvasXml
Write-Utf8NoBom (Join-Path $fixDir 'canvas-foreign-dialog.xml') $ForeignDialogXml
Write-Utf8NoBom (Join-Path $fixDir 'form-ok.xml') ($FormTemplate -replace '__PW__', $PasswordOk)
Write-Utf8NoBom (Join-Path $fixDir 'form-dot.xml') ($FormTemplate -replace '__PW__', $PasswordDot)
Write-Utf8NoBom (Join-Path $fixDir 'form-short.xml') ($FormTemplate -replace '__PW__', $PasswordShort)
# 第 17 窗 fixture：带顶部兜底按钮的表单（4 份，只把 focused 挪到第 0~3 个输入框）
Write-Utf8NoBom (Join-Path $fixDir 'canvas-perm-dialog.xml') $PermDialogXml
for ($fi = 0; $fi -le 3; $fi++) {
    $fx = $FormTopTemplate.Replace('__PW__', $PasswordOk)
    $fx = $fx.Replace('__FA__', $(if ($fi -eq 0) { 'true' } else { 'false' }))
    $fx = $fx.Replace('__FB__', $(if ($fi -eq 1) { 'true' } else { 'false' }))
    $fx = $fx.Replace('__FC__', $(if ($fi -eq 2) { 'true' } else { 'false' }))
    $fx = $fx.Replace('__FD__', $(if ($fi -eq 3) { 'true' } else { 'false' }))
    Write-Utf8NoBom (Join-Path $fixDir ('form-topactive-focus{0}.xml' -f $fi)) $fx
}

# 截图 payload fixture：一份**真实**的 PC 侧 PNG（16803 字节，取自 verification\mobile-ui-20261210\c067.png）。
# 为什么要真图：新采集链会校验「Length > 1024 且前 8 字节是 PNG magic」，旧的 200 字节占位图会被判不合格。
# shot-layer1 / shot-none 两模式下假 adb 的 pull 改为写 0 字节，用来复现 IT12 起的 0 字节现场。
$ShotPng = Join-Path $fixDir 'shot-canvas.png'
$shotSrc = Join-Path $repo 'verification\mobile-ui-20261210\c067.png'
if (Test-Path $shotSrc) {
    [IO.File]::Copy($shotSrc, $ShotPng, $true)
} elseif (-not (Test-Path $ShotPng)) {
    throw ('缺少截图 fixture：' + $shotSrc)
}
$ShotPngBytes = (Get-Item $ShotPng).Length

# 采集链 harness 专用 fixture：**无 0x1A 字节**的合成 PNG（8 字节 magic + 2048 字节 'A'）。
# 为什么另做一份：harness 的假 adb 是 .cmd，层 2 要用 `cmd /c "… > 文件"` 搬字节，
# 而 cmd 的 `type` 遇到 0x1A 会截断/变形 —— 换成无 0x1A 的文件才能验证"字节流原样落盘"。
# 校验器只看「magic + 长度」，所以这份 fixture 依然能走通真实校验路径；
# E2E 用例（case 7）用的仍是上面 16803 字节的真图，两条路都覆盖。
$ShotCmdPng = Join-Path $fixDir 'shot-cmd.png'
$sigBytes = [byte[]](0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)
$filler = New-Object byte[] 2048
for ($i = 0; $i -lt $filler.Length; $i++) { $filler[$i] = 0x41 }
$cmdPngBytes = New-Object byte[] ($sigBytes.Length + $filler.Length)
[Array]::Copy($sigBytes, 0, $cmdPngBytes, 0, $sigBytes.Length)
[Array]::Copy($filler, 0, $cmdPngBytes, $sigBytes.Length, $filler.Length)
[IO.File]::WriteAllBytes($ShotCmdPng, $cmdPngBytes)
$ShotCmdPngBytes = $cmdPngBytes.Length
$ShotCmdSha = ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($cmdPngBytes)).Replace('-', ''))

# 假 APK（哈希闸门用例用）：内容无关紧要，只要文件存在，`Resolve-ApkPath` 才能给 `install -r` 一个路径。
# 用固定字节生成 → 每次跑的字节一致（不依赖本机 gradle 产物是否还在）。
$FakeApk = Join-Path $fixDir 'fake-install.apk'
$apkFiller = New-Object byte[] 4096
for ($i = 0; $i -lt $apkFiller.Length; $i++) { $apkFiller[$i] = 0x42 }
[IO.File]::WriteAllBytes($FakeApk, $apkFiller)

Write-Output ('fixtures 已就绪：form-ok(14) / form-dot(15，IT14) / form-short(13) / canvas-foreign-dialog(外来弹窗) / shot-canvas(' + $ShotPngBytes + 'B 真 PNG) / shot-cmd(' + $ShotCmdPngBytes + 'B 无 0x1A)')
Write-Output ('顶栏标记 fixture = ' + $MarkerOld + '（-ExpectMarker 断言用）')
Write-Output ''

# =============================================================================
# 2. 假 adb：按 argv 回放（不接触任何设备）
# =============================================================================
# =============================================================================
# 2. 假 adb + case runner（按 argv 回放 fixture，不接触任何设备）
# -----------------------------------------------------------------------------
# 两个决定（2026-12-12「卡死 + 超时」双修复的一部分）：
#   1) 假 adb 拆成「一行 wrapper（fake-adb.ps1）+ 本 runspace 里的全局函数」：
#      每次 adb 调用只解析 30 字节的 wrapper，重逻辑只编译一次。
#      实测解析开销：整体脚本 7.6KB ≈ 83ms/次 → 2.4KB ≈ 30ms/次 → 一行 wrapper ≈ 10ms/次；
#      单 case 约 90 次调用，这一项就是 case 耗时的绝大部分。
#   2) 状态与调用日志放内存（$global:FakeState / $global:FakeLog）：状态文件只在翻页时落盘、
#      调用日志在 case 结束时一次性落盘——证据仍全量保留，但每调用两次 AppendAllText 省掉了。
# =============================================================================
$FakeWrapper = @'
if (Get-Command Invoke-FakeAdb -ErrorAction SilentlyContinue) { Invoke-FakeAdb -AdbArgs $args; return }
# 独立进程模式：被测脚本对 .ps1 形态的 adb 用 `powershell -File` 起子进程（层 2 exec-out 的二进制管道）。
# 这里只做一件事：把 PNG 字节原样写进 stdout（Console.OpenStandardOutput，不经 PowerShell 字符串输出）。
if (($args -join ' ') -notmatch 'exec-out') { return }
$elog = [string]$env:FAKE_ADB_EXECLOG
if ($elog) { Add-Content -Path $elog -Value ('EXECOUT|' + "$env:FAKE_ADB_SHOT") -Encoding Ascii }
if ("$env:FAKE_ADB_SHOT" -eq 'none') { return }
$png = [string]$env:FAKE_ADB_PNG
if (-not $png -or -not (Test-Path $png)) { return }
$b = [IO.File]::ReadAllBytes($png)
$s = [Console]::OpenStandardOutput()
$s.Write($b, 0, $b.Length)
$s.Flush()
'@

$FakeBody = @'
$argv = @($AdbArgs)
if ($argv.Count -ge 2 -and $argv[0] -eq '-s') { $argv = @($argv[2..($argv.Count - 1)]) }
$st = $global:FakeState
$E = $global:FakeEnv
$u8 = New-Object System.Text.UTF8Encoding($false)
$out = ''
# R5.1 fixture：`uiautomator dump` 没真正执行时 adb 会把这套 help/usage 文本打到 stdout（退出码仍是 0）。
#   这正是复审在 offset.log 里看到 RESULT=OFFSET_FAIL 的来源（把 help 当 XML 解析）。
$HelpText = ("Android Debug Bridge version 1.0.41`r`n" +
    "Version 34.0.5-10900879`r`n`r`n" +
    "Usage: adb [global options] command [command options] [arguments...]`r`n`r`n" +
    "Global options:`r`n" +
    " -a         listen on all interfaces, rather than just localhost`r`n" +
    " -d         directs command to the only connected USB device`r`n")
if ($argv.Count -eq 0) { Write-Output ''; return }
[void]$global:FakeLog.AppendLine('CMD|' + ($argv -join ' '))
switch ($argv[0]) {
    'devices' { $out = "List of devices attached`r`n$($E.Serial)`tdevice" }
    'connect' { $out = 'already connected to ' + $E.Serial }
    'install' {
        # 装包校验用例：安装"成功"但顶栏标记**不变**（模拟设备上装的仍是旧包 / APK 不是本轮构建）
        $st.install = [int]$st.install + 1
        [void]$global:FakeLog.AppendLine('INSTALL#' + $st.install + '|' + ($argv -join ' '))
        $out = "Performing Streamed Install`r`nSuccess"
    }
    'pull' {
        $remote = [string]$argv[1]; $local = [string]$argv[2]
        if ($remote -match 'ui\.xml$') {
            if ($E.Mode -eq 'dump-help') {
                # R5.1 fixture 的**第一拍**：dump 的 stdout 看着"成功"（UI hierchary dumped），
                # 但 pull 落地的是 adb help 文本 —— 复现"把 help 当 XML 解析"这一路（内容侧守卫）。
                [IO.File]::WriteAllText($local, ($HelpText + "`r`n"), $u8)
                $out = '1 file pulled.'
            } elseif ($st.page -eq 'canvas') {
                if ($E.Mode -eq 'foreign') { $f = 'canvas-foreign-dialog.xml' } else { $f = 'canvas.xml' }
            }
            elseif ($st.page -eq 'perm') { $f = 'canvas-perm-dialog.xml' }
            elseif ($st.page -eq 'form') {
                if ($E.Mode -eq 'dot') { $f = 'form-dot.xml' }
                elseif ($E.Mode -eq 'short') { $f = 'form-short.xml' }
                elseif ($E.Mode -eq 'perm-allow' -or $E.Mode -eq 'topact-first') {
                    # 第 17 窗：焦点按 TAB 次数移动（脚本只点一次第一个输入框，其余靠 KEYEVENT_TAB(61)）
                    $ti = [Math]::Min([Math]::Max([int]$st.tab, 0), 3)
                    $f = ('form-topactive-focus' + $ti + '.xml')
                }
                else { $f = 'form-ok.xml' }
            } else { $f = 'home.xml' }
            [IO.File]::WriteAllText($local, [IO.File]::ReadAllText((Join-Path $E.Fix $f), [Text.Encoding]::UTF8), $u8)
            $out = '1 file pulled.'
        } elseif ($remote -match '\.png$') {
            # 截图 payload：默认给真 PNG（16803B）；shot-layer1 / shot-none 两模式给 **0 字节**，
            # 复现 IT12 起「screencap 0 字节」的现场，逼采集链降级到层 2。
            if ($E.Mode -match '^(shot-layer1|shot-none)$') {
                [IO.File]::WriteAllBytes($local, (New-Object byte[] 0))
            } else {
                [IO.File]::Copy($E.Png, $local, $true)
            }
            $out = '1 file pulled.'
        } else { $out = 'adb: error: remote object does not exist' }
    }
    'shell' {
        foreach ($part in ((@($argv[1..($argv.Count - 1)]) -join ' ') -split ';')) {
            $p = $part.Trim()
            if (-not $p) { continue }
            [void]$global:FakeLog.AppendLine('SH|' + $p)
            switch -Regex ($p) {
                '^for i in' { $st.del = 1; break }
                '^do input keyevent 67' { $st.del = 0; break }
                '^done$' { break }
                '^input tap (\d+) (\d+)$' {
                    $x = [int]$Matches[1]; $y = [int]$Matches[2]; $prev = [string]$st.page
                    if ($prev -eq 'home' -and $x -ge 936 -and $y -ge 1992) { $st.page = 'form'; $st.tab = 0 }
                    elseif ($prev -eq 'form' -and $y -ge 540 -and $y -le 684) {
                        # 顶部兜底按钮（第 17 窗真值 doSave(true)，bounds=[48,540][1104,684]）
                        #   perm-allow  ：点完弹**本包**通知权限框（第 17 窗现场）
                        #   topact-first：点完没反应（仍在表单）→ 脚本必须回退点底部按钮
                        if ($E.Mode -eq 'perm-allow') { $st.page = 'perm' }
                    }
                    elseif ($prev -eq 'form' -and $x -ge 591 -and $y -ge 2184) { $st.page = 'canvas' }
                    elseif ($prev -eq 'form') { $st.tab = 0 }   # 点输入框 = 焦点回到第一个输入框
                    elseif ($prev -eq 'perm' -and $x -ge 589 -and $y -ge 2184) { $st.page = 'canvas' }
                    if ($prev -ne $st.page) {
                        [IO.File]::WriteAllText($E.State, ('{"page":"' + $st.page + '","del":' + $st.del + ',"install":' + [int]$st.install + '}'), $u8)
                        [void]$global:FakeLog.AppendLine('PAGE|' + $prev + '->' + $st.page)
                    }
                    break
                }
                '^uiautomator dump' {
                    # R5.1：dump-help 模式下，**第 1 次** stdout 假装成功（真 help 走 pull 内容）、
                    #   **第 2 次**直接把 adb help 打到 stdout —— 两条识别路径各覆盖一次。
                    if ($E.Mode -eq 'dump-help') {
                        $st.dumpHelp = [int]$st.dumpHelp + 1
                        if ([int]$st.dumpHelp -ge 2) { $out = $HelpText } else { $out = 'UI hierchary dumped' }
                    } else {
                        $out = 'UI hierchary dumped'
                    }
                    break
                }
                '^input keyevent 61$' { $st.tab = [int]$st.tab + 1; break }
                '^screencap' { $out = ''; break }
                '^getprop ro\.build\.version\.release' { $out = '12'; break }
                '^getprop ro\.build\.version\.sdk' { $out = '31'; break }
                '^getprop ro\.product\.model' { $out = 'NOH-AN00 (fixture)'; break }
                '^getprop' { $out = ''; break }
                '^wm size' { $out = 'Physical size: 1152x2376'; break }
                # ---- 设备侧 APK 哈希闸门（2026-12-12 审核返工 B）----
                # 探测：`command -v <tool>` 有输出=可用；nohash 模式回 `NO_SHA256` / `NO_MD5`
                # （大写且不含小写工具名，被测脚本用 -cmatch 判存在性 → 不会被回显文本骗过）
                '^command -v sha256sum' {
                    if ($E.Mode -eq 'apk-sha-nohash') { $out = 'NO_SHA256' } else { $out = '/system/bin/sha256sum' }
                    break
                }
                '^command -v md5sum' {
                    if ($E.Mode -eq 'apk-sha-nohash') { $out = 'NO_MD5' } else { $out = '/system/bin/md5sum' }
                    break
                }
                '^sha256sum (\S+)$' {
                    if ($E.Mode -eq 'apk-sha-nohash') { $out = '/system/bin/sh: sha256sum: not found'; break }
                    $h = [string]$E.DevSha
                    if (-not $h) { $h = ('0' * 64) }
                    if ($h.Length -lt 64) { $h = $h + ('0' * (64 - $h.Length)) }
                    $out = ($h + '  ' + [string]$Matches[1])
                    break
                }
                '^md5sum (\S+)$' {
                    if ($E.Mode -eq 'apk-sha-nohash') { $out = '/system/bin/sh: md5sum: not found'; break }
                    $h32 = ([string]$E.DevSha)
                    if (-not $h32) { $h32 = ('0' * 32) }
                    if ($h32.Length -gt 32) { $h32 = $h32.Substring(0, 32) }
                    if ($h32.Length -lt 32) { $h32 = $h32 + ('0' * (32 - $h32.Length)) }
                    $out = ($h32 + '  ' + [string]$Matches[1])
                    break
                }
                # 重装过（install=1）→ 路径变成 split-APK 的带后缀形式（真机 install -r 后就是这样）
                '^pm path' {
                    if ([int]$st.install -gt 0) { $out = 'package:/data/app/~~AbCd==/cn.easyrdp.client-XyZ==/base.apk' }
                    else { $out = 'package:/data/app/cn.easyrdp.client/base.apk' }
                    break
                }
                '^dumpsys package' { $out = "versionName=0.7.0`r`nfirstInstallTime=2026-12-12 07:00:00"; break }
                '^dumpsys input_method' { $out = 'mInputShown=false'; break }
                '^dumpsys SurfaceFlinger' { $out = "SurfaceView - cn.easyrdp.client/.MainActivity#0`r`ncom.android.systemui.ImageWallpaper#0"; break }
                '^dumpsys power' { $out = "mWakefulness=Awake`r`nmScreenOn=true"; break }
                '^dumpsys window' {
                    # 第 17 窗：权限框弹出时前台是 permissioncontroller（脚本点「允许」前要断言这条）
                    if ($st.page -eq 'perm') {
                        $out = 'mCurrentFocus=Window{2 u0 com.android.permissioncontroller/com.android.permissioncontroller.permission.ui.GrantPermissionsActivity}'
                    } else {
                        $out = 'mCurrentFocus=Window{1 u0 cn.easyrdp.client/.MainActivity}'
                    }
                    break
                }
                '^am start' { $out = 'Starting: Intent { cmp=cn.easyrdp.client/.MainActivity }'; break }
                '^am broadcast' { $out = 'Broadcast completed: result=0'; break }
                '^ime |^settings |^appops |^pm |^rm ' { $out = ''; break }
                default { $out = '' }
            }
        }
    }
    default { $out = '' }
}
Write-Output $out
'@

# case runner：每个 case 在全新 runspace 里跑（exit 只结束该 runspace），
# 假 adb 以全局函数形式注入同一 runspace → 每次调用零进程、几乎零解析开销。
$CaseRunner = @'
param($Script, $Adb, $OutDir, $StatePath, $LogPath, $FixDir, $Mode, $ExpectMarker, $SkipInstall, $SampleShots, $ScreencapRetries, $ExpectApkSha, $Apk)
$u8 = New-Object System.Text.UTF8Encoding($false)
$global:FakeState = @{ page = 'home'; del = 0; install = 0; tab = 0; dumpHelp = 0 }
$global:FakeLog = New-Object System.Text.StringBuilder
# 设备侧「已装 APK」的哈希（哈希闸门用例）：match 模式=期望值本身（前 16 位就能对上）；
# mismatch 模式=固定 'a'×64（永远对不上）→ 触发 install -r，重装后仍不变（模拟"设备上是旧包"）。
$devSha = ''
if ($Mode -eq 'apk-sha-match') { $devSha = [string]$ExpectApkSha }
elseif ($Mode -eq 'apk-sha-mismatch') { $devSha = ('a' * 64) }
$global:FakeEnv = @{ State = $StatePath; Log = $LogPath; Fix = $FixDir; Mode = $Mode; Serial = '192.168.200.161:5555'; Png = (Join-Path $FixDir 'shot-canvas.png'); DevSha = $devSha }

function global:Invoke-FakeAdb {
    param([string[]]$AdbArgs)
__FAKEBODY__
}

function global:Invoke-FakeAdbCli {
    # 「命令名形态」的假 adb（被测脚本 -Adb Invoke-FakeAdbCli）：`& <命令名> @arr` 时 $args 收齐全部参数。
    # 为什么不直接把 Invoke-FakeAdb 当命令名：它的形参是 [string[]]，用 & 以位置参数调用时
    # **只绑到第一个元素**（实测把它当命令名 → $AdbArgs='-s'，后续 getprop 全部空），必须过一层 $args。
    Invoke-FakeAdb -AdbArgs @($args)
}

function global:Invoke-FakeAdbShotFail.ps1 {
    # 备用壳（当前未启用，保留说明）：名字**故意以 .ps1 结尾**，让被测脚本的
    # Save-ScreencapExecOut 仍按 .ps1 选启动器。实测坑：`powershell -File "<同名>"` 找不到文件时会把
    # **用法提示写到 stdout（126 字节）**，于是层 2 记录成 bytes=126 而不是 bytes=0 —— 会让
    # shot-fail 的「两层都 0 字节」断言失真。因此 shot-fail 仍传真实 fake-adb.ps1 文件（见 Invoke-Case）。
    Invoke-FakeAdb -AdbArgs @($args)
}

$env:FAKE_ADB_STATE    = $StatePath
$env:FAKE_ADB_LOG      = $LogPath
$env:FAKE_ADB_FIXTURES = $FixDir
$env:FAKE_ADB_MODE     = $Mode
$env:FAKE_ADB_SERIAL   = '192.168.200.161:5555'
$env:CHA_SLEEP_MS      = '0'
# 截图相关（层 2 exec-out 由 powershell -File 起子进程，靠这两个 env 决定输出什么）
$env:FAKE_ADB_PNG      = Join-Path $FixDir 'shot-canvas.png'
$env:FAKE_ADB_EXECLOG  = $LogPath + '.execout'
if ($Mode -eq 'shot-none') { $env:FAKE_ADB_SHOT = 'none' } else { $env:FAKE_ADB_SHOT = 'png' }
# 被测脚本参数与真机一致（快速态）：画布轮询 2s/3 轮
# 截图重试默认**不覆盖**（-1）→ 沿用被测脚本默认 1（每层 2 次尝试）；>=0 时覆盖
$opts = @{
    Adb              = $Adb
    OutDir           = $OutDir
    SkipCleanup      = $true
    NoInbox          = $true
    CanvasTimeoutSec = 3
    PollTimeoutSec   = 2
    MaxPollRounds    = 3
}
if ($SkipInstall) { $opts.SkipInstall = $true }
if ($ExpectMarker) { $opts.ExpectMarker = [string]$ExpectMarker }
if ($ExpectApkSha) { $opts.ExpectApkSha = [string]$ExpectApkSha }
if ($Apk) { $opts.Apk = [string]$Apk }
if ([int]$SampleShots -gt 0) { $opts.SampleShots = [int]$SampleShots }
# -1 = 不覆盖（沿用被测脚本默认：每层重试 1 次 → 每层共 2 次尝试）
if ([int]$ScreencapRetries -ge 0) { $opts.ScreencapRetries = [int]$ScreencapRetries }
$code = $null
try {
    & $Script @opts
    $code = $LASTEXITCODE
} finally {
    try { [IO.File]::WriteAllText($LogPath, $global:FakeLog.ToString(), $u8) } catch { }
}
Write-Output ('__CHA_EXITCODE__=' + $code)
'@
$CaseRunner = $CaseRunner.Replace('__FAKEBODY__', $FakeBody)

$fakePath = Join-Path $runDir 'fake-adb.ps1'
Write-Utf8Bom $fakePath ($FakeWrapper + "`r`n")


# =============================================================================
# 3. 跑用例
# =============================================================================
function Write-CaseVerdict {
    # 每个 case 一行结论：PASS/FAIL + 断言数 + 用例耗时（门禁看这三项）
    param([string]$Tag, [int]$Pass, [int]$Fail, [double]$Sec)
    [void]$script:CaseSecs.Add([pscustomobject]@{ Tag = $Tag; Sec = [double]$Sec })
    $verdict = if ($Fail -eq 0) { 'PASS' } else { 'FAIL' }
    Write-Output ("{0}: {1} 断言 {2} 通过 / {3} 失败，用时 {4}s" -f $Tag, $verdict, $Pass, $Fail, $Sec)
}

function Invoke-Case {
    <#
      一个 case 跑在**全新 runspace**里（不是子进程），三个理由：
        1) 被测脚本末尾的 exit N 只结束该 runspace，不会带走自测进程（实测确认）；
        2) 同一 runspace 内 $LASTEXITCODE 仍等于 N → **退出码是真实取得的**，不是从 RESULT 推断；
        3) 没有进程启动开销：本机 powershell.exe 冷启动实测 1.5~15s 抖动，
           3 个 case 光启动就能把 20s 门禁吃光（这是原版自测"卡死"之外的第二颗雷）。
      假 adb 以**全局函数**注入同一 runspace（见 $CaseRunner）：每次 adb 调用只解析一行 wrapper，
      重逻辑只编译一次——这是把单 case 从 8.7s 压到 1~3s 的关键。
      FAKE_ADB_* 是进程级 env，故三个 case 必须**串行**（不能并行 runspace）。
    #>
    param([string]$Name, [string]$Mode, [string]$ExpectMarker = '', [switch]$SkipInstall,
        [int]$SampleShots = 0, [int]$ScreencapRetries = 0, [string]$ExpectApkSha = '', [string]$Apk = '')
    $dir = Join-Path $runDir $Name
    $outDir = Join-Path $dir 'out'
    if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
    $logPath = Join-Path $dir 'adb-calls.log'
    $statePath = Join-Path $dir 'state.json'
    Write-Utf8NoBom $logPath ''

    $rs = [runspacefactory]::CreateRunspace()
    $rs.Open()
    $ps = [powershell]::Create()
    $ps.Runspace = $rs
    [void]$ps.AddScript($CaseRunner)
    [void]$ps.AddArgument($ChaConnect)
    # 假 adb 形态（2026-12-12 复审返工，R5 门禁 <20s 的稳定性）：
    #   · 只有 shot-none（shot-fail：要证明 .ps1 启动器 → 子进程 → 层 2 整条路）传**真实的 .ps1 文件**；
    #   · 其余用例的层 2 永远不会被触达（层 1 就成功/或根本没走到截图），因此传**命令名**
    #     'Invoke-FakeAdbCli'（runspace 内的全局函数壳）—— 省掉每次调用"读+解析 wrapper 文件"
    #     （本机实测 10~44ms/次 × 90 次 ≈ 1~4s/用例，机器上有 cargo/gradle 构建时正是 20s 门禁的抖动源）。
    $adbArg = if ($Mode -eq 'shot-none') { $fakePath } else { 'Invoke-FakeAdbCli' }
    [void]$ps.AddArgument($adbArg)
    [void]$ps.AddArgument($outDir)
    [void]$ps.AddArgument($statePath)
    [void]$ps.AddArgument($logPath)
    [void]$ps.AddArgument($fixDir)
    [void]$ps.AddArgument($Mode)
    [void]$ps.AddArgument([string]$ExpectMarker)
    [void]$ps.AddArgument([bool]$SkipInstall)
    [void]$ps.AddArgument([int]$SampleShots)
    [void]$ps.AddArgument([int]$ScreencapRetries)
    [void]$ps.AddArgument([string]$ExpectApkSha)
    [void]$ps.AddArgument([string]$Apk)

    $sw = [Diagnostics.Stopwatch]::StartNew()
    $res = @()
    try { $res = @($ps.Invoke()) } catch { Write-Output ('  WARN  ' + $Name + ' runspace 异常：' + $_.Exception.Message) }
    $sw.Stop()

    # console = Write-Host 信息流 + 成功流（去掉内部标记行）+ 错误流
    $lines = New-Object System.Collections.ArrayList
    foreach ($i in $ps.Streams.Information) { [void]$lines.Add([string]$i.MessageData) }
    $code = $null
    foreach ($o in $res) {
        $s = [string]$o
        if ($s -match '^__CHA_EXITCODE__=(-?\d+)$') { $code = [int]$Matches[1]; continue }
        [void]$lines.Add($s)
    }
    foreach ($e in $ps.Streams.Error) { [void]$lines.Add('ERROR: ' + $e.ToString()) }
    $console = (($lines -join "`r`n") + "`r`n")
    try { $ps.Dispose(); $rs.Close(); $rs.Dispose() } catch { }

    Write-Utf8NoBom (Join-Path $dir 'console.log') $console
    return @{
        Name = $Name
        Mode = $Mode
        Dir = $dir
        OutDir = $outDir
        Code = $code
        Console = $console
        Log = $logPath
        Session = (Join-Path $outDir 'session.log')
        Sec = [math]::Round($sw.Elapsed.TotalSeconds, 2)
    }
}


function Get-LogText {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return '' }
    return [IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8)
}

function Get-TextOps {
    # 从假 adb 命令日志里抽所有 `input text '<串>'` 的串
    param([string]$LogText)
    $vals = New-Object System.Collections.ArrayList
    foreach ($m in [regex]::Matches($LogText, "SH\|input text '([^']*)'")) { [void]$vals.Add($m.Groups[1].Value) }
    return , $vals
}

function New-FakeShotCmd {
    <#
      采集链 harness 的假 adb：**.cmd**（cmd 起进程约 50ms，不付 powershell 1~4s 冷启动）。
      只服务采集链会调到的 5 类命令：
        shell screencap -p /sdcard/…  → 什么也不输出（设备端"截图"了，但 pull 出来是 0 字节）
        pull … <本地>                 → 写 **0 字节**文件（复现 IT12 起的 0 字节现场，逼层 1 失败）
        shell rm -f …                 → 无输出
        exec-out screencap -p         → FAKE_SHOT_MODE=png 时用 `type` 把 fixture 字节写到 stdout；
                                        =none 时什么都不输出（层 2 也失败）
        dumpsys SurfaceFlinger/power  → 供 Save-ScreencapDiag 落盘（easyrdp 层 / mWakefulness）
      2026-12-12（R5 返工，门禁稳定性）：分支判断从 `echo %4 | findstr /c:...` 改成
      **延迟展开的子串比较**（`if not "!LINE!"=="!LINE:xxx=!"`）——原来每条 adb 调用要起
      3~4 个 findstr 子进程，一条命令 5~6 个进程；机器上同时有 cargo/gradle 构建时，
      单 case 从 2s 涨到 6~9s，把 20s 门禁顶穿。改后每条命令只有 1 个 cmd.exe，行为不变。
    #>
    param([string]$Path)
    $body = @'
@echo off
setlocal enabledelayedexpansion
set "LINE=%*"
if not "%FAKE_SHOT_LOG%"=="" echo CMD^|!LINE!>>"%FAKE_SHOT_LOG%"
if not "!LINE!"=="!LINE:exec-out=!" goto execout
if not "!LINE!"=="!LINE:pull=!" goto pull
if not "!LINE!"=="!LINE:screencap=!" goto shell
if not "!LINE!"=="!LINE:SurfaceFlinger=!" goto sf
if not "!LINE!"=="!LINE:dumpsys power=!" goto power
if not "!LINE!"=="!LINE:mCurrentFocus=!" goto win
exit /b 0
:shell
exit /b 0
:execout
if "%FAKE_SHOT_MODE%"=="none" exit /b 0
type "%FAKE_SHOT_PNG%"
exit /b 0
:pull
type nul > "%5"
exit /b 0
:sf
echo SurfaceView - cn.easyrdp.client/.MainActivity#0
exit /b 0
:power
echo mWakefulness=Awake
exit /b 0
:win
echo mCurrentFocus=Window{1 u0 cn.easyrdp.client/.MainActivity}
exit /b 0
'@
    [IO.File]::WriteAllText($Path, ($body -replace "`r?`n", "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
}

function Invoke-ShotChainCase {
    <#
      采集链 harness：**用 AST 从 cha-connect.ps1 抽出真实函数**（不复制一份实现）在本进程里跑
      Save-Screencap，验证「层 1 0 字节 → 降级层 2」与「两层都失败 → SCREENCAP_FAILED / shots=0 / 不抛异常」。
      为什么不用 E2E：层 2 的 .ps1 启动器要起 powershell 子进程（本机 1~4s），两次就把 20s 门禁吃穿；
      这里用 .cmd 假 adb（cmd 起进程 ~50ms），场景与断言完全一致，耗时 ~0.5s。
      E2E 侧另由 case 7（shot-fail）负责 RESULT-META shots=0 + 退出码 0 的整链证明。
    #>
    param([string]$Tag = 'shot-chain')
    $dir = Join-Path $runDir $Tag
    $shotDir = Join-Path $dir 'shots'
    $dumpDir = Join-Path $dir 'dumps'
    foreach ($p in @($dir, $shotDir, $dumpDir)) {
        if (-not (Test-Path $p)) { New-Item -ItemType Directory -Path $p -Force | Out-Null }
    }
    $logFile = Join-Path $dir 'session.log'
    Write-Utf8NoBom $logFile ''
    $fakeCmd = Join-Path $dir 'fake-shot.cmd'
    New-FakeShotCmd -Path $fakeCmd
    $cmdLog = Join-Path $dir 'fake-adb-calls.log'
    Write-Utf8NoBom $cmdLog ''
    $env:FAKE_SHOT_LOG = $cmdLog

    # 真源抽取（与 cha-connect.ps1 同一份代码）
    $src = [IO.File]::ReadAllText($ChaConnect, [Text.Encoding]::UTF8)
    $ast = [System.Management.Automation.Language.Parser]::ParseInput($src, [ref]$null, [ref]$null)
    $want = @('Write-Step', 'Compress', 'Start-Wait', 'Invoke-Adb', 'Wait-DeviceSettled',
        'Test-Screenshot', 'Test-PngFile', 'Get-ScreencapRemoteName',
        'Save-ScreencapShellPull', 'Save-ScreencapExecOut', 'Save-ScreencapDiag', 'Write-EvidenceText', 'Save-Screencap')
    $defs = $ast.FindAll({
            param($n)
            $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $want -contains $n.Name
        }, $true)
    if (@($defs).Count -ne $want.Count) { throw ('采集链函数抽取失败：' + @($defs).Count + '/' + $want.Count) }
    foreach ($d in $defs) { . ([scriptblock]::Create($d.Extent.Text)) }

    # 脚本级状态（与 cha-connect.ps1 里同名同义）
    $Serial = '192.168.200.161:5555'
    $DryRun = $false
    $ScreencapRetries = 1        # 每层 2 次（脚本默认）
    $script:SleepOverrideMs = 0  # 等待短路
    $script:AdbPath = $fakeCmd
    $script:ShotDir = $shotDir
    $script:DumpDir = $dumpDir
    $script:LogFile = $logFile
    $script:Shots = New-Object System.Collections.ArrayList
    $script:Dumps = New-Object System.Collections.ArrayList
    $script:ScreencapFailed = $false
    $script:CaptureBusy = $false
    $script:InputBusy = $false
    $script:LastInputAt = $null

    $env:FAKE_SHOT_PNG = $ShotCmdPng

    # ① 两层都失败（先跑，这样 shots 计数还是 0 → 对应 RESULT-META shots=0 的口径）
    $env:FAKE_SHOT_MODE = 'none'
    $threw = $false
    $rFail = $null
    try { $rFail = Save-Screencap -Name 'H2-fail' } catch { $threw = $true }
    $reachedAfterFail = $true   # 走到这一行即证明"失败不中断"
    $shotsAfterFail = $script:Shots.Count
    $flagAfterFail = $script:ScreencapFailed

    # ② 层 1 0 字节 → 层 2 成功
    $env:FAKE_SHOT_MODE = 'png'
    $rOk = $null
    try { $rOk = Save-Screencap -Name 'H1-degrade' } catch { $threw = $true }
    $shotsAfterOk = $script:Shots.Count

    $logText = Get-LogText $logFile
    $cmdLogText = Get-LogText $cmdLog
    $okFile = Join-Path $shotDir 'H1-degrade.png'
    $okBytes = if (Test-Path $okFile) { (Get-Item $okFile).Length } else { 0 }
    $okSha = if (Test-Path $okFile) {
        ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($okFile))).Replace('-', ''))
    } else { '' }
    $sfDiag = Join-Path $dumpDir 'screencap-diag-H2-fail-surfaceflinger.txt'
    $pwDiag = Join-Path $dumpDir 'screencap-diag-H2-fail-power.txt'
    $sfDiagOk = Test-Path $sfDiag
    $pwDiagOk = Test-Path $pwDiag
    $sfDiagText = if ($sfDiagOk) { [IO.File]::ReadAllText($sfDiag, [Text.Encoding]::UTF8) } else { '' }
    $pwDiagText = if ($pwDiagOk) { [IO.File]::ReadAllText($pwDiag, [Text.Encoding]::UTF8) } else { '' }

    return @{
        Log = $logText
        CmdLog = $cmdLogText
        Fail = $rFail
        Ok = $rOk
        Threw = $threw
        ReachedAfterFail = $reachedAfterFail
        ShotsAfterFail = $shotsAfterFail
        ShotsAfterOk = $shotsAfterOk
        FlagAfterFail = $flagAfterFail
        OkBytes = $okBytes
        OkSha = $okSha
        SfDiag = $sfDiagOk
        SfDiagText = $sfDiagText
        PwDiag = $pwDiagOk
        PwDiagText = $pwDiagText
        Dir = $dir
    }
}

# ---------------------------------------------------------------- 用例 1：正确
Write-Output '[case 1] form-ok（密码 14 字符，全等）→ 应通过并进画布'
# ---- 三个 case 顺序跑（全新 runspace，无子进程；FAKE_ADB_* 是进程级 env，所以必须串行）----
# 快速态注入在 runspace 里完成：CHA_SLEEP_MS=0（等待全短路）、
# -PollTimeoutSec 2 / -MaxPollRounds 3（画布轮询 2s×3 轮）、-ScreencapRetries 0。
$swAll = [Diagnostics.Stopwatch]::StartNew()
# 记事本守卫：cmd 直接执行 .ps1 会按文件关联打开记事本并阻塞（2026-12-12 卡死根因），
# 所以这里记录已有记事本 PID，运行后若多出任何一个即判 FAIL。
$np0 = @(Get-Process notepad -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)

$c1 = Invoke-Case -Name 'ok' -Mode 'ok' -ExpectMarker $MarkerOld
$c2 = Invoke-Case -Name 'dot' -Mode 'dot'
$c3 = Invoke-Case -Name 'short' -Mode 'short'
$c4 = Invoke-Case -Name 'marker-mismatch' -Mode 'ok' -ExpectMarker $MarkerExpect
$c5 = Invoke-Case -Name 'foreign-dialog' -Mode 'foreign' -ExpectMarker $MarkerOld
# 截图采集链两个用例（2026-12-12 第 13 窗：IT12 起 screencap 0 字节、shots=0）
#   case 6 shot-chain：真源函数 harness（零子进程）——层 1 0 字节 → 降级层 2 成功；两层都失败 → SCREENCAP_FAILED + shots=0
#   case 7 shot-fail ：E2E 一遍（层 2 要起 1 次 powershell 子进程）——RESULT-META shots=0 + 退出码 0 的整链证明
$c7 = Invoke-Case -Name 'shot-fail' -Mode 'shot-none' -SampleShots 1 -ScreencapRetries 0
# 第 17 窗（权限框 / 顶部兜底按钮）两个 E2E 用例
#   case 8 perm-allow ：点顶部兜底 → 弹**本包**通知权限框 → 点「允许」→ 画布
#   case 9 topact-first：顶部兜底点了没反应 → 必须回退点底部，且顺序是 顶部 → 底部
$c8 = Invoke-Case -Name 'perm-allow' -Mode 'perm-allow' -SampleShots 1 -ScreencapRetries 0
$c9 = Invoke-Case -Name 'topact-first' -Mode 'topact-first' -SampleShots 1 -ScreencapRetries 0
# R5.1 用例（2026-12-12 复审返工）：dump 返回 adb help 文本 → 识别 + 重试一次 → RESULT=FAIL:DUMP_UNAVAILABLE
$c11 = Invoke-Case -Name 'dump-help' -Mode 'dump-help' -ScreencapRetries 0
# 2026-12-12 审核返工 B（设备侧 APK 哈希闸门，-ExpectApkSha）三个子跑：
#   12a mismatch：设备侧 sha 不符 → install -r → 重装后仍不符 → FAIL:APK_SHA_MISMATCH（不继续 IME/填值）
#   12b match   ：设备侧 sha 相符 → 跳过 install（adb 日志无 INSTALL#）→ RESULT=OK
#   12c nohash  ：设备无 sha256sum/md5sum → WARN:DEVICE_HASH_UNAVAILABLE，继续且不判 FAIL
$ShaExpectCase = '9f3c1d5e7a2b4c60'      # 16 位 sha256 前缀（-ExpectApkSha 支持"前 16 或全量"）
$c12a = Invoke-Case -Name 'apk-sha-mismatch' -Mode 'apk-sha-mismatch' -ExpectApkSha $ShaExpectCase -Apk $FakeApk -ScreencapRetries 0
$c12b = Invoke-Case -Name 'apk-sha-match' -Mode 'apk-sha-match' -ExpectApkSha $ShaExpectCase -Apk $FakeApk -SampleShots 1 -ScreencapRetries 0
$c12c = Invoke-Case -Name 'apk-sha-nohash' -Mode 'apk-sha-nohash' -ExpectApkSha $ShaExpectCase -Apk $FakeApk -SampleShots 1 -ScreencapRetries 0
Write-Output ('case 跑完（runspace，无子进程）：ok={0}s / dot={1}s / short={2}s / marker-mismatch={3}s / foreign-dialog={4}s / shot-fail={5}s / perm-allow={6}s / topact-first={7}s / dump-help={8}s（退出码为实测值）' -f $c1.Sec, $c2.Sec, $c3.Sec, $c4.Sec, $c5.Sec, $c7.Sec, $c8.Sec, $c9.Sec, $c11.Sec)

Write-Output ''

$p1 = $script:Pass; $f1 = $script:Fail
$log1 = Get-LogText $c1.Log
$sess1 = Get-LogText $c1.Session
$ops1 = Get-TextOps $log1

Assert-True ($c1.Code -eq 0) 'ok: 退出码 0'
Assert-True ($c1.Console -match '(?m)^RESULT=OK\s*$') 'ok: 输出 RESULT=OK'
Assert-True ($c1.Console -match 'RESULT-META canvas=overlay') 'ok: 画布命中 overlay'
Assert-True ($ops1.Count -gt 0) 'ok: 字母数字段确实用了 input text（未被无谓拆成单字符）'
$badOps = @($ops1 | Where-Object { $_ -match '[^A-Za-z0-9]' })
Assert-True ($badOps.Count -eq 0) ("ok: 没有任何 input text 携带符号（实际 {0} 条，符号串={1}）" -f $ops1.Count, $(if ($badOps.Count) { ($badOps -join '|') } else { '无' }))
Assert-True ($log1 -match 'input keyevent 56') 'ok: 句点走 KEYCODE_PERIOD(56)'
Assert-True ($log1 -match 'input tap 1020 2076') 'ok: FAB 点击落在中心 (1020,2076)'
Assert-True ($log1 -match 'input tap 84[78] 2220') 'ok: 「保存并连接」点击落在中心 (847/848,2220)'
Assert-True ($sess1 -match 'CLICK-PRE dump=') 'ok: 记录了点击前 dump 号'
Assert-True ($sess1 -match 'CLICK-POST dump=') 'ok: 记录了点击后 dump 号'
Assert-True ($sess1 -match 'CLICK-SIG pre=\d{3}-[^#]+#[0-9A-F]{12} post=\d{3}-[^#]+#[0-9A-F]{12} 签名=不同') 'ok: CLICK-SIG 一行写清「点击前后 dump 编号 + 签名异同」'
Assert-True ($sess1 -match 'CLICK-POST.*变化=YES') 'ok: 点击后页面确实变化（未误报 CLICK_NO_EFFECT）'
Assert-True (-not ($sess1 -match 'FIELD_MISMATCH')) 'ok: 未出现 FIELD_MISMATCH'
# 装包校验（第 15 窗缺陷 1）：标记与 -ExpectMarker 一致 → 跳过 install，且留证 PKG-VERIFY
Assert-True ($sess1 -match ('PKG-VERIFY 顶栏标记=' + $MarkerOld + ' == -ExpectMarker')) 'ok: 装包校验读顶栏标记并与 -ExpectMarker 比对通过'
Assert-True ($sess1 -match '跳过 install') 'ok: 标记一致时确实跳过了 install'
Assert-True ([regex]::Matches($log1, 'INSTALL#').Count -eq 0) 'ok: 标记一致时没有任何 install 调用（adb 日志无 INSTALL#）'
Assert-True ($c1.Console -match 'CANVAS 命中（overlay）') 'ok: session.log 记录「画布命中 overlay」'
Assert-True ($c1.Console -match 'SHOT T0-canvas bytes=\d+ png=True via=shell') 'ok: 截图走层 1（shell 落盘+pull）且 PNG 校验通过'
Assert-True (-not ($c1.Console -match 'SCREENCAP_FAILED')) 'ok: 层 1 成功时没有降级/失败记录'
Assert-True (-not ($c1.Console -match 'cmd 重定向')) 'ok: 未走 cmd 重定向（禁止 cmd 直接执行 .ps1 → 记事本阻塞）'
Assert-True ($c1.Console -match '等待已注入 0ms') 'ok: 画布轮询处于「等待已注入 0ms」快速态'
# R5.2 证据卫生（2026-12-12 复审：dynamic-fps.txt 混编码）：session.log 首行声明编码 + 无 BOM
$sess1Bytes = if (Test-Path $c1.Session) { [IO.File]::ReadAllBytes($c1.Session) } else { New-Object byte[] 0 }
$sess1Bom = ($sess1Bytes.Length -ge 3 -and $sess1Bytes[0] -eq 0xEF -and $sess1Bytes[1] -eq 0xBB -and $sess1Bytes[2] -eq 0xBF)
$sess1First = if ($sess1) { (@($sess1 -split "`r?`n")[0]) } else { '' }
Assert-True ($sess1First -eq '# encoding=utf-8') ("enc: session.log 首行是 # encoding=utf-8（实际：'{0}'）" -f $sess1First)
Assert-True (-not $sess1Bom) 'enc: session.log 是 UTF-8 **无 BOM**（不再与带 BOM 的证据 txt 混编码）'
Write-CaseVerdict -Tag 'case 1 (form-ok)' -Pass ($script:Pass - $p1) -Fail ($script:Fail - $f1) -Sec $c1.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 2：末尾多点
Write-Output '[case 2] form-dot（IT14 现场：15 字符，末尾多一个点）→ 重填 2 次后 FAIL:FIELD_MISMATCH'
$p2 = $script:Pass; $f2 = $script:Fail
$log2 = Get-LogText $c2.Log
$sess2 = Get-LogText $c2.Session
$dumps2 = Join-Path $c2.OutDir 'dumps'

Assert-True ($c2.Code -eq 1) 'dot: 退出码 1'
Assert-True ($c2.Console -match 'RESULT=FAIL:FIELD_MISMATCH:password expected=14 got=15 tail=\*\|PERIOD') 'dot: RESULT 精确报出 expected=14 got=15 tail=*|PERIOD'
Assert-True ($sess2 -match '尾=\*\|PERIOD') 'dot: session.log 里也标出了尾点（PERIOD）'
$att2 = @(Get-ChildItem -Path $dumps2 -Filter '*fill-password-a3.xml' -ErrorAction SilentlyContinue)
Assert-True ($att2.Count -ge 1) 'dot: 走了 3 次填值（初次 + 2 次重填）'
$refill2 = [regex]::Matches($sess2, 'REFILL password')
Assert-True ($refill2.Count -eq 2) ("dot: REFILL password 恰好 2 次（实际 {0}）" -f $refill2.Count)
Assert-True (-not ($log2 -match 'input tap 84[78] 2220')) 'dot: 不一致时**没有**点「保存并连接」'
Assert-True (-not ($sess2 -match 'CLICK-PRE')) 'dot: 不一致时未进入点击阶段'
Write-CaseVerdict -Tag 'case 2 (form-dot)' -Pass ($script:Pass - $p2) -Fail ($script:Fail - $f2) -Sec $c2.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 3：少一字符
Write-Output '[case 3] form-short（13 字符，中间少一个字符）→ 重填 2 次后 FAIL:FIELD_MISMATCH'
$p3 = $script:Pass; $f3 = $script:Fail
$log3 = Get-LogText $c3.Log
$sess3 = Get-LogText $c3.Session
$dumps3 = Join-Path $c3.OutDir 'dumps'

Assert-True ($c3.Code -eq 1) 'short: 退出码 1'
Assert-True ($c3.Console -match 'RESULT=FAIL:FIELD_MISMATCH:password expected=14 got=13') 'short: RESULT 报出 expected=14 got=13'
$att3 = @(Get-ChildItem -Path $dumps3 -Filter '*fill-password-a3.xml' -ErrorAction SilentlyContinue)
Assert-True ($att3.Count -ge 1) 'short: 走了 3 次填值（初次 + 2 次重填）'
$refill3 = [regex]::Matches($sess3, 'REFILL password')
Assert-True ($refill3.Count -eq 2) ("short: REFILL password 恰好 2 次（实际 {0}）" -f $refill3.Count)
Assert-True (-not ($log3 -match 'input tap 84[78] 2220')) 'short: 不一致时**没有**点「保存并连接」'
Write-CaseVerdict -Tag 'case 3 (form-short)' -Pass ($script:Pass - $p3) -Fail ($script:Fail - $f3) -Sec $c3.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 4：旧包标记
Write-Output '[case 4] marker-mismatch（fixture 顶栏是旧包 b1212f，-ExpectMarker b12131）→ 强制 install -r；仍不符 FAIL:MARKER_MISMATCH'
$p4 = $script:Pass; $f4 = $script:Fail
$log4 = Get-LogText $c4.Log
$sess4 = Get-LogText $c4.Session

Assert-True ($c4.Code -eq 1) 'marker: 退出码 1'
Assert-True ($sess4 -match ('PKG-VERIFY 顶栏标记=' + $MarkerOld + ' != -ExpectMarker=' + $MarkerExpect)) 'marker: 先读出旧标记并判为不符（不是只看"已安装"就跳过）'
Assert-True ([regex]::Matches($log4, 'INSTALL#').Count -ge 1) 'marker: 标记不符 → 确实触发了 install 重装（adb 日志有 INSTALL#）'
Assert-True ($log4 -match 'INSTALL#1\|install -r ') 'marker: 重装命令是 install -r <APK>'
Assert-True ($sess4 -match '重装后 dumpsys package \| grep versionName') 'marker: 重装后回读了 versionName'
Assert-True ($sess4 -match ('FAIL MARKER_MISMATCH: 重装后顶栏标记仍为 ' + $MarkerOld)) 'marker: 重装后仍不符 → 报 MARKER_MISMATCH'
Assert-True ($c4.Console -match 'RESULT=FAIL:MARKER_MISMATCH') 'marker: RESULT=FAIL:MARKER_MISMATCH'
Assert-True (-not ($sess4 -match 'STAGE 4\) IME')) 'marker: 直接退出，没有继续 IME/填值/点击（不跑无效整轮）'
Write-CaseVerdict -Tag 'case 4 (marker-mismatch)' -Pass ($script:Pass - $p4) -Fail ($script:Fail - $f4) -Sec $c4.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 5：外来权限弹窗
Write-Output '[case 5] foreign-dialog（dump 里是 permissioncontroller 的 Jmail 通知框）→ WARN:E3_FOREIGN_DIALOG，不判 FAIL:E3_*'
$p5 = $script:Pass; $f5 = $script:Fail
$log5 = Get-LogText $c5.Log
$sess5 = Get-LogText $c5.Session
$cons5 = $c5.Console

Assert-True ($sess5 -match 'WARN:E3_FOREIGN_DIALOG package=com\.android\.permissioncontroller') 'foreign: session.log 打出 WARN:E3_FOREIGN_DIALOG + 弹出层包名'
Assert-True ($cons5 -match 'WARN:E3_FOREIGN_DIALOG package=com\.android\.permissioncontroller') 'foreign: 控制台同样打出该 WARN 与包名'
Assert-True ($sess5 -match 'Jmail') 'foreign: WARN 里带上弹窗文案（可人工确认真是别人的框）'
Assert-True (-not ($cons5 -match 'FAIL:E3_')) 'foreign: 不判任何 FAIL:E3_*（未误报 E3_PERMISSION_DIALOG / E3_BACK_TO_LIST）'
Assert-True (-not ($sess5 -match 'E3_PERMISSION_DIALOG')) 'foreign: session.log 里也没有 E3_PERMISSION_DIALOG'
Assert-True ($c5.Console -match 'RESULT=FAIL:CANVAS_TIMEOUT') 'foreign: 弹窗被忽略后画布确实没出现 → 如实报 CANVAS_TIMEOUT（不是 E3 误报）'
Assert-True (-not ($log5 -match 'input tap 828 2220')) 'foreign: 没有去点别人的「允许」（否则等于替别的应用授权）'
Write-CaseVerdict -Tag 'case 5 (foreign-dialog)' -Pass ($script:Pass - $p5) -Fail ($script:Fail - $f5) -Sec $c5.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 6：采集链 harness（真源函数，零子进程）
Write-Output '[case 6] shot-chain（层 1 返 0 字节 → 必须降级到层 2 并成功；层 2 也失败 → SCREENCAP_FAILED + shots=0 且不中断）'
$p6 = $script:Pass; $f6 = $script:Fail
$sw6 = [Diagnostics.Stopwatch]::StartNew()
$r6 = $null
try { $r6 = Invoke-ShotChainCase } catch { Write-Output ('  ERROR  shot-chain harness 异常：' + $_.Exception.Message) }
$sw6.Stop()
$sess6 = if ($r6) { [string]$r6.Log } else { '' }
$cmdl6 = if ($r6) { [string]$r6.CmdLog } else { '' }

# 断言 1-2：全链未抛异常 + 失败后仍继续执行（**不中断**）
Assert-True ($r6 -and -not $r6.Threw) 'shot-chain: 采集链全程未抛异常'
Assert-True ($r6 -and $r6.ReachedAfterFail) 'shot-chain: 两层都失败后代码仍继续执行（失败不中断流程）'
# 断言 3-7：层 1 先上、0 字节被校验判否、同层重试 2 次、FALLBACK 降级
Assert-True ($sess6 -match 'SHOT H2-fail bytes=0 png=False via=shell try=1/2') 'shot-chain: 层 1（shell）先上，0 字节 + png=False 如实记录'
Assert-True ($sess6 -match 'SHOT-RETRY H2-fail via=shell 第 1/2 次不合格') 'shot-chain: 层 1 第一次不合格 → 同层重试（每层 2 次）'
Assert-True ($sess6 -match 'SHOT H2-fail bytes=0 png=False via=shell try=2/2') 'shot-chain: 层 1 第二次仍是 0 字节（png=False）'
Assert-True ($sess6 -match 'SHOT-FALLBACK H2-fail via=shell 用尽 2 次') 'shot-chain: 层 1 用尽后显式打 FALLBACK（降级到下一层）'
Assert-True ($sess6 -match 'SHOT H2-fail bytes=0 png=False via=exec-out try=1/2') 'shot-chain: 降级后层 2（exec-out）确实被尝试（也是 0 字节）→ 即"第二层也失败"'
# 断言 8-11：两层都失败 → SCREENCAP_FAILED + SHOT-UNAVAILABLE + shots=0 + 失败标记
Assert-True ($sess6 -match 'SCREENCAP_FAILED H2-fail 采集链两层均失败') 'shot-chain: 打 SCREENCAP_FAILED 并写明"继续流程，不中断"'
Assert-True ($sess6 -match 'SHOT-UNAVAILABLE H2-fail') 'shot-chain: 打 SHOT-UNAVAILABLE'
Assert-True ($r6 -and $r6.ShotsAfterFail -eq 0) 'shot-chain: 两层都失败时截图计数 = 0（RESULT-META 即 shots=0）'
Assert-True ($r6 -and $r6.FlagAfterFail -eq $true) 'shot-chain: 置 ScreencapFailed 标记（RESULT-META 的 screencap=SCREENCAP_FAILED）'
# 断言 12-13：失败留证落盘（SurfaceFlinger 的 easyrdp 层 + mWakefulness）
Assert-True ($r6 -and $r6.SfDiag -and $r6.SfDiagText -match 'easyrdp') 'shot-chain: 落盘 SurfaceFlinger 诊断（含 easyrdp 层）'
Assert-True ($r6 -and $r6.PwDiag -and $r6.PwDiagText -match 'mWakefulness=Awake') 'shot-chain: 落盘 dumpsys power 诊断（mWakefulness）'
# 断言 14-18：层 1 失败 → 层 2 成功（字节流原样落盘、via=exec-out、计数 +1）
Assert-True ($sess6 -match 'SHOT H1-degrade bytes=0 png=False via=shell try=1/2') 'shot-chain: 层 1 在成功场景同样先试且 0 字节'
$iShell1 = $sess6.IndexOf('H1-degrade bytes=0 png=False via=shell')
$iExec1 = $sess6.IndexOf('H1-degrade bytes=' + $ShotCmdPngBytes + ' png=True via=exec-out')
Assert-True ($iShell1 -ge 0 -and $iExec1 -gt $iShell1) 'shot-chain: 执行顺序为 层1(shell) → 层2(exec-out)，未颠倒'
Assert-True ($sess6 -match ('SHOT-OK H1-degrade via=exec-out')) 'shot-chain: 降级到层 2 后记录 SHOT-OK 与最终 via=exec-out'
Assert-True ($r6 -and $r6.OkBytes -eq $ShotCmdPngBytes) ("shot-chain: 层 2 落盘 {0} 字节（= fixture 大小，字节流未被文本化）" -f $(if ($r6) { $r6.OkBytes } else { -1 }))
Assert-True ($r6 -and $r6.OkSha -eq $ShotCmdSha) 'shot-chain: 落盘文件 SHA-256 与 fixture 完全一致（二进制管道无损）'
Assert-True ($r6 -and $r6.ShotsAfterOk -eq 1) 'shot-chain: 层 2 成功后截图计数 = 1'
# 断言 19-20：设备端落盘路径与清理（不是走 stdout 的临时文件）
Assert-True ($cmdl6 -match 'rm -f /sdcard/cha-H1-degrade\.png; screencap -p /sdcard/cha-H1-degrade\.png') 'shot-chain: 层 1 用设备端落盘（一次 shell 里先 rm 再 screencap -p /sdcard/…）'
Assert-True ([regex]::Matches($cmdl6, 'rm -f /sdcard/cha-H1-degrade\.png').Count -ge 3) 'shot-chain: 采集前后都清了设备端文件（2 次尝试各先删 + 收尾删）'
Write-CaseVerdict -Tag 'case 6 (shot-chain)' -Pass ($script:Pass - $p6) -Fail ($script:Fail - $f6) -Sec ([math]::Round($sw6.Elapsed.TotalSeconds, 2))
Write-Output ''

# ---------------------------------------------------------------- 用例 7：两层都失败（不中断）
Write-Output '[case 7] shot-fail（两层都 0 字节）→ SCREENCAP_FAILED + shots=0，但流程继续'
$p7 = $script:Pass; $f7 = $script:Fail
$sess7 = Get-LogText $c7.Session
$cons7 = $c7.Console
$dumps7 = Join-Path $c7.OutDir 'dumps'

Assert-True ($c7.Code -eq 0) 'shot-fail: 退出码 0（截图不可用**不中断**流程）'
Assert-True ($cons7 -match '(?m)^RESULT=OK\s*$') 'shot-fail: RESULT=OK（判据以 dump 为准，画布仍命中）'
Assert-True ($sess7 -match 'SHOT T0-canvas bytes=0 png=False via=shell try=1/1') 'shot-fail: 层 1 记录 0 字节 png=False'
Assert-True ($sess7 -match 'SHOT T0-canvas bytes=0 png=False via=exec-out try=1/1') 'shot-fail: 层 2 也试过，同样 0 字节 png=False'
Assert-True ($sess7 -match 'SCREENCAP_FAILED T0-canvas 采集链两层均失败') 'shot-fail: 打 SCREENCAP_FAILED 并说明继续流程'
Assert-True ($sess7 -match 'SHOT-UNAVAILABLE T0-canvas') 'shot-fail: 打 SHOT-UNAVAILABLE'
Assert-True ($cons7 -match 'RESULT-META canvas=overlay shots=0 dumps=\d+ screencap=SCREENCAP_FAILED') 'shot-fail: RESULT-META 带 shots=0 + screencap=SCREENCAP_FAILED'
Assert-True ($cons7 -match '截图 0 张') 'shot-fail: 汇总里截图数为 0'
$sfDiag = Join-Path $dumps7 'screencap-diag-T0-canvas-surfaceflinger.txt'
$pwDiag = Join-Path $dumps7 'screencap-diag-T0-canvas-power.txt'
Assert-True ((Test-Path $sfDiag) -and ((Get-Content $sfDiag -Raw) -match 'easyrdp')) 'shot-fail: 落盘 SurfaceFlinger 诊断（含 easyrdp 层）'
Assert-True ((Test-Path $pwDiag) -and ((Get-Content $pwDiag -Raw) -match 'mWakefulness=Awake')) 'shot-fail: 落盘 dumpsys power 诊断（mWakefulness）'
Assert-True (-not (Test-Path (Join-Path (Join-Path $c7.OutDir 'shots') 'T0-canvas.png'))) 'shot-fail: 0 字节残片不留在 shots\（不让坏图冒充证据）'
# R5.2：Write-EvidenceText 曾写 UTF8 **带 BOM**（与 session.log 的无 BOM 口径混在一起）
$sfBytes7 = if (Test-Path $sfDiag) { [IO.File]::ReadAllBytes($sfDiag) } else { New-Object byte[] 0 }
$sfBom7 = ($sfBytes7.Length -ge 3 -and $sfBytes7[0] -eq 0xEF -and $sfBytes7[1] -eq 0xBB -and $sfBytes7[2] -eq 0xBF)
Assert-True (-not $sfBom7) 'shot-fail: 诊断证据 txt（Write-EvidenceText 产出）也是 UTF-8 无 BOM'
Write-CaseVerdict -Tag 'case 7 (shot-fail)' -Pass ($script:Pass - $p7) -Fail ($script:Fail - $f7) -Sec $c7.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 8：本包权限框 → 点允许 → 进画布
Write-Output '[case 8] perm-allow（点顶部兜底 → 弹本包通知权限框 → 点「允许」→ 画布）→ 断言 CANVAS_ENTERED + PERM_DIALOG'
$p8 = $script:Pass; $f8 = $script:Fail
$log8 = Get-LogText $c8.Log
$sess8 = Get-LogText $c8.Session
$cons8 = $c8.Console

Assert-True ($c8.Code -eq 0) 'perm-allow: 退出码 0'
Assert-True ($cons8 -match '(?m)^RESULT=OK\s*$') 'perm-allow: RESULT=OK（点「允许」后进画布）'
Assert-True ($sess8 -match 'PERM_DIALOG owner=cn\.easyrdp\.client tapped=允许') 'perm-allow: 日志有 PERM_DIALOG owner=cn.easyrdp.client tapped=允许'
Assert-True ($sess8 -match 'CANVAS_ENTERED') 'perm-allow: 日志有 CANVAS_ENTERED'
Assert-True ($sess8 -match 'PERM_DIALOG_SEEN owner=cn\.easyrdp\.client') 'perm-allow: 先判归属（PERM_DIALOG_SEEN owner=本包）'
Assert-True ($sess8 -match 'fg=permissioncontroller') 'perm-allow: 点击前断言前台含 permissioncontroller'
Assert-True ($log8 -match 'input tap 828 2220') 'perm-allow: 「允许」按 dump bounds 中心 (828,2220) 点击'
Assert-True ($sess8 -match 'PERM-WAIT') 'perm-allow: 点允许后另起一段等待（PERM-WAIT）'
Assert-True ($log8 -match 'input tap 576 612') 'perm-allow: 首选点是顶部兜底按钮 (576,612)'
Assert-True (-not ($log8 -match 'input tap 84[78] 2220')) 'perm-allow: 顶部成功后不再点底部按钮'
Assert-True (-not ($sess8 -match 'RESULT=FAIL:CANVAS_TIMEOUT')) 'perm-allow: 不报 CANVAS_TIMEOUT（这正是 it13~it16 的误报）'
Assert-True (-not ($cons8 -match 'FAIL:PERMISSION_DENIED')) 'perm-allow: 不误报 PERMISSION_DENIED'
Write-CaseVerdict -Tag 'case 8 (perm-allow)' -Pass ($script:Pass - $p8) -Fail ($script:Fail - $f8) -Sec $c8.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 9：顶部兜底 → 底部 的回退顺序
Write-Output '[case 9] topact-first（顶部兜底点了没反应 → 回退底部）→ 断言点击优先级 顶部 → 底部'
$p9 = $script:Pass; $f9 = $script:Fail
$log9 = Get-LogText $c9.Log
$sess9 = Get-LogText $c9.Session
$cons9 = $c9.Console
$iTop9 = $log9.IndexOf('input tap 576 612')
$iBot9 = [regex]::Match($log9, 'input tap 84[78] 2220')
$iBot9Pos = if ($iBot9.Success) { $iBot9.Index } else { -1 }

Assert-True ($c9.Code -eq 0) 'topact-first: 退出码 0'
Assert-True ($iTop9 -ge 0) 'topact-first: 先点了顶部兜底按钮 (576,612)'
Assert-True (($iBot9Pos -ge 0) -and ($iBot9Pos -gt $iTop9)) 'topact-first: 之后才点底部按钮 (847/848,2220)（顺序=顶部→底部）'
Assert-True ($sess9 -match 'CLICK-PRIORITY') 'topact-first: 记录点击优先级（顶部兜底 → 底部）'
Assert-True ($sess9 -match 'CLICK-FALLBACK') 'topact-first: 顶部一段无反应 → 显式打 CLICK-FALLBACK 再回退底部'
Assert-True ($cons9 -match 'RESULT-META .*submit=top\+bottom') 'topact-first: RESULT-META 的 submit 次序为 top+bottom'
Assert-True ($sess9 -match 'CANVAS_ENTERED') 'topact-first: 最终进画布（CANVAS_ENTERED）'
Write-CaseVerdict -Tag 'case 9 (topact-first)' -Pass ($script:Pass - $p9) -Fail ($script:Fail - $f9) -Sec $c9.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 10：禁止"dump bottom + 2256"贴底判据
Write-Output '[case 10] no-bottom-judgement（AST/文本断言）→ 脚本里不得再出现 "bottom + 2256" 的贴底判据'
$p10 = $script:Pass; $f10 = $script:Fail
$src10 = [IO.File]::ReadAllText($ChaConnect, [Text.Encoding]::UTF8)
$tok10 = $null; $err10 = $null
$null = [System.Management.Automation.Language.Parser]::ParseInput($src10, [ref]$tok10, [ref]$err10)
$codeToks10 = @($tok10 | Where-Object { $_.Kind -ne 'Comment' })
# ① 代码里不得再出现 2256（uiautomator 裁切后的 WebView 高度，正是被误当"按钮 bottom"的那个数）
$h2256 = @($codeToks10 | Where-Object { $_.Text -match '2256' })
# ② "bottom 与数值阈值同处一行"的组合判据一律禁止（注释不算：注释里写这条规则是允许的）
$codeByLine = @{}
foreach ($t in $codeToks10) {
    $ln = $t.Extent.StartLineNumber
    if (-not $codeByLine.ContainsKey($ln)) { $codeByLine[$ln] = '' }
    $codeByLine[$ln] += ($t.Text + ' ')
}
$combo = @()
foreach ($ln in ($codeByLine.Keys | Sort-Object)) {
    $txt = $codeByLine[$ln]
    if ($txt -notmatch '(?i)\bbottom\b') { continue }
    if ($txt -match '2256|ScreenH|2\d{3}') { $combo += ('L' + $ln) }
}
Assert-True ($h2256.Count -eq 0) ('no-bottom: 代码 token 里没有 2256（实际 {0} 处{1}）' -f $h2256.Count, $(if ($h2256.Count) { '：' + (($h2256 | ForEach-Object { 'L' + $_.Extent.StartLineNumber }) -join ',') } else { '' }))
Assert-True ($combo.Count -eq 0) ('no-bottom: 没有「bottom + 数值阈值(2256/ScreenH/2xxx)」组合判据（实际 {0} 处{1}）' -f $combo.Count, $(if ($combo.Count) { '：' + ($combo -join ',') } else { '' }))
Assert-True ($src10 -match 'cha-run-it17') 'no-bottom: 注释里留了第 17 窗证据链接（判据禁区说明）'
Assert-True ($src10 -match 'TopSaveMaxY2') 'no-bottom: 区分两个「保存并连接」用的是 Y 上限 TopSaveMaxY2（不是"是否贴底"）'
Write-CaseVerdict -Tag 'case 10 (no-bottom-judgement)' -Pass ($script:Pass - $p10) -Fail ($script:Fail - $f10) -Sec 0.0
Write-Output ''

# ---------------------------------------------------------------- 用例 11：dump 回 adb help 文本
Write-Output '[case 11] dump-help（adb 把 help/usage 当输出）→ 识别 + 重试一次 → RESULT=FAIL:DUMP_UNAVAILABLE'
$p11 = $script:Pass; $f11 = $script:Fail
$log11 = Get-LogText $c11.Log
$sess11 = Get-LogText $c11.Session
$cons11 = $c11.Console
$dumpCalls11 = [regex]::Matches($log11, 'CMD\|shell uiautomator dump').Count

Assert-True ($c11.Code -eq 1) 'dump-help: 退出码 1（dump 不可用 = 明确失败，不静默继续跑无效轮）'
Assert-True ($dumpCalls11 -eq 2) ("dump-help: dump 恰好尝试 2 次（= 识别后重试 1 次；实际 {0}）" -f $dumpCalls11)
Assert-True ($sess11 -match 'DUMP-HELP 第 1 次 dump 拿到 adb help/usage 文本（来源 pull-content）') 'dump-help: 第 1 拍在 **pull 落地内容**上识别出 help（内容侧守卫）'
Assert-True ($sess11 -match 'DUMP-HELP-RETRY') 'dump-help: 识别后显式记录"允许重试 1 次"（DUMP-HELP-RETRY）'
Assert-True ($sess11 -match 'DUMP-HELP 第 2 次 dump 拿到 adb help/usage 文本（来源 stdout）') 'dump-help: 第 2 拍在 **stdout** 上识别出 help（输出侧守卫）'
Assert-True ($sess11 -match 'DUMP-UNAVAILABLE') 'dump-help: 重试后仍不可用 → 打 DUMP-UNAVAILABLE'
Assert-True ($cons11 -match '(?m)^RESULT=FAIL:DUMP_UNAVAILABLE') 'dump-help: RESULT=FAIL:DUMP_UNAVAILABLE（结论精确到"dump 不可用"，不是 OFFSET/坐标类假结论）'
Assert-True (-not ($sess11 -match 'DUMP-FAIL')) 'dump-help: 不走普通 DUMP-FAIL 兜底（help 有专属结论，不与"页面没有该控件"混淆）'
Assert-True (-not ($cons11 -match 'XmlException|Data at the root level is invalid')) 'dump-help: 没有对 help 文本做 XML 解析（无 XmlException）'
Assert-True (-not ($cons11 -match 'ERROR: ')) 'dump-help: 全程不抛异常（被捕获后按 RESULT 收尾）'
# 证据卫生：help 文本不能留在 dumps\ 里冒充 dump（"看着像 XML 的假样本"同样是证据污染）
$poison11 = @()
foreach ($f11 in @(Get-ChildItem -Path (Join-Path $c11.OutDir 'dumps') -File -ErrorAction SilentlyContinue)) {
    $t11 = [IO.File]::ReadAllText($f11.FullName, [Text.Encoding]::UTF8)
    if ($t11 -notmatch '<hierarchy') { $poison11 += $f11.Name }
}
Assert-True ($poison11.Count -eq 0) ("dump-help: dumps\ 里没有 help 文本残片（非 XML 文件 {0} 个{1}）" -f $poison11.Count, $(if ($poison11.Count) { '：' + ($poison11 -join ',') } else { '' }))
Write-CaseVerdict -Tag 'case 11 (dump-help)' -Pass ($script:Pass - $p11) -Fail ($script:Fail - $f11) -Sec $c11.Sec
Write-Output ''

# ---------------------------------------------------------------- 用例 12：设备侧 APK 哈希闸门（-ExpectApkSha）
Write-Output '[case 12] apk-sha（设备侧 APK sha256 不符 → 强制 install -r → 仍不符 FAIL:APK_SHA_MISMATCH；相符 → 跳过 install；设备无哈希工具 → WARN 不判 FAIL）'
$p12 = $script:Pass; $f12 = $script:Fail
$sess12a = Get-LogText $c12a.Session
$sess12b = Get-LogText $c12b.Session
$sess12c = Get-LogText $c12c.Session
$log12a = Get-LogText $c12a.Log
$log12b = Get-LogText $c12b.Log
$exp12 = [regex]::Escape($ShaExpectCase)

Write-Output '  [12a] apk-sha-mismatch：设备侧 sha 不符 → install -r → 重装后仍不符 → RESULT=FAIL:APK_SHA_MISMATCH'
Assert-True ($c12a.Code -eq 1) 'apk-sha: 12a 设备侧 sha 不符且重装后仍不符 → 退出码 1'
Assert-True ($sess12a -match ('PKG-VERIFY 设备侧 APK sha256=a{64} 期望=' + $exp12 + ' match=False')) 'apk-sha: 12a 装包前就读了设备侧 sha256 并与 -ExpectApkSha 比对（match=False）'
Assert-True ($log12a -match 'INSTALL#1\|install -r ') 'apk-sha: 12a sha 不符 → 确实触发了 install -r（adb 日志 INSTALL#1）'
Assert-True ($sess12a -match ('INSTALL device_sha256=a{64} expect=' + $exp12 + ' match=False')) 'apk-sha: 12a 重装后回读 sha 仍不符，session.log 有 INSTALL device_sha256=… match=False'
Assert-True ($c12a.Console -match ('(?m)^RESULT=FAIL:APK_SHA_MISMATCH device=a{64} expect=' + $exp12)) 'apk-sha: 12a RESULT 精确到 APK_SHA_MISMATCH（带 device= / expect= 两侧哈希）'
Assert-True (-not ($sess12a -match 'STAGE 4\) IME')) 'apk-sha: 12a 哈希闸门失败即退出，不跑 IME/填值/点击（省掉一轮无效真机窗口）'

Write-Output '  [12b] apk-sha-match：设备侧 sha 相符 → 跳过 install → RESULT=OK'
Assert-True ($c12b.Code -eq 0) 'apk-sha: 12b 设备侧 sha 相符 → 退出码 0'
Assert-True ($c12b.Console -match '(?m)^RESULT=OK\s*$') 'apk-sha: 12b RESULT=OK（整轮照常跑完）'
Assert-True ([regex]::Matches($log12b, 'INSTALL#').Count -eq 0) 'apk-sha: 12b sha 相符 → 没有任何 install 调用（adb 日志无 INSTALL#）'
Assert-True ($sess12b -match ('INSTALL device_sha256=' + $exp12 + '[0-9a-f]{48} expect=' + $exp12 + ' match=True')) 'apk-sha: 12b session.log 有 INSTALL device_sha256=… expect=… match=True（真机证据与产物一一对应）'
Assert-True ($sess12b -match '跳过 install') 'apk-sha: 12b 明确记录"跳过 install"'

Write-Output '  [12c] apk-sha-nohash：设备无 sha256sum/md5sum → WARN:DEVICE_HASH_UNAVAILABLE，继续不判 FAIL'
Assert-True ($c12c.Code -eq 0) 'apk-sha: 12c 设备无哈希工具 → 不判 FAIL（退出码 0）'
Assert-True ($sess12c -match 'WARN:DEVICE_HASH_UNAVAILABLE') 'apk-sha: 12c 打 WARN:DEVICE_HASH_UNAVAILABLE 留证'
Assert-True ($sess12c -match ('INSTALL device_sha256=unavailable expect=' + $exp12 + ' match=UNKNOWN')) 'apk-sha: 12c 日志写明 device_sha256=unavailable / match=UNKNOWN（口径不含糊）'
Assert-True ($c12c.Console -match '(?m)^RESULT=OK\s*$') 'apk-sha: 12c RESULT=OK（哈希不可用不阻断真机流程）'
Assert-True (-not ($c12c.Console -match 'APK_SHA_MISMATCH')) 'apk-sha: 12c 不误报 APK_SHA_MISMATCH'
Write-CaseVerdict -Tag 'case 12 (apk-sha)' -Pass ($script:Pass - $p12) -Fail ($script:Fail - $f12) -Sec ([math]::Round(($c12a.Sec + $c12b.Sec + $c12c.Sec), 2))
Write-Output ''

foreach ($v in @('FAKE_ADB_STATE', 'FAKE_ADB_LOG', 'FAKE_ADB_FIXTURES', 'FAKE_ADB_MODE', 'FAKE_ADB_SERIAL', 'CHA_SLEEP_MS', 'FAKE_ADB_PNG', 'FAKE_ADB_SHOT', 'FAKE_ADB_EXECLOG', 'FAKE_SHOT_MODE', 'FAKE_SHOT_PNG', 'FAKE_SHOT_LOG')) {
    Remove-Item -Path ('Env:' + $v) -ErrorAction SilentlyContinue
}

# =============================================================================
# 4. 汇总
# =============================================================================
$swAll.Stop()
$secAll = [math]::Round($swAll.Elapsed.TotalSeconds, 2)

# 门禁 1（2026-12-12 审核返工 B：作废「整轮总耗时 < 20s」）：
#   为什么改：那条判据测的是**机器负载**，不是代码正确性——同一份代码在满载机器上实测
#   20.97 / 21.37 / 23.49 / 23.92 / 30.44s，功能断言仍 121/121 全 PASS；复审因此判为
#   "同一目录长期并存红绿两套结论"的隐患（见 verification\mobile-ui-20261212\GATES-R3R5.txt
#   末尾的 [SUPERSEDED] 标注）。
#   新口径（与负载弱相关，且不削弱任何功能断言）：
#     ① **单 case 上限**：每个 case ≤ 8s —— 超限指向"某个 case 的实现退化"（真问题），
#        而不是"整台机器忙"（噪声）；
#     ② 整轮墙钟**只打印不判定**：`WALL=<n>s (informational)`。
$CaseCapSec = 8
$slowCases = @($script:CaseSecs | Where-Object { [double]$_.Sec -gt $CaseCapSec })
$slowText = if ($slowCases.Count) { (($slowCases | ForEach-Object { '{0}={1}s' -f $_.Tag, $_.Sec }) -join ', ') } else { '' }
$maxCase = ($script:CaseSecs | Measure-Object -Property Sec -Maximum).Maximum
$maxCaseTag = (@($script:CaseSecs | Where-Object { [double]$_.Sec -eq [double]$maxCase }) | Select-Object -First 1).Tag
Assert-True ($slowCases.Count -eq 0) ("每个 case ≤ {0}s（最慢 {1}={2}s；超限 case 数 {3}{4}）" -f $CaseCapSec, $maxCaseTag, [math]::Round([double]$maxCase, 2), $slowCases.Count, $(if ($slowText) { '：' + $slowText } else { '' }))
# 整轮墙钟只作参考打印（不计入断言语义；机器空闲/满载时相差可达 2 倍以上）
Write-Output ('  WALL={0}s (informational)' -f $secAll)
# 门禁 2：不得弹出记事本（cmd 直接执行 .ps1 会被文件关联成记事本并阻塞）
$npNew = @(Get-Process notepad -ErrorAction SilentlyContinue |
        Where-Object { $np0 -notcontains $_.Id } |
        Select-Object -ExpandProperty Id)
Assert-True ($npNew.Count -eq 0) ("全程未弹出记事本窗口（新增 {0} 个）" -f $npNew.Count)

# 门禁 3：adb reverse 禁区（共享设备上其它会话可能正在用 reverse 隧道）
#   `--remove-all` 会把别人的隧道一起拆掉 → 只许 `adb reverse --remove tcp:<自己的端口>`。
#   当前 cha-connect.ps1 完全不配置 reverse；这条断言防的是"以后有人图省事加一句 --remove-all"。
#   判据用词法（AST token）而不是全文 grep：**注释里说明这条规则不算违规**，只查真实代码/字符串。
$revHits = @()
foreach ($rf in @(Get-ChildItem -Path $PSScriptRoot -Filter *.ps1 -File -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -ne 'cha-connect-selftest.ps1' })) {
    $rtxt = [IO.File]::ReadAllText($rf.FullName, [Text.Encoding]::UTF8)
    $rtok = $null; $rterr = $null
    $null = [System.Management.Automation.Language.Parser]::ParseInput($rtxt, [ref]$rtok, [ref]$rterr)
    foreach ($t in @($rtok)) {
        if ($t.Kind -eq 'Comment') { continue }
        if ($t.Text -match 'remove-all') { $revHits += ('{0}:{1}' -f $rf.Name, $t.Extent.StartLineNumber) }
    }
}
Assert-True ($revHits.Count -eq 0) ("scripts\*.ps1 代码里没有 reverse remove-all（实际命中 " + $revHits.Count + " 处：" + ($revHits -join ',') + "）")

# 门禁 4（R5.2，2026-12-12 复审）：本次运行产出的**所有文本证据**必须是 UTF-8 无 BOM。
#   为什么：复审在证据目录里发现 dynamic-fps.txt 与 session.log 编码不一致（一个带 BOM 一个不带）；
#   混编码会让"逐字节复算 hash / 机器解析证据"直接踩坑。口径：统一 UTF-8 无 BOM，
#   session.log 首行 `# encoding=utf-8` 承担编码声明（BOM 不再承担这个职责）。
$bomFiles = @()
foreach ($f in @(Get-ChildItem -Path $runDir -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { @('.txt', '.log', '.xml', '.json') -contains $_.Extension })) {
    $bb = [IO.File]::ReadAllBytes($f.FullName)
    if ($bb.Length -ge 3 -and $bb[0] -eq 0xEF -and $bb[1] -eq 0xBB -and $bb[2] -eq 0xBF) {
        $bomFiles += ([IO.Path]::GetFileName($f.FullName))
    }
}
Assert-True ($bomFiles.Count -eq 0) ("文本证据全部 UTF-8 无 BOM（带 BOM 的 {0} 个：{1}）" -f $bomFiles.Count, $(if ($bomFiles.Count) { ($bomFiles -join ',') } else { '无' }))

$total = $script:Pass + $script:Fail
Write-Output ('运行目录：' + $runDir)
Write-Output ('总耗时：{0}s（WALL，仅信息，不参与 PASS/FAIL；门禁看的是单 case ≤ {1}s）' -f $secAll, $CaseCapSec)
if ($script:Fail -eq 0) {
    Write-Output ('cha-connect-selftest: ALL PASS ({0}) in {1}s' -f $script:Pass, $secAll)
    exit 0
}
Write-Output ('失败项：' + ($script:FailedNames -join ' / '))
Write-Output ('cha-connect-selftest: FAILURES ({0}/{1}) in {2}s' -f $script:Fail, $total, $secAll)
exit 1
