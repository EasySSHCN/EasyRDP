<#
.SYNOPSIS
    EasyRDP CH-A（Mate 40 Pro / adb）真机自动化：控件树定位 + IME 关闭 + 填值校验 + 健壮截图。

.DESCRIPTION
    第 12 窗失败的根因是「固定坐标 + 软键盘把 WebView 顶起来滚动」：坐标一错，
    用户名被写成空、密码被写进用户名框，最后没进画布；同一时段 screencap 还退化成 0 字节。
    本脚本用四条设计取代固定坐标：

      1) 每步先 `uiautomator dump /sdcard/ui.xml` → pull → 解析 XML → 按 text / content-desc / class
         找控件 → 用其 bounds 算中心点再 `input tap`。找不到就打印当前界面文本并**报错退出**（附 XML 路径），
         绝不盲点。
      2) 开工记录 `settings get secure default_input_method`，关掉第三方 IME（若存在
         com.android.input.adbkeyboard/.AdbIME 则切过去），收尾 `ime enable` 恢复。
      2b) **含符号字段禁止用 `input text` 整串注入**（IT14 第 13/14 窗两次 CANVAS_TIMEOUT 的根因之一）：
         字母数字连续段仍走 `input text`；`.`→KEYCODE_PERIOD(56)、`@`→KEYCODE_AT(77)、
         `-`→KEYCODE_MINUS(69)、`:`→SHIFT+KEYCODE_SEMICOLON(74)、大写字母→SHIFT+字母，
         用 `input keyevent` / `input keycombination 59 <code>` 逐键发；装了 ADBKeyboard 时
         优先 `am broadcast -a ADB_INPUT_B64` 一次置值（不经键盘）。
         输入前先清空字段（KEYCODE_MOVE_END + 连续 KEYCODE_DEL；第 2 次起先 CTRL+A 全选），
         绝不叠加残留。
      3) **回读必须逐字符全等**（区分长度与末尾字符）：只放行 `-ceq`；长度相同内容不同也判 NG。
         不一致 → 清空重填（最多 2 次）→ 仍不一致 `RESULT=FAIL:FIELD_MISMATCH:<field>
         expected=<len> got=<len> tail=<末2字符>` 并**退出，不点保存**。密码不回显明文，
         尾字符只打印按键名（如 `*|PERIOD`）；掩码读回默认判 NG（需 -AllowMaskedPassword 显式放行）。
      4) **点击前后各 dump 一次**并记录 dump 号；点击后 3s 内页面未变化 → 打印当前页前 20 个
         文本节点（用于区分「点没生效」与「会话建立失败」）；若点击后字段文本漂移（IT14 的尾点），
         一并记 POSTCLICK-FIELD-DRIFT，并在超时 RESULT 里带 CLICK_NO_EFFECT / FIELD_DRIFT 标记。
      5) 截图采集链（2026-12-12 第 13 窗修复）：IT12 起每窗 screencap 都退化 0 字节、shots=0，
         而设备侧实测 `adb exec-out screencap -p` 得 107KB 正常 PNG、应用侧无 FLAG_SECURE →
         故障在**脚本采集链**。现按"最稳优先"两层，每层都做 PNG 校验，不合格自动降级：
           层 1 shell:    `adb shell screencap -p /sdcard/cha-<name>.png` → `adb pull` → `adb shell rm -f`
                          （设备端编码落盘再取文件，不经 stdout，最不受 adb 版本/管道差异影响）
           层 2 exec-out: `adb exec-out screencap -p` **以二进制方式写盘**
                          （Process API + RedirectStandardOutput 的 BaseStream.CopyTo；
                           绝不用 `& $adb ... | Out-Null` 这类字符串管道——二进制会被文本化）
           层 3 两层都失败: SCREENCAP_FAILED + SHOT-UNAVAILABLE，落盘 `dumpsys SurfaceFlinger --list`
                          里 easyrdp 的层与 `dumpsys power` 的 mWakefulness；**流程继续**，
                          判据以 dump 为准，RESULT-META 里带 shots=0。
         校验：文件存在 + Length > 1024 + 前 8 字节 = `89 50 4E 47 0D 0A 1A 0A`；每次尝试写一行
         `SHOT <name> bytes=<n> png=True/False via=<shell|exec-out>`。每层默认 2 次、间隔 1s，
         且与 input/ime 串行（截图前静默 500ms）。
         注：-Adb 是 .ps1（离线单测的假 adb）时，层 2 用 `powershell -File <adb>` 起子进程，
         stdout 仍是二进制管道；既不是 .exe 也不是 .ps1 时才跳过该层（并在日志里说明）。
      6) **连接流程（第 17 窗真值，证据 verification\cha-run-it17\）**：
          · 填三个字段**只点一次**（第一个输入框），之后一律 `KEYEVENT_TAB(61)` 顺序推进：
            中部触摸坐标与 dump bounds 偏移约 300px（点 dump 密码框中心 y=1684 实际聚焦的是用户名框），
            逐字段按 dump 中心点击必然填错字段；
          · 「保存并连接」优先点**表单顶部兜底按钮**（bounds=[48,540][1104,684]、文本「保存并连接」、
            doSave(true)；点击 (576,612) 已实证进画布）。dump 里该节点 Y2 < -TopSaveMaxY2(800) 即视为顶部兜底；
          · 点完先轮询 -FirstPollSec(3s)：见画布特征 → 进画布；见**本包**权限框 → 点「允许」→ 再轮询
            -PermPollSec(20s)；两者都没有 → 回退点底部按钮 → 再等 -BottomPollSec(15s)；
          · 权限框是本包首次连接时弹的（com.android.permissioncontroller，文案含 EasyRDP），
            点「允许」后 2s 内就进画布 —— it13~it16 的 CANVAS_TIMEOUT 就是被它挡住（脚本从不点允许）；
          · **RESULT=CANVAS_TIMEOUT 只在「无画布 + 无本包权限框 + 顶部/底部按钮都点过」时报**；
            点了「允许」仍未进画布 → RESULT=FAIL:PERMISSION_DENIED。

    ⚠ 判据禁区（第 17 窗证据，verification\cha-run-it17\ + docs\真机自动化-CHA.md §10）：
    不要用 dump 的 bottom 判断「按钮贴底 / 被压扁」——uiautomator 把 WebView 裁到 2256，
    底部按钮 dump 报 [591,2184][1104,2256]、bottom=2256，而截图实测为 2184..2351（H=168）。
    脚本内不得再出现「bottom/2256 贴底」这类判据（自测 case no-bottom-judgement 会拦）；
    需要区分两个「保存并连接」时只用 **节点 Y 次序 + Y 坐标上限（-TopSaveMaxY2）**，不用「是否贴底」。

    画布判据：dump 里出现浮层 `st=` / `fps=`（强判据，日志打 CANVAS_ENTERED）或会话名且
    「保存并连接」已消失（弱判据）才算进画布；三段轮询上限分别由 -FirstPollSec / -PermPollSec /
    -BottomPollSec 控制；最终超时 dump 现场后再按上面的 RESULT 口径报。

    红线（项目 AGENTS.md）：手机端只许连 192.168.200.26:3389；任何指向 192.168.200.25 的连接都违规。

.PARAMETER Adb
    adb.exe 路径。默认 C:\Users\ZhenAn\AppData\Local\Android\Sdk\platform-tools\adb.exe

.PARAMETER Serial
    设备序列号，默认 192.168.200.161:5555（ip:port 形式时脚本会先 adb connect）。

.PARAMETER Host
    RDP 目标主机（命令行写作 -Host）。只允许 192.168.200.26。

.PARAMETER Port
    RDP 端口，默认 3389。等于 3389 时不碰端口输入框（表单默认值就是 3389）。

.PARAMETER User
    RDP 用户名（命令行写作 -User）。

.PARAMETER Pass
    RDP 密码（命令行写作 -Pass）。控制台只输出长度与首尾是否匹配，不回显明文。

.PARAMETER OutDir
    证据目录（截图 / dump / session.log）。默认 ..\verification\cha-automation\<时间戳>\

.PARAMETER Apk
    install 用的 APK；-SkipInstall 时不使用。留空则自动找 universal release 产物。

.PARAMETER Package
    应用包名，默认 cn.easyrdp.client。

.PARAMETER CanvasTimeoutSec
    等画布的秒数上限，默认 20（仅作三段轮询的兜底总时长参考；实际三段由 FirstPollSec / PermPollSec /
    BottomPollSec 控制）。

.PARAMETER PollTimeoutSec
    画布轮询的时间上限（秒），默认 -1 = 沿用 -CanvasTimeoutSec。离线单测传 1~2 秒。

.PARAMETER MaxPollRounds
    画布轮询的轮数上限，默认 0 = 不限。离线单测传 2~3 轮，避免"最长超时 × 重试次数"式累计等待。

.PARAMETER ScreencapRetries
    **每层**采集重试次数，默认 1（= 每层共 2 次尝试，间隔 1s）。两层都失败才记 SCREENCAP_FAILED，
    并把 SurfaceFlinger(easyrdp) / mWakefulness (dumpsys power) / mCurrentFocus 落盘到 dumps\。
    （旧语义是"整轮三级降级失败后的重试次数"，2026-12-12 采集链重排后改为按层计。）

.PARAMETER SampleShots
    画布采样点个数，默认 3（T0 / +6s / +12s）。离线自测传 1：每次截图都要走真实采集链，
    少采几拍可让自测稳稳压在 20s 门禁内。

.PARAMETER FirstPollSec
    点「保存并连接」（顶部兜底按钮）后第一段轮询秒数，默认 3（第 17 窗真值：点完 3s 内若有反应，
    要么是画布、要么是本包通知权限框）。

.PARAMETER PermPollSec
    点了权限框「允许」之后再等画布的秒数，默认 20（真值：点允许后 2s 内进画布）。

.PARAMETER BottomPollSec
    回退点底部「保存并连接」后等画布的秒数，默认 15。

.PARAMETER TopSaveMaxY2
    判定「顶部兜底按钮」的 Y 上限（节点 Y2 < 该值即视为顶部兜底），默认 800。
    真机证据 bounds=[48,540][1104,684]；底部按钮 dump Y2=2256（被 uiautomator 裁过，**不作任何贴底判据**）。
    离线自测固定传 800；调大/调小只影响"先点哪一个"，不影响最终的 CANVAS_TIMEOUT 口径。

.PARAMETER E3Mode
    E-3 通知权限初始态：allow（默认）| deny | skip。
      · allow = `pm grant ... POST_NOTIFICATIONS` + `appops set ... POST_NOTIFICATION allow`；
      · deny  = `pm revoke ...` + `appops set ... POST_NOTIFICATION ignore`（**预期仍能进画布**）；
      · skip  = 不改权限，只记录现状。
    无论哪种模式，走到「保存并连接」后若弹**本包**权限框，脚本都会点「允许」再等 20s。

.PARAMETER EnsureNoNotifPerm
    已废弃（兼容旧参数）：显式传 $true 等价于 -E3Mode deny，$false 等价于 -E3Mode skip；
    不传（默认 $null）时以 -E3Mode 为准（默认 allow）。

.PARAMETER TypeStrategy
    填值策略：auto（默认）| keyseq | segment | adbkeyboard。
      · auto   = 检测到 ADBKeyboard 且已切过去 → adbkeyboard，否则 keyseq（第 3 次尝试自动退 segment）；
      · keyseq = 字母数字段用 input text，符号/大写逐键（keyevent / keycombination）；
      · segment= 字母数字段用 input text，符号一律单字符 input text（keyevent 被 ROM 吞时的退路）；
      · adbkeyboard = 只走 `am broadcast -a ADB_INPUT_B64`（失败退 keyseq）。
    四种策略都**不会**把含符号的整串交给 `input text`（segment 模式在转换函数里对纯文本另有闸门）。

.PARAMETER AllowMaskedPassword
    默认 $false：密码框读回是掩码（•/●/·/*）时判 NG（无法逐字符核对，宁可失败也不带着
    未知口令点「保存并连接」）。仅当目标 ROM 必定掩码且你接受该风险时才置 $true（且要求长度一致）。

.PARAMETER SkipInstall
    跳过 install（设备上已装好包时用）。注意：给了 -ExpectMarker 且顶栏标记不符时，
    **装包校验优先**——即使加了 -SkipInstall 也会强制执行 `install -r`（否则整轮跑在旧包上）。

.PARAMETER ExpectMarker
    期望的顶栏构建标记，如 `b12131`（顶栏文本 `v0.7.0+b12131` 的 `+` 之后部分）。
    装包前回读 `dumpsys package <pkg>`（versionName）+ 冷启后 dump 顶栏标记；标记不符 → 强制
    `install -r` 并复查；复查仍不符 → `RESULT=FAIL:MARKER_MISMATCH` 退出（不带错包跑完整轮）。

.PARAMETER ExpectApkSha
    期望的**设备侧 APK sha256**（前 16 位或全量 64 位，大小写/冒号分隔均可）。给这一项后，
    装包闸门会做"哈希绑定"（2026-12-12 审核返工 B / 审核建议 3）：

      ① 装包前：`pm path <pkg>` → 取 `base.apk` → `sha256sum <path>`（不可用退 `md5sum`）→ 与期望比对；
      ② 不符 → **强制 `install -r`**；
      ③ 装包后：再次回读设备侧 sha → **仍不符 → `RESULT=FAIL:APK_SHA_MISMATCH device=<...> expect=<...>` 退出**；
      ④ 相符 → 跳过 install，并写一行 `INSTALL device_sha256=<...> expect=<...> match=True` 进 session.log；
      ⑤ 设备上 sha256sum / md5sum 都不可用 → `WARN:DEVICE_HASH_UNAVAILABLE` 并继续（**不判 FAIL**，日志写明）。

    与 -ExpectMarker 的关系：哈希是硬证据，**先判哈希**；哈希不符就不再做冷启读标记（省一次冷启），
    哈希通过后仍按 -ExpectMarker 复查顶栏标记。

.PARAMETER SkipCleanup
    跳过收尾三步（force-stop / HOME / pm clear）。一般不要加：LB 的收尾规范要求必须清。

.PARAMETER DryRun
    只做参数解析，打印将执行的命令序列，**不连真机**。自检用。

.PARAMETER NoInbox
    不写 coord\inbox\EasyRDP.md（DryRun 自动不写）。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -DryRun
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -OutDir ..\verification\cha-run-1
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -SkipInstall -SkipCleanup -OutDir D:\tmp\cha
.NOTES
    编码：UTF-8 **带 BOM**（PowerShell 5.1 用 ANSI 解码无 BOM 脚本会把中文注释后的代码行吞掉，
    门禁见 scripts\check-ps1-bom.ps1）。
    本脚本只做"脚本侧"逻辑，不负责通道审批：真机窗口按项目 AGENTS.md 走 lead 批复。
#>
[CmdletBinding()]
param(
    [string]$Adb = 'C:\Users\ZhenAn\AppData\Local\Android\Sdk\platform-tools\adb.exe',
    [string]$Serial = '192.168.200.161:5555',
    # $Host 是 PowerShell 只读自动变量，参数名只能借别名（-Host 照常可用）
    [Alias('Host')][string]$TargetHost = '192.168.200.26',
    [int]$Port = 3389,
    [Alias('User')][string]$UserName = 'xmmaster',
    [Alias('Pass')][string]$Password = '1qaz.xsw2.3edc',
    [string]$OutDir = '',
    [string]$Apk = '',
    [string]$Package = 'cn.easyrdp.client',
    # 装包校验（第 15 窗缺陷）：设备上其实是旧包 b1212f，脚本只判"已安装"就跳过 install，整轮数据作废。
    # 给出期望的顶栏构建标记（如 b12131）后：冷启 dump 顶栏 `v<版本>+<标记>` 与之比对，
    # 不一致 → **强制执行 install -r**；重装后仍不一致 → RESULT=FAIL:MARKER_MISMATCH 退出。
    [string]$ExpectMarker = '',
    # 装包闸门②（2026-12-12 审核建议 3）：设备侧 APK 的 sha256（前 16 位或全量）。
    # 只比顶栏标记串只能证明"跑的是某个 b12133 构建"，绑不住"就是 dist 里这一枚 APK"；
    # 给这一项后：设备侧 base.apk 的 sha 不符 → 强制 install -r → 再回读仍不符 → FAIL:APK_SHA_MISMATCH。
    [string]$ExpectApkSha = '',
    [int]$CanvasTimeoutSec = 20,
    # 离线单测用：画布轮询的时间上限与轮数上限（<=0 表示沿用 -CanvasTimeoutSec / 不限轮数）
    [int]$PollTimeoutSec = -1,
    [int]$MaxPollRounds = 0,
    [int]$ScreencapRetries = 1,
    # 画布采样点个数（T0 / +6s / +12s 取前 N 个）；离线自测传 1 控总时长
    [int]$SampleShots = 3,
    # 三段轮询（第 17 窗真值）：点顶部兜底后 3s → 点「允许」后 20s → 回退点底部后 15s
    [int]$FirstPollSec = 3,
    [int]$PermPollSec = 20,
    [int]$BottomPollSec = 15,
    # 「顶部兜底按钮」的 Y 上限：节点 Y2 < 该值即视为顶部兜底（真机 bounds=[48,540][1104,684]）
    [int]$TopSaveMaxY2 = 800,
    # E-3 通知权限初始态：allow（默认，先 grant 再走同样流程）| deny（appops ignore，预期仍能进画布）| skip
    [ValidateSet('allow', 'deny', 'skip')][string]$E3Mode = 'allow',
    # 已废弃：仅兼容旧参数（$true→deny，$false→skip；不传则看 -E3Mode）
    [Nullable[bool]]$EnsureNoNotifPerm = $null,
    [ValidateSet('auto', 'keyseq', 'segment', 'adbkeyboard')][string]$TypeStrategy = 'auto',
    [bool]$AllowMaskedPassword = $false,
    [switch]$SkipInstall,
    [switch]$SkipCleanup,
    [switch]$DryRun,
    [switch]$NoInbox,
    [switch]$Help
)

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

# =============================================================================
# 0a. 等待注入（离线单测加速）
#     CHA_SLEEP_MS=0 → 所有等待短路（0 秒），供 cha-connect-selftest.ps1 秒级跑完；
#     真机不设该变量，行为与之前完全一致。**脚本内一律用 Start-Wait，不要再写 Start-Sleep**。
# =============================================================================
$script:SleepOverrideMs = -1
if ("$env:CHA_SLEEP_MS") {
    $nSleep = 0
    if ([int]::TryParse([string]$env:CHA_SLEEP_MS, [ref]$nSleep) -and $nSleep -ge 0) { $script:SleepOverrideMs = $nSleep }
}

function Start-Wait {
    param([int]$Ms = 0)
    if ($script:SleepOverrideMs -ge 0) {
        if ($script:SleepOverrideMs -eq 0) { return }
        $Ms = $script:SleepOverrideMs
    }
    if ($Ms -gt 0) { Microsoft.PowerShell.Utility\Start-Sleep -Milliseconds $Ms }
}

# =============================================================================
# 0. 全局状态
# =============================================================================
$script:AdbPath = $Adb
$script:EvidenceDir = ''
$script:ShotDir = ''
$script:DumpDir = ''
$script:LogFile = ''
$script:Shots = New-Object System.Collections.ArrayList
$script:Dumps = New-Object System.Collections.ArrayList
$script:FailReason = $null
$script:ScreencapFailed = $false
$script:ImeOriginal = ''
$script:ImeDisabled = New-Object System.Collections.ArrayList
$script:ImeSwitchedFrom = ''
$script:ScreenW = 0
$script:ScreenH = 0
$script:DumpSeq = 0
# R5.1（2026-12-12 复审）：dump 返回 adb help 文本 → 已重试 1 次仍失败时置 $true（RESULT=FAIL:DUMP_UNAVAILABLE）
$script:DumpUnavailable = $false
$script:CanvasHitHow = ''
$script:OverlayLines = New-Object System.Collections.ArrayList
$script:ResultLine = ''
# 串行化（LEAD 2026-12-12）：input/ime 与 screencap 互斥，截图前静默 500ms
$script:InputBusy = $false
$script:CaptureBusy = $false
$script:LastInputAt = $null
# E-3 判据：通知权限初始态（allow / deny / skip）
$script:E3Pre = @{ Mode = ''; Before = ''; After = ''; Grant = ''; AppOps = ''; Perm = ''; PermAfter = ''; Enabled = $false }
# 第 17 窗真值：连接流程（顶部兜底 / 底部回退 / 本包权限框）
$script:TopBtnClicked = $false
$script:BottomBtnClicked = $false
$script:SubmitAttempts = New-Object System.Collections.ArrayList
$script:PermDialogSeen = 0
$script:PermDialogTapped = 0
$script:LastEnterDump = ''
$script:LastEnterSig = ''
$script:FillPassCount = 0
# 点击诊断（IT14：点击后 20s 仍停在表单）
$script:ClickNoEffect = $false
$script:PostClickFieldDrift = $false
$script:PreClickDump = ''
$script:PostClickDump = ''
# ADBKeyboard 是否已生效（决定 auto 策略走 broadcast 还是逐键）
$script:ImeAdbKeyboardActive = $false
# 每个字段用过的策略（收尾汇总用）
$script:TypePlanLog = New-Object System.Collections.ArrayList
# 装包校验（第 15 窗缺陷：旧包 b1212f 被当成"已安装"直接跳过 install）
$script:PkgVersionName = ''
$script:TopBarMarker = ''
$script:InstallForced = $false
$script:MarkerVerified = $false
# 装包闸门②（-ExpectApkSha，2026-12-12 审核返工 B）：设备侧 APK 路径/哈希/工具
$script:DeviceApkPath = ''
$script:DeviceApkSha = ''
$script:DeviceApkHashAlgo = ''
$script:DeviceHashTool = ''
$script:DeviceHashUnavailable = $false
# E-3 弹窗归属：外来包名（不是本应用的权限框 → 只 WARN，不判 FAIL）
$script:ForeignDialogs = New-Object System.Collections.ArrayList
$script:ForeignDialogHits = 0
# 点击前后签名一行（区分「没点中」与「点了没反应」）
$script:LastClickSig = ''

# =============================================================================
# 0-红线. adb reverse 禁区（LEAD 2026-12-12，共享设备上的越界操作）
#   本脚本**不配置任何 reverse 隧道**（查过：脚本内没有 `adb reverse`）。
#   将来若需要配置/清理，**只许删自己的端口**：
#       adb reverse --remove tcp:<port>
#   **绝不允许 `adb reverse --remove-all`**——同一台设备上其它会话（EasySSH / Jmail 真机调试）
#   可能正用着别的 reverse 端口，一句 --remove-all 会把别人的隧道一起拆掉，等于替别人断线。
#   门禁：cha-connect-selftest.ps1 会扫描 scripts\*.ps1，出现 `--remove-all` 即判 FAIL。
# =============================================================================

$AdbImeId = 'com.android.input.adbkeyboard/.AdbIME'

# =============================================================================
# 1. 基础设施：日志 / adb 调用 / 路径
# =============================================================================
function Write-Step {
    param([string]$Stage, [string]$Msg = '')
    $ts = (Get-Date).ToString('HH:mm:ss.fff')
    $line = if ($Msg) { "[$ts] $Stage $Msg" } else { "[$ts] $Stage" }
    Write-Host $line
    if ($script:LogFile -and (Test-Path (Split-Path $script:LogFile -Parent))) {
        try { [IO.File]::AppendAllText($script:LogFile, $line + "`r`n", (New-Object System.Text.UTF8Encoding($false))) } catch { }
    }
}

function Write-Banner {
    Write-Host ''
    Write-Host '============================================================'
    Write-Host ' EasyRDP CH-A 真机自动化（控件树定位 / 无固定坐标）'
    Write-Host '============================================================'
}

function Write-Dry {
    param([string]$Text)
    Write-Host ("  [dry] " + $Text)
}

function Resolve-FullPath {
    param([string]$P)
    if ([IO.Path]::IsPathRooted($P)) { return [IO.Path]::GetFullPath($P) }
    return [IO.Path]::GetFullPath((Join-Path (Get-Location).Path $P))
}

# adb 调用统一入口：DryRun 只打印不执行；返回 stdout+stderr 合并文本
function Invoke-Adb {
    param(
        [string[]]$AdbArgs,
        [switch]$NoSerial
    )
    $full = New-Object System.Collections.Generic.List[string]
    if (-not $NoSerial) { $full.Add('-s'); $full.Add($Serial) }
    foreach ($a in $AdbArgs) { $full.Add([string]$a) }
    $shown = 'adb ' + ($full -join ' ')
    if ($DryRun) { Write-Dry $shown; return '' }
    $arr = $full.ToArray()
    try {
        $out = & $script:AdbPath @arr 2>&1
        return (($out | Out-String))
    } catch {
        return ("ADB-EXCEPTION: " + $_.Exception.Message)
    }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Text)
    [IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

function Write-LogHeader {
    <#
      session.log 文件头（R5.2，2026-12-12 复审）：一行 `# encoding=utf-8` 把编码写进证据本身。
      为什么：复审在证据目录里发现 `dynamic-fps.txt` 与 session.log **编码不一致**（有的带 BOM、
      有的不带）——同一轮证据两种编码，逐字节复算/机器解析都会踩坑。
      本脚本从 b12133 起统一口径：**所有落盘文本一律 UTF-8 无 BOM**，session.log 首行声明编码。
      只在本函数里写文件头；Write-Step 走追加，所以必须在**任何** Write-Step 之前调用。
    #>
    if (-not $script:LogFile) { return }
    $dir = Split-Path $script:LogFile -Parent
    if (-not $dir -or -not (Test-Path $dir)) { return }
    $head = "# encoding=utf-8`r`n# charset: UTF-8 without BOM (all evidence text files, unified)`r`n# created: $((Get-Date).ToString('yyyy-MM-dd HH:mm:ss'))`r`n"
    try { [IO.File]::WriteAllText($script:LogFile, $head, (New-Object System.Text.UTF8Encoding($false))) } catch { }
}

function Write-EvidenceText {
    # 证据 txt（人读 + 机器可复算）：UTF-8 **无 BOM**（R5.2 统一口径，2026-12-12 复审）。
    # 曾经这里写 `UTF8Encoding($true)`（带 BOM），与 session.log / dump / 其它 txt 的无 BOM 口径
    # 混在一起 → 复审看到"混编码"（dynamic-fps.txt 一类差异即由此放大）。BOM 对 PowerShell
    # `Get-Content`/Git/哈希比对都只是噪声，统一去掉；编码声明改由 session.log 首行承担。
    param([string]$Path, [string]$Text)
    [IO.File]::WriteAllText($Path, $Text, (New-Object System.Text.UTF8Encoding($false)))
}

function Invoke-AdbExclusive {
    <#
      input / ime / keyevent 这类"会改设备输入状态"的调用统一走这里：
        · 若正在截图（CaptureBusy）则先等它结束，绝不并发；
        · 结束后打时间戳，供截图前 Wait-DeviceSettled 计算静默间隔。
    #>
    param([string[]]$AdbArgs, [switch]$NoSerial)
    while ($script:CaptureBusy) { Start-Wait 100 }
    $script:InputBusy = $true
    try {
        return (Invoke-Adb -AdbArgs $AdbArgs -NoSerial:$NoSerial)
    } finally {
        $script:InputBusy = $false
        $script:LastInputAt = Get-Date
    }
}

function Wait-DeviceSettled {
    # 截图前调用：先等输入互斥释放，再补足至少 SettleMs 静默（LEAD：填完 → 等 500ms → 再截图）。
    # 没有过 input 记录时也照样静默 SettleMs：截图与 input/ime 必须**串行**，不许并发。
    param([int]$SettleMs = 500)
    $sw = [Diagnostics.Stopwatch]::StartNew()
    while ($script:InputBusy -and $sw.Elapsed.TotalSeconds -lt 5) { Start-Wait 100 }
    $rest = $SettleMs
    if ($script:LastInputAt) {
        $since = [int]((Get-Date) - $script:LastInputAt).TotalMilliseconds
        $rest = [Math]::Max(0, $SettleMs - $since)
    }
    if ($rest -gt 0) { Start-Wait $rest }
}

# =============================================================================
# 2. UI 树：dump / 解析 / 查找
# =============================================================================
function Nrm {
    # 归一化：去空白、去尾部 *、转小写（标签 "计算机 *" → "计算机"）
    param([string]$S)
    if (-not $S) { return '' }
    $t = $S -replace '\s', ''
    $t = $t.TrimEnd('*').TrimEnd('：').TrimEnd(':')
    return $t.ToLowerInvariant()
}

function Compress {
    # 日志里不打印超长浮层行
    param([string]$S, [int]$Max = 160)
    if (-not $S) { return '' }
    $one = ($S -replace '\s+', ' ').Trim()
    if ($one.Length -le $Max) { return $one }
    return $one.Substring(0, $Max) + '…'
}

function Test-DumpHelpText {
    <#
      R5.1（2026-12-12 复审）：判断一段 adb 输出是不是**adb 自己的 help/usage 文本**。
      为什么需要：`adb shell uiautomator dump` 在命令没真正执行时（设备未授权、命令不存在、
      adb 版本差异）会把 **help 文本**打到 stdout，退出码却是 0。旧实现只匹配
      `ERROR|could not get idle state|Exception`，help 文本两头不沾 → 继续 pull、
      对"不像 XML 的内容"做 `[xml]` 解析 → 复审在 offset.log 里看到的
      `RESULT=OFFSET_FAIL` 就是这条（把 adb help 当 XML）。
      判据：命中 adb help 特征串即视为 **dump 不可用**（不是"页面没有该控件"）。
    #>
    param([string]$Text)
    if (-not $Text) { return $false }
    if ($Text -match '<hierarchy') { return $false }   # 真是 XML 就不是 help（先放行，正常路径零成本）
    $pat = '(?i)(android debug bridge version|^\s*adb:\s*usage|usage:\s*adb|global options:|' +
           'usage:\s*uiautomator|usage:\s*shell|unknown command|unknown host service|' +
           'daemon not running|error:\s*device (offline|unauthorized))'
    return [bool]([regex]::IsMatch($Text, $pat, [Text.RegularExpressions.RegexOptions]::Multiline))
}

function Register-DumpHelpFailure {
    <#
      R5.1：把"dump 返回 help 文本"记成结构化证据，并按**重试一次**的规则收敛：
        第 1 次 → `DUMP-HELP` + `DUMP-HELP-RETRY`（明确"这是 help，不是 XML"），调用方重试一次；
        第 2 次 → `DUMP-UNAVAILABLE` + `$script:FailReason='DUMP_UNAVAILABLE: …'` 并 throw，
                主流程据此输出 `RESULT=FAIL:DUMP_UNAVAILABLE`（退出码 1），**不再**把 help 当 XML 解析。
      注意：只看 dump 的 help 次数，不占用 -Tries 的普通重试预算（普通失败仍是原来的 Tries 次）。
    #>
    param([string]$Where, [int]$Attempt, [string]$Sample)
    Write-Step 'DUMP-HELP' ("第 {0} 次 dump 拿到 adb help/usage 文本（来源 {1}）：{2}" -f $Attempt, $Where, (Compress $Sample 120))
    if ($Attempt -ge 2) {
        $msg = ('DUMP_UNAVAILABLE: uiautomator dump 连续返回 adb help/usage 文本（dump 未真正执行），已重试 1 次仍失败；' +
            '按规则不再解析 help（它不是 XML，把 help 当 XML 会得到 OFFSET_FAIL 一类假结论）')
        $script:DumpUnavailable = $true
        $script:FailReason = $msg
        Write-Step 'DUMP-UNAVAILABLE' ('重试 1 次后仍不可用（第 {0} 次命中，来源 {1}）→ 放弃本轮' -f $Attempt, $Where)
        throw $msg
    }
    Write-Step 'DUMP-HELP-RETRY' '已识别为 adb help 文本（不是 XML）→ 允许重试 1 次'
}

function Get-UiDump {
    <#
      一次 dump：先删设备端旧文件（防止 dump 失败时 pull 到上一次的陈旧树 → 坐标错位），
      再 uiautomator dump，再 pull 到本地 dumps\<tag>.xml。
      返回 @{ Path; Xml }；彻底失败返回 $null（并记录原因）。
      R5.1：dump 输出 / pull 内容命中 adb help 特征 → 识别 + 重试一次，再失败 throw DUMP_UNAVAILABLE。
    #>
    param([string]$Tag, [int]$Tries = 3)
    $remote = '/sdcard/ui.xml'
    if ($DryRun) {
        Write-Dry ("dump -> " + $Tag)
        return $null
    }
    $script:DumpSeq++
    $safeTag = ($Tag -replace '[^A-Za-z0-9_\-]', '_')
    $local = Join-Path $script:DumpDir (('{0:d3}-{1}.xml' -f $script:DumpSeq, $safeTag))

    $helpHits = 0   # R5.1：dump 拿到 adb help 的次数（只允许重试 1 次，第 2 次即 DUMP_UNAVAILABLE）
    for ($i = 1; $i -le $Tries; $i++) {
        [void](Invoke-Adb @('shell', 'rm', '-f', $remote))
        $o = Invoke-Adb @('shell', 'uiautomator', 'dump', $remote)
        Start-Wait 220
        # R5.1：先判"这是不是 adb help 文本"——help 不是 XML，绝不能往下走 pull/解析
        if (Test-DumpHelpText $o) {
            $helpHits++
            Register-DumpHelpFailure -Where 'stdout' -Attempt $helpHits -Sample $o
            Start-Wait 500
            continue
        }
        if ($o -match 'ERROR|could not get idle state|Exception') {
            Write-Step 'DUMP-WARN' ("第 {0} 次 dump 未成功：{1}" -f $i, (Compress $o 120))
            Start-Wait 500
            continue
        }
        [void](Invoke-Adb @('pull', $remote, $local))
        if (-not (Test-Path $local)) { Start-Wait 400; continue }
        if ((Get-Item $local).Length -lt 100) { Start-Wait 400; continue }

        $raw = [IO.File]::ReadAllText($local, [Text.Encoding]::UTF8)
        # R5.1：pull 落地内容也可能是 help 文本（adb 把错误/用法写进本地文件）→ 同样按"dump 不可用"处理
        if (Test-DumpHelpText $raw) {
            $helpHits++
            # 证据卫生：help 文本不是 dump —— 立刻删掉，别让 dumps\ 里躺着一份"看着像 XML"的假样本
            try { Remove-Item -LiteralPath $local -Force -ErrorAction SilentlyContinue } catch { }
            Register-DumpHelpFailure -Where 'pull-content' -Attempt $helpHits -Sample $raw
            Start-Wait 500
            continue
        }
        if ($raw -notmatch '<hierarchy') { Start-Wait 400; continue }
        $clean = [regex]::Replace($raw, '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')
        try { $xml = [xml]$clean } catch { Start-Wait 400; continue }

        [void]$script:Dumps.Add($local)
        if ($i -gt 1) { Write-Step 'DUMP' ("重试 {0} 次后成功 -> {1}" -f $i, $local) }
        return @{ Path = $local; Xml = $xml }
    }
    Write-Step 'DUMP-FAIL' ("uiautomator dump 连续 {0} 次失败（设备端 {1}）" -f $Tries, $remote)
    return $null
}

function Get-UiNodes {
    param($Xml)
    $list = New-Object System.Collections.ArrayList
    if (-not $Xml) { return , $list }
    # 性能：原来是 15 次 Add-Member/节点（18 节点 × 17 次 dump ≈ 每次 dump 40~70ms），
    # 改为一次 [pscustomobject] 字面量构造，字段名/顺序/取值完全不变（纯提速，语义等价）。
    foreach ($n in $Xml.SelectNodes('//node')) {
        $b = [string]$n.GetAttribute('bounds')
        $x1 = 0; $y1 = 0; $x2 = 0; $y2 = 0; $ok = $false
        if ($b -match '^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$') {
            $x1 = [int]$Matches[1]; $y1 = [int]$Matches[2]
            $x2 = [int]$Matches[3]; $y2 = [int]$Matches[4]
            $ok = ($x2 -gt $x1 -and $y2 -gt $y1)
        }
        [void]$list.Add([pscustomobject]@{
                Text = [string]$n.GetAttribute('text')
                Desc = [string]$n.GetAttribute('content-desc')
                Class = [string]$n.GetAttribute('class')
                ResId = [string]$n.GetAttribute('resource-id')
                Pkg = [string]$n.GetAttribute('package')
                Password = (([string]$n.GetAttribute('password')) -eq 'true')
                Clickable = (([string]$n.GetAttribute('clickable')) -eq 'true')
                Enabled = (([string]$n.GetAttribute('enabled')) -eq 'true')
                Focused = (([string]$n.GetAttribute('focused')) -eq 'true')
                Editable = (([string]$n.GetAttribute('focusable')) -eq 'true')
                X1 = $x1
                Y1 = $y1
                X2 = $x2
                Y2 = $y2
                CX = [int](($x1 + $x2) / 2)
                CY = [int](($y1 + $y2) / 2)
                Ok = $ok
            })
    }
    return , $list
}


function Test-IsInput {
    param($Node)
    if (-not $Node -or -not $Node.Ok) { return $false }
    if ($Node.Class -like '*EditText*') { return $true }
    if ($Node.Class -like '*TextView*') { return $false }
    if ($Node.Password) { return $true }
    return $false
}

function Select-NodeByText {
    # 先精确命中（归一化后），再包含命中；只看可见且有 bounds 的节点
    param($Nodes, [string[]]$Aliases, [switch]$ExactOnly)
    $al = @()
    foreach ($a in $Aliases) { $na = Nrm $a; if ($na) { $al += $na } }

    foreach ($want in $al) {
        foreach ($n in $Nodes) {
            if (-not $n.Ok) { continue }
            if ((Nrm $n.Text) -eq $want) { return $n }
            if ((Nrm $n.Desc) -eq $want) { return $n }
        }
    }
    if ($ExactOnly) { return $null }
    foreach ($want in $al) {
        if ($want.Length -lt 2) { continue }
        foreach ($n in $Nodes) {
            if (-not $n.Ok) { continue }
            $t = Nrm $n.Text
            $d = Nrm $n.Desc
            if ($t -and $t.Contains($want)) { return $n }
            if ($d -and $d.Contains($want)) { return $n }
        }
    }
    return $null
}

function Find-InputBelowLabel {
    # 标签锚定：取标签下方最近的、与标签横向重叠的输入框
    param($Nodes, $Label, [int]$MaxGap)
    if (-not $Label) { return $null }
    $cands = New-Object System.Collections.ArrayList
    foreach ($n in $Nodes) {
        if (-not (Test-IsInput $n)) { continue }
        if ($n.Y1 -lt ($Label.Y2 - 8)) { continue }
        if (($n.Y1 - $Label.Y2) -gt $MaxGap) { continue }
        # 与标签横向重叠（输入框通常占满整行，标签窄）
        if ($n.X2 -le $Label.X1 -or $n.X1 -ge $Label.X2) { continue }
        [void]$cands.Add($n)
    }
    if ($cands.Count -eq 0) { return $null }
    return ($cands | Sort-Object Y1 | Select-Object -First 1)
}

function Resolve-Fields {
    <#
      解析表单三个输入框，按可靠性排序：
        ① input[type=password] 在 uiautomator 里带 password="true" → 密码框最可靠
        ② 标签锚定：「计算机 *」/「用户名」/「密码」标签下方最近的输入框
        ③ 端口锚定兜底：端口框默认值 3389 唯一 → 上方是主机，下方依次用户名、密码
      找不到就保持 $null，由调用方打印现场并报错（绝不猜坐标）。
    #>
    param($Nodes, [int]$ScreenH)

    $res = @{ HostNode = $null; UserNode = $null; PassNode = $null; PortNode = $null; How = '' }

    $passByAttr = $Nodes | Where-Object {
        $_.Ok -and $_.Password -and $_.Y2 -le $ScreenH -and $_.Y1 -ge 0
    } | Select-Object -First 1

    $hostLabel = Select-NodeByText -Nodes $Nodes -Aliases @('计算机 *', '计算机', '主机', '服务器', 'host', 'server')
    $userLabel = Select-NodeByText -Nodes $Nodes -Aliases @('用户名', '用户', 'username', 'user')
    $passLabel = Select-NodeByText -Nodes $Nodes -Aliases @('密码', '口令', 'password', 'pass')

    $gap = [int]($ScreenH * 0.16)
    if ($hostLabel) { $res.HostNode = Find-InputBelowLabel -Nodes $Nodes -Label $hostLabel -MaxGap $gap }
    if ($userLabel) { $res.UserNode = Find-InputBelowLabel -Nodes $Nodes -Label $userLabel -MaxGap $gap }
    if ($passLabel) { $res.PassNode = Find-InputBelowLabel -Nodes $Nodes -Label $passLabel -MaxGap $gap }
    if (-not $res.PassNode -and $passByAttr) { $res.PassNode = $passByAttr }

    if (-not ($res.HostNode -and $res.UserNode -and $res.PassNode)) {
        $portNode = $Nodes | Where-Object {
            $_.Ok -and (Test-IsInput $_) -and ($_.Text -match '^\d{2,5}$') -and $_.Y2 -le $ScreenH
        } | Select-Object -First 1
        if ($portNode) {
            $above = @($Nodes | Where-Object {
                $_.Ok -and (Test-IsInput $_) -and $_.Y2 -le $portNode.Y1 -and $_.Y1 -ge 0
            } | Sort-Object Y2)
            $below = @($Nodes | Where-Object {
                $_.Ok -and (Test-IsInput $_) -and $_.Y1 -ge $portNode.Y2
            } | Sort-Object Y1)
            if (-not $res.HostNode -and $above.Count -ge 1) { $res.HostNode = $above[$above.Count - 1] }
            if (-not $res.UserNode -and $below.Count -ge 1) { $res.UserNode = $below[0] }
            if (-not $res.PassNode -and $below.Count -ge 2) { $res.PassNode = $below[1] }
            $res.How += 'port-anchor '
        }
    }
    if ($passByAttr -and $res.PassNode -eq $passByAttr) { $res.How += 'pass-attr ' }
    if ($hostLabel) { $res.How += 'label ' }

    # 端口框（-Port != 3389 时要改写它）：默认值形如 3389 的唯一输入框；找不到就留空（不猜）
    if (-not $res.PortNode) {
        $res.PortNode = $Nodes | Where-Object {
            $_.Ok -and (Test-IsInput $_) -and ($_.Text -match '^\d{2,5}$') -and $_.Y2 -le $ScreenH
        } | Select-Object -First 1
    }

    # 去重：三个框必须是不同控件；冲突时把可信度最低的置空，交给调用方报错
    $key = { param($n) if ($n) { "$($n.X1),$($n.Y1)" } else { '' } }
    if ($res.HostNode -and $res.UserNode -and ((& $key $res.HostNode) -eq (& $key $res.UserNode))) { $res.UserNode = $null }
    if ($res.HostNode -and $res.PassNode -and ((& $key $res.HostNode) -eq (& $key $res.PassNode))) { $res.PassNode = $null }
    if ($res.UserNode -and $res.PassNode -and ((& $key $res.UserNode) -eq (& $key $res.PassNode))) { $res.PassNode = $null }

    return $res
}

function Get-ScreenTextReport {
    # 把当前界面可见文本整理成可读清单（找不到控件时报错附上）
    param($Nodes, [int]$Max = 40)
    $lines = New-Object System.Collections.ArrayList
    foreach ($n in $Nodes) {
        if (-not $n.Ok) { continue }
        $t = if ($n.Text) { $n.Text } else { $n.Desc }
        if (-not $t) { continue }
        $t1 = ($t -replace '\s+', ' ').Trim()
        if ($t1.Length -gt 60) { $t1 = $t1.Substring(0, 60) + '…' }
        $c = ($n.Class -replace '^.*\.', '')
        [void]$lines.Add(("  {0,-22} [{1},{2}][{3},{4}] {5}" -f $c, $n.X1, $n.Y1, $n.X2, $n.Y2, $t1))
        if ($lines.Count -ge $Max) { break }
    }
    if ($lines.Count -eq 0) { [void]$lines.Add('  （没有可见文本节点）') }
    return $lines
}

function Fail-Screen {
    # 找不到控件 / 流程不成立：打印现场（XML 路径 + 可见文本）后抛错，绝不盲点
    param([string]$Reason, $Dump)
    Write-Step 'FAIL' $Reason
    if ($Dump -and $Dump.Path) {
        Write-Step 'SCREEN-XML' $Dump.Path
        $nodes = Get-UiNodes $Dump.Xml
        Write-Host '---- 当前界面可见文本 ----'
        foreach ($l in (Get-ScreenTextReport -Nodes $nodes)) { Write-Host $l }
        Write-Host '--------------------------'
    }
    throw $Reason
}

# =============================================================================
# 3. 设备 / 屏幕
# =============================================================================
function Step-DeviceReady {
    Write-Step 'STAGE' '1) 设备就绪检查'
    if ($DryRun) { Write-Dry ('adb connect ' + $Serial); Write-Dry 'adb devices -l'; return }

    # -Adb 既可以是 adb 可执行文件路径，也可以是**命令名**（PATH 上的 adb / 离线单测注入的
    # 全局函数 Invoke-FakeAdb）。后者让离线单测省掉"每次调用都读+解析 wrapper 文件"的开销
    # （本机实测 `& <file.ps1>` 10~44ms/次 × 90 次 ≈ 1~4s/用例，是 20s 门禁的主要抖动源）。
    if (-not (Test-Path $script:AdbPath) -and -not (Get-Command $script:AdbPath -ErrorAction SilentlyContinue)) {
        throw "adb 不存在：$script:AdbPath（用 -Adb 指定，或确认 platform-tools 已解压）"
    }
    $devs = (Invoke-Adb @('devices') -NoSerial)
    if ($Serial -match ':\d+$' -and ($devs -notmatch [regex]::Escape($Serial))) {
        Write-Step 'DEVICE' ('adb connect ' + $Serial)
        $c = Invoke-Adb @('connect', $Serial) -NoSerial
        Write-Step 'DEVICE' (Compress $c 120)
        Start-Wait 800
        $devs = (Invoke-Adb @('devices') -NoSerial)
    }
    if ($devs -notmatch [regex]::Escape($Serial) -or $devs -notmatch ([regex]::Escape($Serial) + '\s+device')) {
        Write-Step 'DEVICE-LIST' (($devs -replace '\s+', ' '))
        throw "设备未就绪：adb devices 里没有 $Serial（offline/unauthorized 需先在手机上点允许）"
    }
    Write-Step 'DEVICE' 'online'

    $rel = (Invoke-Adb @('shell', 'getprop', 'ro.build.version.release')).Trim()
    $sdk = (Invoke-Adb @('shell', 'getprop', 'ro.build.version.sdk')).Trim()
    $model = (Invoke-Adb @('shell', 'getprop', 'ro.product.model')).Trim()
    Write-Step 'DEVICE' ("model=$model android=$rel sdk=$sdk")

    $wm = (Invoke-Adb @('shell', 'wm', 'size'))
    $mO = [regex]::Match($wm, 'Override size:\s*(\d+)x(\d+)')
    $mP = [regex]::Match($wm, 'Physical size:\s*(\d+)x(\d+)')
    if ($mO.Success) { $script:ScreenW = [int]$mO.Groups[1].Value; $script:ScreenH = [int]$mO.Groups[2].Value }
    elseif ($mP.Success) { $script:ScreenW = [int]$mP.Groups[1].Value; $script:ScreenH = [int]$mP.Groups[2].Value }
    else { throw ("无法解析 wm size：" + (Compress $wm 120)) }
    Write-Step 'DEVICE' ("screen={0}x{1}" -f $script:ScreenW, $script:ScreenH)
}

function Step-PackageInfo {
    Write-Step 'STAGE' '2) 包信息'
    if ($DryRun) { Write-Dry ('adb shell pm path ' + $Package); return }
    $p = (Invoke-Adb @('shell', 'pm', 'path', $Package)).Trim()
    if ($p -match 'package:') {
        $ver = (Invoke-Adb @('shell', 'dumpsys', 'package', $Package))
        $vn = [regex]::Match($ver, 'versionName=([^\s]+)')
        $fi = [regex]::Match($ver, 'firstInstallTime=([^\r\n]+)')
        Write-Step 'PKG' ("已安装 versionName=" + $vn.Groups[1].Value + " firstInstall=" + $fi.Groups[1].Value.Trim())
        $script:PkgInstalled = $true
    } else {
        Write-Step 'PKG' '未安装'
        $script:PkgInstalled = $false
    }
}

function Get-PkgVersionName {
    # `adb shell dumpsys package <pkg>` 里的 versionName（装包校验第一步 + 留证）
    $ver = Invoke-Adb @('shell', 'dumpsys', 'package', $Package)
    $m = [regex]::Match($ver, 'versionName=([^\s]+)')
    if ($m.Success) { return $m.Groups[1].Value }
    return ''
}

function Get-TopBarMarker {
    <#
      从 dump 取顶栏构建标记：文本 `v0.7.0+b12131` → 返回 `b12131`；读不到返回空串。
      第 15 窗教训：versionName 只到 `0.7.0`，b1212f 与 b12131 的 versionName **完全一样**，
      只有顶栏标记能区分"设备上跑的到底是哪个包"。
    #>
    param([string]$Tag = 'pkg-marker')
    $d = Get-UiDump $Tag
    if (-not $d) { return '' }
    foreach ($n in (Get-UiNodes $d.Xml)) {
        if (-not $n.Ok) { continue }
        foreach ($t in @($n.Text, $n.Desc)) {
            if (-not $t) { continue }
            $m = [regex]::Match($t, 'v?\d+(?:\.\d+)+[+_ ]([A-Za-z0-9][A-Za-z0-9._\-]*)')
            if ($m.Success) { return $m.Groups[1].Value }
        }
    }
    return ''
}

function Read-TopBarMarkerAfterColdStart {
    <#
      冷启一次再读顶栏标记：装包校验必须在"当前装的哪个包"上取值，不能沿用上一轮残留界面。
      读完 force-stop，让后面 STAGE 5 的启动仍是冷启（保证顶栏标记和后续画布都来自同一个包）。
    #>
    param([string]$Tag = 'pkg-marker')
    [void](Invoke-Adb @('shell', 'am', 'force-stop', $Package))
    Start-Wait 300
    $o = Invoke-Adb @('shell', 'am', 'start', '-W', '-n', ($Package + '/.MainActivity'))
    Write-Step 'PKG-VERIFY' ('冷启：' + (Compress ($o -replace '\s+', ' ') 140))
    if ($o -match 'Error|does not exist') {
        [void](Invoke-Adb @('shell', 'monkey', '-p', $Package, '-c', 'android.intent.category.LAUNCHER', '1'))
    }
    Start-Wait 1500
    $marker = ''
    for ($i = 1; $i -le 6; $i++) {
        $marker = Get-TopBarMarker ('{0}-{1}' -f $Tag, $i)
        if ($marker) { break }
        Start-Wait 700
    }
    [void](Invoke-Adb @('shell', 'am', 'force-stop', $Package))
    return $marker
}

# =============================================================================
# 装包闸门②：设备侧 APK 哈希（-ExpectApkSha，2026-12-12 审核返工 B / 审核建议 3）
#   为什么需要：只比顶栏标记串（-ExpectMarker）只能证明"跑的是某个 b12133 构建"，
#   绑不住"跑的就是 dist 里这一枚 APK"（第 19 窗 session.log 只有
#   `INSTALL 已安装且标记匹配，跳过 install`，11:46 出包后没有任何 install 记录）。
#   做法：读设备侧 base.apk 的 sha256 与 -ExpectApkSha 比对——不符就重装，重装后仍不符即 FAIL。
#   设备上可能没有 sha256sum（部分 ROM/权限受限）：探测不可用退 md5sum；两者都不可用 →
#   `WARN:DEVICE_HASH_UNAVAILABLE` 并继续（**不判 FAIL**，日志写明"未绑定"而不是把整轮作废）。
# =============================================================================
function Get-ShaExpectNormalized {
    # 只留 16 进制字符并转小写：允许 `A1:B2:…`、`A1B2…`、带 0x/空格/引号的各种写法
    param([string]$S)
    if (-not $S) { return '' }
    return ($S -replace '[^0-9A-Fa-f]', '').ToLowerInvariant()
}

function Test-ApkShaMatch {
    <#
      前缀比较：-ExpectApkSha 允许"前 16 位或全量"。
        · 期望 ≤ 实际长度 → 实际以期望开头即相符（16 位 vs 64 位 = 比前 16 位）；
        · 期望 > 实际长度（例如期望 64 位 sha256、设备只给了 32 位 md5）→ 无法判定，
          返回 $null，由调用方按"不可验证"处理（WARN 并继续，不误判 FAIL）。
    #>
    param([string]$ExpectHex, [string]$ActualHex)
    $e = Get-ShaExpectNormalized $ExpectHex
    $a = Get-ShaExpectNormalized $ActualHex
    if (-not $e -or -not $a) { return $null }
    if ($e.Length -gt $a.Length) { return $null }
    return $a.StartsWith($e)
}

function Get-DeviceHashTool {
    <#
      探测设备可用的哈希工具：sha256sum → md5sum → ''（都不可用）。
      用 `command -v`（toybox/mksh 自带）+ `which` 兜底；两者都没有才判不可用。
      注意用 -cmatch：假 adb / 某些 shell 会把 "NO_SHA256" 这类**大写回显**打出来，
      大小写不敏感匹配会把它当成"工具存在"。
    #>
    if ($script:DeviceHashTool) { return $script:DeviceHashTool }
    $p1 = (Invoke-Adb @('shell', 'command -v sha256sum 2>/dev/null || which sha256sum 2>/dev/null || echo NO_SHA256')).Trim()
    if ($p1 -cmatch 'sha256sum') { $script:DeviceHashTool = 'sha256sum'; return 'sha256sum' }
    $p2 = (Invoke-Adb @('shell', 'command -v md5sum 2>/dev/null || which md5sum 2>/dev/null || echo NO_MD5')).Trim()
    if ($p2 -cmatch 'md5sum') { $script:DeviceHashTool = 'md5sum'; return 'md5sum' }
    $script:DeviceHashTool = ''
    return ''
}

function Get-DeviceApkPath {
    <#
      设备侧**当前已安装**的那个 APK 路径（不是本地 dist 里的）：
        adb shell pm path <pkg> → `package:/data/app/…/base.apk`
      split APK 时 pm path 会打多行（base.apk + config.*.apk）：优先取 base.apk，
      取不到就取第一行（至少能证明"读了哪个文件"）。
    #>
    if ($DryRun) { Write-Dry ('adb shell pm path ' + $Package); return '' }
    $o = Invoke-Adb @('shell', 'pm', 'path', $Package)
    $lines = @(($o -split "`r?`n") | Where-Object { $_ -match '^\s*package:\S+' })
    if ($lines.Count -eq 0) { return '' }
    $base = @($lines | Where-Object { $_ -match '/base\.apk\s*$' })
    $pick = if ($base.Count -gt 0) { $base[0] } else { $lines[0] }
    return (($pick -replace '^\s*package:', '') -replace '\s+$', '')
}

function Read-DeviceApkHash {
    <#
      读设备侧 APK 的哈希：返回 @{ Ok=$true/$false; Algo='sha256'|'md5'|''; Hex='<小写>' }。
      不可用（无路径 / 无工具 / 无有效输出）时置 $script:DeviceHashUnavailable 并打
      `WARN:DEVICE_HASH_UNAVAILABLE <原因>`，会话里留证，调用方继续跑（不判 FAIL）。
    #>
    param([string]$Path)
    $r = @{ Ok = $false; Algo = ''; Hex = '' }
    if (-not $Path) {
        $script:DeviceHashUnavailable = $true
        Write-Step 'WARN:DEVICE_HASH_UNAVAILABLE' ('pm path 取不到 base.apk（' + $Package + '）→ 哈希闸门跳过，本窗证据**未与 APK 绑定**')
        return $r
    }
    $tool = Get-DeviceHashTool
    if (-not $tool) {
        $script:DeviceHashUnavailable = $true
        Write-Step 'WARN:DEVICE_HASH_UNAVAILABLE' ('设备上 sha256sum / md5sum 均不可用（' + $Path + '）→ 哈希闸门跳过，本窗证据**未与 APK 绑定**')
        return $r
    }
    $o = Invoke-Adb @('shell', $tool, $Path)
    if ($tool -eq 'sha256sum') {
        $m = [regex]::Match([string]$o, '(?i)\b([0-9a-f]{64})\b')
        if ($m.Success) { $r.Ok = $true; $r.Algo = 'sha256'; $r.Hex = $m.Groups[1].Value.ToLowerInvariant(); return $r }
    } else {
        $m = [regex]::Match([string]$o, '(?i)\b([0-9a-f]{32})\b')
        if ($m.Success) { $r.Ok = $true; $r.Algo = 'md5'; $r.Hex = $m.Groups[1].Value.ToLowerInvariant(); return $r }
    }
    $script:DeviceHashUnavailable = $true
    Write-Step 'WARN:DEVICE_HASH_UNAVAILABLE' ($tool + ' 无有效输出（' + (Compress ([string]$o) 100) + '）→ 哈希闸门跳过，本窗证据**未与 APK 绑定**')
    return $r
}

function Test-ApkShaGate {
    <#
      读一次设备侧哈希并与 -ExpectApkSha 比对：
        返回 $true  = 相符
        返回 $false = 不符（调用方负责 install -r / FAIL:APK_SHA_MISMATCH）
        返回 $null  = 无法比对（无工具 / 取不到文件 / 期望是 64 位但设备只有 md5）→ WARN 并继续
    #>
    $script:DeviceApkPath = Get-DeviceApkPath
    $h = Read-DeviceApkHash $script:DeviceApkPath
    $script:DeviceApkSha = $h.Hex
    $script:DeviceApkHashAlgo = $h.Algo
    if (-not $h.Ok) { return $null }
    $exp = Get-ShaExpectNormalized $ExpectApkSha
    if ($h.Algo -eq 'md5' -and $exp.Length -gt 32) {
        $script:DeviceHashUnavailable = $true
        Write-Step 'WARN:DEVICE_HASH_UNAVAILABLE' ('设备只支持 md5sum（32 hex），-ExpectApkSha 是 ' + $exp.Length + ' 位 sha256 → 无法比对，跳过（不判 FAIL）')
        return $null
    }
    $match = Test-ApkShaMatch $exp $h.Hex
    if ($null -eq $match) { return $null }
    Write-Step 'PKG-VERIFY' ('设备侧 APK ' + $h.Algo + '=' + $h.Hex + ' 期望=' + $exp + ' match=' + $match + '（' + $script:DeviceApkPath + '）')
    return $match
}

function Resolve-ApkPath {
    if ($Apk) { return $Apk }
    $cand = Join-Path $PSScriptRoot '..\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\universal\release\app-universal-release.apk'
    if (Test-Path $cand) { return [IO.Path]::GetFullPath($cand) }
    return ''
}

function Invoke-InstallR {
    # 执行一次 install -r（装不上就抛：装包校验没通过就没必要跑整轮）
    param([string]$Reason = '')
    $apkPath = Resolve-ApkPath
    if (-not $apkPath -or -not (Test-Path $apkPath)) {
        Write-Step 'INSTALL-WARN' ('找不到 APK（用 -Apk 指定）；原因 ' + $Reason + ' → 无法重装')
        return $false
    }
    Write-Step 'INSTALL' ('adb install -r ' + $apkPath + '（原因：' + $Reason + '）')
    $o = Invoke-Adb @('install', '-r', $apkPath)
    Write-Step 'INSTALL' (Compress $o 160)
    if ($o -notmatch 'Success') { throw ('install 失败：' + (Compress $o 160)) }
    $script:InstallForced = $true
    return $true
}

function Step-InstallGate {
    <#
      装包校验（第 15 窗缺陷修复 + 2026-12-12 审核返工 B）——**不再**只看"已安装就跳过 install"：
        ① `dumpsys package <pkg>` → versionName（留证；两个包的 versionName 可能一模一样）
        ② **设备侧 APK sha256**（-ExpectApkSha）：`pm path` → base.apk → `sha256sum`（退 md5sum）
           与期望比对；不符 → 后面强制重装；重装后再回读，仍不符 → FAIL:APK_SHA_MISMATCH
        ③ 冷启 → dump 顶栏标记 `v<版本>+<标记>`（-ExpectMarker；哈希已判不符时跳过这次冷启）
        ④ 需要重装 → install -r → 复查 versionName + 哈希（硬证据，先判）+ 顶栏标记
        ⑤ 复查仍不一致 → RESULT=FAIL:APK_SHA_MISMATCH / FAIL:MARKER_MISMATCH 退出
           （不带旧包跑完整轮，省掉一轮无效真机窗口）
      顺序理由：**哈希先于标记**——标记串只能证明"某个 b12133 构建在跑"，哈希才能证明
      "跑的就是这一枚 APK"（审核「未验证与风险 1」）。
      -SkipInstall 只跳过"已装就顺手跳过"的便利路径；哈希/标记不符时装包校验优先，仍会重装。
    #>
    Write-Step 'STAGE' '3) 装包校验（versionName + 设备侧 APK sha256 + 顶栏标记，必要时强制 install -r）'
    if ($DryRun) {
        Write-Dry ('adb shell dumpsys package ' + $Package + ' | grep versionName')
        Write-Dry ('adb shell pm path ' + $Package + ' → base.apk → adb shell sha256sum <path>（不可用退 md5sum）→ 比 -ExpectApkSha=' + $(if ($ExpectApkSha) { (Get-ShaExpectNormalized $ExpectApkSha) } else { '<未指定>' }))
        Write-Dry ('adb shell am start -W -n ' + $Package + '/.MainActivity → uiautomator dump  # 读顶栏 v<版本>+<标记>')
        Write-Dry ('标记 != ' + $(if ($ExpectMarker) { $ExpectMarker } else { '<-ExpectMarker>' }) + ' → adb install -r <APK> → 复查（仍不符 FAIL:MARKER_MISMATCH）')
        Write-Dry ('设备侧 sha != -ExpectApkSha → adb install -r <APK> → 回读仍不符 → RESULT=FAIL:APK_SHA_MISMATCH device=<...> expect=<...>')
        return
    }

    $script:PkgVersionName = Get-PkgVersionName
    Write-Step 'PKG-VERIFY' ('dumpsys package ' + $Package + ' | grep versionName -> ' + $(if ($script:PkgVersionName) { 'versionName=' + $script:PkgVersionName } else { '(读不到)' }))

    # ---- ② 设备侧 APK 哈希闸门（-ExpectApkSha）----
    # $shaState: $true 相符 / $false 不符 / $null 无法比对；仅当给了 -ExpectApkSha 且已安装时读
    $shaState = $null
    if ($ExpectApkSha -and $script:PkgInstalled) {
        $shaState = Test-ApkShaGate
        if ($null -eq $shaState) {
            Write-Step 'PKG-VERIFY' '设备侧 APK 哈希不可比对 → 继续（本条只降级为"未绑定"，不判 FAIL）'
        } elseif (-not $shaState) {
            Write-Step 'PKG-VERIFY' '设备侧 APK sha 与本轮产物不符 → 强制重装（否则整轮真机证据不能归于这一枚 APK）'
        }
    }

    # ---- ③ 顶栏标记闸门（-ExpectMarker）----
    # 哈希已经判"不符"时不再冷启读标记：重装后的标记复查在下面做，省一次冷启（每窗省 ~1.5s）
    if ($script:PkgInstalled -and $shaState -ne $false) {
        $script:TopBarMarker = Read-TopBarMarkerAfterColdStart 'pkg-marker-before'
        $shown = if ($script:TopBarMarker) { $script:TopBarMarker } else { '(读不到)' }
        if (-not $ExpectMarker) {
            Write-Step 'PKG-VERIFY' ('顶栏标记=' + $shown + '；未给 -ExpectMarker → 不做标记门禁（仅留证）')
        } elseif ($script:TopBarMarker -eq $ExpectMarker) {
            $script:MarkerVerified = $true
            Write-Step 'PKG-VERIFY' ('顶栏标记=' + $shown + ' == -ExpectMarker（设备上就是本轮目标包）')
        } else {
            Write-Step 'PKG-VERIFY' ('顶栏标记=' + $shown + ' != -ExpectMarker=' + $ExpectMarker + ' → 设备上是旧包/别的构建，强制重装')
        }
    }

    $need = $false
    $why = ''
    if (-not $script:PkgInstalled) { $need = $true; $why = '未安装' }
    elseif ($shaState -eq $false) {
        $need = $true
        $why = ('设备侧 APK sha 不符（device=' + $(if ($script:DeviceApkSha) { $script:DeviceApkSha } else { '读不到' }) + ' 期望=' + (Get-ShaExpectNormalized $ExpectApkSha) + '）')
    }
    elseif ($ExpectMarker -and -not $script:MarkerVerified) {
        $need = $true
        $why = ('顶栏标记不符（实际=' + $(if ($script:TopBarMarker) { $script:TopBarMarker } else { '读不到' }) + ' 期望=' + $ExpectMarker + '）')
    }

    if (-not $need) {
        if ($SkipInstall) { Write-Step 'INSTALL' '按 -SkipInstall 跳过 install（装包校验已通过）' }
        elseif (-not $ExpectMarker) { Write-Step 'INSTALL' '已安装且未指定 -ExpectMarker，跳过 install' }
        else { Write-Step 'INSTALL' '已安装且标记匹配，跳过 install' }
        # 审核要求的那一行：设备侧哈希 + 期望 + 是否相符（无论跳过还是重装，session.log 必有一行）
        if ($ExpectApkSha) {
            if ($null -ne $shaState) {
                Write-Step 'INSTALL' ('device_sha256=' + $script:DeviceApkSha + ' expect=' + (Get-ShaExpectNormalized $ExpectApkSha) + ' match=True（跳过 install）')
            } else {
                Write-Step 'INSTALL' ('device_sha256=unavailable expect=' + (Get-ShaExpectNormalized $ExpectApkSha) + ' match=UNKNOWN（WARN:DEVICE_HASH_UNAVAILABLE，继续）')
            }
        }
        return
    }

    if ($SkipInstall) { Write-Step 'INSTALL-WARN' ('按 -SkipInstall 本应跳过，但 ' + $why + ' → 装包校验优先，强制执行 install -r') }

    if (-not (Invoke-InstallR -Reason $why)) {
        if (-not $script:PkgInstalled) { throw ('未安装且找不到 APK（用 -Apk 指定）：' + (Compress $why 80)) }
        if ($shaState -eq $false) {
            $script:FailReason = ('APK_SHA_MISMATCH device=' + $(if ($script:DeviceApkSha) { $script:DeviceApkSha } else { '读不到' }) + ' expect=' + (Get-ShaExpectNormalized $ExpectApkSha) + '（找不到 APK，无法重装）')
        } else {
            $script:FailReason = ('MARKER_MISMATCH: ' + $why + '（找不到 APK，无法重装）')
        }
        Write-Step 'FAIL' $script:FailReason
        throw $script:FailReason
    }

    $script:PkgVersionName = Get-PkgVersionName
    Write-Step 'PKG-VERIFY' ('重装后 dumpsys package | grep versionName -> ' + $(if ($script:PkgVersionName) { 'versionName=' + $script:PkgVersionName } else { '(读不到)' }))

    # ---- ④ 重装后 APK 哈希复查（硬证据，先于标记复查）----
    if ($ExpectApkSha) {
        $shaAfter = Test-ApkShaGate
        $expHex = Get-ShaExpectNormalized $ExpectApkSha
        if ($null -eq $shaAfter) {
            Write-Step 'INSTALL' ('device_sha256=unavailable expect=' + $expHex + ' match=UNKNOWN（WARN:DEVICE_HASH_UNAVAILABLE，继续）')
        } else {
            Write-Step 'INSTALL' ('device_sha256=' + $(if ($script:DeviceApkSha) { $script:DeviceApkSha } else { '读不到' }) + ' expect=' + $expHex + ' match=' + $shaAfter)
            if (-not $shaAfter) {
                $script:FailReason = ('APK_SHA_MISMATCH device=' + $(if ($script:DeviceApkSha) { $script:DeviceApkSha } else { '读不到' }) + ' expect=' + $expHex + '（重装后设备侧 APK 仍不是本轮产物 → 停下，真机证据不能归于这一枚 APK）')
                Write-Step 'FAIL' $script:FailReason
                throw $script:FailReason
            }
        }
    }

    if ($ExpectMarker) {
        $script:TopBarMarker = Read-TopBarMarkerAfterColdStart 'pkg-marker-after'
        if ($script:TopBarMarker -eq $ExpectMarker) {
            $script:MarkerVerified = $true
            Write-Step 'PKG-VERIFY' ('重装后顶栏标记=' + $script:TopBarMarker + ' == -ExpectMarker（装包校验通过）')
        } else {
            $script:FailReason = ('MARKER_MISMATCH: 重装后顶栏标记仍为 ' + $(if ($script:TopBarMarker) { $script:TopBarMarker } else { '(读不到)' }) + '，期望 ' + $ExpectMarker + '（APK 与本轮构建不一致 → 停下，不跑无效整轮）')
            Write-Step 'FAIL' $script:FailReason
            throw $script:FailReason
        }
    }
}

function Step-ImePrepare {
    Write-Step 'STAGE' '4) IME 处理（软键盘不干扰）'
    if ($DryRun) {
        Write-Dry ('adb shell settings get secure default_input_method')
        Write-Dry ('adb shell ime list -a')
        Write-Dry ('adb shell ime disable <当前第三方 IME>   # 或 ime set ' + $AdbImeId)
        return
    }
    $cur = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'default_input_method')).Trim()
    $script:ImeOriginal = $cur
    Write-Step 'IME' ("原始 default_input_method=" + $(if ($cur) { $cur } else { '(空)' }))

    $all = (Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'list', '-a'))
    $script:ImeAll = $all

    if ($all -match [regex]::Escape('com.android.input.adbkeyboard')) {
        Write-Step 'IME' ('检测到 adbkeyboard → 启用并切过去')
        [void](Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'enable', $AdbImeId))
        $s = Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'set', $AdbImeId)
        Write-Step 'IME' (Compress $s 120)
        $script:ImeSwitchedFrom = $cur
        $after = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'default_input_method')).Trim()
        Write-Step 'IME' ("切换后 default_input_method=" + $after)
        if ($after -match 'adbkeyboard') {
            $script:ImeAdbKeyboardActive = $true
            Write-Step 'IME' 'adbkeyboard 已生效 → 填值优先 am broadcast（ADB_INPUT_B64）'
        } else {
            Write-Step 'IME-WARN' 'adbkeyboard 未生效 → 填值走逐键输入（keyseq），不依赖键盘'
        }
        return
    }

    # 没有 adbkeyboard：直接禁掉当前 IME（禁用后不再弹软键盘 → WebView 不会被顶起来滚动）
    $ids = @($cur -split '[:;]' | Where-Object { $_ })
    if ($ids.Count -eq 0) { Write-Step 'IME-WARN' '读不到当前 IME，跳过禁用（后续每步都会重新 dump，坐标不会错位）'; return }
    foreach ($id in $ids) {
        if ($id -eq $AdbImeId) { continue }
        $r = Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'disable', $id)
        if ($r -match 'Error|Unknown|not.*enabled|Permission') {
            Write-Step 'IME-WARN' ("ime disable $id 失败：" + (Compress $r 140))
        } else {
            [void]$script:ImeDisabled.Add($id)
            Write-Step 'IME' ("已禁用 " + $id)
        }
    }
    $now = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'default_input_method')).Trim()
    Write-Step 'IME' ("当前 default_input_method=" + $(if ($now) { $now } else { '(空 = 无软键盘)' }))
}

function Step-ImeRestore {
    Write-Step 'STAGE' 'IME 恢复'
    if ($DryRun) { Write-Dry ('adb shell ime enable <原 IME> / ime set <原 IME>'); return }
    if ($script:ImeSwitchedFrom) {
        foreach ($id in @($script:ImeSwitchedFrom -split '[:;]' | Where-Object { $_ })) {
            [void](Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'enable', $id))
            [void](Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'set', $id))
        }
    }
    foreach ($id in $script:ImeDisabled) {
        $r = Invoke-AdbExclusive -AdbArgs @('shell', 'ime', 'enable', $id)
        Write-Step 'IME' ("enable $id -> " + (Compress $r 100))
    }
    if ($script:ImeOriginal) {
        $cur = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'default_input_method')).Trim()
        Write-Step 'IME' ("恢复后 default_input_method=" + $(if ($cur) { $cur } else { '(空)' }) + " (原始=$($script:ImeOriginal))")
        $en = (Invoke-Adb @('shell', 'ime', 'list', '-s'))
        Write-Step 'IME' ("已启用列表=" + (Compress ($en -replace '\s+', ' ') 200))
        if ((Nrm $cur) -ne (Nrm $script:ImeOriginal)) { Write-Step 'IME-WARN' 'IME 未完全回到原始值，请人工确认' }
    }
}

function Test-KeyboardShown {
    if ($DryRun) { return $false }
    $o = Invoke-Adb @('shell', 'dumpsys', 'input_method')
    return ($o -match 'mInputShown=true')
}

function Hide-Keyboard {
    # 只有确认键盘显示时才发 BACK——否则 BACK 会把表单页退掉
    if (Test-KeyboardShown) {
        [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'keyevent', '4'))
        Start-Wait 400
        Write-Step 'KEYBOARD' '已收起（BACK，仅在 mInputShown=true 时发）'
        return $true
    }
    Write-Step 'KEYBOARD' '未显示，跳过 BACK（避免退出页面）'
    return $false
}

# =============================================================================
# 4. 控件交互
# =============================================================================
function Tap-Node {
    param($Node, [string]$What)
    if (-not $Node) { throw "Tap-Node: 控件为空（$What）" }
    if ($DryRun) { Write-Dry ("input tap <CX> <CY>  # $What"); return }
    Write-Step 'TAP' ("{0} @({1},{2}) bounds=[{3},{4}][{5},{6}]" -f $What, $Node.CX, $Node.CY, $Node.X1, $Node.Y1, $Node.X2, $Node.Y2)
    [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'tap', "$($Node.CX)", "$($Node.CY)"))
    Start-Wait 350
}

function ConvertTo-AdbTextArg {
    # 设备端是 sh -c：空格转 %s（input text 约定），整体单引号包裹，内部单引号转义
    param([string]$S)
    if ($null -eq $S) { return "''" }
    $t = $S -replace ' ', '%s'
    $t = $t -replace "'", "'\''"
    return "'" + $t + "'"
}

# -----------------------------------------------------------------------------
# 4b. 逐字符键入（IT14 教训：含符号的整串 input text 会在末尾多出字符）
#     · 字母数字连续段 → 仍可用 input text（少量往返、无符号风险）
#     · 符号 / 大写字母 → input keyevent / input keycombination 59 <code> 逐键发
#     · 有 ADBKeyboard → am broadcast -a ADB_INPUT_B64 一次置值（最稳，绕开键盘）
# -----------------------------------------------------------------------------
$script:KeyMap = @{
    'a' = 29; 'b' = 30; 'c' = 31; 'd' = 32; 'e' = 33; 'f' = 34; 'g' = 35; 'h' = 36; 'i' = 37;
    'j' = 38; 'k' = 39; 'l' = 40; 'm' = 41; 'n' = 42; 'o' = 43; 'p' = 44; 'q' = 45; 'r' = 46;
    's' = 47; 't' = 48; 'u' = 49; 'v' = 50; 'w' = 51; 'x' = 52; 'y' = 53; 'z' = 54;
    '0' = 7; '1' = 8; '2' = 9; '3' = 10; '4' = 11; '5' = 12; '6' = 13; '7' = 14; '8' = 15; '9' = 16;
    '.' = 56; ',' = 55; '@' = 77; '-' = 69; '+' = 81; '=' = 70; ';' = 74; '/' = 76; '\' = 73;
    '[' = 71; ']' = 72; ' ' = 62; '`' = 68; "'" = 75
}
$script:ShiftSymbolMap = @{
    ':' = 74; '_' = 69; '!' = 8; '"' = 75; '#' = 18; '$' = 11; '%' = 12; '&' = 14; '(' = 9;
    ')' = 10; '*' = 17; '<' = 55; '>' = 56; '?' = 76; '^' = 13; '~' = 68; '{' = 71; '}' = 72; '|' = 73
}
# 符号 → 按键名（日志用；密码尾字符只打印按键名，不打印明文）
$script:KeyNameMap = @{
    '.' = 'PERIOD'; ',' = 'COMMA'; '@' = 'AT'; '-' = 'MINUS'; '+' = 'PLUS'; '=' = 'EQUALS';
    ';' = 'SEMICOLON'; '/' = 'SLASH'; '\' = 'BACKSLASH'; '[' = 'LBRACKET'; ']' = 'RBRACKET';
    ' ' = 'SPACE'; '`' = 'GRAVE'; "'" = 'APOSTROPHE'; ':' = 'SHIFT+SEMICOLON'; '_' = 'SHIFT+MINUS';
    '!' = 'SHIFT+1'; '"' = 'SHIFT+APOSTROPHE'; '#' = 'SHIFT+3'; '$' = 'SHIFT+4'; '%' = 'SHIFT+5';
    '&' = 'SHIFT+7'; '(' = 'SHIFT+9'; ')' = 'SHIFT+0'; '*' = 'SHIFT+8'; '<' = 'SHIFT+COMMA';
    '>' = 'SHIFT+PERIOD'; '?' = 'SHIFT+SLASH'; '^' = 'SHIFT+6'; '~' = 'SHIFT+GRAVE';
    '{' = 'SHIFT+LBRACKET'; '}' = 'SHIFT+RBRACKET'; '|' = 'SHIFT+BACKSLASH'
}

function Get-KeyName {
    param([char]$C)
    $s = [string]$C
    if ($script:KeyNameMap.ContainsKey($s)) { return $script:KeyNameMap[$s] }
    return $null
}

function Get-CharKeySpec {
    <#
      单个字符 → 按键规格：
        @{ Kind='key';   Code=<int>; Show=<按键名> }   # 直接 keyevent
        @{ Kind='shift'; Code=<int>; Show=<按键名> }   # SHIFT+code（keycombination 59 code）
        $null                                          # 未收录字符（中文等）→ 调用方退单字符 input text
    #>
    param([char]$C)
    $s = [string]$C
    if ($script:ShiftSymbolMap.ContainsKey($s)) {
        return @{ Kind = 'shift'; Code = [int]$script:ShiftSymbolMap[$s]; Show = $script:KeyNameMap[$s] }
    }
    if ($s -cmatch '^[A-Z]$') {
        return @{ Kind = 'shift'; Code = [int]$script:KeyMap[$s.ToLowerInvariant()]; Show = ('SHIFT+' + $s) }
    }
    if ($script:KeyMap.ContainsKey($s.ToLowerInvariant())) {
        $code = [int]$script:KeyMap[$s.ToLowerInvariant()]
        $name = Get-KeyName $C
        if (-not $name) { $name = $s }
        return @{ Kind = 'key'; Code = $code; Show = $name }
    }
    return $null
}

function ConvertTo-TypePlan {
    <#
      字符串 → 有序操作计划（元素是哈希表，便于离线单测断言）：
        @{ Op='text';  Text='1qaz' ; Show='TEXT*4' }         # 连续字母数字段
        @{ Op='key';   Code=56     ; Show='PERIOD' }         # 单键
        @{ Op='shift'; Code=74     ; Show='SHIFT+SEMICOLON' }# SHIFT+键
      **硬规则**：Mode='text' 且文本含任何非字母数字字符 → 自动降级为 'segment'，
      即"含符号字段不会被整串 input text 注入"。
    #>
    param([string]$Text, [ValidateSet('keyseq', 'segment', 'text')][string]$Mode = 'keyseq')
    $ops = New-Object System.Collections.ArrayList
    if ($null -eq $Text) { $Text = '' }
    if ($Mode -eq 'text' -and $Text -match '[^A-Za-z0-9]') { $Mode = 'segment' }

    if ($Mode -eq 'text') {
        [void]$ops.Add(@{ Op = 'text'; Text = $Text; Show = ('TEXT*' + $Text.Length) })
        return , $ops
    }

    $run = ''
    foreach ($ch in $Text.ToCharArray()) {
        $s = [string]$ch
        $isAlnum = ($s -cmatch '^[A-Za-z0-9]$')
        if ($isAlnum -and $Mode -ne 'segment' -and $s -cnotmatch '^[A-Z]$') {
            $run += $s
            continue
        }
        if ($run) {
            [void]$ops.Add(@{ Op = 'text'; Text = $run; Show = ('TEXT*' + $run.Length) })
            $run = ''
        }
        $spec = Get-CharKeySpec -C $ch
        if (-not $spec) {
            # 未收录字符（中文/emoji 等）：只能单字符 input text
            [void]$ops.Add(@{ Op = 'text'; Text = $s; Show = 'TEXT1' })
            continue
        }
        if ($Mode -eq 'segment') {
            # keyevent 路线被 ROM 吞掉时的退路：符号退单字符 input text
            [void]$ops.Add(@{ Op = 'text'; Text = $s; Show = $spec.Show })
        } elseif ($spec.Kind -eq 'shift') {
            [void]$ops.Add(@{ Op = 'shift'; Code = [int]$spec.Code; Show = $spec.Show })
        } else {
            [void]$ops.Add(@{ Op = 'key'; Code = [int]$spec.Code; Show = $spec.Show })
        }
    }
    if ($run) { [void]$ops.Add(@{ Op = 'text'; Text = $run; Show = ('TEXT*' + $run.Length) }) }
    return , $ops
}

function Send-AdbKeyboardText {
    # ADBKeyboard 一次性置值：ADB_INPUT_B64 走 base64（免转义），失败退 ADB_INPUT_TEXT（仅无空白时）
    param([string]$Value)
    try {
        $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Value))
        $o = Invoke-AdbExclusive -AdbArgs @('shell', 'am', 'broadcast', '-a', 'ADB_INPUT_B64', '--es', 'msg', $b64)
        if ($o -match 'Broadcast completed') { return $true }
        Write-Step 'TYPE-WARN' ('ADB_INPUT_B64 -> ' + (Compress $o 120))
        if ($Value -notmatch '\s') {
            $o2 = Invoke-AdbExclusive -AdbArgs @('shell', 'am', 'broadcast', '-a', 'ADB_INPUT_TEXT', '--es', 'msg', (ConvertTo-AdbTextArg $Value))
            if ($o2 -match 'Broadcast completed') { return $true }
            Write-Step 'TYPE-WARN' ('ADB_INPUT_TEXT -> ' + (Compress $o2 120))
        }
    } catch {
        Write-Step 'TYPE-WARN' ('adbkeyboard 异常：' + $_.Exception.Message)
    }
    return $false
}

function Send-FieldText {
    <#
      按策略把值送进"当前焦点字段"（调用方已 tap + 清空）。
      返回实际生效的策略名（写日志/汇总用）。密码只打印长度与按键名，不打印明文。
    #>
    param([string]$Value, [string]$Field, [int]$Attempt = 1, [switch]$Secret)
    if ($DryRun) {
        $p = ConvertTo-TypePlan -Text $Value -Mode 'keyseq'
        Write-Dry ('填 ' + $Field + '：' + $p.Count + ' 个键入操作（字母数字段 input text，符号/大写逐键）')
        return 'dry'
    }
    $mode = $TypeStrategy
    if ($mode -eq 'auto') {
        if ($script:ImeAdbKeyboardActive) { $mode = 'adbkeyboard' }
        elseif ($Attempt -ge 3) { $mode = 'segment' }
        else { $mode = 'keyseq' }
    }
    if ($mode -eq 'adbkeyboard') {
        if (Send-AdbKeyboardText -Value $Value) {
            Write-Step 'TYPE' ("{0} <- ADBKeyboard broadcast（{1} 字符）" -f $Field, $Value.Length)
            [void]$script:TypePlanLog.Add(("{0}:adbkeyboard*{1}" -f $Field, $Value.Length))
            return 'adbkeyboard'
        }
        Write-Step 'TYPE-WARN' 'ADBKeyboard 未生效 → 退回逐键输入（keyseq）'
        $mode = 'keyseq'
    }
    if ($mode -eq 'keyseq' -and $Attempt -ge 3) { $mode = 'segment' }

    $plan = ConvertTo-TypePlan -Text $Value -Mode $mode
    $cmds = New-Object System.Collections.ArrayList
    foreach ($op in $plan) {
        switch ($op.Op) {
            'text' { [void]$cmds.Add('input text ' + (ConvertTo-AdbTextArg $op.Text)) }
            'key' { [void]$cmds.Add('input keyevent ' + $op.Code) }
            'shift' { [void]$cmds.Add('input keycombination 59 ' + $op.Code) }
        }
    }
    # 分块发送（单条 shell 命令不超过 20 个操作，避免设备端命令行过长）
    $chunk = 20
    $i = 0
    while ($i -lt $cmds.Count) {
        $end = [Math]::Min($i + $chunk, $cmds.Count) - 1
        $joined = ($cmds[$i..$end] -join '; ')
        [void](Invoke-AdbExclusive -AdbArgs @('shell', $joined))
        $i = $end + 1
        Start-Wait 120
    }
    $show = if ($Secret) { (($plan | ForEach-Object { $_.Show }) -join ',') } else { '(明文已注入)' }
    Write-Step 'TYPE' ("{0} <- {1} 字符 strategy={2} ops={3} 计划={4}" -f $Field, $Value.Length, $mode, $plan.Count, (Compress $show 220))
    [void]$script:TypePlanLog.Add(("{0}:{1}*{2}" -f $Field, $mode, $Value.Length))
    return $mode
}

function Clear-FocusedField {
    <#
      清空当前焦点字段（IT14：残留叠加会直接导致回读多字符）。
        · 第 1 次：KEYCODE_MOVE_END + 40×KEYCODE_DEL
        · 第 2 次起：先 CTRL+A 全选（keycombination 113 29）再 80/120×DEL
      一次 shell 循环清干净，避免每个 KEYCODE_DEL 一次 adb 往返。
    #>
    param([int]$Attempt = 1)
    if ($DryRun) { Write-Dry ('清空字段：MOVE_END + ' + $(if ($Attempt -le 1) { 40 } else { 'CTRL+A + ' + (80 * ($Attempt - 1)) }) + 'x KEYCODE_DEL'); return }
    [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END'))
    if ($Attempt -ge 2) {
        # CTRL_LEFT(113) + A(29)：全选后 DEL 一次即可清空，DEL 循环只做兜底
        [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input keycombination 113 29'))
        Start-Wait 120
    }
    $n = if ($Attempt -le 1) { 40 } else { 80 * ($Attempt - 1) }
    [void](Invoke-AdbExclusive -AdbArgs @('shell', ('for i in $(seq 1 ' + $n + '); do input keyevent 67; done')))
    Start-Wait 180
}


function Get-FieldTextStrict {
    # dump 一次并严格读回**指定字段**的 text（找不到字段 → 空串 + Node=$null）
    param([string]$Tag, [string]$NodeName)
    $d = Get-UiDump $Tag
    if (-not $d) { throw ("dump 失败（{0}），无法回读字段" -f $Tag) }
    $nodes = Get-UiNodes $d.Xml
    $H = if ($script:ScreenH -gt 0) { $script:ScreenH } else { 2400 }
    $f = Resolve-Fields -Nodes $nodes -ScreenH $H
    $node = switch ($NodeName) {
        'HostNode' { $f.HostNode }
        'UserNode' { $f.UserNode }
        'PassNode' { $f.PassNode }
        'PortNode' { $f.PortNode }
        default { $null }
    }
    return @{
        Dump = $d
        Nodes = $nodes
        Node = $node
        Text = $(if ($node) { $node.Text } else { '' })
        How = $f.How
    }
}

function Get-OrderedInputs {
    <#
      当前界面里所有「可输入框」，按 y 升序（= 表单里的先后次序）。
      第 17 窗真值 #4 的依据：中部触摸坐标与 dump bounds 偏移约 300px，**不能**按 dump 中心逐字段点，
      所以填值只用「第一个输入框点一次 + TAB 推进」，字段之间的先后必须从 dump 的 y 次序算出来。
    #>
    param($Nodes)
    $list = New-Object System.Collections.ArrayList
    foreach ($n in $Nodes) {
        if (-not (Test-IsInput $n)) { continue }
        [void]$list.Add($n)
    }
    return @($list | Sort-Object Y1, X1)
}

function Send-TabKey {
    # KEYEVENT_TAB(61)：把焦点推进到下一个输入框（第 17 窗真值：一律 TAB 顺序推进，不按坐标点）
    param([int]$Times = 1)
    for ($i = 1; $i -le $Times; $i++) {
        [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'keyevent', '61'))
        Start-Wait 150
    }
}

function Get-InputIndex {
    # 在 $Inputs 里定位某个节点（按 bounds 左上角身份），找不到返回 -1
    param($Inputs, $Node)
    if (-not $Node) { return -1 }
    for ($i = 0; $i -lt $Inputs.Count; $i++) {
        if ($Inputs[$i].X1 -eq $Node.X1 -and $Inputs[$i].Y1 -eq $Node.Y1) { return $i }
    }
    return -1
}

function Invoke-TabFillPass {
    <#
      一次完整的「TAB 推进填值」（取代旧的逐字段 tap->清空->输入->回读）：
        ① 只点**一次**：点第一个输入框（把焦点放进表单）；
        ② 之后每个字段一律 KEYEVENT_TAB(61) 推进；中间的端口框等停靠点由 TAB 自动越过；
        ③ 每个字段：清空 → 逐键/分段输入 → dump 回读（Resolve-Fields 定位，不依赖焦点）→ 不符原地重填；
        ④ 返回 @{ Ok; FailField; Reason; Tabs }，**不抛异常**（调用方决定是否 FAIL）。
      为什么不再逐字段 tap：第 17 窗真值 #4（点 dump 密码框中心 y=1684 实际聚焦的是用户名框）。
    #>
    param([int]$MaxRefill = 2, [string]$Phase = 'fill')

    $d0 = Get-UiDump ('tabfill-{0}-0' -f $Phase)
    if (-not $d0) { return @{ Ok = $false; FailField = 'dump'; Reason = 'TAB 填值前 dump 失败'; Tabs = 0 } }
    $nodes0 = Get-UiNodes $d0.Xml
    $H = if ($script:ScreenH -gt 0) { $script:ScreenH } else { 2400 }
    $f0 = Resolve-Fields -Nodes $nodes0 -ScreenH $H
    if (-not ($f0.HostNode -and $f0.UserNode -and $f0.PassNode)) {
        return @{ Ok = $false; FailField = 'layout'; Reason = ('找不到三字段（策略=' + $f0.How + '）'); Tabs = 0 }
    }
    $inputs = Get-OrderedInputs $nodes0
    if ($inputs.Count -lt 3) {
        return @{ Ok = $false; FailField = 'layout'; Reason = ('dump 里只有 {0} 个输入框，不足 3 个' -f $inputs.Count); Tabs = 0 }
    }

    # 计划：要打字的停靠点（host / 可选 port / username / password），按 y 次序排
    $plan = New-Object System.Collections.ArrayList
    foreach ($it in (Get-FieldSpecs)) {
        $n = switch ($it.NodeName) {
            'HostNode' { $f0.HostNode }
            'UserNode' { $f0.UserNode }
            'PassNode' { $f0.PassNode }
            default { $null }
        }
        [void]$plan.Add(@{
                Key = $it.Key; Alias = $it.Alias; Value = $it.Value; NodeName = $it.NodeName
                Secret = $it.Secret; Node = $n; Index = (Get-InputIndex -Inputs $inputs -Node $n)
            })
    }
    if ($Port -ne 3389 -and $f0.PortNode) {
        [void]$plan.Add(@{
                Key = 'port'; Alias = '端口'; Value = [string]$Port; NodeName = 'PortNode'
                Secret = $false; Node = $f0.PortNode; Index = (Get-InputIndex -Inputs $inputs -Node $f0.PortNode)
            })
    }
    $planArr = @($plan | Sort-Object { $_.Index })
    foreach ($p in $planArr) {
        if ($p.Index -lt 0) {
            return @{ Ok = $false; FailField = $p.Key; Reason = ('「' + $p.Alias + '」输入框不在 dump 的输入框序列里（算不出 TAB 次数）'); Tabs = 0 }
        }
    }

    # ① 唯一的那一次点击：第一个输入框（真机上就是「计算机 *」框）
    Tap-Node -Node $inputs[0] -What ($Phase + ':第一个输入框（唯一一次点击，之后全用 TAB）')
    $curIdx = 0
    $tabs = 0
    if ($planArr.Count -gt 0 -and $planArr[0].Index -gt 0) {
        Write-Step 'TABFILL-WARN' ('第一个输入框不是计划里的第一个字段（index=0 vs ' + $planArr[0].Index + '）→ 多按 TAB 对齐')
        Send-TabKey -Times $planArr[0].Index
        $tabs += $planArr[0].Index
        $curIdx = $planArr[0].Index
    }

    # ② 逐字段：清空 → 输入 → 回读 → 原地重填；字段之间用 TAB 推进
    foreach ($p in $planArr) {
        $need = $p.Index - $curIdx
        if ($need -gt 0) { Send-TabKey -Times $need; $tabs += $need; $curIdx = $p.Index }
        $attempts = $MaxRefill + 1
        $ok = $false
        $last = $null
        $hit = 0
        for ($a = 1; $a -le $attempts; $a++) {
            Clear-FocusedField -Attempt $a
            $strategy = Send-FieldText -Value $p.Value -Field $p.Key -Attempt $a -Secret:$p.Secret
            # 键盘若弹出会顶起 WebView → 立刻收掉（回读仍用 Resolve-Fields，不依赖坐标）
            if (Test-KeyboardShown) { [void](Hide-Keyboard) }
            $got = Get-FieldTextStrict -Tag ('tabread-{0}-{1}-a{2}' -f $Phase, $p.Key, $a) -NodeName $p.NodeName
            $c = Compare-FieldValue -Field $p.Key -Expected $p.Value -Actual $got.Text -Secret:$p.Secret -AllowMaskedPassword:$AllowMaskedPassword
            $tag = if ($c.Ok) { 'OK' } else { 'NG' }
            Write-Step 'VERIFY' ("{0} 第{1}/{2}次 strategy={3} 期望长度={4} 读回长度={5} 尾={6} => {7}（{8}）" -f $p.Key, $a, $attempts, $strategy, $c.LenExp, $c.LenAct, $c.Tail, $tag, $c.Note)
            if ($c.Ok -and -not $p.Secret) { Write-Step 'VERIFY' ("{0} 读回=" + $got.Text) }
            $last = $c
            if ($c.Ok) { $ok = $true; $hit = $a; break }
            if ($a -lt $attempts) {
                Write-Step 'REFILL' ("{0} 回读不一致（{1}）→ 原地清空重填（焦点未动），第 {2}/{3} 次" -f $p.Key, $c.Note, $a, $MaxRefill)
            }
        }
        if (-not $ok) {
            Write-Step 'FAIL' $last.Reason
            return @{ Ok = $false; FailField = $p.Key; Reason = $last.Reason; Tabs = $tabs }
        }
        Write-Step 'FILL-OK' ("{0} 第 {1} 次填值即通过（TAB 累计 {2} 次）" -f $p.Key, $hit, $tabs)
    }
    $script:FillPassCount++
    return @{ Ok = $true; FailField = ''; Reason = ''; Tabs = $tabs }
}

function Get-FieldSpecs {
    # 三字段的统一描述（Key/Alias/Value/NodeName/Secret），新流程共用一个真源
    return @(
        @{ Key = 'host'; Alias = '主机'; Value = $TargetHost; NodeName = 'HostNode'; Secret = $false },
        @{ Key = 'username'; Alias = '用户名'; Value = $UserName; NodeName = 'UserNode'; Secret = $false },
        @{ Key = 'password'; Alias = '密码'; Value = $Password; NodeName = 'PassNode'; Secret = $true }
    )
}

function Step-FillAllStrict {
    # 第 17 窗真值：填值一律「第一个输入框点一次 + KEYEVENT_TAB(61) 推进 + 逐字符回读」
    Write-Step 'STAGE' '7) 填三字段（唯一一次点击 + TAB 推进 + 含符号逐键输入 + 严格逐字符回读，最多重填 2 次）'
    $r = Invoke-TabFillPass -MaxRefill 2 -Phase 'fill'
    if (-not $r.Ok) {
        $script:FailReason = $r.Reason
        Write-Step 'FAIL' $script:FailReason
        throw $script:FailReason
    }
}

function Step-PreClickGate {
    <#
      点击前最后一次严格门禁：三字段**逐字符全等**才允许点「保存并连接」。
      不一致 → 用同一套 TAB 顺序重填一遍 → 复核 → 仍不一致 → RESULT=FAIL:FIELD_MISMATCH 并退出。
      （IT14 的尾点是"点击前后才出现/才被刷出"的，所以门禁必须紧贴点击。）
    #>
    Write-Step 'STAGE' '8a) 点击前严格门禁（三字段逐字符全等）'
    $bad = New-Object System.Collections.ArrayList
    foreach ($it in (Get-FieldSpecs)) {
        $got = Get-FieldTextStrict -Tag ('preclick-read-' + $it.Key) -NodeName $it.NodeName
        $c = Compare-FieldValue -Field $it.Key -Expected $it.Value -Actual $got.Text -Secret:$it.Secret -AllowMaskedPassword:$AllowMaskedPassword
        $tag = if ($c.Ok) { 'OK' } else { 'NG' }
        Write-Step 'GATE' ("{0} 期望长度={1} 读回长度={2} 尾={3} => {4}（{5}）" -f $it.Key, $c.LenExp, $c.LenAct, $c.Tail, $tag, $c.Note)
        if (-not $c.Ok) { [void]$bad.Add($it.Key) }
    }
    if ($bad.Count -eq 0) { Write-Step 'GATE' '三字段逐字符全等 → 放行点击'; return }

    Write-Step 'GATE-NG' ('点击前不一致：' + ($bad -join ',') + ' → 用 TAB 顺序重填一遍再复核')
    Step-FixFields -FieldKeys $bad
    foreach ($it in (Get-FieldSpecs)) {
        $got2 = Get-FieldTextStrict -Tag ('preclick-recheck-' + $it.Key) -NodeName $it.NodeName
        $c2 = Compare-FieldValue -Field $it.Key -Expected $it.Value -Actual $got2.Text -Secret:$it.Secret -AllowMaskedPassword:$AllowMaskedPassword
        $tag2 = if ($c2.Ok) { 'OK' } else { 'NG' }
        Write-Step 'GATE' ("{0} 复核 期望长度={1} 读回长度={2} => {3}（{4}）" -f $it.Key, $c2.LenExp, $c2.LenAct, $tag2, $c2.Note)
        if (-not $c2.Ok) {
            $script:FailReason = $c2.Reason
            Write-Step 'FAIL' $script:FailReason
            throw $script:FailReason
        }
    }
}

function Get-PageSignature {
    # 页面指纹：所有可见节点的 class/text/desc/bounds；用于判"点击后页面是否变化"
    param($Nodes)
    $sb = New-Object System.Text.StringBuilder
    foreach ($n in $Nodes) {
        if (-not $n.Ok) { continue }
        [void]$sb.Append(($n.Class -replace '^.*\.', '')).Append('|').Append($n.Text).Append('|').Append($n.Desc).Append('|')
        [void]$sb.Append("$($n.X1),$($n.Y1),$($n.X2),$($n.Y2)").Append("`n")
    }
    $text = $sb.ToString()
    $sha = New-Object System.Security.Cryptography.SHA1Managed
    $bytes = [Text.Encoding]::UTF8.GetBytes($text)
    $hash = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-', '').Substring(0, 12)
    return @{ Text = $text; Hash = $hash }
}


# =============================================================================
# 5. 截图（三级降级）
# =============================================================================
function Test-Screenshot {
    <#
      截图可用性校验（唯一实现；每层采集完都必须过这一关，不过就降级）。
      判据三条**全满足**才算可用：
        ① 文件存在；
        ② Length > MinBytes（默认 1024，挡 0 字节 / 只写了报错文本的半截图）；
        ③ 前 8 字节 == PNG magic 89 50 4E 47 0D 0A 1A 0A（挡被文本化/被 GDI 转换/别的格式）。
      返回 @{ Ok; Bytes; Png; Why; Skipped }，Why 给日志用（missing / bytes<=1024 / no-png-magic / ok）。
    #>
    param([string]$Path, [int]$MinBytes = 1024)
    $r = @{ Ok = $false; Bytes = 0; Png = $false; Why = ''; Skipped = $false }
    if (-not (Test-Path $Path)) { $r.Why = 'missing'; return $r }
    $len = (Get-Item $Path).Length
    $r.Bytes = $len
    $magic = $false
    if ($len -ge 8) {
        try {
            $fs = [IO.File]::OpenRead($Path)
            try {
                $b = New-Object byte[] 8
                $read = $fs.Read($b, 0, 8)
            } finally { $fs.Close() }
            if ($read -eq 8) {
                $magic = ($b[0] -eq 0x89 -and $b[1] -eq 0x50 -and $b[2] -eq 0x4E -and $b[3] -eq 0x47 -and
                          $b[4] -eq 0x0D -and $b[5] -eq 0x0A -and $b[6] -eq 0x1A -and $b[7] -eq 0x0A)
            }
        } catch { $magic = $false }
    }
    $r.Png = $magic
    if ($len -le $MinBytes) { $r.Why = ('bytes<={0}' -f $MinBytes); return $r }
    if (-not $magic) { $r.Why = 'no-png-magic'; return $r }
    $r.Ok = $true; $r.Why = 'ok'
    return $r
}

function Test-PngFile {
    # 旧名保留（只判"是不是可用截图"），内部走唯一实现 Test-Screenshot
    param([string]$Path)
    return ((Test-Screenshot -Path $Path).Ok)
}

function Get-ScreencapRemoteName {
    # 设备端落盘路径：按截图名生成，**每次先 rm 再 screencap**，绝不复用上一轮的文件
    param([string]$Name)
    $safe = ($Name -replace '[^A-Za-z0-9_\-]', '_')
    return ('/sdcard/cha-' + $safe + '.png')
}

function Save-ScreencapShellPull {
    <#
      层 1（默认最稳）：设备端编码落盘 → pull → 删设备文件。
        `adb shell screencap -p /sdcard/cha-<name>.png` → `adb pull` → `adb shell rm -f`
      为什么它比 exec-out 稳：编码/落盘都在设备侧完成，PC 侧只是一次文件传输，
      不受 adb 版本的 stdout 二进制处理差异、也不受 PowerShell 管道文本化影响。
      **先 rm 再 screencap**：否则 pull 可能取到上一轮残留的好图，把失败伪装成成功。
    #>
    param([string]$Path, [string]$Name)
    $remote = Get-ScreencapRemoteName -Name $Name
    # 一次 shell 往返里"先删残留再截屏"：少一次 adb 往返，也避免 pull 到上一轮的好图
    [void](Invoke-Adb @('shell', ('rm -f ' + $remote + '; screencap -p ' + $remote)))
    Start-Wait 200
    [void](Invoke-Adb @('pull', $remote, $Path))
    [void](Invoke-Adb @('shell', ('rm -f ' + $remote)))   # 成败都清，不占设备空间
    return (Test-Screenshot -Path $Path)
}

function Save-ScreencapExecOut {
    <#
      层 2：`adb exec-out screencap -p`，**二进制**写盘。
        · 用 Process API + RedirectStandardOutput 的 BaseStream.CopyTo 直写文件：
          stdout 字节流不过 PowerShell 字符串（`& $adb ... | Out-Null` / `| Set-Content`
          都会把二进制文本化，正是"0 字节 / 非 PNG"的来源之一）；
        · adb 形态决定启动器：.exe 直接起；.ps1（离线假 adb）用 `powershell -File` 起；
          .cmd/.bat 用 `cmd /c "… > 文件"`（字节流重定向，仍不经 PS 字符串）；其它形态跳过本层。
    #>
    param([string]$Path, [int]$TimeoutMs = 15000)
    $r = @{ Ok = $false; Bytes = 0; Png = $false; Why = ''; Skipped = $false }
    $adb = $script:AdbPath
    $adbArgs = '-s "' + $Serial + '" exec-out screencap -p'
    $file = $adb
    $useArgs = $adbArgs
    if ($adb -match '\.ps1$') {
        $file = 'powershell.exe'
        $useArgs = '-NoProfile -ExecutionPolicy Bypass -File "' + $adb + '" ' + $adbArgs
    } elseif ($adb -match '\.(cmd|bat)$') {
        # .cmd/.bat 只能由 cmd 起；`cmd /c "… > 文件"` 仍是**字节流重定向**（不经过 PS 字符串管道）
        $file = 'cmd.exe'
        $useArgs = '/c "' + ('"' + $adb + '" ' + $adbArgs + ' > "' + $Path + '"') + '"'
    } elseif ($adb -notmatch '\.(exe|com)$') {
        Write-Step 'SHOT-SKIP' ('exec-out 跳过：adb 既不是 .exe 也不是 .ps1/.cmd（' + $adb + '）→ 该层不可用')
        $r.Skipped = $true; $r.Why = 'launcher-unsupported'
        return $r
    }
    $viaCmdRedirect = ($file -eq 'cmd.exe')
    try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $file
        $psi.Arguments = $useArgs
        $psi.UseShellExecute = $false
        if ($viaCmdRedirect) {
            $psi.CreateNoWindow = $true
            $p = [System.Diagnostics.Process]::Start($psi)
            if (-not $p.WaitForExit($TimeoutMs)) {
                try { $p.Kill() } catch { }
                Write-Step 'SHOT-WARN' ('exec-out 超时 {0}ms → 已终止（防挂起）' -f $TimeoutMs)
            }
        } else {
            $psi.RedirectStandardOutput = $true
            $psi.RedirectStandardError = $true
            $psi.CreateNoWindow = $true
            $p = [System.Diagnostics.Process]::Start($psi)
            $fs = [IO.File]::Open($Path, [IO.FileMode]::Create, [IO.FileAccess]::Write)
            try { $p.StandardOutput.BaseStream.CopyTo($fs) } finally { $fs.Flush(); $fs.Close() }
            if (-not $p.WaitForExit($TimeoutMs)) {
                try { $p.Kill() } catch { }
                Write-Step 'SHOT-WARN' ('exec-out 超时 {0}ms → 已终止（防挂起）' -f $TimeoutMs)
            }
            $err = $p.StandardError.ReadToEnd()
            if ($err -and $err.Trim()) { Write-Step 'SHOT-WARN' ('exec-out stderr: ' + (Compress $err 120)) }
        }
    } catch {
        Write-Step 'SHOT-WARN' ('exec-out 异常: ' + $_.Exception.Message)
    }
    return (Test-Screenshot -Path $Path)
}

function Get-SurfaceFlingerDiag {
    # 截图失败时的排查线索（spec：adb shell dumpsys SurfaceFlinger --list | head）
    try {
        $o = Invoke-Adb @('shell', 'dumpsys SurfaceFlinger --list')
        $lines = @($o -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 10)
        if ($lines.Count -eq 0) { return @('(SurfaceFlinger --list 无输出)') }
        return $lines
    } catch { return @('(SurfaceFlinger --list 执行异常)') }
}

function Save-ScreencapDiag {
    <#
      采集链两层都失败时的留证（LEAD 2026-12-12 要求）：
        · dumpsys SurfaceFlinger --list 里与 easyrdp 相关的层
        · dumpsys window 的 mCurrentFocus（当前前台包名）
        · dumpsys power 的 mWakefulness（灭屏/Doze 会让 screencap 出 0 字节）
      三份都落盘到 dumps\，并把路径打回控制台，供事后复算。
    #>
    param([string]$Name)
    $sfPath = Join-Path $script:DumpDir ('screencap-diag-{0}-surfaceflinger.txt' -f $Name)
    $fcPath = Join-Path $script:DumpDir ('screencap-diag-{0}-focus.txt' -f $Name)
    $pwPath = Join-Path $script:DumpDir ('screencap-diag-{0}-power.txt' -f $Name)

    $sfRaw = Invoke-Adb @('shell', 'dumpsys SurfaceFlinger --list')
    $sfHit = @($sfRaw -split "`r?`n" | Where-Object { $_ -match '(?i)easyrdp' })
    $sfHead = @($sfRaw -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 12)
    $sfBody = New-Object System.Collections.ArrayList
    [void]$sfBody.Add('# dumpsys SurfaceFlinger --list | grep -i easyrdp')
    if ($sfHit.Count -eq 0) { [void]$sfBody.Add('(无 easyrdp 相关层)') } else { foreach ($l in $sfHit) { [void]$sfBody.Add($l.Trim()) } }
    [void]$sfBody.Add('')
    [void]$sfBody.Add('# 前 12 行原始输出')
    foreach ($l in $sfHead) { [void]$sfBody.Add($l.Trim()) }
    Write-EvidenceText -Path $sfPath -Text (($sfBody -join "`r`n") + "`r`n")

    $winRaw = Invoke-Adb @('shell', 'dumpsys window')
    $fcHit = @($winRaw -split "`r?`n" | Where-Object { $_ -match 'mCurrentFocus' } | Select-Object -First 4)
    $fcBody = New-Object System.Collections.ArrayList
    [void]$fcBody.Add('# dumpsys window | grep mCurrentFocus')
    if ($fcHit.Count -eq 0) { [void]$fcBody.Add('(无 mCurrentFocus 行)') } else { foreach ($l in $fcHit) { [void]$fcBody.Add($l.Trim()) } }
    Write-EvidenceText -Path $fcPath -Text (($fcBody -join "`r`n") + "`r`n")

    # dumpsys power | grep mWakefulness：灭屏/Doze 是 screenshots 0 字节的常见外部原因
    $pwRaw = Invoke-Adb @('shell', 'dumpsys power')
    $pwHit = @($pwRaw -split "`r?`n" | Where-Object { $_ -match 'mWakefulness|mScreenOn|Display Power' } | Select-Object -First 6)
    $pwBody = New-Object System.Collections.ArrayList
    [void]$pwBody.Add('# dumpsys power | grep mWakefulness')
    if ($pwHit.Count -eq 0) { [void]$pwBody.Add('(无 mWakefulness 行)') } else { foreach ($l in $pwHit) { [void]$pwBody.Add($l.Trim()) } }
    Write-EvidenceText -Path $pwPath -Text (($pwBody -join "`r`n") + "`r`n")

    [void]$script:Dumps.Add($sfPath)
    [void]$script:Dumps.Add($fcPath)
    [void]$script:Dumps.Add($pwPath)
    Write-Step 'SCREENCAP-DIAG' ('SurfaceFlinger -> ' + $sfPath)
    Write-Step 'SCREENCAP-DIAG' ('mCurrentFocus  -> ' + $fcPath)
    Write-Step 'SCREENCAP-DIAG' ('mWakefulness   -> ' + $pwPath)
    foreach ($l in $sfHit) { Write-Host ('    sf: ' + $l.Trim()) }
    foreach ($l in $fcHit) { Write-Host ('    focus: ' + $l.Trim()) }
    foreach ($l in $pwHit) { Write-Host ('    power: ' + $l.Trim()) }
    return @{ SurfaceFlinger = $sfPath; Focus = $fcPath; Power = $pwPath; EasyrdpLayers = $sfHit; FocusLines = $fcHit; PowerLines = $pwHit }
}

function Save-Screencap {
    <#
      截图采集链（2026-12-12 第 13 窗修复：IT12 起每窗 screencap 0 字节、shots=0）。
      顺序按"最稳优先"，**每层都过 Test-Screenshot 校验**，不合格自动降级：
        层 1 shell:    `adb shell screencap -p /sdcard/cha-<name>.png` → `adb pull` → `adb shell rm -f`
        层 2 exec-out: `adb exec-out screencap -p`（Process API 二进制写盘）
        层 3 全失败:   SCREENCAP_FAILED + SHOT-UNAVAILABLE + 落盘 SurfaceFlinger/mWakefulness；
                       **返回 Ok=$false 但绝不 throw**，流程继续，判据以 dump 为准（RESULT-META 带 shots=0）。
      每层尝试 -ScreencapRetries+1 次（默认 2 次），间隔 1s；每次尝试写一行
      `SHOT <name> bytes=<n> png=True/False via=<shell|exec-out> try=i/n`。
      串行化：进来先等 input/ime 互斥释放并静默 ≥SettleMs（默认 500ms），期间置 CaptureBusy 挡住输入。
    #>
    param([string]$Name, [int]$SettleMs = 500)
    $path = Join-Path $script:ShotDir ($Name + '.png')
    if ($DryRun) {
        Write-Dry ('截图 -> ' + $path + '（shell 落盘+pull → exec-out 二进制）')
        return @{ Ok = $false; Path = $path; Via = 'dry'; Bytes = 0 }
    }

    $attempts = [Math]::Max(1, $ScreencapRetries + 1)
    Wait-DeviceSettled -SettleMs $SettleMs
    $script:CaptureBusy = $true
    $via = ''
    $ok = $false
    $last = $null
    try {
        # 先删掉同名旧图：否则上一层/上一轮的残留好图可能被当成这一层的成功证据
        if (Test-Path $path) { Remove-Item $path -Force -ErrorAction SilentlyContinue }
        foreach ($layer in @('shell', 'exec-out')) {
            for ($i = 1; $i -le $attempts; $i++) {
                if ($layer -eq 'shell') { $r = Save-ScreencapShellPull -Path $path -Name $Name }
                else { $r = Save-ScreencapExecOut -Path $path }
                $last = $r
                Write-Step 'SHOT' ("{0} bytes={1} png={2} via={3} try={4}/{5}" -f $Name, $r.Bytes, $r.Png, $layer, $i, $attempts)
                if ($r.Skipped) { break }   # 该层在当前 adb 形态下不可用 → 不再重试，直接下一层
                if ($r.Ok) { $ok = $true; $via = $layer; break }
                if ($i -lt $attempts) {
                    Write-Step 'SHOT-RETRY' ("{0} via={1} 第 {2}/{3} 次不合格（{4} 字节，png={5}，原因={6}）→ 1s 后重试同层" -f $Name, $layer, $i, $attempts, $r.Bytes, $r.Png, $r.Why)
                    Start-Wait 1000
                } else {
                    Write-Step 'SHOT-FALLBACK' ("{0} via={1} 用尽 {2} 次（{3} 字节，png={4}，原因={5}）→ 降级到下一层" -f $Name, $layer, $attempts, $r.Bytes, $r.Png, $r.Why)
                }
            }
            if ($ok) { break }
        }
    } finally {
        $script:CaptureBusy = $false
    }

    if (-not $ok) {
        $script:ScreencapFailed = $true
        $len = if ($last) { $last.Bytes } else { 0 }
        $png = if ($last) { $last.Png } else { $false }
        Write-Step 'SCREENCAP_FAILED' ("{0} 采集链两层均失败（每层 {1} 次；末次 {2} 字节，png={3}）。继续流程，不中断。" -f $Name, $attempts, $len, $png)
        Write-Step 'SHOT-UNAVAILABLE' ("{0} 截图不可用 → 本轮判定仍以 dump 为准（RESULT-META 带 shots=0）" -f $Name)
        # 不合规残片（0 字节/非 PNG）不留在 shots\：坏图留在证据目录里会被当成"截图有效"
        if (Test-Path $path) {
            try { Remove-Item $path -Force -ErrorAction Stop; Write-Step 'SHOT-DISCARD' ('丢弃不合规残片 ' + $path) } catch { Write-Step 'SHOT-WARN' ('残片删除失败：' + $_.Exception.Message) }
        }
        try { [void](Save-ScreencapDiag -Name $Name) } catch { Write-Step 'SCREENCAP-DIAG-ERR' $_.Exception.Message }
        return @{ Ok = $false; Path = $path; Via = 'failed'; Bytes = $len }
    }
    $bytes = (Get-Item $path).Length
    [void]$script:Shots.Add($path)
    Write-Step 'SHOT-OK' ("{0} via={1} {2} 字节 -> {3}" -f $Name, $via, $bytes, $path)
    return @{ Ok = $true; Path = $path; Via = $via; Bytes = $bytes }
}

# =============================================================================
# 6. 校验（**唯一**比较实现；同一事实只留一个写入点）
# =============================================================================
function Get-SecretTailLabel {
    # 密码尾字符的"可诊断但不泄露"表示：字母数字 → *，符号 → 按键名（如 . → PERIOD）
    param([string]$Tail)
    if (-not $Tail) { return '(empty)' }
    $parts = New-Object System.Collections.ArrayList
    foreach ($ch in $Tail.ToCharArray()) {
        $s = [string]$ch
        if ($s -cmatch '^[A-Za-z0-9]$') { [void]$parts.Add('*'); continue }
        $spec = Get-CharKeySpec -C $ch
        if ($spec -and $spec.Show) { [void]$parts.Add($spec.Show) } else { [void]$parts.Add('?') }
    }
    return ($parts -join '|')
}

function Compare-FieldValue {
    <#
      期望值 vs 读回值 —— **逐字符全等**（IT14 教训：密码末尾多一个 '.' 曾按"长度+首尾"放行）。
      · 唯一放行条件：$Actual -ceq $Expected（区分大小写与长度）；
      · 长度相同但内容不同 → 也判 NG，并给出首个差异下标；
      · 掩码读回（•/●/·/*）无法逐字符核对 → 默认 NG（reason=tail=masked）；
        仅 -AllowMaskedPassword 且长度一致时放行（显式承担风险）；
      · 日志永不出现密码明文：尾字符只给按键名。
    #>
    param(
        [string]$Field = 'field',
        [string]$Expected = '',
        [string]$Actual = '',
        [switch]$Secret,
        [switch]$AllowMaskedPassword
    )
    if ($null -eq $Actual) { $Actual = '' }
    if ($null -eq $Expected) { $Expected = '' }
    $r = @{
        Ok = $false; Note = ''; Reason = ''; Masked = $false
        LenExp = $Expected.Length; LenAct = $Actual.Length
        Tail = ''; FirstDiff = -1; Field = $Field
    }
    $tailSrc = $Actual
    if ($tailSrc.Length -gt 2) { $tailSrc = $tailSrc.Substring($tailSrc.Length - 2) }
    $r.Tail = if ($Secret) { Get-SecretTailLabel $tailSrc } else { $tailSrc }

    $isMask = ($Actual.Length -gt 0 -and $Actual -match '^[\u2022\u25CF\u25CB\u00B7\*]+$')
    $r.Masked = $isMask

    if ($isMask) {
        if ($AllowMaskedPassword -and $Secret -and ($Expected.Length -eq $Actual.Length)) {
            $r.Ok = $true; $r.Note = '掩码读回 + 长度一致（-AllowMaskedPassword 显式放行）'
            return $r
        }
        $r.Note = '掩码读回，无法逐字符核对'
        $r.Reason = ("FIELD_MISMATCH:{0} expected={1} got={2} tail=masked" -f $Field, $Expected.Length, $Actual.Length)
        return $r
    }

    if ($Actual -ceq $Expected) { $r.Ok = $true; $r.Note = '逐字符全等'; return $r }

    $n = [Math]::Min($Expected.Length, $Actual.Length)
    for ($i = 0; $i -lt $n; $i++) {
        if ([int]$Actual[$i] -ne [int]$Expected[$i]) { $r.FirstDiff = $i; break }
    }
    if (($r.FirstDiff -lt 0) -and ($Expected.Length -ne $Actual.Length)) { $r.FirstDiff = $n }
    $r.Note = ("逐字符不一致 长度 {0}/{1} 首个差异@{2}" -f $Actual.Length, $Expected.Length, $r.FirstDiff)
    $r.Reason = ("FIELD_MISMATCH:{0} expected={1} got={2} tail={3}" -f $Field, $Expected.Length, $Actual.Length, $r.Tail)
    return $r
}

function Read-FieldValues {
    # dump 一次并从控件树读回三个字段当前值（找不到字段视为空）
    param([string]$Tag)
    $d = Get-UiDump $Tag
    if (-not $d) { throw 'dump 失败，无法读回字段值' }
    $nodes = Get-UiNodes $d.Xml
    $H = if ($script:ScreenH -gt 0) { $script:ScreenH } else { 2400 }
    $f = Resolve-Fields -Nodes $nodes -ScreenH $H
    return @{
        Dump = $d
        Nodes = $nodes
        Host = if ($f.HostNode) { $f.HostNode.Text } else { '' }
        User = if ($f.UserNode) { $f.UserNode.Text } else { '' }
        Pass = if ($f.PassNode) { $f.PassNode.Text } else { '' }
        HostNode = $f.HostNode
        UserNode = $f.UserNode
        PassNode = $f.PassNode
        How = $f.How
    }
}

# =============================================================================
# 7. 表单流程
# =============================================================================
function Find-Fab {
    param($Nodes)
    # FAB 是 text="＋" 的按钮；空态提示语不是 clickable，所以先按 clickable 过滤
    $byText = $Nodes | Where-Object {
        $_.Ok -and $_.Clickable -and ((Nrm $_.Text) -eq '＋' -or (Nrm $_.Text) -eq '+' -or (Nrm $_.Desc) -eq '＋')
    } | Select-Object -First 1
    if ($byText) { return $byText }
    return ($Nodes | Where-Object {
        $_.Ok -and $_.Clickable -and ((Nrm $_.Desc) -match '^(新建|新建连接|add|new)$' -or (Nrm $_.Text) -match '^(新建|新建连接|add)$')
    } | Select-Object -First 1)
}

function Get-SaveCandidates {
    <#
      所有「保存并连接」节点，按 Y1 升序（表单里从上到下）。
      必须命中「保存并连接」；绝不能落到相邻的「保存」（只保存不进画布）。
      第 17 窗真值：表单有**两个**「保存并连接」——顶部兜底（bounds=[48,540][1104,684]，doSave(true)）
      与底部按钮（dump 报 [591,2184][1104,2256]，被 uiautomator 裁过）。这里只按 Y 排序，
      **不做任何"是否贴底/被压扁"的判断**（见文件头「判据禁区」与 verification\cha-run-it17\）。
    #>
    param($Nodes)
    $list = New-Object System.Collections.ArrayList
    foreach ($n in $Nodes) {
        if (-not $n.Ok -or -not $n.Clickable) { continue }
        $t = Nrm $n.Text
        $d = Nrm $n.Desc
        if ($t -eq '保存并连接' -or $d -eq '保存并连接') { [void]$list.Add($n); continue }
        if ($t -and $t.Contains('保存并连接')) { [void]$list.Add($n); continue }
        if ($d -and $d.Contains('保存并连接')) { [void]$list.Add($n); continue }
        if ($t -eq 'saveandconnect' -or $t -eq 'connect') { [void]$list.Add($n) }
    }
    return @($list | Sort-Object Y1, X1)
}

function Select-TopSaveButton {
    # 顶部兜底：Y2 < -TopSaveMaxY2（默认 800）的第一个「保存并连接」；没有就返回 $null
    param($Nodes, [int]$MaxY2 = 800)
    $c = Get-SaveCandidates $Nodes
    foreach ($n in $c) { if ($n.Y2 -lt $MaxY2) { return $n } }
    return $null
}

function Select-BottomSaveButton {
    # 底部回退：Y2 最大的那个「保存并连接」（不判断是否贴底，只取最下面的）
    param($Nodes)
    $c = Get-SaveCandidates $Nodes
    if ($c.Count -eq 0) { return $null }
    return ($c | Sort-Object Y2 -Descending | Select-Object -First 1)
}

function Format-Btn {
    # 日志用：一个按钮的文本 + bounds + 点击中心
    param($Node)
    if (-not $Node) { return '(无)' }
    return ('「{0}」bounds=[{1},{2}][{3},{4}] tap=({5},{6})' -f $Node.Text, $Node.X1, $Node.Y1, $Node.X2, $Node.Y2, $Node.CX, $Node.CY)
}

function Step-Launch {
    Write-Step 'STAGE' '5) 启动 APP'
    if ($DryRun) { Write-Dry ('am start -W -n ' + $Package + '/.MainActivity'); return }
    $o = Invoke-Adb @('shell', 'am', 'start', '-W', '-n', ($Package + '/.MainActivity'))
    Write-Step 'LAUNCH' (Compress ($o -replace '\s+', ' ') 200)
    if ($o -match 'Error|does not exist') {
        Write-Step 'LAUNCH' '显式 Activity 启动失败，改用 LAUNCHER intent'
        [void](Invoke-Adb @('shell', 'monkey', '-p', $Package, '-c', 'android.intent.category.LAUNCHER', '1'))
    }
    Start-Wait 2000

    # 等到首页（FAB 出现）才算启动完成
    $deadline = (Get-Date).AddSeconds(15)
    while ((Get-Date) -lt $deadline) {
        $d = Get-UiDump 'launch-home'
        if ($d) {
            $nodes = Get-UiNodes $d.Xml
            $fab = Find-Fab $nodes
            if ($fab) { Write-Step 'LAUNCH' '首页就绪（FAB 可见）'; return @{ Dump = $d; Nodes = $nodes; Fab = $fab } }
        }
        Start-Wait 800
    }
    $last = Get-UiDump 'launch-home-timeout'
    Fail-Screen '启动后 15s 内没找到 FAB（首页未就绪）' $last
}

function Step-OpenForm {
    param($HomePage)
    Write-Step 'STAGE' '6) 新建连接（FAB）'
    Tap-Node -Node $HomePage.Fab -What 'FAB(＋)'

    $deadline = (Get-Date).AddSeconds(12)
    while ((Get-Date) -lt $deadline) {
        $d = Get-UiDump 'form-page'
        if ($d) {
            $nodes = Get-UiNodes $d.Xml
            $H = if ($script:ScreenH -gt 0) { $script:ScreenH } else { 2400 }
            $f = Resolve-Fields -Nodes $nodes -ScreenH $H
            if ($f.HostNode -and $f.UserNode) {
                Write-Step 'FORM' ("表单就绪（策略：" + $f.How + "）")
                return @{ Dump = $d; Nodes = $nodes; Fields = $f }
            }
        }
        Start-Wait 700
    }
    $last = Get-UiDump 'form-timeout'
    Fail-Screen '点 FAB 后 12s 内没定位到「主机/用户名」输入框' $last
}

function Step-FixFields {
    <#
      修复字段（点击前门禁 NG / 定点修复用）：走**同一套 TAB 顺序填值**再回读，
      不再按 dump 中心逐字段点（第 17 窗真值 #4：中部坐标与 dump bounds 偏移约 300px）。
      -FieldKeys 只用于日志说明"为什么重填"，实际执行的是完整一遍（host → [port] → user → pass）。
    #>
    param([string[]]$FieldKeys = @('password'))
    Write-Step 'STAGE' ('7b) 修复字段（TAB 顺序重填一遍；触发字段：' + ($FieldKeys -join ',') + '）')
    $r = Invoke-TabFillPass -MaxRefill 2 -Phase 'fix'
    if (-not $r.Ok) {
        $script:FailReason = $r.Reason
        Write-Step 'FAIL' $script:FailReason
        throw $script:FailReason
    }
}

function Show-TextNodes {
    # 打印当前页前 N 个文本节点（写 session.log + 控制台）：区分"点没生效"与"会话建立失败"
    param($Nodes, [int]$Max = 20, [string]$Why = '')
    $lines = New-Object System.Collections.ArrayList
    $i = 0
    foreach ($n in $Nodes) {
        if (-not $n.Ok) { continue }
        $t = if ($n.Text) { $n.Text } else { $n.Desc }
        if (-not $t) { continue }
        $i++
        $c = ($n.Class -replace '^.*\.', '')
        [void]$lines.Add(("  #{0,-2} {1,-16} [{2},{3}][{4},{5}] {6}" -f $i, $c, $n.X1, $n.Y1, $n.X2, $n.Y2, (Compress $t 60)))
        if ($i -ge $Max) { break }
    }
    if ($lines.Count -eq 0) { [void]$lines.Add('  （没有可见文本节点）') }
    Write-Step 'TEXT-NODES' ("当前页前 {0} 个文本节点（{1}）" -f $i, $Why)
    foreach ($l in $lines) { Write-Host $l; if ($script:LogFile) { try { [IO.File]::AppendAllText($script:LogFile, $l + "`r`n", (New-Object System.Text.UTF8Encoding($false))) } catch { } } }
}

function Get-ForegroundFocus {
    <#
      当前前台窗口（dumpsys window 的 mCurrentFocus 行）。点系统权限框的「允许」之前**必须**先确认前台
      是 permissioncontroller —— 否则就是在一个未知界面上盲点（第 15 窗教训：别人的权限框被当成我们的）。
    #>
    if ($DryRun) { return '' }
    $o = Invoke-Adb @('shell', 'dumpsys', 'window')
    $m = [regex]::Match($o, 'mCurrentFocus=([^\r\n]+)')
    if ($m.Success) { return $m.Groups[1].Value.Trim() }
    return ''
}

function Tap-PermissionAllow {
    <#
      点本包通知权限框的「允许」（用 dump 里该按钮的 bounds 中心）。
      点前断言前台包含 permissioncontroller；不满足就不点，只写 PERM-WARN（宁可超时也不盲点）。
      点成后写一行 PERM_DIALOG（自测与真机报告都按这一行取证）：
        PERM_DIALOG owner=<本包> tapped=允许 pkg=<弹窗包> bounds=[..] center=(x,y) fg=permissioncontroller
    #>
    param($Dlg, [string]$Phase = '')
    if (-not $Dlg -or -not $Dlg.Allow) { return $false }
    $btn = $Dlg.Allow
    $fg = Get-ForegroundFocus
    if ($fg -notmatch '(?i)permissioncontroller') {
        Write-Step 'PERM-WARN' ("前台不含 permissioncontroller（mCurrentFocus={0}）→ 不点「允许」（避免盲点）" -f (Compress $fg 140))
        return $false
    }
    $ownerPkg = if ($Dlg.Ours) { $Package } else { $Dlg.Pkg }
    Write-Step 'PERM_DIALOG' ("owner={0} tapped=允许 pkg={1} bounds=[{2},{3}][{4},{5}] center=({6},{7}) fg=permissioncontroller phase={8}" -f $ownerPkg, $Dlg.Pkg, $btn.X1, $btn.Y1, $btn.X2, $btn.Y2, $btn.CX, $btn.CY, $Phase)
    [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'tap', "$($btn.CX)", "$($btn.CY)"))
    Start-Wait 800
    $script:PermDialogTapped++
    return $true
}

function Step-EnterPhase {
    <#
      一段「等进画布」的轮询（第 17 窗真值驱动的三段式 3s / 20s / 15s）：
        ① 画布特征（fps= / st=）→ 打 CANVAS_ENTERED，返回 Kind='canvas'；
        ② **本包**权限框（Get-DialogOwner.Ours：包名=本包 或 文案含 EasyRDP）：
             -StopOnPermDialog 时立即返回 Kind='perm-dialog'（由调用方点「允许」并另起 20s 等待）；
             否则就地点「允许」后继续轮询；
        ③ 外来权限框 → WARN、不点（那等于替别的应用授权），继续轮询；
        ④ 都没有 → 本段超时，返回 Kind='timeout'。
      上限：墙钟 -TimeoutSec；离线自测用 -MaxRounds 卡轮数（配合 CHA_SLEEP_MS=0 秒级跑完）。
    #>
    param([string]$Phase, [int]$TimeoutSec, [int]$MaxRounds = 0, [switch]$StopOnPermDialog)
    $roundsTxt = if ($MaxRounds -gt 0) { [string]$MaxRounds } else { '不限' }
    $permTxt = if ($StopOnPermDialog) { '见本包权限框即返回' } else { '见本包权限框就点允许并继续' }
    $fastTxt = if ($script:SleepOverrideMs -eq 0) { '（等待已注入 0ms）' } else { '' }
    Write-Step 'WAIT-CANVAS' ("phase={0} <= {1}s 最多 {2} 轮（{3}）{4}" -f $Phase, $TimeoutSec, $roundsTxt, $permTxt, $fastTxt)
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $i = 0
    while ($true) {
        if ($TimeoutSec -gt 0 -and $sw.Elapsed.TotalSeconds -ge $TimeoutSec) { break }
        if ($MaxRounds -gt 0 -and $i -ge $MaxRounds) { break }
        $i++
        $d = Get-UiDump ('enter-{0}-{1}' -f $Phase, $i)
        if (-not $d) { Start-Wait 1200; continue }
        $nodes = Get-UiNodes $d.Xml
        $script:LastEnterDump = $d.Path
        $sig = Test-CanvasSignature $nodes
        if ($sig) {
            Write-Step 'CANVAS_ENTERED' ("phase={0} how=overlay rounds={1} line={2}" -f $Phase, $i, (Compress $sig.Line 160))
            Write-Step 'CANVAS' ("命中（overlay）：" + (Compress $sig.Line 160))
            return @{ Kind = 'canvas'; How = $sig.How; Line = $sig.Line; Dump = $d; Nodes = $nodes; Rounds = $i }
        }
        $dlg = Get-DialogOwner $nodes
        if ($dlg) {
            if ($dlg.Ours) {
                $script:PermDialogSeen++
                Write-Step 'PERM_DIALOG_SEEN' ("owner={0} pkg={1} phase={2} rounds={3} 文案：{4}" -f $Package, $dlg.Pkg, $Phase, $i, $dlg.Texts)
                if ($StopOnPermDialog) {
                    return @{ Kind = 'perm-dialog'; Dlg = $dlg; Dump = $d; Nodes = $nodes; Rounds = $i }
                }
                [void](Tap-PermissionAllow -Dlg $dlg -Phase $Phase)
                Start-Wait 900
                continue
            }
            $script:ForeignDialogHits++
            [void]$script:ForeignDialogs.Add($dlg.Pkg)
            Write-Step 'WARN:E3_FOREIGN_DIALOG' ('package=' + $dlg.Pkg + '（不是本应用弹窗 → 不点它的「允许」，继续流程；第 ' + $script:ForeignDialogHits + ' 次；文案：' + $dlg.Texts + '）')
            Start-Wait 2000
            continue
        }
        if (Test-BackToList $nodes) {
            Write-Step 'WARN:BACK_TO_LIST' ("phase={0} 表单被打断后退回会话列表（不再直接判 FAIL，按现场继续判）" -f $Phase)
        }
        $ttl = Test-CanvasTitleOnly $nodes
        if ($ttl) {
            Write-Step 'CANVAS_ENTERED' ("phase={0} how=title rounds={1}" -f $Phase, $i)
            Write-Step 'CANVAS' ("命中（会话名，浮层未读到）：" + $TargetHost)
            return @{ Kind = 'canvas'; How = $ttl.How; Line = ''; Dump = $d; Nodes = $nodes; Rounds = $i }
        }
        Start-Wait 1500
    }
    return @{ Kind = 'timeout'; Rounds = $i; Dump = $null; Nodes = $null }
}

function Invoke-PermissionThenCanvas {
    # 已点「允许」→ 另起 -PermPollSec 一段等画布；点不成（前台断言不满足）返回 $null
    param($Dlg, [string]$Phase)
    if (-not (Tap-PermissionAllow -Dlg $Dlg -Phase $Phase)) { return $null }
    Write-Step 'PERM-WAIT' ("已点「允许」→ 轮询 {0}s 等画布（第 17 窗真值：点允许后 2s 内进画布）" -f $PermPollSec)
    $r = Step-EnterPhase -Phase ('post-perm-' + $Phase) -TimeoutSec $PermPollSec -MaxRounds $MaxPollRounds
    if ($r.Kind -eq 'canvas') { return $r }
    return $null
}

function Step-SubmitAndEnter {
    <#
      连接流程（第 17 窗真值）：
        ① 收键盘 → dump 找「保存并连接」；只有**完全没有**该按钮时才上滑兜底；
        ② 点击前严格门禁（三字段逐字符全等）；
        ③ 优先点**顶部兜底按钮**（Y2 < -TopSaveMaxY2）→ 轮询 -FirstPollSec(3s)：
             画布 → 进；本包权限框 → 点「允许」→ 再轮询 -PermPollSec(20s)；
        ④ 3s 内既无画布也无本包权限框 → 回退点**底部按钮**（dump 中心坐标；bounds 可能被 uiautomator
           裁过，点不动就按事实报）→ 再等 -BottomPollSec(15s)；
        ⑤ 判定：点了允许仍未进画布 → PERMISSION_DENIED；无画布+无本包权限框+按钮都点过 → CANVAS_TIMEOUT。
    #>
    Write-Step 'STAGE' '8) 收键盘 → 找「保存并连接」→ 优先顶部兜底按钮 → 权限框点允许 → 进画布'
    [void](Hide-Keyboard)

    $d = $null
    $nodes = $null
    $top = $null
    $bottom = $null
    for ($i = 1; $i -le 4; $i++) {
        $d = Get-UiDump ('save-scan-' + $i)
        if (-not $d) { throw '找「保存并连接」时 dump 失败' }
        $nodes = Get-UiNodes $d.Xml
        $top = Select-TopSaveButton -Nodes $nodes -MaxY2 $TopSaveMaxY2
        $bottom = Select-BottomSaveButton -Nodes $nodes
        if ($top -or $bottom) {
            Write-Step 'SAVE-BTN' ("第 {0} 次 dump：顶部兜底={1} / 底部={2}" -f $i, (Format-Btn $top), (Format-Btn $bottom))
            break
        }
        if ($DryRun) { break }
        $cx = [int]($script:ScreenW * 0.5)
        $y1 = [int]($script:ScreenH * 0.75)
        $y2 = [int]($script:ScreenH * 0.35)
        Write-Step 'SWIPE' ("dump 里没有「保存并连接」→ 上滑 {0},{1} -> {2},{3}" -f $cx, $y1, $cx, $y2)
        [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'swipe', "$cx", "$y1", "$cx", "$y2", '300'))
        Start-Wait 600
    }
    if (-not $top -and -not $bottom) {
        $d = Get-UiDump 'save-notfound'
        Fail-Screen '滑动 4 次后 dump 里仍没有「保存并连接」按钮' $d
    }

    # 点击前严格门禁：紧贴点击再核一次三字段（IT14 的尾点是"点击前后才出现/才被 a11y 刷出"）
    if (-not $DryRun) { Step-PreClickGate }

    $sigPre = Get-PageSignature $nodes
    $script:PreClickDump = $d.Path
    $firstBtn = if ($top) { $top } else { $bottom }
    Write-Step 'CLICK-PRE' ("dump={0} 节点数={1} 签名={2} 首个目标={3}" -f $d.Path, $nodes.Count, $sigPre.Hash, (Format-Btn $firstBtn))
    Write-Step 'CLICK-PRIORITY' ("优先级：顶部兜底（Y2 < {0}）→ 底部按钮；本次顶部={1}" -f $TopSaveMaxY2, $(if ($top) { '有' } else { '无（直接点底部）' }))

    $canvas = $null
    $postDump = $null
    $postNodes = $null

    # ① 顶部兜底按钮
    if ($top) {
        Tap-Node -Node $top -What '保存并连接(顶部兜底)'
        $script:TopBtnClicked = $true
        [void]$script:SubmitAttempts.Add('top')
        Start-Wait 700
        $r = Step-EnterPhase -Phase 'top' -TimeoutSec $FirstPollSec -MaxRounds $MaxPollRounds -StopOnPermDialog
        if ($r.Kind -eq 'canvas') { $canvas = $r }
        elseif ($r.Kind -eq 'perm-dialog') {
            $canvas = Invoke-PermissionThenCanvas -Dlg $r.Dlg -Phase 'top'
        }
        $postDump = $r.Dump
        $postNodes = $r.Nodes
    }

    # ② 回退：底部按钮（本轮已点过「允许」时按"等 20s 仍无画布"处理，不再盲点）
    if (-not $canvas -and $script:PermDialogSeen -eq 0) {
        if ($bottom) {
            if ($top) {
                Write-Step 'CLICK-FALLBACK' ("顶部阶段 {0}s 内既无画布也无本包权限框 → 回退点底部按钮（dump 中心坐标；bounds 可能被 uiautomator 裁过，点不动就按事实报）" -f $FirstPollSec)
            }
            Tap-Node -Node $bottom -What '保存并连接(底部)'
            $script:BottomBtnClicked = $true
            [void]$script:SubmitAttempts.Add('bottom')
            Start-Wait 700
            $r2 = Step-EnterPhase -Phase 'bottom' -TimeoutSec $BottomPollSec -MaxRounds $MaxPollRounds -StopOnPermDialog
            if ($r2.Kind -eq 'canvas') { $canvas = $r2 }
            elseif ($r2.Kind -eq 'perm-dialog') {
                $canvas = Invoke-PermissionThenCanvas -Dlg $r2.Dlg -Phase 'bottom'
            }
            if (-not $postNodes) { $postDump = $r2.Dump; $postNodes = $r2.Nodes }
        } else {
            Write-Step 'SAVE-BTN' 'dump 里只有顶部兜底按钮，没有可回退的第二个「保存并连接」'
        }
    }

    # 点击前后签名（区分「没点中」与「点了没反应」）
    if ($postNodes) {
        $sigPost = Get-PageSignature $postNodes
        $script:PostClickDump = if ($postDump) { $postDump.Path } else { $script:LastEnterDump }
        $changed = (($sigPost.Hash -ne $sigPre.Hash) -or $canvas)
        Write-Step 'CLICK-POST' ("dump={0} 节点数={1} 签名={2} 变化={3}" -f $script:PostClickDump, $postNodes.Count, $sigPost.Hash, $(if ($changed) { 'YES' } else { 'NO' }))
        $sigState = if ($changed) { '不同' } else { '相同' }
        $sigNote = if ($changed) { '点击前后 dump 编号 + 签名；不同=点了有反应（权限框/画布），仍没进画布则是会话侧问题' } else { '点击前后 dump 编号 + 签名；相同=没点中（页面零变化）' }
        $sigLine = ('pre={0}#{1} post={2}#{3} 签名={4}（{5}）' -f (Split-Path $script:PreClickDump -Leaf), $sigPre.Hash, (Split-Path $script:PostClickDump -Leaf), $sigPost.Hash, $sigState, $sigNote)
        $script:LastClickSig = $sigLine
        Write-Step 'CLICK-SIG' $sigLine
        if (-not $changed) {
            Write-Step 'CLICK-NO-EFFECT' '点击后页面无变化：疑似点击未触发按钮 JS（不是"会话建立失败"）'
            Show-TextNodes -Nodes $postNodes -Max 20 -Why '点击后页面无变化'
            $script:ClickNoEffect = $true
        }
    }

    if ($canvas) {
        $script:CanvasHitHow = $canvas.How
        Write-Step 'CANVAS_ENTERED' ("进入画布 how={0}；顶部={1} 底部={2} 权限框(seen/tapped)={3}/{4}" -f $canvas.How, $script:TopBtnClicked, $script:BottomBtnClicked, $script:PermDialogSeen, $script:PermDialogTapped)
        return $canvas
    }

    # ⑤ 失败口径（第 17 窗真值 / 本次修复的判定要求）
    $attemptsTxt = (@($script:SubmitAttempts) -join '+')
    if ($script:PermDialogTapped -gt 0) {
        throw ('PERMISSION_DENIED: 已点本包权限框的「允许」（{0} 次）但 {1}s 内仍未进画布（attempts={2}）' -f $script:PermDialogTapped, $PermPollSec, $attemptsTxt)
    }
    if ($script:PermDialogSeen -gt 0) {
        throw ('PERM_UNHANDLED: 出现本包权限框 {0} 次但没点成「允许」（前台断言不满足）→ 无画布（attempts={1}）' -f $script:PermDialogSeen, $attemptsTxt)
    }
    if (@($script:SubmitAttempts).Count -lt 1) {
        throw 'SUBMIT_NOT_ATTEMPTED: 没有任何按钮被点到，无法判定（不报 CANVAS_TIMEOUT）'
    }
    throw ('CANVAS_TIMEOUT: 无画布 + 无本包权限框 + 已点过按钮（attempts={0}；顶部={1} 底部={2}）后仍未进画布' -f $attemptsTxt, $script:TopBtnClicked, $script:BottomBtnClicked)
}

# =============================================================================
# 8. 画布
# =============================================================================
function Get-OverlayLine {
    # 浮层首行：fill=…% pull#… frames=… fps=… st=…（canvas.js 的诊断浮层）
    param($Nodes)
    $best = $null
    foreach ($n in $Nodes) {
        foreach ($t in @($n.Text, $n.Desc)) {
            if (-not $t) { continue }
            if ($t -notmatch 'fps=|st=') { continue }
            if (-not $best -or $t.Length -gt $best.Length) { $best = $t }
        }
    }
    return $best
}

function Test-CanvasSignature {
    param($Nodes)
    $o = Get-OverlayLine $Nodes
    if ($o) { return @{ How = 'overlay'; Line = $o } }
    return $null
}

function Test-CanvasTitleOnly {
    # 浮层没读到时的弱判据：dump 里出现会话名（默认=主机名）且表单「保存并连接」已消失
    param($Nodes)
    $hasHost = @($Nodes | Where-Object { $_.Ok -and ((Nrm $_.Text) -eq (Nrm $TargetHost) -or (Nrm $_.Text).Contains((Nrm $TargetHost))) }).Count -gt 0
    $hasSave = @($Nodes | Where-Object { $_.Ok -and (Nrm $_.Text).Contains('保存并连接') }).Count -gt 0
    if ($hasHost -and -not $hasSave) { return @{ How = 'title'; Line = '' } }
    return $null
}

function Find-PermissionAllow {
    # 首启「保存并连接」会被系统通知权限弹窗打断（app.js E-3），弹窗挡路就点允许
    param($Nodes)
    if (-not $Nodes) { return $null }
    return ($Nodes | Where-Object {
        $_.Ok -and $_.Clickable -and @('允许', '允许通知', 'allow', 'alwaysallow') -contains (Nrm $_.Text)
    } | Select-Object -First 1)
}

function Get-DialogOwner {
    <#
      权限弹窗**归属判定**（第 15 窗缺陷修复）。
      缺陷现场：appops 已是 ignore，却弹出 `package="com.android.permissioncontroller"`、
      文案「是否允许“Jmail 捷妹儿”发送通知？」——那是**别的应用**（Jmail）的通知权限框盖在我们上面；
      旧实现只看"有「允许」按钮"，就把弹窗判成"我们的 E-3 回归"，把别人的弹窗记成我们的缺陷。
      判据（必须同时取到"弹出层所属包名 / 文案"再判定）：
        · 弹窗节点 package == 本应用包名，或文案含 "EasyRDP" → 我们的；
        · 其它包名 → 外来弹窗（记 WARN:E3_FOREIGN_DIALOG，继续流程，**不判 FAIL**）。
      返回 @{ Allow; Pkg; Ours; Texts }；没有权限框（无「允许」按钮）返回 $null。
    #>
    param($Nodes)
    if (-not $Nodes) { return $null }
    $allow = Find-PermissionAllow $Nodes
    if (-not $allow) { return $null }

    # 弹出层包名：优先「允许」按钮自身所属包；取不到则退化为出现次数最多的包名
    $pkg = ''
    if ($allow.Pkg) { $pkg = [string]$allow.Pkg }
    else {
        $pkgs = @($Nodes | Where-Object { $_.Ok -and $_.Pkg } | ForEach-Object { [string]$_.Pkg })
        if ($pkgs.Count -gt 0) { $pkg = ($pkgs | Group-Object | Sort-Object Count -Descending | Select-Object -First 1).Name }
    }

    $texts = (@($Nodes | Where-Object { $_.Ok } | ForEach-Object { ([string]$_.Text + ' ' + [string]$_.Desc) }) -join ' ')
    # -match 默认不区分大小写：'EasyRDP' / 'easyrdp' 都命中
    $ours = ($pkg -eq $Package) -or ($texts -match 'EasyRDP')
    return @{ Allow = $allow; Pkg = $pkg; Ours = $ours; Texts = (Compress $texts 180) }
}

function Test-BackToList {
    # E-3 反例：被权限弹窗打断后退回会话列表（FAB/空态文案回来了）
    param($Nodes)
    if (-not $Nodes) { return $false }
    $fab = Find-Fab $Nodes
    if ($fab) { return $true }
    $empty = @($Nodes | Where-Object {
        $_.Ok -and ((Nrm $_.Text).Contains('暂无连接') -or (Nrm $_.Text).Contains('新建第一个连接'))
    })
    return ($empty.Count -gt 0)
}

function Get-E3ModeResolved {
    # -E3Mode 优先；兼容旧参数 -EnsureNoNotifPerm（$true→deny，$false→skip）
    if ($null -ne $EnsureNoNotifPerm) {
        $m = if ([bool]$EnsureNoNotifPerm) { 'deny' } else { 'skip' }
        Write-Step 'E3' ('兼容旧参数 -EnsureNoNotifPerm=' + [bool]$EnsureNoNotifPerm + ' → 等价 E3Mode=' + $m)
        return $m
    }
    return $E3Mode
}

function Step-E3Precondition {
    <#
      E-3 两种态都要能测（-E3Mode allow|deny|skip，默认 allow）：
        · allow：pm grant ... POST_NOTIFICATIONS + appops set ... POST_NOTIFICATION allow
                 → 期望点「保存并连接」后要么直接进画布、要么弹本包权限框（点允许后 2s 内进画布）；
        · deny ：pm revoke ... + appops set ... POST_NOTIFICATION ignore
                 → **预期仍能进画布**（无通知权限不应挡住连接）；
        · skip ：不改权限，只记录现状。
      第 17 窗真值：那个挡住 it13~it16 的框就是**本包**的通知权限框（com.android.permissioncontroller，
      文案含 EasyRDP），点「允许」后 2s 内就进画布 —— 所以脚本现在一律会点它，不再把它当 FAIL。
      现状与构造结果都写入 dumps\e3-notif-perm.txt 供复算。
    #>
    $script:E3Pre.Mode = Get-E3ModeResolved
    Write-Step 'STAGE' ('8b) E-3 通知权限初始态（mode=' + $script:E3Pre.Mode + '）')
    if ($script:E3Pre.Mode -eq 'skip') { Write-Step 'E3' '按 skip 跳过（只记录现状，不改通知权限）' }
    if ($DryRun) {
        Write-Dry ('adb shell appops get ' + $Package + ' POST_NOTIFICATION')
        if ($script:E3Pre.Mode -eq 'allow') {
            Write-Dry ('adb shell pm grant ' + $Package + ' android.permission.POST_NOTIFICATIONS')
            Write-Dry ('adb shell appops set ' + $Package + ' POST_NOTIFICATION allow')
        } elseif ($script:E3Pre.Mode -eq 'deny') {
            Write-Dry ('adb shell pm revoke ' + $Package + ' android.permission.POST_NOTIFICATIONS')
            Write-Dry ('adb shell appops set ' + $Package + ' POST_NOTIFICATION ignore')
        }
        return
    }

    $perm = Invoke-Adb @('shell', 'dumpsys', 'package', $Package)
    $permLines = @($perm -split "`r?`n" | Where-Object { $_ -match 'POST_NOTIFICATIONS' } | Select-Object -First 3)
    $op = (Invoke-Adb @('shell', 'appops', 'get', $Package, 'POST_NOTIFICATION')).Trim()

    $grant = ''
    $setOp = ''
    if ($script:E3Pre.Mode -eq 'allow') {
        $grant = Invoke-Adb @('shell', 'pm', 'grant', $Package, 'android.permission.POST_NOTIFICATIONS')
        $setOp = Invoke-Adb @('shell', 'appops', 'set', $Package, 'POST_NOTIFICATION', 'allow')
    } elseif ($script:E3Pre.Mode -eq 'deny') {
        $grant = Invoke-Adb @('shell', 'pm', 'revoke', $Package, 'android.permission.POST_NOTIFICATIONS')
        $setOp = Invoke-Adb @('shell', 'appops', 'set', $Package, 'POST_NOTIFICATION', 'ignore')
    }

    $op2 = (Invoke-Adb @('shell', 'appops', 'get', $Package, 'POST_NOTIFICATION')).Trim()
    $perm2 = Invoke-Adb @('shell', 'dumpsys', 'package', $Package)
    $perm2Lines = @($perm2 -split "`r?`n" | Where-Object { $_ -match 'POST_NOTIFICATIONS' } | Select-Object -First 3)

    $script:E3Pre.Before = Compress $op 80
    $script:E3Pre.After = Compress $op2 80
    $script:E3Pre.Grant = Compress ($grant -replace '\s+', ' ') 120
    $script:E3Pre.AppOps = Compress ($setOp -replace '\s+', ' ') 120
    $script:E3Pre.Perm = Compress ($permLines -join ' | ') 200
    $script:E3Pre.PermAfter = Compress ($perm2Lines -join ' | ') 200
    $script:E3Pre.Enabled = ($script:E3Pre.Mode -ne 'skip')

    Write-Step 'E3' ('mode=' + $script:E3Pre.Mode + ' appops POST_NOTIFICATION: ' + $script:E3Pre.Before + ' -> ' + $script:E3Pre.After)
    if ($script:E3Pre.Grant) { Write-Step 'E3' ('pm grant/revoke -> ' + $script:E3Pre.Grant) }
    if ($script:E3Pre.AppOps) { Write-Step 'E3' ('appops set -> ' + $script:E3Pre.AppOps) }

    $expect = if ($script:E3Pre.Mode -eq 'deny') {
        '裁决口径：无通知权限初始态下「保存并连接」仍应进画布；若弹本包权限框 → 点「允许」后 2s 内进画布'
    } else {
        '裁决口径：点「保存并连接」后要么直接进画布，要么弹本包权限框（点「允许」后 2s 内进画布）'
    }
    $lines = @(
        '# E-3 通知权限初始态（脚本构造；mode = allow / deny / skip）',
        ('pkg                 = ' + $Package),
        ('mode                = ' + $script:E3Pre.Mode),
        ('before appops       = ' + $script:E3Pre.Before),
        ('pm grant/revoke     = ' + $script:E3Pre.Grant),
        ('appops set          = ' + $script:E3Pre.AppOps),
        ('after  appops       = ' + $script:E3Pre.After),
        ('before dumpsys perm = ' + $script:E3Pre.Perm),
        ('after  dumpsys perm = ' + $script:E3Pre.PermAfter),
        ('第 17 窗真值         = 权限框是本包的（com.android.permissioncontroller，文案含 EasyRDP），点「允许」后 2s 内进画布'),
        $expect
    )
    $e3Path = Join-Path $script:DumpDir 'e3-notif-perm.txt'
    Write-EvidenceText -Path $e3Path -Text (($lines -join "`r`n") + "`r`n")
    [void]$script:Dumps.Add($e3Path)
    Write-Step 'E3' ('证据 -> ' + $e3Path)
}

function Step-SampleShots {
    # 采样点：默认 T0 / +6s / +12s；-SampleShots 取前 N 个（离线自测传 1 控时长）
    $all = @(
        @{ Name = 'T0-canvas'; Delay = 0 },
        @{ Name = 'T6-canvas'; Delay = 6 },
        @{ Name = 'T12-canvas'; Delay = 6 }
    )
    $n = [Math]::Min([Math]::Max(1, $SampleShots), $all.Count)
    $marks = @($all | Select-Object -First $n)
    Write-Step 'STAGE' ('10) 画布采样 ' + (($marks | ForEach-Object { $_.Name }) -join ' / '))
    foreach ($m in $marks) {
        if ($m.Delay -gt 0) { Start-Wait ($m.Delay * 1000) }
        $d = Get-UiDump ('sample-' + $m.Name)
        $ov = 'OVERLAY_ABSENT'
        if ($d) {
            $nodes = Get-UiNodes $d.Xml
            $line = Get-OverlayLine $nodes
            if ($line) { $ov = Compress $line 200 }
        }
        $shot = Save-Screencap -Name $m.Name
        Write-Step 'SAMPLE' ("{0} overlay={1} shot={2}" -f $m.Name, $ov, $(if ($shot.Ok) { 'ok via=' + $shot.Via } else { 'unavailable' }))
        [void]$script:OverlayLines.Add(("{0}: {1}" -f $m.Name, $ov))
        if (-not $shot.Ok) { Write-Step 'SAMPLE-WARN' ("{0} 截图未取到（via={1}）→ 判定仍以 dump 为准" -f $m.Name, $shot.Via) }
    }
}

# =============================================================================
# 9. 收尾
# =============================================================================
function Step-Cleanup {
    Write-Step 'STAGE' '11) 收尾三步（force-stop → HOME → pm clear）+ 回读'
    if ($SkipCleanup) { Write-Step 'CLEANUP' '已按 -SkipCleanup 跳过（注意：LB 规范要求每次真机测试都清）'; return }
    if ($DryRun) {
        Write-Dry ('am force-stop ' + $Package)
        Write-Dry 'input keyevent KEYCODE_HOME'
        Write-Dry ('pm clear ' + $Package)
        Write-Dry ('pidof ' + $Package + ' / pm list packages / ime 状态')
        return
    }
    $fs1 = Invoke-Adb @('shell', 'am', 'force-stop', $Package)
    Write-Step 'CLEANUP' ('am force-stop -> ' + (Compress $fs1 80))
    Start-Wait 600
    [void](Invoke-AdbExclusive -AdbArgs @('shell', 'input', 'keyevent', 'KEYCODE_HOME'))
    Start-Wait 600
    $clr = Invoke-Adb @('shell', 'pm', 'clear', $Package)
    Write-Step 'CLEANUP' ('pm clear -> ' + (Compress $clr 100))

    # 回读三件套
    $pidOut = (Invoke-Adb @('shell', 'pidof', $Package)).Trim()
    Write-Step 'READBACK' ('pidof = ' + $(if ($pidOut) { $pidOut } else { '(空 = 进程已退出)' }))
    $pl = Invoke-Adb @('shell', 'pm', 'list', 'packages', $Package)
    $still = ($pl -match [regex]::Escape('package:' + $Package))
    Write-Step 'READBACK' ('pm list packages 命中 = ' + $still + '（应保留安装，只清数据）')
    $imeNow = (Invoke-Adb @('shell', 'settings', 'get', 'secure', 'default_input_method')).Trim()
    Write-Step 'READBACK' ('default_input_method = ' + $(if ($imeNow) { $imeNow } else { '(空)' }))
    $imeEnabled = (Invoke-Adb @('shell', 'ime', 'list', '-s'))
    Write-Step 'READBACK' ('ime list -s = ' + (Compress ($imeEnabled -replace '\s+', ' ') 200))
}

# =============================================================================
# 10. 结果与 inbox
# =============================================================================
function Write-Inbox {
    param([string]$StatusLine)
    if ($DryRun -or $NoInbox) { return }
    try {
        $ws = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
        $dir = Join-Path $ws 'coord\inbox'
        if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
        $file = Join-Path $dir 'EasyRDP.md'
        $now = Get-Date -Format 'yyyy-MM-dd HH:mm'
        $lines = @(
            '',
            ('## {0} | EasyRDP | {1}' -f $now, $StatusLine),
            ('- 证据：{0}；截图 {1} 张 / dump {2} 份，目录 {3}' -f $script:ResultLine, $script:Shots.Count, $script:Dumps.Count, $script:EvidenceDir)
        )
        [IO.File]::AppendAllText($file, (($lines -join "`r`n") + "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
        Write-Step 'INBOX' ('已追加 3 行 -> ' + $file)
    } catch {
        Write-Step 'INBOX-WARN' ('写 inbox 失败（不影响判定）：' + $_.Exception.Message)
    }
}

function Show-Summary {
    Write-Host ''
    Write-Host '---------------- 结果汇总 ----------------'
    Write-Host ('OutDir = ' + $script:EvidenceDir)
    Write-Host ('截图 {0} 张：' -f $script:Shots.Count)
    foreach ($s in $script:Shots) { Write-Host ('  ' + $s) }
    Write-Host ('dump {0} 份：' -f $script:Dumps.Count)
    foreach ($d in $script:Dumps) { Write-Host ('  ' + $d) }
    if ($script:OverlayLines.Count -gt 0) {
        Write-Host '浮层读数：'
        foreach ($o in $script:OverlayLines) { Write-Host ('  ' + $o) }
    }
    if ($script:TypePlanLog.Count -gt 0) {
        Write-Host '填值策略：'
        foreach ($t in $script:TypePlanLog) { Write-Host ('  ' + $t) }
    }
    if ($script:PreClickDump -or $script:PostClickDump) {
        Write-Host ('点击前后 dump：pre=' + $(if ($script:PreClickDump) { $script:PreClickDump } else { '(无)' }) + '  post=' + $(if ($script:PostClickDump) { $script:PostClickDump } else { '(无)' }))
    }
    if ($script:LastClickSig) { Write-Host ('点击签名：' + $script:LastClickSig) }
    Write-Host ('装包校验：versionName=' + $(if ($script:PkgVersionName) { $script:PkgVersionName } else { '(未读)' }) + ' 顶栏标记=' + $(if ($script:TopBarMarker) { $script:TopBarMarker } else { '(未读)' }) + ' 期望=' + $(if ($ExpectMarker) { $ExpectMarker } else { '(未指定)' }) + ' 重装=' + $(if ($script:InstallForced) { 'YES' } else { 'NO' }))
    Write-Host ('APK 哈希闸门：设备侧=' + $(if ($script:DeviceApkSha) { $script:DeviceApkHashAlgo + ':' + $script:DeviceApkSha } else { $(if ($script:DeviceHashUnavailable) { '(不可用 → WARN:DEVICE_HASH_UNAVAILABLE)' } else { '(未启用)' }) }) + ' 期望=' + $(if ($ExpectApkSha) { Get-ShaExpectNormalized $ExpectApkSha } else { '(未指定 -ExpectApkSha)' }) + ' 路径=' + $(if ($script:DeviceApkPath) { $script:DeviceApkPath } else { '(未读)' }))
    if ($script:ForeignDialogHits -gt 0) {
        Write-Host ('外来弹窗（非本应用，已忽略不判 FAIL）{0} 次，包名={1}' -f $script:ForeignDialogHits, (($script:ForeignDialogs | Select-Object -Unique) -join ','))
    }
    if ($script:ClickNoEffect) { Write-Host 'CLICK_NO_EFFECT=1（点击后 3s 页面无变化，见 session.log 的 CLICK-NO-EFFECT / TEXT-NODES）' }
    if ($script:PostClickFieldDrift) { Write-Host 'FIELD_DRIFT=1（点击后字段文本漂移，见 session.log 的 POSTCLICK-FIELD-DRIFT）' }
    if ($script:ScreencapFailed) { Write-Host 'SCREENCAP_FAILED=1（有截图未取到，已落盘 SurfaceFlinger / mCurrentFocus 诊断）' }
    Write-Host ('E3 初始态：mode=' + $script:E3Pre.Mode + '（appops ' + $script:E3Pre.Before + ' -> ' + $script:E3Pre.After + '）')
    Write-Host ('连接流程：顶部兜底点击=' + $script:TopBtnClicked + ' 底部回退点击=' + $script:BottomBtnClicked + ' 提交次序=' + ((@($script:SubmitAttempts)) -join '+') + ' 本包权限框 seen/tapped=' + $script:PermDialogSeen + '/' + $script:PermDialogTapped)
    Write-Host '------------------------------------------'
}

# =============================================================================
# 11. DryRun 计划
# =============================================================================
function Show-DryRunPlan {
    Write-Host ''
    Write-Host '将执行的命令序列（DryRun，不连真机）：'
    $lines = @(
        (' 1) adb connect {0} ; adb devices -l        # 确认 online' -f $Serial),
        (' 2) adb -s {0} shell getprop ro.build.version.release ; pm path {1}' -f $Serial, $Package),
        (' 3) adb -s {0} shell dumpsys package {1} | grep versionName ; am start → uiautomator dump 顶栏 v<版本>+<标记>' -f $Serial, $Package),
        (' 3b) 装包校验：顶栏标记 != -ExpectMarker({0}) → adb -s {1} install -r <APK> → 复查；仍不符 RESULT=FAIL:MARKER_MISMATCH（不跑无效整轮）' -f $(if ($ExpectMarker) { $ExpectMarker } else { '(未指定)' }), $Serial),
        (' 3c) 装包校验②（APK 哈希绑定）：pm path {0} → base.apk → sha256sum（不可用退 md5sum）→ 比 -ExpectApkSha；不符 → install -r → 回读仍不符 → RESULT=FAIL:APK_SHA_MISMATCH device=<...> expect=<...>' -f $Package),
        (' 3d) 设备无 sha256sum 且无 md5sum → WARN:DEVICE_HASH_UNAVAILABLE 并继续（不判 FAIL，日志写明"未绑定"）'),
        (' 4) adb -s {0} shell settings get secure default_input_method   # 记录原始 IME' -f $Serial),
        (' 5) adb -s {0} shell ime list -a ; ime disable <第三方 IME>     # 或 ime set {1}' -f $Serial, $AdbImeId),
        (' 6) adb -s {0} shell am start -W -n {1}/.MainActivity' -f $Serial, $Package),
        (' 7) adb -s {0} shell rm -f /sdcard/ui.xml ; uiautomator dump /sdcard/ui.xml ; pull -> dumps\NNN-launch-home.xml' -f $Serial),
        (' 8) 解析 XML 找 FAB（clickable 且 text/content-desc ∈ {{＋, +, 新建}}）→ input tap <CX> <CY>' -f $Serial),
        (' 9) 填值（第 17 窗真值）：只点**一次**第一个输入框（input tap <CX> <CY>）→ 之后每个字段用 KEYEVENT_TAB(61) 顺序推进（中间端口框等停靠点自动越过）→ 每字段清空（KEYCODE_MOVE_END + 40x KEYCODE_DEL；第2次起先 CTRL+A）→ 输入 → dump 回读'),
        (' 9b) 键入：字母数字段 input text；`.`→keyevent 56、`@`→77、`-`→69、`:`→keycombination 59 74、大写→SHIFT+字母；有 ADBKeyboard 则 am broadcast -a ADB_INPUT_B64（-TypeStrategy 控制）'),
        ('10) 回读：**逐字符全等**（-ceq）→ 不一致原地清空重填（最多 2 次）→ 仍不一致 RESULT=FAIL:FIELD_MISMATCH:<field> expected=<len>got=<len> tail=<末2字符> 且不点保存'),
        ('10b) 点击前门禁：紧贴点击再严格回读三字段（IT14 尾点即在此暴露）'),
        ('11) mInputShown=true 才发 input keyevent 4（收键盘），否则跳过以免退出表单'),
        ('12) dump 找「保存并连接」：优先点**顶部兜底按钮**（Y2 < -TopSaveMaxY2({0})，真机 bounds=[48,540][1104,684]）→ 轮询 {1}s：画布 → 进；本包权限框 → 点「允许」（点前断言前台含 permissioncontroller）→ 再轮询 {2}s；两者都没有 → 回退点**底部按钮** → 再等 {3}s' -f $TopSaveMaxY2, $FirstPollSec, $PermPollSec, $BottomPollSec),
        ('12b) 点击前后各 dump 一次（CLICK-PRE / CLICK-POST 记 dump 号 + 页面签名）；页面零变化 → 打 CLICK-NO-EFFECT + 前 20 个文本节点'),
        ('13b) E-3 初始态（-E3Mode allow|deny|skip，默认 allow）：allow → pm grant + appops allow；deny → pm revoke + appops ignore（预期仍进画布）；证据 dumps\e3-notif-perm.txt'),
        ('14) 判定：进画布 → CANVAS_ENTERED / RESULT=OK；点了「允许」仍未进画布 → RESULT=FAIL:PERMISSION_DENIED；无画布+无本包权限框+顶部底部按钮都点过 → RESULT=FAIL:CANVAS_TIMEOUT'),
        ('15) 画布采样 {0} 拍（T0 / +6s / +12s 取前 N）：dump 取浮层行 + 截图。采集链按最稳优先：层1 shell 落盘 `screencap -p /sdcard/cha-<名>.png` → `pull` → `rm -f`；层2 exec-out 二进制写盘（Process API，不经字符串管道）；每层 {1} 次、间隔 1s；每层都校验「存在 + >1024 字节 + PNG magic」，写 `SHOT <名> bytes=<n> png=True/False via=<shell|exec-out>`；与 input/ime 串行，截图前静默 500ms' -f $SampleShots, ($ScreencapRetries + 1)),
        ('16) 两层都失败：记 SCREENCAP_FAILED + SHOT-UNAVAILABLE，落盘 dumps\screencap-diag-<名>-surfaceflinger.txt（grep -i easyrdp）/ -focus.txt / -power.txt（mWakefulness）；流程继续，判据以 dump 为准，RESULT-META 带 shots=0'),
        ('17) 收尾：am force-stop → keyevent KEYCODE_HOME → pm clear → 回读 pidof / pm list packages / ime'),
        ('18) 追加 3 行到 coord\inbox\EasyRDP.md'),
        ('19) IME 恢复：ime enable <原 IME>（若曾切换则 ime set 回原值）')
    )
    foreach ($l in $lines) { Write-Host $l }

    Write-Host ''
    Write-Host '参数解析结果：'
    Write-Host ('  -Adb        = ' + $Adb + $(if (Test-Path $Adb) { '  (存在)' } else { '  (本机不存在——实跑前请确认路径)' }))
    Write-Host ('  -Serial     = ' + $Serial)
    Write-Host ('  -Host       = ' + $TargetHost + $(if ($TargetHost -ne '192.168.200.26') { '  ⚠ 红线：只允许 192.168.200.26' } else { '' }))
    Write-Host ('  -Port       = ' + $Port + $(if ($Port -eq 3389) { '  (等于默认，不改端口框)' } else { '  (将改写端口框)' }))
    Write-Host ('  -User       = ' + $UserName)
    Write-Host ('  -Pass       = <长度 ' + $Password.Length + '，不回显>')
    Write-Host ('  -OutDir     = ' + $script:EvidenceDir + '  (DryRun 不创建)')
    Write-Host ('  -Package    = ' + $Package)
    Write-Host ('  -ExpectMarker = ' + $(if ($ExpectMarker) { $ExpectMarker + '  (装包校验：顶栏标记不符即强制 install -r)' } else { '(未指定，仅回读留证)' }))
    Write-Host ('  -ExpectApkSha = ' + $(if ($ExpectApkSha) { (Get-ShaExpectNormalized $ExpectApkSha) + '  (设备侧 base.apk sha256；不符即重装，仍不符 FAIL:APK_SHA_MISMATCH)' } else { '(未指定，不做哈希绑定)' }))
    Write-Host ('  -CanvasTimeoutSec = ' + $CanvasTimeoutSec + '  (兜底参考；三段实际由下面三项控制)')
    Write-Host ('  -FirstPollSec    = ' + $FirstPollSec + '  (点顶部兜底后第一段轮询秒数)')
    Write-Host ('  -PermPollSec     = ' + $PermPollSec + '  (点「允许」后等画布秒数)')
    Write-Host ('  -BottomPollSec   = ' + $BottomPollSec + '  (回退点底部后等画布秒数)')
    Write-Host ('  -TopSaveMaxY2    = ' + $TopSaveMaxY2 + '  (Y2 < 该值视为顶部兜底按钮；不判断"是否贴底")')
    Write-Host ('  -PollTimeoutSec  = ' + $PollTimeoutSec + $(if ($PollTimeoutSec -gt 0) { '' } else { '  (未使用，兼容保留)' }))
    Write-Host ('  -MaxPollRounds   = ' + $MaxPollRounds + $(if ($MaxPollRounds -gt 0) { '  (每段轮询最多这么多轮)' } else { '  (不限轮数)' }))
    Write-Host ('  CHA_SLEEP_MS     = ' + $(if ($script:SleepOverrideMs -ge 0) { [string]$script:SleepOverrideMs + '（等待被注入覆盖）' } else { '(未设置，等待按脚本原值)' }))
    Write-Host ('  -ScreencapRetries = ' + $ScreencapRetries + '  (每层重试次数；每层共 ' + ($ScreencapRetries + 1) + ' 次尝试，间隔 1s)')
    Write-Host ('  -SampleShots     = ' + $SampleShots + '  (画布采样点个数：T0 / +6s / +12s 取前 N)')
    Write-Host ('  -E3Mode          = ' + $E3Mode + '  (allow=先 grant；deny=appops ignore 预期仍进画布；skip=不动权限)')
    Write-Host ('  -EnsureNoNotifPerm= ' + $(if ($null -eq $EnsureNoNotifPerm) { '(未传 → 以 -E3Mode 为准)' } else { [bool]$EnsureNoNotifPerm }) + '  (已废弃：$true→deny，$false→skip)')
    Write-Host ('  -TypeStrategy= ' + $TypeStrategy + '  (auto=ADBKeyboard 优先，否则逐键；keyseq/segment/adbkeyboard 可强制)')
    Write-Host ('  -AllowMaskedPassword= ' + $AllowMaskedPassword + '  (默认 $false：掩码读回判 NG)')
    Write-Host ('  -SkipInstall= ' + [bool]$SkipInstall + '   -SkipCleanup= ' + [bool]$SkipCleanup + '   -NoInbox= ' + [bool]$NoInbox)
}

# =============================================================================
# 12. 主流程
# =============================================================================
function Invoke-Main {
    # 红线自检先行：绝不连本机桌面（违规目标不进入任何后续步骤）
    if ($TargetHost -match '192\.168\.200\.25') {
        throw '违规目标：192.168.200.25 是 LB 明令禁止的本机桌面，只允许 192.168.200.26'
    }
    if (-not $Password) { throw '密码为空' }

    Write-Banner
    Write-Step 'START' ('serial={0} host={1} port={2} user={3} passLen={4} dryRun={5}' -f $Serial, $TargetHost, $Port, $UserName, $Password.Length, [bool]$DryRun)

    if (-not $OutDir) {
        $script:EvidenceDir = Resolve-FullPath (Join-Path $PSScriptRoot ('..\verification\cha-automation\' + (Get-Date -Format 'yyyyMMdd-HHmmss')))
    } else {
        $script:EvidenceDir = Resolve-FullPath $OutDir
    }
    $script:ShotDir = Join-Path $script:EvidenceDir 'shots'
    $script:DumpDir = Join-Path $script:EvidenceDir 'dumps'
    $script:LogFile = Join-Path $script:EvidenceDir 'session.log'

    if ($DryRun) {
        Show-DryRunPlan
        return 'DRYRUN_OK'
    }

    foreach ($p in @($script:EvidenceDir, $script:ShotDir, $script:DumpDir)) {
        if (-not (Test-Path $p)) { New-Item -ItemType Directory -Path $p -Force | Out-Null }
    }
    # R5.2：session.log 文件头写 `# encoding=utf-8`（必须是第一条写入，故在任何 Write-Step 之前）
    Write-LogHeader
    Write-Step 'OUTDIR' $script:EvidenceDir
    Write-Step 'OUTDIR' ('shots=' + $script:ShotDir)

    Step-DeviceReady
    Step-PackageInfo
    Step-InstallGate
    Step-ImePrepare

    # 注意：不能用 $home / $Home —— $HOME 是只读自动变量，赋值会直接抛错
    $homePage = Step-Launch
    $form = Step-OpenForm -HomePage $homePage
    # 填三字段：唯一一次点击（第一个输入框）+ KEYEVENT_TAB(61) 顺序推进 + 逐字符全等回读（最多重填 2 次）
    Step-FillAllStrict

    # E-3 通知权限初始态（-E3Mode allow|deny|skip，默认 allow）
    Step-E3Precondition

    # 连接流程：顶部兜底 → 3s 轮询 → 本包权限框点「允许」→ 20s；无反应则回退底部 → 15s
    $canvas = Step-SubmitAndEnter
    if (-not $canvas) { throw $script:FailReason }

    $script:CanvasHitHow = $canvas.How
    Step-SampleShots
    return 'OK'
}

function Show-Usage {
    Write-Host ''
    Write-Host '用法：'
    Write-Host '  powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 [参数]'
    Write-Host ''
    Write-Host '参数：'
    Write-Host '  -Adb <路径>           adb.exe，默认 C:\Users\ZhenAn\AppData\Local\Android\Sdk\platform-tools\adb.exe'
    Write-Host '  -Serial <ip:port>     设备，默认 192.168.200.161:5555'
    Write-Host '  -Host <ip>            RDP 目标，默认 192.168.200.26（只允许这台）'
    Write-Host '  -Port <端口>          RDP 端口，默认 3389（等于默认时不改端口框）'
    Write-Host '  -User <名称>          RDP 用户名，默认 xmmaster'
    Write-Host '  -Pass <密码>          RDP 密码，默认 1qaz.xsw2.3edc（控制台不回显）'
    Write-Host '  -OutDir <目录>        证据目录，默认 ..\verification\cha-automation\<时间戳>\'
    Write-Host '  -Apk <路径>           install 用 APK（留空自动找 universal release）'
    Write-Host '  -Package <包名>       默认 cn.easyrdp.client'
    Write-Host '  -ExpectMarker <标记>  期望顶栏构建标记（如 b12131）；不符即强制 install -r，重装后仍不符 FAIL:MARKER_MISMATCH'
    Write-Host '  -ExpectApkSha <哈希>  期望设备侧 base.apk 的 sha256（前 16 位或全量）；不符即强制 install -r，重装后仍不符 FAIL:APK_SHA_MISMATCH'
    Write-Host '                        设备无 sha256sum/md5sum 时打 WARN:DEVICE_HASH_UNAVAILABLE 并继续（不判 FAIL）'
    Write-Host '  -CanvasTimeoutSec <n> 等画布秒数兜底参考，默认 20（三段实际由下面三项控制）'
    Write-Host '  -FirstPollSec <n>     点顶部兜底后第一段轮询秒数，默认 3（画布 / 本包权限框）'
    Write-Host '  -PermPollSec <n>      点本包权限框「允许」后等画布秒数，默认 20'
    Write-Host '  -BottomPollSec <n>    回退点底部按钮后等画布秒数，默认 15'
    Write-Host '  -TopSaveMaxY2 <n>     判定顶部兜底按钮的 Y 上限，默认 800（不做任何"是否贴底"判断）'
    Write-Host '  -PollTimeoutSec <n>   兼容保留，默认 -1（画布轮询改由三段秒数 + MaxPollRounds 控制）'
    Write-Host '  -MaxPollRounds <n>    每段轮询轮数上限，默认 0 = 不限（离线单测传 2~3）'
    Write-Host '  -ScreencapRetries <n> 每层采集重试次数（默认 1 = 每层 2 次尝试，间隔 1s；两层都失败才记 SCREENCAP_FAILED）'
    Write-Host '  -SampleShots <n>      画布采样点个数（默认 3：T0/+6s/+12s；离线自测传 1）'
    Write-Host '  -E3Mode <模式>        allow（默认，先 grant）| deny（appops ignore，预期仍进画布）| skip（不动权限）'
    Write-Host '  -EnsureNoNotifPerm    已废弃：$true→deny，$false→skip（不传以 -E3Mode 为准）'
    Write-Host '  -TypeStrategy <模式>  auto（默认）| keyseq | segment | adbkeyboard：填值策略；四种都不会把含符号整串交给 input text'
    Write-Host '  -AllowMaskedPassword  默认 $false：密码框读回是掩码时判 NG（$true 才按"长度一致"放行）'
    Write-Host '  -SkipInstall          跳过 install'
    Write-Host '  -SkipCleanup          跳过 force-stop / HOME / pm clear（一般不要加）'
    Write-Host '  -DryRun               只解析参数并打印命令序列，不连真机'
    Write-Host '  -NoInbox              不写 coord\inbox\EasyRDP.md'
    Write-Host '  -Help                 打印本用法'
    Write-Host ''
    Write-Host '说明：'
    Write-Host '  · 完整说明见 docs\真机自动化-CHA.md'
    Write-Host '  · `-?` 会被 powershell.exe 的 -File 宿主吞掉（无输出、退出码 0）；'
    Write-Host '    要读注释式帮助请用：powershell -Command "& ''scripts\cha-connect.ps1'' -?"'
    Write-Host ''
}

# 参数帮助 / 自检入口
if ($Help) {
    Show-Usage
    exit 0
}

$mainErr = $null
try {
    $null = Invoke-Main
} catch {
    $mainErr = $_.Exception.Message
    if (-not $script:FailReason) { $script:FailReason = $mainErr }
} finally {
    # 失败也要恢复 IME 并收尾（LB 收尾规范：不得把被禁用的 IME / 前台进程留给 LB）
    if (-not $DryRun) {
        try { Step-ImeRestore } catch { Write-Step 'IME-ERR' $_.Exception.Message }
        try { Step-Cleanup } catch { Write-Step 'CLEANUP-ERR' $_.Exception.Message }
    }
}

if ($DryRun) {
    if ($script:FailReason) {
        Write-Host ''
        Write-Host ('RESULT=FAIL:' + $script:FailReason)
        exit 1
    }
    Write-Host ''
    Write-Host 'RESULT=DRYRUN_OK'
    exit 0
}

Show-Summary
$e3Tag = if ($script:E3Pre.Mode) { $script:E3Pre.Mode } else { 'allow' }
$capTag = if ($script:ScreencapFailed) { 'SCREENCAP_FAILED' } else { 'ok' }
$permTag = ('seen{0}/tapped{1}' -f $script:PermDialogSeen, $script:PermDialogTapped)
$submitTag = (@($script:SubmitAttempts)) -join '+'
if (-not $submitTag) { $submitTag = 'none' }
$clickTag = 'ok'
if ($script:ClickNoEffect -or $script:PostClickFieldDrift) {
    $clickTag = (@(
            $(if ($script:ClickNoEffect) { 'CLICK_NO_EFFECT' }),
            $(if ($script:PostClickFieldDrift) { 'FIELD_DRIFT' })
        ) | Where-Object { $_ }) -join '+'
}
# 设备侧 APK 哈希（-ExpectApkSha）：让 RESULT-META 也带上"这一枚 APK"的指纹（前 16 位）
$apkTag = if ($script:DeviceApkSha) { $script:DeviceApkHashAlgo + ':' + $script:DeviceApkSha.Substring(0, [Math]::Min(16, $script:DeviceApkSha.Length)) }
elseif ($ExpectApkSha) { 'unavailable' } else { 'unset' }
if ($script:FailReason) {
    $script:ResultLine = ('FAIL:' + $script:FailReason)
    Write-Host ''
    Write-Host ('RESULT=' + $script:ResultLine)
    Write-Host ('RESULT-META shots={0} dumps={1} screencap={2} e3={3} click={4} perm={5} submit={6} preClickDump={7} postClickDump={8} marker={9} foreign={10} apk={11}' -f $script:Shots.Count, $script:Dumps.Count, $capTag, $e3Tag, $clickTag, $permTag, $submitTag, $script:PreClickDump, $script:PostClickDump, $(if ($script:TopBarMarker) { $script:TopBarMarker } else { '-' }), $script:ForeignDialogHits, $apkTag)
    Write-Step 'RESULT' ($script:ResultLine + ' ' + ('shots={0} dumps={1} screencap={2} e3={3} click={4} perm={5} submit={6}' -f $script:Shots.Count, $script:Dumps.Count, $capTag, $e3Tag, $clickTag, $permTag, $submitTag))
    Write-Inbox ('CHA 自动化失败：' + (Compress $script:FailReason 80))
    exit 1
}

$script:ResultLine = 'OK'
Write-Host ''
Write-Host 'RESULT=OK'
Write-Host ('RESULT-META canvas={0} shots={1} dumps={2} screencap={3} e3={4} click={5} perm={6} submit={7} marker={8} foreign={9} apk={10}' -f $script:CanvasHitHow, $script:Shots.Count, $script:Dumps.Count, $capTag, $e3Tag, $clickTag, $permTag, $submitTag, $(if ($script:TopBarMarker) { $script:TopBarMarker } else { '-' }), $script:ForeignDialogHits, $apkTag)
Write-Step 'RESULT' ('OK canvas={0} shots={1} dumps={2} screencap={3} e3={4} click={5} perm={6} submit={7}' -f $script:CanvasHitHow, $script:Shots.Count, $script:Dumps.Count, $capTag, $e3Tag, $clickTag, $permTag, $submitTag)
Write-Inbox ('CHA 自动化 OK：进画布({0})，截图{1}张，e3={2}，权限框={3}' -f $script:CanvasHitHow, $script:Shots.Count, $e3Tag, $permTag)
exit 0
