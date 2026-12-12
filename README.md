> **本仓 `main` 为发布快照（每次发版重建），历史请见各版本 tag。**

# EasyRDP

Windows 开源远程桌面客户端 · Rust + Tauri 2 + FreeRDP · MIT 协议（macOS / Linux 支持规划中）

**官方网站：https://EasyRDP.CN** · [GitHub](https://github.com/EasySSHCN/EasyRDP) · [Gitee](https://gitee.com/easyssh/EasyRDP)

## 目录结构

| 目录 | 说明 |
|---|---|
| `EasyRDP-client/` | 跨平台客户端（Rust workspace：EasyRDP-core + src-tauri 壳） |
| `EasyRDP-gateway/` | 云网关服务（axum + tokio：认证/隧道/审计/策略） |
| `EasyRDP-site/` | 官网静态站（已部署 https://easyrdp.cn ） |
| `docs/` | 产品 PRD 与架构文档 |

## 快速开始

```bash
# 客户端（需 Rust stable 工具链）
cd easyrdp-client
cargo test -p easyrdp-core     # 核心库单元测试
cargo tauri dev                # 桌面端调试运行

# 网关
cd easyrdp-gateway
cargo test                     # 8 个单元测试
cargo run                      # 默认监听 0.0.0.0:8443
```

## 版本更新历史记录

（本 README 为版本历史权威源，CHANGELOG.md 由本节生成）


### v0.7.1（2026-12-12）

安卓端 0.7.0 真机验收遗留缺陷全量收口（含 P0 首进画布纯黑）+ 首连 fps=0 统计饿死根治 + 移动端取证与门禁工具链改进（需求池 R-20261211-003 / R-20261212-002 结项）。

- **D1 首帧停表 / 首进黑屏根治**：progress 页移除后立即 mount 画布时 stage 仍为 0 尺寸，原实现只补量一帧 rAF（真机同为 0）→ 画布钉在 1×1，只能手动重进触发 resize。改为 resize 持续 rAF 重试直至拿到有效尺寸（≤120 帧 ≈2s）、有帧到达而画布仍 1×1 时立即补量、`destroy()` 取消重试 rAF。
- **D1-R「缺失区块」静态+动态双口径结案（判据修正，非缺块）**：像素级复核确认首进画布后「左侧整片黑」是暗色锁屏壁纸的真实深色岩体（该画面真实非黑率 43.2%），6s/10s 两拍相同是因为远端停在锁屏静止画面。已按「判据设计三条口径」改为静态/动态分场景判定 + 阈值先标定再定案（白底可达上限 95.3% 定阈值），复算工具固定 `scripts/shot-fill.ps1`。
- **D2 顶部安全区（原生 inset 推送）**：Android WebView 的 `env(safe-area-inset-top)` 恒为 0，顶栏与状态栏重叠、FAB 落进状态栏点不动。实现归属＝**Kotlin 原生侧 + CSS 变量消费**：`EasyRdpBridge.attachWebView()` → `installSafeAreaSync()`（decorView `setOnApplyWindowInsetsListener` + 400/1200/2500/5000ms 四次幂等重放）→ `pushInsets()` 经 `evaluateJavascript` 向 `#mob-root` 行内样式写 `--m-safe-t`/`--m-safe-b`，inset 为 0 时用 `statusBarHeightFallback()`（读系统 `status_bar_height`）兜底；前端只在 `calc()` 消费，不自行计算安全区。
- **D3 子页隐藏 Tab 栏 + 固定底栏**：`renderCurrent()` 在栈顶为子页时隐藏 Tab 栏、给根节点加 `.m-subpage`、子页加 `m-no-tab`（去掉 Tab 底部预留）；dock 第 7 键（断开）改用 🔌 字形、七键 `flex:1 1 0 / min-width:0` 防挤压；表单「保存/取消」挂成 `.m-page` 静态末节点 `.form-actions`（`position:sticky; bottom:0` + `padding-bottom: calc(var(--m-safe-b) + 8px)`），长表单校验报错用 `scrollIntoView({block:"center"})` 滚入视野。
- **D4 会话前台服务与常驻通知接线（根因：dataDir↔filesDir）**：Rust `mobile_fg_start` / `mobile_fg_stop`（Android 走文件通道 `fg_start`/`fg_stop`，桌面端降级返回 `not_wired`）与 Kotlin `EasyRdpFgService` 早已实现，但前端零接线（全仓 0 处调用）→ 新增 `fgSync()` / `fgStart()`：会话建立即拉前台服务（标题取连接名、正文取四语新词条 `mob.session.fgText`）、会话清空即 stop、桌面端 `not_wired` 静默降级、失败 2s 重试（最多 3 次），并以 `fg=ok` / `fg=err:<原因>` / `fg=timeout` 单行打点在画布诊断浮层置顶可见。
- **D5 网络判定改由原生 ConnectivityManager**：原实现按 JS `navigator.connection.type` 黑名单判定，EMUI WebView 报 `unknown`/`other`（Wi-Fi 在线时甚至报 `cellular`）即误弹蜂窝提醒 → 新增 Rust 命令 `mobile_net_type` → Kotlin `handleNetType()` 按 NetworkCapabilities 返回 `wifi/cellular/ethernet/vpn/other/none`；前端只在原生判定为 `cellular` 时提醒，原生不可用才退回 JS 白名单，并打 `[mob] net native=… jsType=…` 供取证。
- **D6/D7 会话卡片排版**：「继续/断开」不再被 flex 压成竖排（`flex:0 0 auto` + nowrap）；远端地址允许两行换行，不再截断。
- **R-20261212-002 首连 fps=0（统计饿死）根治**：fps 结算原写在拉帧循环内且位于背压 `return` 之后 → 首屏突发期队列常满、结算块永不执行、`fps` 恒 0（画面其实在画）。改为统计与拉帧解耦（`FrameSource` 独立 250ms 节拍 + 1s 滑动窗，`stats()` 读时现算），`pulled/frames/pps/dps` 分计（只计真正合成成功的帧），浮层读数改由本实例自计（消除全局环缓冲跨实例串台），撤除「连续 60 次失败即永久停表」的残留自杀开关，新增帧通道 watchdog（3s/6s/12s 只看拉帧循环是否仍在迭代，不活则重建 JS 侧 `FrameSource` 最多 2 次，两次后置 `frameStalled` 令浮层 `st=stall`）。浮层首行扩为 `fill= pull#N frames= fps= pps= dps= st= age= up= size= scale= ox= oy`，新增 `st=ok/idle/retry/stall/boot/stop`、`dps` 与首帧年龄 `age`。
- **本轮真机新发现并修复的 3 条缺陷**：**E-1** 画布留白区点击负坐标——前端把 `(py-oy)/scale` 换算出的负值原样交给 Rust `u32` 字段，serde 整帧拒绝（实测 `remote=(556,-162)`，报 `invalid value: integer '-162', expected u32`，点击被丢弃）→ 新增 `remoteSize()/clampRemote()/toSessionSafe()` 统一裁剪（非有限值或分辨率未知才丢帧），单指 tap/双击/长按右键/双指 tap 全部经 `sendClick()` 单一出口；**E-2** `IP:PORT` 不可分割断行——地址改为整串单文本节点 + `white-space:nowrap`，窄列时由卡片 `flex-wrap` 把整行下移，绝不出现 IP 中间断行或 `:3389` 落行首；**E-3 通知权限提前到启动且拒绝不阻塞**——`MainActivity.onCreate` 里调 `EasyRdpBridge.requestNotificationPermissionAtStartup()` 一次性申请（`asked` 落 SharedPreferences，`ensureNotificationPermission()` 改为只同步不请求），首连流程不再被权限弹窗打断；用户拒绝只推 `easyrdp:notifPerm{granted:false}`，画布 dock 上方显一行提示，连接不受影响。
- **取证与门禁工具链**：`scripts/shot-fill.ps1` 新增 `-IgnoreTopPx`（浮层遮挡时扣除顶部像素，避免分母混入被遮挡黑区导致 fill 低估）；新增 `easyrdp-client/scripts/lint-mobile-ui.{mjs,ps1}` 结构门禁 **R1–R5**（`.form-actions` 必须 sticky/fixed 且 `flex:0 0 auto`+`min-height:56px`+`box-sizing:border-box`、`renderForm()` 必须引用 `form-actions`、`.m-content` 必须 `min-height:0`、浮层必须输出 `scale=` 与 `toFixed(3)`，注释内关键字不算数）；`scripts/check-ps1-bom.ps1` 作为发布链 BOM 门禁（含中文 `.ps1` 必须 UTF-8 BOM，违规列文件并 exit 1）；新增真机自动化 `scripts/cha-connect.ps1`（启动→FAB→逐字段填写与读回校验→滚到底→点主按钮→轮询画布→dump/截图→收尾三步，全程留 `dumps/`+`shots/`+`session.log`）；画布诊断浮层（`fill/fps/pps/dps/age/st/up/size/scale/ox/oy`）成为 release 包唯一可读取证通道（release 不落 logcat）。
- **已知问题（R-20261212-003，计划下一 patch 修复）**：安卓**表单页中部**的触摸坐标与 `uiautomator` dump 报告的 `bounds` 存在约 **232 设备像素**（≈77 CSS px @dpr3）的纵向偏移——按 dump 中密码框中心点击会聚焦到**用户名框**（本版第 18 窗最小复现已留证：先点用户名 `(576,1452)` 聚焦正确，再点 dump 密码框中心 `(576,1684)` 焦点仍停在用户名框）。**影响面＝按 `bounds` 坐标点击的自动化脚本与无障碍服务**；用户手指直接操作未见异常（手指走真实触摸坐标，不读 dump）。当前自动化规避办法：表单填写改用 `KEYCODE_TAB` 顺序推进 + 每字段回读。**另注**：同批 `uiautomator` 读数还会把 WebView 内容底部裁到 2256（真实 WebView 高 2376），因此凡像素尺寸判据（高度/贴底）必须用截图交叉校验，不得单凭 dump 判定（该裁剪曾导致「底栏被压扁」的误判，已撤销）。
- **本轮未验（blocked，不随本版宣称通过）**：鸿蒙侧 8 组因鸿蒙真机通道（CH-B）本轮关闭、无法取证——①四语切换与 en/ko 最长词条；②触控板模式与边缘手势/三指 SAS；③生物锁启动闸门；④系统分享接入；⑤六位 OTP 与 NLA 补填层；⑥模板库 + 导入导出 + 灾备包；⑦双指缩放/捏合/旋转；⑧剪贴板面板与文件剪贴板。取证清单见 `verification/mobile-ui-20261212/SELF-TEST-MATRIX.md`，待通道恢复后补验。

### v0.7.0（2026-12-11）

里程碑版本（需求池累计需求满 10 条触发 minor+1，规则见 docs/RELEASE.md）：内容与同日 0.6.8 中间构建一致，作为正式里程碑对外发布。

手机版 UI 方案核实缺口全量收口（R-20261211-001 / R-20261211-002）：

- **P0 安全与可用性**：四语补齐 `err.nla/err.network/err.tls/err.local/err.serverLogoff/err.unknown` 六条分类文案（连接失败不再显示字面 key）；鸿蒙生物锁由"假开关 + `AUTH_TYPE=NONE`"改为真 `userAuth`（FACE/FINGERPRINT@ATL3，未录入降级 PIN）两档持久化（启动闸门 / 查看凭据+连接前校验），`module.json5` 补 `ACCESS_BIOMETRIC`；安卓粘滞修饰键在存在锁定键时发送后不再"粘住"
- **P1 硬承诺项**：双端会话常驻通知 + 前台保活（Android `EasyRdpFgService` dataSync 服务 + `POST_NOTIFICATIONS`；鸿蒙 `backgroundTaskManager` 长驻任务 + 通知动作「回会话/断开全部」）；双端系统分享接入（`.rdp/.json/.erdp-template/.erdp-backup` 点开直达导入向导，含冷/热启动）；安卓 M5 模板库与 M6 导入导出/灾备包全链接线
- **P2 对齐矩阵**：安卓 M2 网关/敲门/高级三段真表单（地址粘贴解析、备用节点、`gateway_health_check`、TOFU 指纹固定、knockd.conf 解析、fwknop SPA 随机、色深/剪贴板/连接后命令）、M3 会话页（快照/时长/帧率/4 会话上限/断线重连）、M1 卡片七项动作（含生物闸门复制凭据）、M9 六位 OTP + NLA 补填层、M10 真实调用边界驱动；鸿蒙 Tab 安全区与图标 24、旋转 offset 重算保持视口中心、触控板分段加速度 + 长按拖拽 + 指针层、M1/M2/M5/M6 缺项、反馈真实提交、组合键管理、蜂窝提醒与流量估计
- **文件剪贴板双向真正打通（R-20261211-002）**：引擎新增 `EASYRDP_CLIP_DL_DIR` 落地根注入与 `ffi::latest_received_batch()`——**根因是落盘目录依赖 `USERPROFILE`，安卓根本没有该变量，文件下行此前一直静默跳过**；`session_clipboard_files_send` 走真实 `RdpSession::send_clipboard_files`，`poll` 改为真实回报已落地文件
- **移动端后端命令补齐**：新增 `mobile_import_stage`（缓存目录落盘、文件名只留 `[A-Za-z0-9._-]` 防穿越）、`mobile_export_payload`（json/rdp 双格式、密码恒本机密文）、`mobile_export_dir`、`import_dr_package`（连接+分组+模板+设置白名单恢复）、`mobile_credential_read`（DPAPI/AES-GCM 同源解密）；`SaveArgs` 增 `colorDepth`（真下传引擎）/`redirectClipboard`（真下传）/`postConnectCommand`（落库，引擎无 post-connect API）
- **鸿蒙 OTA 验签落地**：新增 `common/ota.ets` —— Ed25519（SPKI DER + `cryptoFramework.createVerify`）多公钥验签，与桌面 `updater.rs` **同钥同语义**（首项现役钥逐字节一致），任一公钥通过即 PASS、全失败 fail-closed；清单规范串与 `serde_json::to_string` 对齐；更新页显示当前/最新版本与更新说明，验签失败原文拒绝，发现新版仅给「打开下载页」（不自动安装）；已用线上真实清单做离线正/反向与联网端到端三重验签
- **i18n 与 token 单源**：四语 645 键全量对齐（`mob.*` 361，新增 P0/P1/P2/OTA 词条四语同步、过期文案改写）；移动端 CSS 变量改由 `scripts/gen-mobile-tokens.mjs` 从 `design-tokens.json` 生成（43 变量，`--check` 可校验），删除手写 token 与重复补丁块
- **构建与验证链**：`scripts/build-android.ps1` 增 `-Mode check`（Android 目标类型检查 5 分钟级）与 `-Mode lib`（只产 `.so` 直编路径，规避 tauri-cli+gradle 并发内存挤压）；旧 92KB 鸿蒙单页解除装配（`main_pages.json` 仅 `pages/Index`）；新增 `docs/真机验收清单-手机版UI.md` 与 `verification/mobile-ui-20261210/` 证据归档；`cargo test --features custom-protocol,native` 93 项全绿

### v0.6.8（2026-12-11）

手机版 UI 方案核实缺口全量收口（R-20261211-001 / R-20261211-002）：

- **P0 安全与可用性**：四语补齐 `err.nla/err.network/err.tls/err.local/err.serverLogoff/err.unknown` 六条分类文案（连接失败不再显示字面 key）；鸿蒙生物锁由"假开关 + `AUTH_TYPE=NONE`"改为真 `userAuth`（FACE/FINGERPRINT@ATL3，未录入降级 PIN）两档持久化（启动闸门 / 查看凭据+连接前校验），`module.json5` 补 `ACCESS_BIOMETRIC`；安卓粘滞修饰键在存在锁定键时发送后不再"粘住"
- **P1 硬承诺项**：双端会话常驻通知 + 前台保活（Android `EasyRdpFgService` dataSync 服务 + `POST_NOTIFICATIONS`；鸿蒙 `backgroundTaskManager` 长驻任务 + 通知动作「回会话/断开全部」）；双端系统分享接入（`.rdp/.json/.erdp-template/.erdp-backup` 点开直达导入向导，含冷/热启动）；安卓 M5 模板库与 M6 导入导出/灾备包全链接线
- **P2 对齐矩阵**：安卓 M2 网关/敲门/高级三段真表单（地址粘贴解析、备用节点、`gateway_health_check`、TOFU 指纹固定、knockd.conf 解析、fwknop SPA 随机、色深/剪贴板/连接后命令）、M3 会话页（快照/时长/帧率/4 会话上限/断线重连）、M1 卡片七项动作（含生物闸门复制凭据）、M9 六位 OTP + NLA 补填层、M10 真实调用边界驱动；鸿蒙 Tab 安全区与图标 24、旋转 offset 重算保持视口中心、触控板分段加速度 + 长按拖拽 + 指针层、M1/M2/M5/M6 缺项、反馈真实提交、组合键管理、蜂窝提醒与流量估计
- **文件剪贴板双向真正打通（R-20261211-002）**：引擎新增 `EASYRDP_CLIP_DL_DIR` 落地根注入与 `ffi::latest_received_batch()`——**根因是落盘目录依赖 `USERPROFILE`，安卓根本没有该变量，文件下行此前一直静默跳过**；`session_clipboard_files_send` 走真实 `RdpSession::send_clipboard_files`，`poll` 改为真实回报已落地文件
- **移动端后端命令补齐**：新增 `mobile_import_stage`（缓存目录落盘、文件名只留 `[A-Za-z0-9._-]` 防穿越）、`mobile_export_payload`（json/rdp 双格式、密码恒本机密文）、`mobile_export_dir`、`import_dr_package`（连接+分组+模板+设置白名单恢复）、`mobile_credential_read`（DPAPI/AES-GCM 同源解密）；`SaveArgs` 增 `colorDepth`（真下传引擎）/`redirectClipboard`（真下传）/`postConnectCommand`（落库，引擎无 post-connect API）
- **鸿蒙 OTA 验签落地**：新增 `common/ota.ets` —— Ed25519（SPKI DER + `cryptoFramework.createVerify`）多公钥验签，与桌面 `updater.rs` **同钥同语义**（首项现役钥逐字节一致），任一公钥通过即 PASS、全失败 fail-closed；清单规范串与 `serde_json::to_string` 对齐；更新页显示当前/最新版本与更新说明，验签失败原文拒绝，发现新版仅给「打开下载页」（不自动安装）；已用线上真实清单做离线正/反向与联网端到端三重验签
- **i18n 与 token 单源**：四语 645 键全量对齐（`mob.*` 361，新增 P0/P1/P2/OTA 词条四语同步、过期文案改写）；移动端 CSS 变量改由 `scripts/gen-mobile-tokens.mjs` 从 `design-tokens.json` 生成（43 变量，`--check` 可校验），删除手写 token 与重复补丁块
- **构建与验证链**：`scripts/build-android.ps1` 增 `-Mode check`（Android 目标类型检查 5 分钟级）与 `-Mode lib`（只产 `.so` 直编路径，规避 tauri-cli+gradle 并发内存挤压）；旧 92KB 鸿蒙单页解除装配（`main_pages.json` 仅 `pages/Index`）；新增 `docs/真机验收清单-手机版UI.md` 与 `verification/mobile-ui-20261210/` 证据归档；`cargo test --features custom-protocol,native` 93 项全绿

### v0.6.7（2026-12-10）

手机版首发收口与发布链修复（R-20261210-001）：

- **鸿蒙手机版全量业务 UI 落地**（R-20261210-001 完成）：H1 壳工程占位页替换为 4 Tab 完整信息架构（连接中心/会话/工具/我的）——连接管理（新建/编辑/搜索/分组/收藏/网关配置/敲门/凭据加密存储）、RDP 会话画布（ArkWeb+NAPI 帧通道、直接触控/触控板双模式、dock 七键、软键盘增强条、组合键面板、剪贴板面板、捏合缩放/双指滚动/长按右键）、连接进度状态机页、会话保活与恢复；**坐标映射改单源 frameRect**（渲染区=映射区），真机实测点击映射精确命中
- **安卓手机版 release 打包链修复**：直编路径（cargo --features custom-protocol,native + gradle 跳过 tauri rust 插件任务）——解决 tauri-cli 2.13 Android --features 不传递导致引擎 stub/frontendDist 未嵌入/devUrl 回退 localhost:5173 三类构建缺陷；jniLibs 符号链接与 Defender 拦截 .so 写入的注入修复；产物 arm64 release APK ~26MB（含原生 FreeRDP 静态引擎 + 内嵌前端资产）
- **四语扩展与长度适配**：中文简体/中文繁体/English/한국어 全量 506 键对齐（移动端 mob.* 228 键），英文/韩文长文案自动换行与截断策略落地；语言切换即时生效+冷启保持
- **品牌与主题**：品牌 LOGO/启动图标与 Windows 端同源；深/浅主题 × 三强调色，浅色主色调与桌面端一致
- **NLA 真机实连**：HarmonyOS 真机连 Windows 测试机（RDP）——NLA 认证、桌面首帧渲染、17~22fps 帧流、触控转发与远端响应全链通过；安卓侧 UI 内嵌渲染与引擎加载通过
- **构建脚本固化**：`scripts/build-android.ps1`（probe/tauri 双模式、-ReleaseBuild）、scripts/build-android-deps.ps1（OpenSSL+FreeRDP android 静态依赖）、scripts/gen-i18n-ets.ps1（i18n rawfile 生成）

### v0.6.6 移动端首发（Android / HarmonyOS，2026-12-10）

手机版 UI 重构与原生引擎落地（方案 docs/方案-手机版UI设计.md）：

- **Android（APK，arm64 release，~28MB）**：4 Tab 手机 UI（连接/会话/工具/我的）+ 会话画布（直接触控/触控板双模式、dock 七键、软键盘增强条、组合键面板、剪贴板面板）+ 连接中心（搜索/分组/收藏/FAB）+ 表单（网关/敲门/高级折叠区）+ 连接进度状态机页 + 四语（简中/繁中/英/韩）+ 深浅主题×三强调色 + 品牌 LOGO 与 Windows 端同源；原生 FreeRDP 引擎静态链接（custom-protocol 生产模式）
- **HarmonyOS（HAP，~17MB，签名）**：同套 4 Tab 信息架构与画布交互（ArkTS 原生实现）；坐标映射（frameRect 单源）修复后真机实测：NLA 连 Windows（.26:3389）→ 桌面首帧完整渲染 → 帧流 18~22fps → 触控映射精确命中（mapped 与视觉位置一致）→ 远端光标响应；四语 506 键全量对齐；语言切换即时生效+重启保持；品牌 LOGO/启动图标与 Windows 端一致
- **引擎补丁**：Tauri 侧 InputPayload::Unicode/Sas 通道（IME 文本直打远端 + SAS 扩展扫描码）；鸿蒙 NAPI 复用既有 send_unicode_text 全链
- **构建链修复**：安卓静态依赖重建脚本（scripts/build-android-deps.ps1，OpenSSL 3.6.5+FreeRDP 2.11.2 android-arm64）；直编路径（cargo --features custom-protocol,native + gradle，跳过 tauri rust 插件任务）解决 tauri-cli features 丢失；Defender/符号链接导致的 so 注入失败修复
- 真机验收：Mate40Pro（安卓）/Mate60Pro（鸿蒙）双端装机/UI/四语/主题/品牌/NLA 实连/画面流/触控链路全绿

### v0.6.6（2026-12-09）

OTA 换钥防断代（R-20261209-001）：

- 多公钥验签过渡（R-20261209-001）：客户端 `updater.rs` 新增 `OTA_PUBKEYS_B64` 公钥列表（首项恒为现役钥），清单验签逐钥比对、任一通过即 PASS，全部失败才拒绝（fail-closed 语义不变，对齐 XDownload R-20261208-001 同款模式）；单钥常量 `OTA_PUBKEY_B64` 保留兼容。排查实证 v0.2.0→v0.6.5 共 30 版现役钥恒等、钥材料零泄漏、无存量断代，本条为未来换钥（发布机失陷/私钥泄漏/主动轮换）的前置代码防线——单钥结构下直接换钥 = 全部存量客户端验签必败且无法回装 = 永久断代
- 换钥三步收敛预案成文（R-20261209-001）：docs/方案-在线更新机制.md 附录 A 落档——①发双钥中间版（latest.json 仍旧钥签，存量可验可升）→②check.php updates-log.json 版本分布确认活跃客户端迁入（双钥版占比 ≥99% 且旧单钥版 7 天无新增心跳，未达标则永不轮出旧钥）→③latest.json 改新钥签接管，旧单钥尾巴 fail-closed 接受停更；含异常分支（新钥泄漏回退/尾巴不降/master 换钥同构预案）；新 patch 号禁止复用历史版本号（0.5.1/0.6.2 同号内容漂移教训）
- 测试：多钥过渡语义 6 项新用例（新旧钥任一通过/第三方钥拒绝/无效钥跳过/空列表 fail-closed/内置列表解码/首项恒等现役钥），updater 模块 14 项全绿

### v0.6.5（2026-12-08）

鸿蒙移动端收尾与版本跟随（R-20261203-001 / R-20261202-001）：

- 鸿蒙移动端 P6 发布清单决策落档（R-20261203-001）：剪贴板 READ_PASTEBOARD 采纳授权路径——module.json5 声明 user_grant 权限 + 首次上行弹系统授权，拒绝授权时自动降级既有剪贴板缓存链路（功能不缺失）；网关协议零改动确认（ADR-08：Unicode 键入为客户端侧 InputEvent::UnicodeKey 枚举，已随 P4UX 落地）；HARMONY-DESIGN.md Unicode 键盘事件 flags 语义更正确认落地（仅 KbFlagsRelease=0x8000，0x400 旧语义已清除）
- 移动端版本跟随（R-20261202-001）：HarmonyOS versionName/versionCode 同步 0.6.5/60500，重新构建签名 HAP；真机回归自动化 harness 固化（scripts/verify-realdevice.ps1：装机冒烟 / NLA 实连 / 横竖屏旋转 / 多会话 / ARC 断网恢复 / 1080p 性能全项）
- 工程机制：需求池双通道一致性机制上线——机器池唯一权威，人工池台账自动投影，登记/状态流转/巡检三处钩子自动同步 + 巡检自愈，杜绝双池状态漂移

### v0.6.4（2026-12-04）

安全与工程机制（R-20261203-002 / R-20261128-004 / R-20261202-001 / R-20261203-003）：

- 网关证书 TOFU 指纹固定（R-20261203-002）：客户端首次网关连接采集证书 SHA256 指纹落盘（gw.fp.<host:port>），后续连接严格比对，不符即拒连并红字 HOST_MISMATCH 警示；allow_self_signed 豁免仅首次采集确认场景生效、不再持续放行，收口自签网关 TLS 被 MITM 的缺口；连接表单网关折叠区新增「已存指纹」提示与手动固定输入框（手动优先于已存），模板导出自动剥离指纹防泄露
- 目录品牌化统一（R-20261128-004）：仓库目录名对齐品牌大小写（EasyRDP-agent / EasyRDP-gateway / EasyRDP-site、crates 下 EasyRDP-core/rdp/pixels），构建产物路径统一至 EasyRDP\dist（旧路径 junction 兼容），Cargo workspace 与发布脚本引用同步修正
- 移动端版本号跟随制（R-20261202-001）：Android/HarmonyOS versionName 恒等于桌面当前发布版（首发对齐 0.6.3），versionCode 按派生公式严格单调递增，包名复用 cn.easyrdp.client
- 测试基建修复（R-20261203-003）：easyrdp-app 测试 exe 补齐 Common-Controls v6 manifest（构建期 link-arg-tests 注入 + 运行期 runner 外部 manifest 兜底双轨），裸 cargo test 全部用例可启动全绿
### v0.6.3（2026-11-28）

UI 细节（R-20261128-003）：

- 标题栏三按钮粗细统一（R-20261128-003）：最小化/最大化/关闭三按钮图标全部 SVG 化（11×11 viewBox，1.5 描边，currentColor 自适应主题），此前最大化按钮为 1.6 描边、与另两按钮视觉粗细不一致；`.tb-btn` 同步 flex 居中，三按钮视觉权重完全一致

### v0.6.2（2026-11-28）

UI 细节与默认体验（R-20261128-001 / R-20261128-002）：

- 默认窗口尺寸调整为 923×667（R-20261128-001）：对齐用户实际使用习惯的实测像素（无边框窗口 GetWindowRect 即客户区）；仅影响首次运行/无窗口几何记忆时的默认值，已有用户的窗口大小由 v0.6.1 窗口几何记忆保护不受影响
- 标题栏最大化按钮图标优化（R-20261128-002）：四方框字符「□」字形偏小，替换为内联 SVG 空心方框（11×11 viewBox，1.6 描边，currentColor 自适应主题），与最小化/关闭按钮视觉权重一致

### v0.6.1（2026-11-27）

窗口几何记忆修复：

- 启动恢复失效根治：`load_window_geometry` 依赖 `APP_DATA_DIR` 缓存，但缓存仅在前端调用 `load_settings` 命令后登记，而 `setup` 阶段应用几何时 webview 尚未加载，缓存必空 → 启动永远按默认 1080×700 打开。现与保存侧对齐补 `app.path()` 回退并登记缓存
- 断开会话冲掉手动调整：`restoreWindowSize()` 断开后把窗口硬重置为固定 1080×700，用户拖拽后的尺寸在关闭前就被冲掉。现改为调用新增 `get_window_geometry` 命令恢复上次关闭时的大小/位置，读取失败才回退默认值
- 行为恢复为既有承诺：拖边缘改变大小 → 关闭 → 再开，按关闭时的大小/位置/最大化状态打开

### v0.6.0（2026-11-27）

里程碑版本（需求池累计满 10 条触发 minor 升级，2026-11-26 官网反馈批次 R-20261126-001~008）：

- 拖动残影根治（R-20261126-001）：原生窗口 WM_PAINT 重绘几何与 present 直绘完全对齐（画面从标题栏下方起绘、高度扣除标题栏），消除拖动/改尺寸时顶部错位与底部旧像素残留；非整数缩放比下 StretchDIBits 统一 COLORONCOLOR 拉伸模式，杜绝半像素混合残迹
- .rdp 批量导入收口（R-20261126-002）：功能已在 v0.2.1 之后的版本提供（导入JSON 向导：多文件混选、预览勾选、目标分组、重复高亮与跳过/覆盖/保留去重策略），本版随说明告知反馈用户升级即可使用
- 剪贴板通道重连自愈（R-20261126-003）：网络抖动断线重连后 CLIPRDR 虚拟通道自动重建（上下文重登记、悬垂指针覆盖防线、缓存文本待 MonitorReady 后自动重新公告），复制粘贴无需再手动重开会话
- 分组与多会话收口（R-20261126-004）：连接分组（3 层树 + 8 色标记 + 拖拽归类）与多会话并行（会话条显示数量 + 快捷断开，v0.2.1 之后版本均已提供）；多标签页形态评估为后续版本需求
- 剪贴板大文本优化（R-20261126-005）：远端→本地文本写入移出 FreeRDP 事件线程（异步落盘，粘贴不再卡画面）；UTF-16 解码严格校验 + 乱码归因日志（非法序列/奇数字节长度明确责任在远端）
- 会话帧率显示 + 一键截图（R-20261126-006）：原生窗口标题栏新增「截图」按钮与「N fps」帧率显示（网络/会话质量参考）；画布路径工具栏新增 📷 截图按钮，两路均保存到「图片\EasyRDP」
- 启动黑窗根治（R-20261126-007）：git 探测/同步与连接前命令钩子的子进程全部加 CREATE_NO_WINDOW，GUI 下不再闪现黑色控制台窗口
- 灾备包导出入口（R-20261126-008）：连接中心新增「灾备包」按钮——连接 + 分组 + 模板 + 设置单文件 JSON 备份（密码保持本机加密，跨机恢复需重填凭据）

### v0.5.2（2026-11-26）

OTA 升级死循环根治（R-20261123-001）：
- 打包防线：make-release-assets.ps1 改为 CARGO_TARGET_DIR 感知（C:\er-target 优先）+ PE FileVersion 双重硬校验，杜绝陈旧二进制混入发布资产（v0.5.1 资产实为 0.5.0 内容的实证修复）
- 落位修复：升级落位支持跨卷（%APPDATA% ↔ 安装盘异卷 rename 必败场景），改走「同卷临时名 copy + rename 原子落位」重试，兼容杀软瞬时占用
- 回滚修复：落位失败回滚固定回原始 exe 路径，不再把旧版内容留在新版本文件名下（消除「名新实旧」僵尸导致的无限升级循环）；启动自愈延迟替换同场景同步修复

### v0.5.1（2026-11-23）

云网关目标机 Agent 反向注册（R-20261122-006，四期）：
- 内网目标机（无公网 IP、仅可出网）经 easyrdp-agent 反向隧道接入云网关：agent-wire/1 帧协议（DIAL/OPEN_OK/OPEN_ERR/DATA/CLOSE/PING/PONG，心跳 30s×3 判死），网关 GET /agent/connect + AgentRegistry，隧道层 agent 分支复用既有转发泵
- 新增 easyrdp-agent crate：Windows 服务、--enroll 换取 AgentToken（DPAPI 落盘）、指数退避重连、DIAL 白名单仅限配置内 local_backend（默认 127.0.0.1:3389）
- 资源管理全链路：用户自助登记 direct/agent 两形态（direct 公网 3s 试连探测 + SSRF 防线；agent 一次性 enrollment token 10 分钟）、gw-admin.html 资源管理卡片、admin.html 用户资源管理、网关 /admin/resource + 动态资源注册表落盘恢复、每用户 3 台配额、/agent/enroll
- 注册→邮箱验证→自动审批→签发既有链路零改动，客户端与签发 UI 零感知

### v0.5.0（2026-11-21）

里程碑版本（需求池累计满 10 条触发 minor 升级，R-20261121-001/002/003）：
- 连接失败 UX 根治（R-20261121-001）：连接失败自动关闭原生窗口，不再残留全黑窗口；错误按映射表转为用户可操作提示——网关传输失败（13185）、策略矩阵 403 拒绝、后端不可达/超时（504）、Token 过期 401、TLS 证书校验失败
- 网关回环桥可观测性（R-20261121-002）：桥接失败信息接入客户端 debug 日志（替换 eprintln!，GUI 下不再丢失）；「回环桥就绪」日志按 use_tls 输出真实 ws/wss scheme
- 发布门禁（R-20261121-003）：release.sh 新增 POLICY-GATE——网关配置模板必须含 [policy] 段与至少一条 [[policy.rules]]，缺失即终止发布（固化 2026-11-21 生产策略矩阵 deny-by-default 403 事故教训）

同批已开发条目（R-20261122 系列，随本版收口）：
- 端口敲门客户端兼容（R-20261122-001）：新增「高级/端口敲门」折叠区——连接前命令钩子 preConnectCommand（超时 15s、非 0 退出中止）、knockd 序列敲门（UDP/TCP，knockd.conf 导入）、fwknop SPA 单包授权（libfko 实现，SPA 密钥 DPAPI 保护）、开门状态可视化与失败分类文案
- fwknop SPA 互通改造（R-20261122-002）：SPA 改走 fwknop 官方 libfko 2.6.10 vendor 静态编译，与原生 fwknopd 逐字节互通（真机 WSL2 验证通过）；SPA 密钥语义变更见 docs/SPA密钥语义变更说明-20261122.md
- gateway 测试稳定性修复（R-20261122-003）：wss 自签证书 e2e 两例并行 KeyMismatch 竞态修复（证书改内存加载，75/75 全过）
- CI 配置约定（R-20261122-004）：Windows 构建 CARGO_TARGET_DIR 固定短路径 C:\er-target（规避 MSVC D8050），vendor libfko Linux gcc 编译双平台验证
- Linux 密钥保护升级（R-20261122-005）：非 Windows 平台由 plain: 明文回退升级为 0600 主密钥文件 + AES-256-GCM（enc: 格式，旧 plain: 数据下次保存自动迁移），双平台 129 例全绿
### v0.4.3（2026-11-21）

- 来源归因对齐 EasySSH（R-20261120-005）：服务端四级归因管线（票据精确 high/超窗 low → 同 IP 票据扫描 → 方案 B 启发式 → IP 段兜底）、origin 全字段（来源分类/来源链接/下载时间/归因时间/访问流水联查）、后台 bySrc 来源分布与设备明细「来源归因」区块、下载票据签发补 src/url 分类；客户端下载票据注入上报机制与 EasySSH 语义一致（本版客户端无功能变化，随版构建收口）

### v0.4.2（2026-11-21）

- 在线升级「文件被占用」兜底自动接力闭环：替换被占用时写延迟标记后自动重启完成落位，新版自动拉起 + 快捷方式自动改指，全程零人工二次点击（R-20261120-003）
- 遥测上报频控改造：软件更新新版后每次打开必上报一次动态（版本变更放行），同版本重复启动保留按日去重（R-20261120-004）
- 修复「导出」按钮悬停手册链接错指 export.html：改指 export-json.html（导出 JSON）（R-20261120-006）
- 官网全站页脚展示版本号并随版本发布自动同步（curate_site.py 旧→新自动替换）（R-20261120-007）
- 网关安全修复（P0）：占位登录公网暴露封堵——allow_placeholder_login 总闸 + 生产默认关闭 + nginx 热修复层（R-20261120-008）
- 网关新增：用户侧云网关 Web 管理台 gw-admin.html（注册/登录/自助签发短期 token/我的资源/吊销授权）+ 网关 /admin/issue 内部签发端点 + api/gateway/issue.php 回环签发（R-20261120-009）
- 手册与 FAQ 云网关口径矛盾修正：gateway.html 补用户服务台入口与服务状态说明，faq.html 对齐 0.4.2 口径（R-20261120-010）

### v0.4.1（2026-11-20）

- 修复首次启动闪现 PowerShell 黑窗：开始菜单快捷方式生成子进程补 CREATE_NO_WINDOW（R-20261119-006）
- 取消远程桌面窗口强制置顶：普通窗口可覆盖其上，交互以点击指定；全屏/重连层级逻辑保留（R-20261119-008）
- 修复悬停说明层「详细手册」链接无法点击：层内悬停保持/离开延迟隐藏，跨间隙不再提前消失（R-20261120-001）
- Git 同步「未检测到系统 git」报错增强：客户端内嵌处理说明 + 官网帮助页直达（easyrdp.cn/manual/git-sync-no-git.html），官网新增详细帮助页与相关页面互链（R-20261120-002）
- 官网下载链接隐藏化：直链文件 URL 改为签名 Token 中转下载（HMAC+滑动窗口+IP 段绑定+并发上限，支持断点续传与多线程下载器），页面静态内容不再暴露真实文件 URL（R-20261119-007）
- 官网访客统计「已产生设备的访客记录」补全：无票据客户端上报按「同 IP 段 ≤24h」自动关联官网 UV 访客（R-20261119-010）
- 官网后台访客统计「已产生设备的访客记录」卡片双层嵌套清理为单层（R-20261119-011）
- 官网 404 页遗留打点清理：移除失效 visit-beacon.js 引用与死接口打点（R-20261119-012）

### v0.3.14（2026-11-19）

- 修复启动升级横幅 90 秒空窗死角：静默检查从启动后 90s 提前到 5s，检查失败自动 90s 兜底复查（打开应用即能发现新版横幅）

### v0.4.0（2026-11-19）

里程碑版本（需求池累计满 10 条触发 minor 升级）：

- 窗口尺寸记忆：缩放/拖拽/最大化状态持久化，下次启动按关闭时大小打开；越界与异常值自动回退默认（R-20261119-002）
- 功能按钮悬停极简说明弹出层 + 说明尾部「详细手册 ↗」系统默认浏览器直达官网对应页（easyrdp.cn 域白名单，禁止内嵌 webview）（R-20261119-003）
- 官网新增全套用户级操作手册（manual/ 11 个功能页 + 总目录），客户端按钮与手册页一一对应（R-20261119-003）
- 遥测设备信息对齐 EasySSH 8 项口径：新增 CPU/内存档/磁盘档/显卡采集，操作系统升级为产品名+DisplayVersion（纯 WinAPI 原生采集，无子进程）（R-20261119-004）
- portable 免安装版任务栏固定引导：未固定时一次性弹窗引导，走系统正规固定流程（ShellExecute pintotaskbar），绝不裸写 TaskBar 目录；显式 AppUserModelID + 开始菜单快捷方式加固（R-20261119-005）
### v0.3.13（2026-11-18）

- 多网关高可用：备用网关列表/故障转移/健康探测/快捷方式跟随（R-20261118-016）
- 本地帧管线 SIMD/GPU 加速：easyrdp-pixels 库（feature 门控，默认关；真机 bench 2.7x）（R-20261118-017）
- 网关 Web 管理控制台 + SSO/OIDC Authorization Code 真实对接（R-20261118-018）
- 会话快照浮层显示修复（挂载即自删 bug）

### v0.3.12（2026-11-18）

- 会话快照预览：卡片悬停看最近会话画面（R-20261118-013）
- 团队模板库：凭据剥离的模板导出/导入/管理（R-20261118-014）
- Profile Git 同步：connections/groups/templates git 化，跨机凭据安全语义（R-20261118-015）
- 横幅「立即升级」全流程化（进度/结果/重试在横幅内完成）
- 网关配置区官方提示 + 完整地址粘贴解析

### v0.3.11（2026-11-18）

- 多显示器优化：显示器枚举/指定屏全屏/跨屏全屏/分辨率联动（R-20261118-010）
- 网关 wss TLS + TOTP 二次认证；客户端自签豁免勾选与 OTP 弹码重试（R-20261118-012）
- 网关策略矩阵（deny-by-default + 热加载）+ 审计过滤与 CSV 导出（R-20261118-011）

### v0.3.10（2026-11-18）

- 收藏与分组增强：分组嵌套树、拖拽排序、收藏置顶栏、分组 8 色着色（R-20261118-007）
- 批量导入与去重：多文件 .rdp/JSON 混选、向导预览、三策略去重、逐条错误报告（R-20261118-008）
- JSON Profile Schema 校验：draft-07 schema、导入前校验带 JSON Pointer 定位、linkdesk schema/validate CLI（R-20261118-009）
- 官网 JSON Profile 规范文档与实现对齐

### v0.3.9（2026-11-18）

- 在线升级后文件名跟随新版本：EasyRDP-&lt;新版本&gt;-portable.exe（旧版保留 .bak 回滚；快捷方式自动改指；固定名安装不受影响）

### v0.3.8（2026-11-18）

- 修复升级横幅当日配额死角：启动检查不再因「每日一次」跳过，发版当天必定被发现
- 手动检查发现新版同样挂常驻横幅；已是最新时清除横幅与记录

### v0.3.7（2026-11-18）

- 网关接入（F4 MVP）：连接表单网关配置区 + 本地回环桥经网关 WS 隧道转发 RDP 流量
- 网关凭据 DPAPI 加密（旧明文 JSON 自动迁移；.rdp 导出不含网关凭据）
- 网关审计后台（F5 轻量）：gateway 审计导出端点 + 官网后台「网关审计」卡片
- OpenSSL legacy provider 环境依赖测试条件跳过

### v0.3.6（2026-11-18）

- 修复在线升级下载期间 UI 未响应（同步命令转 async，主线程不再被下载阻塞）
- check_update 同步转 async

### v0.3.5（2026-11-18）

- 常驻升级横幅（R-20261118-002）：发现新版本后标题栏下方常驻提示，「立即升级」一键进入设置 → 更新并启动安装；✕ 仅本次会话隐藏
- 发现新版当天强制复查：daily 判重仅对无新版结果生效，发现新版后每次启动强制复查并重新提示
- 升级成功自动清除提示与横幅

### v0.3.4（2026-11-18）

- **组合键输入框按键捕获**（R-20261117-012）：设置页组合键输入框获得焦点后进入捕获模式，直接按下键盘组合自动填入等价格式串（Win/Ctrl/Alt/Shift + 主键；Esc 清空退出；纯修饰键不填入；捕获期间抑制系统快捷键）。
- **客户端匿名遥测上报**（R-20261118-001 客户端部分）：首次启动异步上报匿名设备信息（anonId、版本、操作系统、架构、语言——白名单字段，不含任何个人信息；每日一次；失败全静默不阻塞启动）。携带官网下载票据（ticket.id）时自动归因，官网后台「已产生设备的访客记录」随之出数据。
- 官网同批增强（后台 4 标签/IP 完整显示与归属地/登录记忆/邮件通道/英文版/SEO）详见官网更新记录 v1.5.0。

### v0.3.3（2026-11-17）

剪贴板补全版本：文本剪贴板协议修复（真机确认双向正常）+ 文件剪贴板双向传输新功能（真机确认双向正常）。

#### Fixed 修复

- **本地复制无法粘贴到远程桌面（文本方向，R-20261117-008 同源延伸/R-20261117-011）**：客户端剪贴板公告早于 Monitor Ready 属协议乱序，严格服务端静默丢弃；改为等 Monitor Ready/Capabilities 交换完成后公告（未就绪时缓存待补发）。另：连接 10s 仍未收到 MonitorReady 时底部提示「远端剪贴板服务未就绪（rdpclip 未响应）」（远端会话 rdpclip 停摆时任何客户端都失效，提示引导用户重启远端 rdpclip）；引擎调试日志保留数 5→20

#### Added 新增

- **文件剪贴板双向传输（R-20261117-011）**：实现 CLIPRDR FileContents 标准协议——本地 Explorer 复制文件（HDROP 枚举）后向远端公告命名注册格式 FileGroupDescriptorW + FileContents（长格式名），远端粘贴时按 FileContentsRequest 回应 FILEDESCRIPTOR 清单与内容分块（1 MiB 读盘）；反向远端复制文件自动拉取清单并分块下载落地到「下载\EasyRDP-Clipboard\<时间戳>\」，写入本地 HDROP 剪贴板并底部提示「已接收 N 个文件」。能力协商启用 CB_STREAM_FILECLIP_ENABLED + CB_FILECLIP_NO_FILE_PATHS（路径不出网线，仅传描述符与内容流）；防护：接收内容签名比对去重（重复公告不重复下载/不回环）、单次 ≤128 个文件、单文件 ≤2GiB、目录以空目录语义传递；远端→本地文本方向同步经 FormatDataRequest(FileGroupDescriptorW) 延迟获取（随公告即时拉清单，随粘贴分块传输）

### v0.3.2（2026-11-17）

提示整合收尾 + 检查更新签名校验根因修复版本（需求池 R-20261117-003/008 触发；R-20261117-010 反馈确认关闭）。

#### Fixed 修复

- **检查更新「升级清单签名校验失败，已拒绝」根因修复（R-20261117-008）**：客户端规范串重建经 serde_json `json!`/Value 序列化，其 Map 默认按字段名字母序输出（file 排在 latestVersion 前），与服务端签名的固定字段顺序（latestVersion→file→notes→sha256）不一致，导致**任何版本**检查更新都必然验签失败（v0.3.1 时的「补传时间差」结论有误）。修复：改为按约定顺序手工拼接规范串（每字段单独 serde_json 转义），端到端探针（Rust 语义 + ed25519_dalek）对现役清单验签 VALID，并新增字段顺序回归测试

#### Changed 变更

- **连接提示单一显示位（R-20261117-003）**：取消连接表单按钮右侧 #msg 提示（与底部状态提示区内容重复），flash 操作反馈全部整合到底部 conn-hint 状态提示区（带防覆盖 token，不冲掉连接生命周期状态），index.html + main.js 同步落地

#### Notes 说明

- **官网反馈 Win 键无效（R-20261117-010-1）**：与 R-20261117-004 同根因，已随 v0.3.1 修复（组合键持键 80ms 发送）；**连接后主界面不隐藏、支持多会话窗口（R-20261117-010-2）**：R-20261116-007 多会话并行已实现（主界面不再 hide，每会话独立原生窗口），本条反馈关闭

### v0.3.1（2026-11-17）

真机复测快速修复版本（需求池 R-20261117-004/005/006/007/008 五条触发）。

#### Fixed 修复

- **「发送 Win 键」无效修复（R-20261117-004）**：组合键菜单 down/up 零间隔发送被服务端/远端应用丢弃；改为按下后持键 80ms 再释放（模拟真实按键节奏），全部组合键菜单项统一受益
- **小键盘 Del 键 NumLock 开启时误发 Del 修复（R-20261117-005）**：NumpadDecimal 二义键在本地 NumLock ON 时改发主键盘句点码位 0x34（与 mstsc 一致）；NumLock OFF 保持 Del 码位

#### Changed 变更

- **标题栏 SAS 槽文案改为「发送」（R-20261117-006）**；**关闭按钮字形改为字母 X（R-20261117-007）**

#### Notes 说明

- **v0.3.0 检查更新「签名校验失败」（R-20261117-008）**：当时误判为 OTA 清单补传时间差；真正根因（客户端规范串字段顺序错乱）已随 v0.3.2 修复
### v0.3.0（2026-11-17）

里程碑版本（需求池累计 28 条触发 minor 升级；R-20261117-001/002 两条新需求 + R-20261116-023/024/025/026 四条残影根治随本版发布）。

#### Added 新增

- **远程窗口组合键下拉菜单（R-20261117-001）**：标题栏 SAS 槽点击弹出菜单——发送 Ctrl+Alt+Del（SAS）/ 发送 Win 键 / Win+D（显示桌面）/ Win+E（文件资源管理器）/ Win+R（运行）/ Win+L（锁定远程）/ Ctrl+Shift+Esc（任务管理器）/ Alt+Tab（切换窗口）。设置中心新增「⌨ 组合键」全局分组：自定义组合键（名称 + 组合键串，支持 Win/Ctrl/Alt/Shift/单键/F1-F12/方向键等），保存于 settings.json `customCombos`，SAS 菜单底部动态展示，对所有会话生效。发送通道 = InputEvent::Key VK 序列（与打字通道同源）；SAS 仍走专用 PDU 序列
- **连接状态友好提示区（R-20261117-002）**：连接表单底部原「α 预览版」说明行改为实时状态提示区——连接中（蓝）/ 已连接（绿）/ 连接失败（红，附原因）/ 远程会话已断开（红，附原因）。main.js setConnHint 驱动，rdp-view.js 原生窗口打开与 disconnected 事件同步

#### Fixed 修复

- **方块残影根治（R-20261116-023/024/025/026，GHOSTFIX4/5）**：增量贴图管线默认停用（EASYRDP_ENABLE_DELTAS=1 显式启用），只走「EndPaint 门控 + 整帧双路校验和快照」全帧通路，发射线程终点闸门兜底；呈现层帧世代计数（FRAME_GEN/BACKING_GEN）封堵 WM_PAINT blit 旧背板通道；撤销首刷抑制与守卫的连锁回归。真机复测载入/悬停/拖动/点击五场景方块残影全部消除（用户确认）
### v0.2.2（2026-11-16）

残影根治版本（需求池 R-20261116-023/024/025/026 四条触发）。

#### Fixed 修复

- **方块残影根治：增量贴图管线默认停用（GHOSTFIX4-R023）**：载入/按钮悬停/窗口拖动/图标拖动/点击五场景方块残影的载体是增量管线本身（tile 从合成缓冲逐包抠像素 → 16ms 合并批 → 呈现层贴回帧存储），多级时序缝隙无法逐一封堵。现默认只走「EndPaint 门控 + 整帧双路校验和快照」全帧通路（撕裂即丢弃不发射），结构上不存在旧 tile 贴回通道；增量模式改为 EASYRDP_ENABLE_DELTAS=1 显式启用（实验对照用），发射线程终点再加最后一道闸门（任何来源 Delta 任务直接丢弃）
- **呈现层陈旧背板通道修复（GHOSTFIX5-R023）**：帧存储写入与窗口背板更新非原子，间隙内 WM_PAINT 会 blit 旧背板呈现整幅旧画面（拖边缩放时边缘旧画面块闪现同源）。引入帧世代计数（FRAME_GEN/BACKING_GEN），背板世代落后于帧世代时禁止 blit 背板、直绘画帧分支
- **撤销首刷抑制与守卫撤销的连锁回归（GHOSTFIX2-R023 回收）**：此前引入的「首刷覆盖率 ≥80% 才发射」闸门造成载入期画面冻结在旧内容、且在全帧模式下有死锁风险（needs_full 无人清除），已整体撤销

#### Verified 验证

- 端到端审计（present-audit）：全帧模式下 pump delta=0、引擎仅发整帧快照；载入/欢迎屏/桌面各阶段抽帧目检无黑基底、无 tile 网格、无旧内容混入
### v0.2.1（2026-11-16）

残影专项修复版本（需求池 R-20261116-015/018/019/020/021/022 六条触发）。

#### Fixed 修复

- **远程桌面残影根因修复（呈现层 Delta/全帧时序反转，R-20261116-020/021/022）**：主根因为 pump 中 Delta 增量进 16ms 合并批不上屏、而 NativeFrame 全帧立即 present——全帧到达后到期的旧 delta 批把旧像素写回 FRAME_STORE 并重绘脏矩形，造成旧画面闪回。修复：`NativeFrame` 臂先冲刷 pending Delta 批再 present 全帧，恢复严格事件序（结构性消除残影机制）。覆盖三场景：①载入远程画面过程闪烁残影（登录屏文字叠加）；②拖动远程软件窗口边缘闪现残影；③最小化/最大化/关闭按钮悬停闪现残影。真机流量回放量化：v0.2.0 旧行为在载入/notepad/拖动/最大化/按钮悬停场景产生 8 张残影帧（65 万旧像素），修复后该路径不存在
- **引擎快照一致性校验加固**：快照一致性从 17 行稀疏采样升级为整帧双路 u64 校验和（任意位置单字节级写入必被捕获）；FrameComposer 增加 painting 标志，EndPaint 批处理期间发射线程推迟快照（堵住 memblt/scrblt order 直写 primary_buffer 不经 FRAME_SYNC 的残留撕裂窗口）
- **present_delta 脏矩形 1px 欠覆盖修复**：脏矩形坐标与宽高改边缘点 round 取整（非整数缩放比下右/底边缘最多欠覆盖 1px 导致旧像素残留列），含窗口边界钳制
- **启动时闪现两个 PowerShell 控制台窗口修复（R-20261116-019）**：shortcuts.rs run_powershell 补 CREATE_NO_WINDOW（0x08000000），覆盖启动快捷方式刷新与手动生成/检测/刷新全部 PowerShell 调用路径

### v0.2.0（2026-11-16）

里程碑版本（需求池累计 14 条触发 minor 升级）。本版集中交付「设置体系 + 在线更新 + 多会话」三大功能簇。

#### Added 新增
- **软件端在线更新**（对标 EasySSH OTA 体系）：版本检测/加密下载/验签/原子替换/分离重启全链路——检测信封与下载包全程加密（AES-256-GCM 信封 + AES-256-CTR 文件包，独立 salt 派生密钥）；清单 Ed25519 签名验证（私钥只在发布端 secrets-vault，客户端内置公钥）；解密后 SHA-256 与清单双重比对；防降级（仅允许升级）；旧版 .bak 回退与 EBUSY 延迟替换自愈；服务端 api/update/check.php 信封接口与发布流程第 9 步自动生成加密升级包+签名清单
- **设置中心**：标题栏「⚙ 设置」弹窗，左侧分组导航（常规/外观/更新/快捷方式/关于）+ 右侧面板；settings.json 统一持久化（缺字段补默认、localStorage 兜底）
- **在线升级检测设置项**：自动检查开关（默认开，启动延迟 90s 静默检查）+ 检查频率（每次启动/每天一次）；当前版本显示；手动「检查更新」→ 新版提示+更新说明+下载/校验/安装阶段进度条；有新版非阻断 toast 提醒
- **皮肤/主题切换**：深色（默认）/浅色/跟随系统 + 3 套强调色板；CSS 变量 token 整体切换即时生效并持久化；原生 RDP 窗口标题栏随主题深浅联动；远程桌面画面区底色独立 token
- **多语言**：简体中文（默认）/繁體中文/English/한국어 四语，i18n 字典外置（i18n-dict-<lang>.js，约 140 条/语），切换即时生效、缺 key 回退默认语言、重启保持
- **快捷方式生成**：设置页「生成桌面快捷方式」/「生成快速启动栏快捷方式」按钮（同步等待回传成败，重复生成=覆盖，已存在显示「重新生成」）
- **升级后快捷方式自动刷新**：更新替换出新 exe 后，自动检测桌面/快速启动栏 .lnk 目标路径，指向旧版本才重写；分离线程执行不阻塞升级完成，失败静默下次再试（设置项开关默认开）
- **多会话并行**：双击连接后主界面保持可见，支持同时开多个远程桌面原生窗口，互不干扰；主界面显示活跃会话数与逐会话快捷断开入口；输入/剪贴板路由改按窗口键控（修复多窗口输入串扰）

#### Fixed 修复
- **远程桌面内物理键盘 Win 键送达远端**：独立线程 WH_KEYBOARD_LL 低级键盘钩子（引用计数管理，窗口销毁自动卸载防泄漏），RDP 会话窗口激活期间拦截 LWin/RWin 经会话通道转发（与「⊞ Win」按钮同通道，extended key scancode），本地开始菜单抑制；其余按键原样放行

### v0.1.5（2026-11-16）

#### Fixed 修复
- **远程桌面残影收尾修复（撕裂快照免疫）**：快照一致性校验——全帧快照前后对覆盖全帧的 17 个采样行哈希比对，快照期间画面缓冲有写入（撕裂）即丢弃本次快照等下次重试（微秒级开销）；tile 写入后 15ms 内推迟快照。真机取证验证：修复前载入期必捕获 7-8 张撕裂帧 → 修复后全场景 230 帧撕裂帧归零。覆盖 v0.1.4 后仍复现的「载入过程」与「拖动窗口」两场景（鼠标点击残影已在 v0.1.4 根除）

### v0.1.4（2026-11-16）

#### Fixed 修复
- **远程桌面残影根因修复（TILEGHOST，审计驱动 7 项）**：取证定位残影帧本体为「增量模式全帧兜底误用残缺合成缓冲」+「primary_buffer 快照与 tile 合成的撕裂」等 7 处呈现/发射链缺陷：① 兜底全帧改为直读 primary_buffer 完整画面（快照与 tile 写入加互斥锁消除半更新撕裂帧）；② WM_PAINT 不再把旧帧回写背板（背板只读优先，防画面倒退闪现）；③ WM_MOVE 不再整窗失效重绘；④ 增量批双维度守卫（面积>60% 或大量小 tile 风暴整批丢弃等全帧）+ 批像素预校验；⑤ 全帧兜底周期 5s→500ms（进程内 memcpy 零网络代价）；⑥ 运动统计双重累加修正

### v0.1.3（2026-11-16）

#### Fixed 修复
- **远程桌面残影根修（TILEGHOST）**：载入/点击/输入法/窗口拖动时整屏 64×64 tile 网格平铺残影与旧文字叠加——根因定位为服务端位图缓存引用（memblt order 引用失同步的缓存条目被合成到会话缓冲），非呈现层问题。禁用位图缓存协商（BitmapCache/BitmapCacheV3），服务端改发直接位图数据，带宽略增换画面正确性

### v0.1.2（2026-11-16）

#### Fixed 修复
- **使用反馈提交报「no TLS backend is configured」**：ureq 2.x 的 native-tls feature 仅编译后端，快捷方法始终走未编译的 rustls 默认——改为 `AgentBuilder::new().tls_connector(native_tls::TlsConnector)` 显式挂载 schannel 后端，Agent 全局复用（OnceLock）减少连接新建；网络类失败自动重试一次并在失败文案给出可操作建议
- **主界面标题栏版本号仍显示 v0.1.0**：tag 由硬编码改为动态读取应用版本（`app.getVersion()`），随 tauri.conf 版本自动更新

### v0.1.1（2026-11-16）

#### 新增
- **用户反馈功能**：标题栏「反馈」按钮，支持功能建议/问题反馈/其他分类、联系方式选填、5-2000 字内容（带字数校验）；反馈经 AES-256-GCM 加密信封上传官网（HMAC-SHA256 派生密钥 + 时间窗防重放），随反馈匿名采集系统基础信息（版本/系统/分辨率，不含任何个人身份信息）用于问题定位
- **官网「用户之声·反馈精选」**：下载页新增板块，展示已回复且公开的用户反馈与官方回复（用户可在后台自主控制是否公开）
- **官网统一后台**：管理员登录（图形验证码 + 防爆破锁定），反馈管理支持列表筛选/回复/公开/删除/补录

#### 修复
- **原生远程桌面窗口点击闪现错位/拼贴画面**（fix36）：新增每窗口 GDI 背板（内存 DC + 兼容位图），帧经 SetDIBitsToDevice 整帧入背板后统一 StretchBlt 呈现，消除 top-down DIB 子矩形源 y 坐标的驱动级歧义；半帧判别收紧为精确等长，异常长度缓冲丢弃等全帧兜底；窗口销毁释放背板防泄漏

#### 官网/基础设施
- 反馈 API（提交/管理/公开 TOP10/图形验证码）上线；每日自动采集用户反馈入需求池 + AI 复审（real 入池公开 / spam 下架 / reject 关闭回复）闭环

### v0.1.0（正式版，2026-11-15）

#### 新增
- **原生 FreeRDP 会话窗口**（Windows）：独立顶层窗口 + 自绘标题栏（最小化/最大化/关闭/拖动），StretchDIBits 直绘全帧，零 JPEG/base64/IPC 开销；Tauri 窗口会话期让位，关闭后自动恢复
- **输入直通**：鼠标（移动/左中右键/滚轮）、键盘全键转发引擎（RDP 坐标系直发）；远端光标形状同步（单色/彩色/32bpp alpha 抗锯齿，AND/XOR 掩码合成）
- **剪贴板双向同步（CLIPRDR CF_UNICODETEXT）**：本地复制 → 远端粘贴、远端复制 → 本地粘贴全链路打通；原生窗口 WM_CLIPBOARDUPDATE 监听 + 双向回环防护（CLIPSYNC）
- **增量帧管线**：BITMAP_UPDATE 脏矩形 → 增量直发 + EndPaint 全帧（100ms 节流 + 5s 兜底 + pending 补发）；运动期自适应降载（半分辨率 + q50，静止 2s 恢复）
- 灾备包机制：源码 + vcpkg FreeRDP 组件 + 恢复文档一键打包（make-dr-package.ps1 + RESTORE.md）

#### 修复
- **拖拽残影（根修）**：全帧快照改从 gdi->primary_buffer 直读——order 更新（memblt/scrblt）此前不进合成缓冲，拖窗口/编辑文本内容永久缺失（GHOSTFIX2）
- **输入失效根因**：WndProc use 导入缺失 WM_NCCREATE/WM_DESTROY 使 match 臂退化为变量绑定吞掉全部消息
- 窗口关闭后 Tauri 主界面恢复/进程退出（WM_DESTROY 不再 PostQuitMessage）
- 移动/缩放黑块残影（WM_ERASEBKGND 返回 1 + WM_MOVE/WM_SIZE InvalidateRect 全帧重绘）
- 光标黑色方块（32bpp 指针 XOR alpha 优先合成）；ACTIVE 后首个输出包掉线（BeginPaint/EndPaint 成对注册）
- 帧管线多线程发射（JPEG 编码移出 FreeRDP 接收线程，拖拽 1-2FPS 卡顿消除）

#### 工程化
- Windows 本地全静态构建管线（vcpkg x64-windows-static-md FreeRDP 2.11.2 + pkgconf + vendored cliprdr/drdynvc/rdpgfx 通道编译）
- 发布产物策略：Windows portable.exe / win32-x64-portable.zip（绿色免安装，单文件静态链接）

### v0.1.0-alpha (2026-11-11)

- 新增：连接中心 UI 原型与客户端 MVP 骨架（Tauri 2 + Rust workspace）
- 新增：easyrdp-core — SessionProfile 模型（serde），含校验逻辑
- 新增：.rdp 文件导入/导出（UTF-16LE/UTF-8 自动识别，key:type:value 解析，往返一致性测试，共 19 个单测）
- 新增：easyrdp-gateway — OIDC→短期 JWT 认证、WebSocket 隧道骨架（审计打点）、环形缓冲审计日志、重定向策略矩阵（8 个单测）
- 新增：官网 https://EasyRDP.CN 上线（首页/功能/下载/更新日志/文档/FAQ/贡献/协议/安全 9 页）
- 新增：产品 PRD 与 UI 原型（基于 mstsc.exe 逆向分析的架构方案）
