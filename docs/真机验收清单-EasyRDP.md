# EasyRDP 鸿蒙真机验收清单（三波汇总 · 2026-12-03 收尾）

> **【2026-12-08 真机设备判定终局】** 用户在位真机 HUAWEI Mate 40 Pro(PQY0221128016894)经 USB 接口层(MTP+UMS+**ADB**,无 HDB)与 `adb getprop` 实证(**Android 12 / API 31,安卓底座 HarmonyOS 4.x,非 NEXT**)——与本 App(compatibleSdkVersion 5.1.1 = API 19,HarmonyOS NEXT-only)**系统代际不匹配,无法安装运行**;hdc 永远 Empty 的根源即此(该机调试通道为安卓 ADB 而非 hdc)。真机运行时回归需 HarmonyOS NEXT 设备;WSL 靶机已按 TTL 回收,`verify-realdevice.ps1` harness 保留待 NEXT 设备一键补验。
>
> **【2026-12-08 发布后降级验证】** v0.6.5 发布 HAP 与 v0.6.3 已验基线双架构 so **逐字节一致**（arm64-v8a sha256=ced982fb…、x86_64 sha256=1b7f0af2…，大小亦同）——本版原生引擎层与模拟器全流程验证过的基线零构建回归。

| 项 | 值 |
|---|---|
| 汇总范围 | P0–P6 三波真机待验收项（模拟器 x86_64 API 19 已验项 + 真机专属项） |
| 基线版本 | `cn.easyrdp.client` 0.6.3 / 60300（`entry-default-signed.hap`，含 arm64-v8a `libeasyrdp_napi.so` 7.4MB + x86_64 8.3MB） |
| 靶机 | ~~la.trae.show:3389 xrdp（hmtest / hmtest2 / hmtest3 / hmtest4，口令统一 Hm2Test2026x）~~ **【2026-12-05 已回收作废】**：3389 已从 firewalld public 区撤除、xrdp/xorgxrdp/xfce 全家桶已卸载、hmtest×4 账号及 home 目录已删除、会话已终止；口令随账号作废。今后此类靶机环境开墙/建号必须带 TTL 到期自动回收（见 MEMORY「测试环境生命周期」规范）。 |
| 依据 | HARMONY-DESIGN.md §3/§5/§7（2026-12-03 收尾更新版）+ T2/T3 模拟器实测（`t2-4session-hilog.txt` / `t3-1080p-hilog.txt`） |
| 状态标记 | ✅模拟器已验 · 🔲真机必做 · ⚠️风险项 |

---

## 1. aarch64 so 装机冒烟 🔲

| 子项 | 内容 | 判据 |
|---|---|---|
| 1.1 安装 | 真机安装 `entry-default-signed.hap`（bm install / DevEco） | 安装成功，`bm dump -n cn.easyrdp.client` versionName=0.6.3 |
| 1.2 so 加载 | 启动 App（普通路由 Index + `--ps poc 1` 路由） | 日志 `version: easyrdp-ohos 0.1.0 \| native=ok(freerdp linked) \| napi-ohos \| ohos-musl`；`libs/arm64-v8a/libeasyrdp_napi.so` 被加载（`libeasyrdp_napi.so` 出现在 `/proc/<pid>/maps`） |
| 1.3 OpenSSL legacy provider | 首次连接时 | hilog `[crypto] provider 'default' loaded = true` + `[crypto] provider 'legacy' loaded = true`（真机 0x2000D transport failed 的历史真因即此处，必须双 true） |
| 1.4 静态通道注册 | 首次连接 | 无 `Failed to load channel cliprdr` 报错；剪贴板通道可用 |

- ✅模拟器已验：x86_64 so 全流程通过（同签名 HAP）。
- ⚠️风险：aarch64 与 x86_64 的 musl 路径一致，但 NEON/对齐差异仅在真机暴露；`ring`(rustls) aarch64 asm 已随探针链接验证，运行时未验。

## 2. NLA 实连回归 🔲

| 子项 | 内容 | 判据 |
|---|---|---|
| 2.1 LAN 直连 | 真机连 la.trae.show:3389（hmtest/Hm2Test2026x） | `🟢 已连接（ACTIVE）· 收到首帧`；`rt1 STATS frames≥1` |
| 2.2 错误分类 | 故意错口令 | 状态条红字命中 NLA/认证分类（`classifyError`），非未知错误 |
| 2.3 网关 wss | （设计 §3.5）经 easyrdp-gateway 隧道连接 | 会话建立；OTP 弹窗路径（如有配置） |
| 2.4 DNS/证书 | 真机蜂窝 + WiFi 各一次 | `IgnoreCertificate=TRUE`（α 口径）下无证书阻断 |

- ✅模拟器已验：NLA 直连稳定（本清单基线即模拟器连同一靶机实测）。
- ⚠️风险：真机网络 RTT 增大后首帧延迟（模拟器 ≈7s 含 initSkip）；双 TLS 栈（rustls wss 桥 + OpenSSL RDP）共存路径仅模拟器验过。

## 3. 全手势真机验证 🔲（⚠️模拟器无多指注入，重点项）

| 手势 | 行为 | 模拟器状态 | 真机预期 |
|---|---|---|---|
| 单击 | 左键 down/up（≤150ms 位移<10px） | ✅已验（uitest click → 远端桌面响应） | 真机复验 |
| 双击 | 两 tap <300ms 连发双击 | ✅已验（DBL_MS=300 消歧） | 真机复验（真人手速 250-380ms 区间） |
| 长按右键 | ≥500ms 长按 → 右键菜单 | ✅已验（uitest longClick → hmtest3 桌面右键菜单弹出，见 `t2-tab3-hmtest3-ctxmenu.jpeg`） | 真机复验 + 触觉反馈 |
| 拖拽 | 按住移动 = 光标移动/拖拽模式 | ✅通路已验（swipe → 远端 move） | 真机复验 |
| 双指滚动 ⚠️ | 双指 dy 60px/格 → wheel(±120) | 通路已验（twoWheelSmoke 引擎滚轮冒烟 ✅）；**双指触控注入模拟器不可用** | 🔲真机必做：双指滑动看远端滚动方向/格数 |
| 捏合缩放 ⚠️ | 双指 0.06% 间距锁定 → vscale 1.0~3.0 | 状态机已验（zoomSmoke 探针 ✅）；**真捏合模拟器不可用** | 🔲真机必做：捏合缩放 + 中点不动 + 缩放后点击命中（zoomProbe 日志） |
| 双指平移 ⚠️ | 捏合后单指/双指平移视图 | 同上 | 🔲真机必做：放大态平移 + 坐标逆映射正确（mapToRemote） |
| 三指 SAS / 四指切会话 | 预留项 | 未实现 | 真机不做（设计 §5.1 预留） |

- ⚠️总风险：多指手势的真机手感（SPEED/灵敏度常量 WHEEL_STEP=40vp、PINCH_LOCK=6%）需真机调参；模拟器验证仅覆盖状态机与引擎通路。

## 4. ARC 真机断网验证 🔲

| 子项 | 内容 | 判据 |
|---|---|---|
| 4.1 WiFi 断连 | 会话 ACTIVE 时关真机 WiFi | `s:closed:…` → `ARC schedule #1/3 delay=2000ms` |
| 4.2 自动恢复 | 重新开 WiFi | ARC 2/4/8s 三次退避内重连成功；首帧恢复后 `arcAttempt=0` |
| 4.3 手动断开不误重连 | 状态条「断开」 | `rt.userDisconnected` 门控，无 ARC 触发（模拟器 ✅ 已验：rt1 manual disconnect → CLOSED user disconnect，无 ARC） |
| 4.4 后台保活 | App 退后台 5 分钟回前台 | 会话仍 ACTIVE（模拟器 ✅ 意外验证：T2 期间 App 被切后台数分钟，rt1-rt4 STATS 持续） |
| 4.5 ARC 上限 | 断网超 14s | 3 次失败 → `⚪ 连接已断开（自动重连 3 次失败）` |

- ⚠️风险：真机 WiFi 重连（DHCP）耗时可能吃掉 2s 首次退避窗 → 依赖第 2/3 次退避；蜂窝/WiFi 切换的 IP 变化场景。

## 5. 剪贴板真机授权路径 ✅（权限决策已定 2026-12-08）

**决策（2026-12-08，用户授权免人工执行）**：**采纳授权路径**——`module.json5` 增加 `ohos.permission.READ_PASTEBOARD`（user_grant）+ 首次上行 `requestPermissionsOnModal` 弹授权；随 v0.6.5 版本跟随重签名 HAP 一并发布（零额外成本）。理由：①模拟器授权弹窗不可用是模拟器限制，真机可正常弹授权；②已落地的降级缓存链路（`lastClipText`）保留为拒绝授权 fallback，无回退风险；③授权后上行直读系统剪贴板，体验显著优于缓存降级。

**P6 发布清单其余决策**：①网关协议版 UnicodeKey——**网关协议零改动**（ADR-08 已定：协议不改，`InputEvent::UnicodeKey` 为客户端侧枚举、已落地 P4UX-T1，见 HARMONY-DESIGN.md §11/§3.4）；②原靶机 la.trae.show:3389 已回收作废，真机回归靶机切换为 **WSL2 xrdp 自建靶机**（主机 localhost:3390 + hdc rport 反向转发真机 127.0.0.1:13389，测试账号 erdp-verify，**TTL=验收后立即删除**，遵循「测试环境生命周期」规范）。

| 子项 | 内容 | 判据 |
|---|---|---|
| 5.1 降级路径（默认） | 不加权限装机，远端复制 → 手机 | `CLIP #n -> pasteboard OK` 或降级缓存提示（📋 计数增长） |
| 5.2 授权路径（真机决策点） | 需要系统剪贴板直读时：module.json5 加 `ohos.permission.READ_PASTEBOARD`（user_grant）+ **重签名**，首次上行弹授权 | 授权后上行按钮读系统剪贴板而非缓存 |
| 5.3 上行通道 | 手机 → 远端：`rdpSendClipboardText` | 远端 Ctrl+V 得到文本（模拟器 ✅ 通路已验） |

- ⚠️风险：加权限需重签名 HAP（版本跟随制不受影响）；不授权时真机与模拟器行为一致（降级缓存）。

## 6. 1080p 性能真机基线 🔲

模拟器基线（T3 实测，`t3-1080p-hilog.txt`）：

| 场景 | 会话 | fps | avgSendMs | 备注 |
|---|---|---|---|---|
| 1080p 初始渲染 | rt1 hmtest | ≈1.2–1.6 fps | 28ms | 首 12s 涂布 19 帧 |
| 1080p 初始渲染 | rt2 hmtest2 | ≈1.4 fps | 26ms | 与 rt1 并行同时涂布 |
| 1080p 持续负载（双会话并行，远端 xterm 0.2s/行滚动） | rt1 hmtest | **3.35 fps** | 28ms | 63s 窗口 +211 帧 |
| 1080p 持续负载（同窗） | rt2 hmtest2 | **7.02 fps** | 26ms | 63s 窗口 +442 帧 |
| 负载期 App CPU / 内存 | — | 73% CPU（top），RES ≈300MB | — | 双会话满负载 |
| 静止桌面 | rt1/rt2 | ≈0（帧停止） | 26–28ms | delta 无变化不发包 |

- ✅模拟器已验；**判据**：真机 1080p 持续负载 fps ≥ 模拟器基线（真机 NEON/大核应更快）；初始渲染首帧 ≤10s。
- ⚠️已知事实（文档同步）：pocMoveWin 输入负载在空桌面**不产生帧**（RDP 光标客户端渲染）——真机性能测试必须用远端真实内容变化（窗口滚动/视频/菜单开关）作为负载源。

## 7. 横竖屏真机旋转 🔲

| 子项 | 内容 | 判据 |
|---|---|---|
| 7.1 系统旋转 | 真机物理旋转（模拟器无旋转注入） | mediaquery landscape 分支：顶栏收窄 + canvasLandscape 铺满 |
| 7.2 forcePort | `--ps forcePort 1` 窗口管理器真实旋转（模拟器 ✅ 已验 orientation -> portrait 日志） | 真机复验 |
| 7.3 视图状态 | 旋转后 vscale/vOffset 保持会话独立，视口中心不跳 | 手动核对 |
| 7.4 折叠屏展开 | （如有设备）分辨率突变 → 画布重算 | 不崩、自动 letterbox |

- ⚠️风险：旋转瞬间画布尺寸变化可能触发一次全帧请求（预期行为，核对帧 # 连续性）。

## 8. 多会话并行真机回归（T2 结论移植）🔲

模拟器实测结论（T2，全部 ✅）：

| 矩阵 | 结果 |
|---|---|
| 4 App 会话并行（hmtest/hmtest2/hmtest3/hmtest4 各 1，1280x720） | ✅ 稳定：4 tab 全绿 ACTIVE、STATS 独立（`t2-4session-hilog.txt`）、0 CLOSED（最终矩阵）；会话路由隔离 ✅（S3 右键菜单仅出现在 hmtest3 远端）；后台保活 ✅ |
| **xrdp 同用户第二连接（attach）** | ❌ **不可并行**：xrdp 单会话单传输槽，第二连接接管后第一连接被踢（0x1000C LOGOFF_BY_USER），双方 ARC 无限互踢。产品语义应为「同用户重连 = 替换旧连接」→ **遗留项**：检测同账号第二会话时提示/主动断旧（P5.5 遗留） |
| 内存/资源 | 4 会话 RES ≈253–269MB（含共享），CPU 7.6–11.5%（静止）→ 单会话 1080p 满负载 73% |

- 真机复验：RT_MAX=4 上限行为（第 5 会话拒绝提示 `rtStart: session cap 4 reached`）+ 4 会话 tab 切换/独立 ARC。

## 9. 遗留项（非真机项，随清单归档）

1. **同账号并行互踢**（§8）：xrdp attach 语义与产品多会话语义冲突，需产品层决策（替换式重连 or 禁止同账号第二会话）。
2. 网关 wss / OTP / 故障转移（设计 P1 后半段）未在模拟器链路启用。
3. ArkWeb 壳（Index 页）与产品化连接页的网关配置复用未打通（设计 P3 ArkWeb 部分仅保留壳）。
4. 剪贴板 READ_PASTEBOARD 授权路径待真机决策（§5.2）。
5. 模拟器环境噪声记录：共享模拟器存在并行人工操作（EasySSH/XDownload 抢前台、系统语言切换、hmtest 口令被外部修改），测试矩阵已按最终干净轮取证。

---

**证据文件**（同目录）：`t2-tab1-hmtest.jpeg`、`t2-tab2-hmtest2.jpeg`、`t2-tab3-hmtest3-ctxmenu.jpeg`、`t2-tab4-hmtest4.jpeg`、`t2-4session-hilog.txt`、`t3-tab1-1080p-load.jpeg`、`t3-tab2-1080p-load.jpeg`、`t3-1080p-hilog.txt`。

---

## 10. 移动 UI 章节（2026-12-11 扩展，方案 §9 要求）

方案 §9 明确"真机回归清单按 `docs/真机验收清单-EasyRDP.md` 扩展移动 UI 章节"。该章节已独立成文：**`docs/真机验收清单-手机版UI.md`**（M1–M10 页面 + §6 画布手势 + §7 八项增强 + 四语切检 + 收尾三步 + 本轮已闭合缺陷表）。

两份并用口径：本文件继续管**引擎线**（so 装机、NLA 实连、手势通路、ARC、1080p 性能、横竖屏旋转、多会话并行）；新文件管**页面与交互层**。真机执行时先跑本文件 1–8 节确认引擎底座，再按新文件逐条打勾。
