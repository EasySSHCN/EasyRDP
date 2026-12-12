# 真机自动化（CH-A / adb）—— cha-connect.ps1 使用与排查

> 对象机：CH-A Mate 40 Pro，`adb -s 192.168.200.161:5555`；RDP 目标只许 `192.168.200.26:3389`。
> 脚本：`scripts\cha-connect.ps1`（UTF-8 **带 BOM**，PowerShell 5.1 可用）。
> 本文覆盖：用法、参数、流程、RESULT 语义、三类失败排查、证据结构、离线自检。

---

## 1. 为什么改成"控件树定位"（第 12 窗失败实录）

第 12 窗用固定坐标填表单：软键盘弹出后 WebView 被顶起并滚动，坐标全错位，
dump 显示用户名被写成空、密码被写进用户名框（`xmmaster1qaz.xsw2.3edc.`），最终没进画布；
同一时段 `adb shell screencap` / `adb exec-out screencap` 都只返回 0 字节。

本脚本的四条替代设计：

| 老做法 | 新做法 |
|---|---|
| 固定 `input tap 576 781` | `uiautomator dump` → 解析 XML → 按 `text`/`content-desc`/`class` 找控件 → 用 `bounds` 算中心点再点；**找不到就打印当前界面文本 + XML 路径并报错退出**（绝不盲点） |
| 依赖软键盘输入 | 开工 `settings get secure default_input_method` 记录 → `ime disable <第三方 IME>`（或切 `com.android.input.adbkeyboard/.AdbIME`）→ 填值只用 `input text` → 收尾 `ime enable` 恢复 |
| 填完就点保存 | 填完 `dump` 复查三字段，不一致重填一次，再不一致报错退出 |
| 截图一次算数 | 三级降级 + 重试（下详），失败也留证 |

---

## 2. 用法

```powershell
# 只看参数解析与将执行的命令序列（不连真机；自检用）
powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -DryRun

# 正常跑（默认全参数）
powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -OutDir ..\verification\cha-run-1

# 已装好包、要保留现场排查
powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -SkipInstall -SkipCleanup -OutDir D:\tmp\cha

# 只读用法
powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -Help
```

> `-?` 会被 `powershell.exe -File` 宿主吞掉（无输出、退出码 0）。要读注释式帮助：
> `powershell -Command "& 'scripts\cha-connect.ps1' -?"`

## 3. 参数

| 参数 | 默认 | 说明 |
|---|---|---|
| `-Adb` | `C:\Users\ZhenAn\AppData\Local\Android\Sdk\platform-tools\adb.exe` | adb 路径 |
| `-Serial` | `192.168.200.161:5555` | 含 `:` 时脚本会先 `adb connect` 再校验 online |
| `-Host` | `192.168.200.26` | RDP 目标。**内部变量叫 `$TargetHost`**：`$Host` 是 PowerShell 只读自动变量，只能借 `[Alias('Host')]` |
| `-Port` | `3389` | 等于默认时不碰端口框 |
| `-User` | `xmmaster` | RDP 用户名 |
| `-Pass` | `1qaz.xsw2.3edc` | RDP 密码；控制台/日志只输出长度与结论，**不回显明文** |
| `-OutDir` | `..\verification\cha-automation\<时间戳>\` | 证据目录 |
| `-Apk` | 自动找 universal release | install 用包 |
| `-Package` | `cn.easyrdp.client` | |
| `-CanvasTimeoutSec` | `20` | 等画布兜底参考（三段实际由 `-FirstPollSec`/`-PermPollSec`/`-BottomPollSec` 控制） |
| `-FirstPollSec` | `3` | 点顶部兜底按钮后第一段轮询秒数（画布 / 本包权限框） |
| `-PermPollSec` | `20` | 点了权限框「允许」后再等画布的秒数 |
| `-BottomPollSec` | `15` | 回退点底部按钮后等画布的秒数 |
| `-TopSaveMaxY2` | `800` | 判定顶部兜底按钮的 Y 上限（Y2 < 该值）；**不做任何"是否贴底"判断** |
| `-ScreencapRetries` | `2` | 截图整轮失败后的重试次数（每次间隔 1s，共 3 轮） |
| `-E3Mode` | `allow` | `allow`=先 grant；`deny`=`appops … POST_NOTIFICATION ignore`（**预期仍能进画布**）；`skip`=不动权限 |
| `-EnsureNoNotifPerm` | （不传） | **已废弃**：`$true`→`deny`，`$false`→`skip`；不传以 `-E3Mode` 为准 |
| `-SkipInstall` | — | 跳过 install |
| `-SkipCleanup` | — | 跳过收尾三步（一般不要加） |
| `-DryRun` | — | 只解析参数 + 打印命令序列 |
| `-NoInbox` | — | 不写 `coord\inbox\EasyRDP.md` |

---

## 4. 流程（每步都打 `[HH:mm:ss.fff] STAGE/…` 时间戳）

1. **红线自检**：`-Host` 命中 `192.168.200.25` 直接 `RESULT=FAIL`（LB 明令禁止连本机桌面）。
2. **设备就绪**：`adb connect` + `adb devices` 校验 online；读 `wm size` 取 1152x2376 作为坐标框。
3. **包信息**：`pm path` / `dumpsys package`（versionName、firstInstallTime）。
4. **install（可选）**：`-SkipInstall` 跳过；已安装则跳过。
5. **IME**：记录 `default_input_method` → 有 adbkeyboard 就 `ime set`，否则 `ime disable` 当前 IME →
   回读确认 `(空 = 无软键盘)`。
6. **启动** → 轮询 dump 直到 FAB（`＋`，clickable）出现。
7. **点 FAB** → 轮询直到「计算机 *／用户名」输入框可定位。
8. **填字段（第 17 窗真值：只点一次 + TAB 推进）**：host → port（仅当 `-Port ≠ 3389`）→ username → password。
   **只点一次**第一个输入框（把焦点放进表单），之后一律 `KEYEVENT_TAB(61)` 顺序推进（中间端口框等停靠点自动越过），
   每字段 `KEYCODE_MOVE_END` + 40×`KEYCODE_DEL` 清空（第 2 次起先 CTRL+A）→ 输入 → dump 回读 → 不符**原地**重填。
   **禁止**逐字段按 dump 中心点击：中部触摸坐标与 dump bounds 偏移约 300px（点 dump 密码框中心 y=1684 实际聚焦用户名框）。
9. **填值校验**：dump 复查（`Resolve-Fields` 按标签/属性定位，**不依赖焦点**）
   - host/user：要求**完全一致**（同长同首尾但内容不同也判 NG，防 `192.168.200.26→192.168.209.26`）；
   - password：优先完全一致，其次"掩码 + 长度一致"（`•/●/*`），再其次"长度 + 首尾字符"；**永不打印明文**。
   - 不一致 → 原地重填（最多 2 次）→ 仍不一致 `RESULT=FAIL:FIELD_MISMATCH`。
10. **E-3 通知权限初始态**（`-E3Mode allow|deny|skip`，默认 `allow`）：
    `allow` → `pm grant … POST_NOTIFICATIONS` + `appops set … POST_NOTIFICATION allow`；
    `deny` → `pm revoke …` + `appops set … POST_NOTIFICATION ignore`（**预期仍能进画布**）；
    `skip` → 不改权限。前后状态写入 `dumps\e3-notif-perm.txt`。
11. **收键盘**：仅当 `dumpsys input_method` 里 `mInputShown=true` 才发 `keyevent 4`（否则 BACK 会把表单退掉）。
12. **找「保存并连接」并按优先级点**：只有当 dump 里**完全没有**该按钮时才 `input swipe`（最多 4 次）。
    只认 `保存并连接`，**绝不点到相邻的「保存」**（只保存不进画布）。
    优先点**顶部兜底按钮**（`Y2 < -TopSaveMaxY2(800)`；真机 `bounds=[48,540][1104,684]`、`doSave(true)`、点 (576,612) 实证可进画布）。
13. **三段轮询进画布**（第 17 窗真值）：
    1) 点顶部兜底后 ≤ `-FirstPollSec(3s)`：见画布特征 → 进；见**本包**权限框 → 点「允许」→ 再轮询 `-PermPollSec(20s)`；
    2) 3s 内既无画布也无本包权限框 → 回退点**底部按钮**（dump 中心坐标；bounds 可能被 uiautomator 裁过，点不动就按事实报）
       → 再等 `-BottomPollSec(15s)`；
    3) 画布命中判据：强 = 浮层首行 `fill=…% pull#… fps=… st=…`（日志打 `CANVAS_ENTERED`）；弱 = 出现会话名且表单按钮消失。
    权限框归属（`Get-DialogOwner`）：弹窗包名=本包 **或** 文案含 `EasyRDP` → 本包（点「允许」，**点前断言前台含
    `permissioncontroller`**，日志写 `PERM_DIALOG owner=<包> tapped=允许 …`）；其它包名 → 只 `WARN:E3_FOREIGN_DIALOG`
    （**不点**别人的「允许」，那等于替别的应用授权）。
14. **采样 T0 / +6s / +12s**：每次先 dump 取浮层行，再截图；控制台与汇总都列出每张的浮层读数。
15. **收尾（除非 `-SkipCleanup`）**：`am force-stop` → `keyevent KEYCODE_HOME` → `pm clear`，
    再回读 `pidof`（应为空）、`pm list packages`（应仍命中 = 只清数据不卸载）、`default_input_method`、`ime list -s`。
16. **IME 恢复**（失败路径也执行，在 `finally` 里）：`ime enable` 原 IME（曾切换则 `ime set` 回去）。
17. **结果**：控制台 `RESULT=…` + `RESULT-META …` + 截图/dump 清单；写 3 行到 `coord\inbox\EasyRDP.md`。

### 串行化（LEAD 2026-12-12）

`input tap/text/keyevent/swipe` 与 `ime` 全部走 `Invoke-AdbExclusive`（与截图互斥），
截图前 `Wait-DeviceSettled`：**先填完 → 等 ≥500ms → 再截图**，期间置 `CaptureBusy` 阻止输入插入。
一个设备上不会出现"截图与打字并发"的竞态。

---

## 5. RESULT 语义

| RESULT | 含义 / 处置 |
|---|---|
| `RESULT=OK` | 进画布成功；`RESULT-META canvas=<overlay\|title> shots=N dumps=N screencap=<ok\|SCREENCAP_FAILED> e3=<allow\|deny\|skip> perm=seen<n>/tapped<n> submit=<top+bottom\|top\|bottom>` |
| `FAIL:FIELD_MISMATCH` | 填值校验 1+2 次均不符 → 看 `dumps/*tabread*verify*.xml` |
| `FAIL:PERMISSION_DENIED` | **点了本包权限框的「允许」但仍未进画布**（第 17 窗新增口径）→ 看 `PERM_DIALOG` 后的画布 dump 与 `st=`/`fps=` |
| `FAIL:CANVAS_TIMEOUT` | **仅当**「无画布 + 无本包权限框 + 顶部/底部按钮都点过」才报 → 看超时现场文本 + 浮层行（`st=`/`fps=` 是否 boot/0） |
| `FAIL:CANVAS_TIMEOUT`（旧口径作废） | 旧版把"弹权限框"也算 CANVAS_TIMEOUT 的一种现场 → **已改**：弹本包权限框会点「允许」并另等 20s；点过仍不进画布报 `PERMISSION_DENIED` |
| `FAIL:PERM_UNHANDLED` | 出现本包权限框但**没点成**「允许」（前台不是 permissioncontroller，拒绝盲点） |
| `FAIL:SUBMIT_NOT_ATTEMPTED` | 一个按钮都没点到（不冒充 CANVAS_TIMEOUT） |
| `FAIL:找不到「…」输入框` / `FAIL:点 FAB 后…` | 控件树里没有预期控件 → 看附带的 XML 与可见文本清单（不盲点） |
| `FAIL:设备未就绪` | `adb devices` 无该 serial / offline / unauthorized |
| `FAIL:违规目标` | `-Host` 命中 .25，红线拦截 |
| `RESULT=DRYRUN_OK` | DryRun 自检通过（不连真机） |

> E-3 语义变更（第 17 窗）：**本包通知权限框不再是 FAIL**。真机实测它是首次连接时系统弹的本包权限框
> （`com.android.permissioncontroller`，文案含 EasyRDP），点「允许」后 2s 内进画布 —— it13~it16 的
> `CANVAS_TIMEOUT` 就是脚本从不点允许所致。旧的 `FAIL:E3_PERMISSION_DIALOG` / `FAIL:E3_BACK_TO_LIST` 判据已移除；
> "退回会话列表"现在只记 `WARN:BACK_TO_LIST`（信息性）。

退出码：0 = OK/DRYRUN，1 = FAIL。

---

## 6. 失败排查（三类）

### 6.1 uiautomator 不可用 / dump 失败

现象：`DUMP-WARN` 反复出现、`DUMP-FAIL uiautomator dump 连续 3 次失败`，或 XML 拉下来是 0/100 字节。

处置顺序：

1. `adb -s 192.168.200.161:5555 shell uiautomator dump /sdcard/ui.xml` 手动看报错：
   - `ERROR: could not get idle state` = 界面一直在动（动画/跑马灯）→ 让界面静止（关动画或换到列表页）再跑；
   - `Permission Denial` / `not found` = uiautomator 被禁或系统裁剪 → 改用 `adb shell dumpsys window` 看焦点、
     并用 `adb shell input tap` 前的 `dumpsys activity top` 粗定位（脚本不支持，需要人工）；
2. 设备端 `/sdcard/ui.xml` 权限问题：`adb shell rm -f /sdcard/ui.xml` 后重试（脚本每轮都会先删旧文件）；
3. 仍失败：`adb pull /sdcard/ui.xml` 人工确认内容，再看脚本附带的"当前界面可见文本"清单判断是哪一页；
4. WebView 内容不暴露给无障碍时（个别 ROM）：dump 里只有 `android.webkit.WebView` 一个节点 →
   控件定位必然失败。此时按 `docs\真机验收清单-*.md` 的人工步骤截图取证，并在需求池登记"该 ROM 需换 UIA2 或 accessibility 开关"。

### 6.2 screencap 返回 0 字节 / 非 PNG

脚本已内建三级降级 + **重试 2 次（每次 1s，共 3 轮）**；仍失败记 `SCREENCAP_FAILED` 但**不中断流程**，
并把两份诊断落盘到 `dumps\`：

- `screencap-diag-<名>-surfaceflinger.txt`：`dumpsys SurfaceFlinger --list` 里 `grep -i easyrdp` 的层 + 前 12 行原始输出；
- `screencap-diag-<名>-focus.txt`：`dumpsys window` 的 `mCurrentFocus`（当前前台包名）。

排查顺序：

1. 看诊断文件：`mCurrentFocus` 不是 `cn.easyrdp.client/...` → APP 已不在前台（被系统弹窗/杀掉），截图自然是别的画面；
2. `SurfaceFlinger` 里没有 easyrdp 层 → 画面还没上屏（还在启动/黑屏），等 2s 重跑；
3. 手动验：`adb exec-out screencap -p > t.png` 与 `adb shell screencap -p /sdcard/s.png && adb pull /sdcard/s.png`
   分别试——两者都 0 字节多为设备侧瞬时异常（EMUI 偶发），等 1–2s 或 `adb reconnect` 后重跑；
4. 只有 exec-out 坏、pull 好：脚本第三级已覆盖（`screencap` 落盘 + pull）；
5. 只有 pull 坏：多半 `/sdcard` 满或权限，`adb shell df /sdcard` 确认，清理后重跑。

### 6.3 IME 禁用失败

现象：`IME-WARN ime disable <id> 失败：…`，随后 `default_input_method` 仍有值，填值时键盘弹出。

处置：

1. 读全量列表：`adb shell ime list -a`（脚本 DryRun 也会提示这条命令）；确认要禁的 id 拼写；
2. 常见返回：
   - `Unknown input method …` = id 不存在（华为多用户/子用户下常见）→ 用 `ime list -s` 里的 id；
   - `Permission Denial` / `not allowed` = 该 ROM 不允许 shell 禁 IME → 改用 adbkeyboard 路线：
     `adb shell ime enable com.android.input.adbkeyboard/.AdbIME` + `ime set …`（脚本检测到会自动切）；
   - 禁用后系统自动回落到另一个 IME（设置里 `default_input_method` 变成别的）→ 把那个也禁掉，或直接 adbkeyboard；
3. 兜底（脚本已内建）：**每个字段前都重新 dump**，键盘顶起页面也不会导致误点；
   且 `Hide-Keyboard` 只在 `mInputShown=true` 时发 BACK，不会误退表单；
4. 收尾确认：`adb shell settings get secure default_input_method` 应回到原值，否则手工 `ime enable/set` 复原，
   并在台账写明"本 ROM 需人工恢复 IME"。

---

## 7. 证据目录

```
<OutDir>\
  session.log                                  # 全步骤时间戳日志（不含密码明文）
  dumps\NNN-<tag>.xml                          # 每次 dump 的原始 XML（000 递增，永不覆盖）
  dumps\e3-no-notif-perm.txt                   # E-3 构造前后状态（appops / pm revoke / dumpsys 权限）
  dumps\screencap-diag-<名>-surfaceflinger.txt # 截图失败诊断（grep -i easyrdp）
  dumps\screencap-diag-<名>-focus.txt          # 截图失败诊断（mCurrentFocus）
  shots\T0-canvas.png / T6-canvas.png / T12-canvas.png
```

`session.log` 与 inbox 均**不落密码明文**（`TYPE password <- (不回显)`）。
注意：`input text` 本身把口令放在设备侧 `adb shell` 命令行里，这是该注入方式的固有暴露面；
不要在共享机器上并行跑别的 adb 会话抓 `ps`。

---

## 8. 自检（不连真机）

```powershell
# 1) BOM 门禁（无 BOM 会让 PS 5.1 用 GBK 解码、吞掉中文注释后的代码行）
powershell -File ..\scripts\check-ps1-bom.ps1 -Path scripts

# 2) 注释式帮助
powershell -Command "& 'scripts\cha-connect.ps1' -?"

# 3) 参数解析 + 命令序列（不连真机）
powershell -ExecutionPolicy Bypass -File scripts\cha-connect.ps1 -DryRun
```

### 离线回归（已验证，可复跑）

脚本逻辑用"假 adb"做过端到端离线回归：`adb.exe` 只回放预置的 `uiautomator` XML
（home → form → canvas，按点击位置推进状态），不接触任何设备。断言结果：

- 5 次 `input tap` **全部命中 XML 节点中心**（`(1040,2130)` FAB、`(576,440/840/1040)` 三字段、`(837,2260)` 保存并连接）→ 无固定坐标；
- 填值顺序 host → username → password，日志只出现 `TYPE password <- (不回显)`；
- `RESULT=OK canvas=overlay shots=3 dumps=12 screencap=ok e3=no-notif-perm`；
- 截图全失败模式：3 轮（2 次重试）后 `SCREENCAP_FAILED`，两份诊断文件落盘；
- E-3：弹窗 → `FAIL:E3_PERMISSION_DIALOG`；退回列表 → `FAIL:E3_BACK_TO_LIST`；关掉 E-3 → 正常进画布。

---

## 9. 红线与纪律（照 `AGENTS.md`）

1. 手机端连 Windows **只许 `192.168.200.26:3389`**；出现 `.25` 即违规（脚本已硬拦）。
2. 通道使用先走 lead 批复；同一会话同一时刻只占一条通道。
3. 每次真机测试收尾三步缺一不可：退出 APP → 回桌面 → **清数据但不卸载**（脚本默认执行，并在 `READBACK` 回读证明）。
4. 脚本会写 `coord\inbox\EasyRDP.md`（≤3 行），进度类信息走 inbox，不直投 LEAD 会话。

---

## 10. 第 17 窗真值（判据禁区 + 证据）

> 证据目录：`verification\cha-run-it17\`（真机 CH-A 原生 dump + 截图，未经过本脚本）。
> 本章是**判据来源**：脚本里的按钮优先级、TAB 填值、权限框处理都以这四条为准；改判据前先回看证据。

| # | 真值 | 证据 | 脚本落点 |
|---|---|---|---|
| 1 | 点「保存并连接」后弹**本包**通知权限框（`com.android.permissioncontroller`，文案「是否允许“EasyRDP”发送通知？」），点「允许」后 **2s 内进画布** | `ui-post-tap-1.xml`…`ui-post-tap-10.xml`、`ui-allow-1.xml`、`T0-canvas.png` | `Step-EnterPhase` + `Tap-PermissionAllow`（日志 `PERM_DIALOG owner=… tapped=允许`、`CANVAS_ENTERED`） |
| 2 | 表单**顶部兜底按钮**可点且能进画布：`bounds=[48,540][1104,684]`，文本「保存并连接」，`doSave(true)`，点击 (576,612) 成功 | `ui-form-READY.xml` / `ui-form-FINAL2.xml`、`crop-topact.png`、`POST-tap.png` | `Select-TopSaveButton`（`-TopSaveMaxY2`）+ `Step-SubmitAndEnter` 优先级 `top → bottom` |
| 3 | **dump bounds 不可信（底部）**：dump 报 `[591,2184][1104,2256]`、bottom=2256，截图实测 `2184..2351`（H=168）→ uiautomator 把 WebView 裁到 2256 | `crop-botbtn.png`、`ui-post-tap-*.xml` 与截图对照 | **禁止**任何"贴底/压扁"判据；只用 Y 次序 + `-TopSaveMaxY2`。自测 `case 10 no-bottom-judgement` 用 AST 拦回归 |
| 4 | **中部触摸坐标与 dump bounds 偏移约 300px**：点 dump 密码框中心 y=1684 实际聚焦用户名框 | `fill.log` / `fix.log`（`FIELD pass idx=3 center=(576,1684)` → `READBACK pass text=''`）、`ui-f-pass-focus*.xml` | 填值改为「只点一次第一个输入框 + `KEYEVENT_TAB(61)` 推进 + 逐字符回读」（`Invoke-TabFillPass`） |

### 因此作废的旧做法（不要改回去）

1. **逐字段按 dump 中心 `input tap`**（第 4 条：坐标偏 300px → 必然填错字段）；
2. **按 dump 的 bottom 判断按钮"贴底/被压扁"**（第 3 条：dump 高度被裁，判据本身是错的）；
3. **把本包通知权限框当成 FAIL**（第 1 条：它是正常首次授权，点允许就进画布）；
4. **只点底部「保存并连接」**（第 2 条：顶部兜底同样有效且不受裁切影响，优先用它）。
