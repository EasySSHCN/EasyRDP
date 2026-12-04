# EasyRDP 鸿蒙（HarmonyOS）手机远程桌面 — 架构设计与可行性结论

| 项 | 值 |
|---|---|
| 日期 | 2026-12-02（2026-12-03 收尾更新：#11 flags 语义更正、P0–P5.5 进度标注、三处 ohos 修复入库标注） |
| 状态 | 设计定稿（GLM-5.4 架构设计 worker 产出）；含本轮 POC 实测结果；P0–P5.5 已落地（模拟器实测），P6 真机回归待验收（清单 `docs/真机验收清单-EasyRDP.md`） |
| 范围 | EasyRDP 手机远程桌面（鸿蒙）帧源路线决策 + 推荐架构 + 构建链 + UX + 工作量 |
| 依据源码 | `easyrdp-client/crates/EasyRDP-rdp`（0.6.3：ffi.rs / gateway_bridge.rs / frame_jpeg.rs / lib.rs）、`easyrdp-client/src-tauri/src/session.rs`、`EasyRDP-gateway`（0.6.0：tunnel.rs / auth.rs / agent.rs / resources.rs / main.rs / config.example.toml）、`easyrdp-client/harmony`（ArkWeb 壳现状） |
| 工具链实测 | DevEco SDK `HarmonyOS 26.0.1 (API 26)`、OHOS clang 15.0.4、rustc 1.99.1、target `aarch64-unknown-linux-ohos` |
| 纪律 | 本文为设计文档；未改任何产品代码（POC 在 `%TEMP%\easyrdp-ohos-poc` 完成，未入仓库）；未执行 git commit |

---

## 0. 结论速览（TL;DR）

1. **推荐路线 2「端侧 FreeRDP→ohos」为主线**：手机自身作为 RDP 客户端，复用桌面版全部 RDP 引擎代码（`easyrdp-rdp` native feature）与网关中继协议，**网关零改动**。路线 1「网关云渲染」作为后续可选增值（网页免安装观看），不作为首发依赖。
2. **可行性已被本轮 POC 实证到"真实引擎 crate 编译 + 全量链接通过"级别**（详见 §4.3）：
   - OHOS clang `--target=aarch64-linux-ohos` 可直接在 Windows 宿主产出合法 AArch64 ELF64（`.so` 13 KB / 静态链 1.03 MB）；
   - Rust `cdylib` 以 OHOS clang 作 linker 成功产出 `libohos_cdylib_poc.so`（313 KB，仅依赖 `libc.so`，`std::thread`/`Mutex`/`TcpListener` 可用）；
   - **OpenSSL 3.6.5 → `libcrypto.a`(9.5 MB)/`libssl.a`(1.9 MB) aarch64-ohos 静态库构建成功**（`linux-aarch64 no-asm no-shared no-module`，legacy provider 内置）；
   - **FreeRDP 2.11.2 → `libfreerdp2.a`(2.8 MB)/`libwinpr2.a`(2.5 MB)/`libfreerdp-client2.a`/cliprdr/drdynvc/rdpgfx 静态库构建成功**（326/326 目标，仅 16 条 const 限定符告警，**零 implicit-declaration / 零 musl API 断裂**，NLA `nla_client_begin`、`freerdp_get_event_handles`、静态通道入口符号齐全）；
   - **真实引擎 crate `easyrdp-rdp --features native` 在 `aarch64-unknown-linux-ohos` 上编译并全量链接通过**（`freerdp_probe` 探针 ELF 8.02 MB stripped，`NEEDED` 仅 `libc.so`）——仅需 2 处单行补丁（musl `cuserid` 守卫、`ensure_winsock_started` 非 Windows 空实现），其余均为环境变量级配置（§4.3.6）。
3. **壳架构**：ArkWeb（复用既有 Web UI）+ NAPI 引擎 `.so`（napi-rs 官方支持 `aarch64-unknown-linux-ohos`）+ `WebMessagePort` 二进制帧通道（ArrayBuffer）。网关继续走 `wss://…/tunnel/{resource_id}` + `Authorization: Bearer <JWT>`（原生 WS 支持自定义头，无需改网关）。
4. **工作量**：路线 2 约 **29 人日**（含 20% 缓冲 ≈ 35 人日，单人 6~7 周）；路线 1 约 31 人日 + 持续服务器成本（100 并发 ≈ 0.5~1 vCPU/会话 + 1.5~3 Mbps/会话）+ 凭证托管改造。
5. **前 3 风险**：① OpenSSL/FreeRDP 交叉构建链（含 Windows 宿主空格路径）——本轮已打通；② 真机运行时（NLA 实连、musl 下 winPR 线程语义、poll 事件循环、双 TLS 栈）——需 Phase 1 真机验证；③ ArkWeb/NAPI 帧通道性能与触控 UX——需基线实测。

---

## 1. 现状核实（源码实读）

### 1.1 桌面端帧源：FreeRDP(C) FFI → GDI BGRA32 → 帧

- `crates/EasyRDP-rdp/Cargo.toml:18`：`freerdp2-sys = "0.2"`（optional，`native` feature 才链接）；`build.rs:33-38` 非 Windows 直接 `return`（vendored cliprdr/drdynvc/rdpgfx 只在 Windows native 下由 `cc` 编译，vcpkg `x64-windows-static-md` 静态库）。
- 帧管线（`lib.rs:32-80` `FramebufferEvent`）：`Framebuffer`（全帧 JPEG q75/4:2:0，`frame_jpeg.rs:17`；运动期 q50 + 2×2 降采样 `halve_bgra`）、`Delta`（脏矩形 BGRA 打包，高频）、`NativeFrame`（raw BGRA，Windows 原生直绘）、`Cursor`/`Pointer`、`ClipboardText`、`Disconnected`。
- 事件循环（`ffi.rs:4370-4400`）：Windows 用 `freerdp_get_event_handles + WaitForMultipleObjects`（100 ms 超时事件驱动）；非 Windows 为 **20 ms 忙轮询 `freerdp_check_event_handles`**（注释标明"β 版接 poll/epoll"）——鸿蒙沿用即落地，后续换 `poll()` 事件驱动。
- 会话线程模型（`ffi.rs:4095-4189`, `4318-4441`）：`connect` 在专用 `std::thread` 内执行 `freerdp_connect` → 事件循环；输入经 `freerdp_input_send_mouse_event / keyboard_event`（`ffi.rs:3749-3752`）从任意线程发送；`disconnect` = stop 标志 + `freerdp_abort_connect` + join。
- 两处 **非 Windows 桩**（鸿蒙必须补齐，见 §3.6 #1/#2）：
  - `ffi.rs:166-169` `ensure_openssl_legacy_provider()` 非 Windows 恒 `true`（假设系统 OpenSSL 自带 legacy 模块；鸿蒙静态 `no-module` 构建需显式 `OSSL_PROVIDER_load(NULL,"legacy")`，NTLM 需 MD4）；
  - `ffi.rs:210-213` `register_static_addin_provider()` 非 Windows 空实现（假设 `.so` 通道插件可 `dlopen`；鸿蒙 `BUILTIN_CHANNELS` 静态构建必须注册 `freerdp_channels_load_static_addin_entry`，否则 cliprdr/drdynvc/rdpgfx 加载失败 → PreConnect 失败，与 Windows 完全同构）。
- 其它 Windows 专属点：`IgnoreCertificate=TRUE`（`ffi.rs:3669`，α 口径）、`ConfigPath` 取 `%APPDATA%`（`ffi.rs:3717-3725`）、`fit_window_resolution/fullscreen_resolution` 走 GDI（`lib.rs:504-610`，非 Windows 有回退分支）、剪贴板落盘走 Win32（cfg(windows)）。
- Tauri 侧帧协议（`src-tauri/src/session.rs:553-592` `build_frame_message`，全部 LE）：`u8 kind(0=full JPEG,1=delta BGRA) | u32 width | u32 height | u32 seq | u16 rect_count | u32 payload_len | rects×(x,y,w,h u32) | payload`；节拍 `session.rs:158-169`：全帧 100 ms、增量合并窗口 16 ms（≈60 Hz）、增量批上限 2 MB。**该协议可直接下沉到核心 crate 供鸿蒙复用。**

### 1.2 网关回环桥 `gateway_bridge.rs`

- 方案 B（`gateway_bridge.rs:16-25`）：进程内 `127.0.0.1:临时端口` 监听，每个 TCP 连接对应一条网关 WS 隧道；FreeRDP 直连回环地址，原生 RD Gateway（TSGU）不启用。
- 认证（`:556-609`）：`Token` 直用；`UserPassword` → `POST {http_base}/api/auth/login {oidc_code: username, mfa_code?}` → `token`；401 `otp_required` 原样上抛供 UI 弹 OTP。
- WS 连接（`:682-714`）：`wss://host:port/tunnel/{resource}` + `Authorization: Bearer <token>`；TLS 为 **rustls**（Android 适配时从 native-tls 迁移，`:27-34`），证书校验系统根 + `webpki-roots` 兜底（鸿蒙无系统证书库 → 自动落到 webpki，代码已兼容）。
- 多节点故障转移（`:179-262` 链构造/预检，`:303-377` `spawn_bridge`）、会话迁移语义如实标注（`:382-389`）：隧道断开 → 回环 FIN → RDP 连接同步断开，**重连后需重开会话**（真正会话内迁移需 FreeRDP auto-reconnect，列为遗留项）。

### 1.3 EasyRDP-gateway 实况（中继协议 / 认证 / 路由）

| 维度 | 实况（文件:行） |
|---|---|
| WS 帧格式 | **纯透传二进制**：`Message::Binary` ↔ TCP 字节流；Text 帧忽略；读缓冲 16 KiB 切帧；Ping/Pong 由底层处理（`tunnel.rs:63-101`）；两侧 mpsc 容量 64（`:458-459`） |
| 升级路由 | `GET /tunnel/:resource_id`（`tunnel.rs:525`，axum 0.7 语法）；先 policy 矩阵（`:136`）→ 资源解析 + 角色授权（`:149-177`）→ **先连后端再升级 WS**（`:179-231`；direct 型 `TcpStream::connect` 10 s 超时，agent 型经反向通道 DIAL） |
| 认证 | `auth_guard`（`auth.rs:313-339`）：`Authorization: Bearer <JWT>`，HS256，`iss=easyrdp-gateway`，TTL 默认 **600 s**（`auth.rs:26`），claims `{sub, roles[], iat, exp, iss}`（`:36-50`）；占位登录 `oidc_code="user:roles"`（`:297-310`），TOTP 二次认证 401 `otp_required`（`:273-281`）；AgentToken 独立 issuer + `rid` 绑定（`:32, 136-163`） |
| 资源路由 | `ResourceMode::{Direct, Agent}`（`resources.rs:47-51`）；`BackendResolution::{Allowed, Agent{local_backend}, Forbidden, NotFound}`（`:88-93`）；未注册 `resource_id` 仅当显式 `host:port` 且在私网白名单（10/8、172.16/12、192.168/16、127/8、::1）才允许（`config.example.toml:112-114`，SSRF 防护） |
| Agent 反向通道 | `GET /agent/connect`（`agent.rs:607`）；**agent-wire/1** 帧头 13 字节：`u8 type | u64 session_id BE | u32 payload_len BE`（`agent.rs:47-66,113-121`），type 0x01 DIAL / 0x02 OPEN_OK / 0x03 OPEN_ERR / 0x04 DATA / 0x05 CLOSE / 0x06 PING / 0x07 PONG；payload 上限 4 MiB（`:155`）；每连接并发 session 默认 8（`config.example.toml:121`）；心跳 30 s × 3 判死 |
| 审计 | `tunnel_open / tunnel_close / tunnel_forbidden / tunnel_rejected / tunnel_backend_error / policy_denied / agent_dial*`（`tunnel.rs` 全篇）；`/api/audit`、`/admin/audit*`（`audit.rs:219,399-404`） |
| 其它路由 | `/api/auth/login`、`/oidc/{login,callback,otp}`（`auth.rs:347-352`）；`/api/resources`（`tunnel.rs:526`，仅 id/name）；`/admin/resource`、`/agent/enroll`（`admin.rs:443-444`）；控制台 `/console/*`（`console.rs:560-564`） |
| TLS | `[tls]` 配置则 axum-server rustls 直跑 WSS；否则 HTTP 由 Nginx 反代终止 TLS（`main.rs:249-273`） |
| 架构事实 | **网关只做 TCP 中继，RDP 协议栈完全在客户端**；网关不解析 RDP、不持凭据、不认 NLA |

### 1.4 鸿蒙壳与工具链实况（含路径纠正）

- 壳现状：`harmony/entry/src/main/ets/pages/Index.ets` = ArkWeb `Web` 组件加载 `$rawfile('index.html')` 占位页（"H1 快路径第一阶段"）；`build-profile.json5:20-21` `compatibleSdkVersion/targetSdkVersion = 5.1.1(19)`；hvigor 实际 `compileSdkVersion 26`（`.hvigor/cache/project-config.json`）；`AppScope/app.json5` `versionName 0.6.3 / versionCode 60300`（符合 R-20261202-001 跟随制）；`module.json5` 已声明 `ohos.permission.INTERNET`；已能出签名 HAP（`entry/build/default/outputs/default/entry-default-signed.hap` 59 KB，2026-12-02 19:52 `BUILD SUCCESSFUL in 18.9 s`）。`tools\hvigor\bin\hvigorw.bat` + `tools\node\node.exe`(v24) 可命令行构建。
- **工具链路径纠正**：`C:\Program Files\Huawei\DevEco Studio\tools\llvm\` **只有 `scripts/`、`server/`，没有 clang**。实际 OHOS llvm 在 `sdk\default\openharmony\native\llvm\bin\`（`clang.exe` OHOS clang **15.0.4**、`clang++.exe`、`ld.lld.exe`、`llvm-ar.exe`、`llvm-readelf.exe`、`llvm-nm.exe`…）；sysroot = `sdk\default\openharmony\native\sysroot`（`sdk\default\openharmony\sysroot` 不存在）；cmake/ninja = `sdk\default\openharmony\native\build-tools\cmake\bin\`（CMake 3.28）；官方工具链文件 `native\build\cmake\ohos.toolchain.cmake`（`CMAKE_SYSTEM_NAME=OHOS`）。
- `aarch64-unknown-linux-ohos-clang` 是 `#!/bin/sh` 包装脚本（`-target aarch64-linux-ohos --sysroot=… -D__MUSL__`），Windows 宿主不可直接执行 → 必须显式调 `clang.exe` 并自带三个参数。
- **libc 是 musl**（任务书写"bionic"需纠正）：官方包装显式 `-D__MUSL__`；clang 预定义 `__OHOS__=1`、`__aarch64__=1`、`__linux__=1`，`__MUSL__` 不自动定义。Rust target cfg：`target_os="linux" target_env="ohos" target_family="unix"`。
- sysroot 能力清单（`usr/lib/aarch64-linux-ohos/`）：有 `libc.so`、`libz.so`(+`zlib.h`)、`libuv.so`、`libace_ndk.z.so`（NAPI）、`libnative_window.so`、`libpixelmap_ndk.z.so`、`libnative_drawing.so`、`libnative_media_vdec.so`（硬解）、`libnet_websocket.so`、`libhilog_ndk.z.so`；**无 `libcrypto.so`/`libssl.so`/`openssl/*.h`**（只有华为私有 `libohcrypto.so`/`libhuks_*`，非 OpenSSL ABI）；`epoll/eventfd/signalfd/timerfd/poll/mman/socket` 头齐全；`libdl.a/libm.a/libpthread.a` 等 8 字节空桩（功能在 libc.so）。
- NAPI（`usr/include/napi/native_api.h`，`NAPI_VERSION 8`）：`napi_create_external_arraybuffer`（L2089，零拷贝出帧）、`napi_create_threadsafe_function`/`napi_call_threadsafe_function`（L861/899，跨线程事件回调）、`napi_create_promise`、`napi_create_async_work` 齐全。
- napi-rs 已官方支持 OpenHarmony 目标（`OHOS_NDK_HOME` 自动配工具链，见 [napi.rs/docs/cross-build](https://napi.rs/docs/cross-build)）。

---

## 2. 问题 A：帧源缺口的两条路线

### 2.1 路线 1「网关云渲染」

**形态**：网关（或独立渲染节点池）对每个会话跑一个无头 RDP 客户端（libfreerdp 自建 instance + GDI 合成，等价于把 `ffi.rs` 搬到服务器），帧编码（JPEG/WebP 或 H.264）后经 WS 下发；输入从手机回传。

| 维度 | 评估 |
|---|---|
| 网关改造面 | 现有 `tunnel.rs` 是字节泵，**无 RDP 栈、无会话对象、无渲染器**。需新增：渲染节点进程（libfreerdp 客户端 + 帧捕获 + 编码器）、会话管理器（生命周期/配额/租约）、新协议 `rdp-stream/1`（§6.1）、凭据托管（NLA 需要每个用户的目标机凭据或服务账号）、与 `/tunnel` 并存的资源路由分流（`mode = "direct" \| "agent" \| "stream"`）、审计事件扩展、多节点调度与故障转移。改造面：**新增 1 个服务 + 网关 4 个模块改动**，非"加点能力"。 |
| 服务器成本 | 每会话：libfreerdp 无头 + GDI 720p ≈ 150~300 MB 内存；JPEG 720p15 纯 CPU ≈ 0.3~0.5 vCPU，H.264(x264 veryfast 720p30) ≈ 1~1.5 vCPU；16 vCPU/32 GB 节点 ≈ 12~20 并发（JPEG）/ 8~12（H.264）。带宽 1.5~3 Mbps/会话（JPEG）、1~2 Mbps（H.264）；100 并发 × 8 h/日 ≈ 20 TB/月出向流量。**OPEX 与并发线性增长**。 |
| 协议设计 | 帧/输入/控制复用一条 WS 或分离两条；需帧序号/ACK/丢帧策略/码率自适应/分辨率重协商/光标独立通道（§6.1 草案）。 |
| 与 TCP 中继并存 | 资源级 `mode` 分流；同一资源既可中继（桌面/手机路线 2）也可云渲染（网页）；审计事件按 `resource_id` 聚合；渲染节点与网关同机或分离（gRPC/内部 WS）。 |
| 优点 | 手机侧零原生依赖（纯 ArkWeb/浏览器即可）；手机网络抖动时会话在网关保活（体验连续）；可做"观看模式/共享"。 |
| 缺点 | **网关持有用户 RDP 凭据**（或服务账号 → 身份/审计语义变差）；多一跳编码 → 延迟 +30~80 ms；服务器 CPU/带宽 OPEX；双协议栈长期维护；与桌面端能力（剪贴板/多显示器/GFX）逐项重做。 |

### 2.2 路线 2「端侧 FreeRDP→ohos」

| 维度 | 评估（结合本轮 POC） |
|---|---|
| FreeRDP 对 musl/OHOS 兼容 | **编译级已验证**：2.11.2 全量（winpr + libfreerdp + client/common + 3 通道）aarch64-ohos 构建 326/326，零 implicit declaration；`pthread/sem/clock_gettime/epoll/poll/dlopen` 均在 musl。运行时级（NLA 实连、winPR 句柄/线程、poll 事件循环）待真机验证。社区已有 FreeRDP 3.26/3.32 HarmonyOS PC 适配先例（依赖 zlib + openssl，见 [build_in_harmonyos freerdp 笔记](https://gitcode.com/OpenHarmonyPCDeveloper/build_in_harmonyos/merge_requests/16958)），佐证可行。 |
| OpenSSL / NLA-CredSSP | NDK **无 OpenSSL** → 自行交叉编译（本轮已成功：3.6.5 `linux-aarch64 no-asm no-shared no-tests no-docs no-engine no-dso no-module`）；`no-module` 使 legacy provider（MD4/RC4）编入 `libcrypto.a`，运行期 `OSSL_PROVIDER_load(NULL,"legacy")` 即可（无需 `OPENSSL_MODULES` 路径）；`WITH_INTERNAL_MD4=ON` 双保险。NLA 走 TLS1.2/1.3 + NTLM（`nla_client_begin` 符号在库中）。 |
| 构建链 | `clang.exe --target=aarch64-linux-ohos --sysroot=… -D__MUSL__`；OpenSSL `Configure` 需 Unix 风格 perl（Strawberry 报错"doesn't produce Unix like paths"，Git perl 缺 `Locale::Maketext::Simple`）→ **WSL Ubuntu perl 5.34 + make** 驱动，`clang.exe` 经 interop 调用（相对路径）；FreeRDP 用 SDK cmake+ninja，自写 `ohos.toolchain.cmake`（`CMAKE_SYSTEM_NAME=Linux`）；**空格路径陷阱**：cmake/ninja 不转义 `--sysroot`、OpenSSL Makefile 不转义 `AR` → 用 8.3 短路径 / 无空格包装脚本。Rust：`cargo --target aarch64-unknown-linux-ohos`，`CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_LINKER=clang.exe` + `RUSTFLAGS(-C link-arg=--target/--sysroot/-fuse-ld=lld -L -l static=…)`，`system-deps` 用 `SYSTEM_DEPS_*_NO_PKG_CONFIG=1 + _LIB + _LIB_DIR` 指向静态库，`cc`(ring/libfko) 用 `CC_aarch64_unknown_linux_ohos`。 |
| `.so` 体积 | 静态归档：libfreerdp2 2.8 MB + libwinpr2 2.5 MB + client2 0.27 MB + 通道 0.21 MB + libcrypto 9.5 MB + libssl 1.9 MB（归档含未用对象）。**实测**：引擎 + FreeRDP + OpenSSL 全量链接的探针 ELF 10.5 MB（未 strip）/ **8.0 MB（strip 后）** → 最终 `libeasyrdp.so` ≈ 8 MB（HAP 压缩后约 4~5 MB）。 |
| 与 ArkTS 帧通道 | napi-rs `ThreadsafeFunction` + `Buffer::from(Vec<u8>)`（`napi_create_external_buffer`，零拷贝出 Rust）；ArkTS → ArkWeb 用 `WebMessagePort.postMessage(ArrayBuffer)`（一次结构化克隆拷贝；官方文档与社区均确认支持 ArrayBuffer 二进制）。 |
| 触控/键盘 | 复用 `InputEvent`；新增 `UnicodeKey`（软键盘/中文，`freerdp_input_send_unicode_keyboard_event` 符号已核实存在）。 |
| 优点 | 网关零改动；NLA 端到端（网关仍只见不透明字节）；RDP 引擎 224 KB `ffi.rs` 的已打磨逻辑（GDI/GFX/剪贴板/键 LED/故障转移/错误映射）全部复用；无服务器增量成本；桌面/手机行为一致。 |
| 缺点 | 真机运行时未验证（本轮止于链接）；手机 CPU 承担 RDP 解码 + 合成（720p 可接受，1080p 高动态场景需实测）；H.264/AVC444 无解码后端（与 Windows 静态构建一致 → 服务端自动回退 Clear/Planar/RemoteFX，带宽略高）；会话随 WS 断开而断（ARC 自动重连为 Phase 3 项）。 |

### 2.3 对比矩阵

| 维度 | 路线 1 网关云渲染 | 路线 2 端侧 FreeRDP→ohos（推荐） |
|---|---|---|
| 交付周期 | ≈31 人日 + 运维/监控 + 凭证托管改造 → 8~10 周到生产级 | **≈29 人日（6~7 周）**；POC 关键路径已打通 |
| 服务器成本 | 0.5~1 vCPU + 300 MB + 1.5~3 Mbps / 会话；100 并发 ≈ 20 TB/月 | **零增量**（中继原生 RDP 流，静止近零） |
| NLA/CredSSP 安全 | 网关终结 NLA，**托管用户凭据**；审计需二次映射 | **端到端**，凭据不离开手机；审计与桌面完全一致 |
| 断线重连 | 手机 WS 断则会话在网关保活（优） | RDP 传输随 WS 断；Phase 3 接 FreeRDP ARC（`AutoReconnectionEnabled`，`freerdp_reconnect` 符号在库） |
| 多会话 | 服务端多路复用 + 配额 | 进程内多 `FreerdpSession` 实例（桌面同款） |
| 延迟 | +1 跳编码 30~80 ms | 原生 RDP 路径（与桌面一致） |
| 功能对齐桌面 | 需逐项重做（剪贴板/多屏/GFX/故障转移/OTP） | **天然一致**（同一引擎） |
| 复用面 | 仅网关认证/资源/审计 | 引擎 100% + 网关 100% + Web UI 复用 |

### 2.4 推荐结论

**路线 2 为主线**。理由：网关只做中继、RDP 栈在客户端是本项目的既定架构事实，路线 2 把"手机缺帧源"收敛为一个**纯客户端移植问题**，且本轮 POC 已证明编译/链接链路可打通；路线 1 本质上是新增一条产品线（渲染农场 + 新协议 + 凭据托管），周期与 OPEX 均高，且引入安全面。路线 1 保留为 Phase 3 可选能力（网页免安装观看/共享），接口上预留 `resource.mode = "stream"` 即可，不影响当前决策。

---

## 3. 推荐架构（路线 2）总体设计

### 3.1 分层

```text
┌──────────────────────── HAP (entry, ArkTS Stage, API 19+) ────────────────────────┐
│  ArkWeb Web 组件  ← 既有 Web UI（连接列表 / 表单 / 画布 / OTP 弹窗）                 │
│     ↕  WebMessagePort：ArrayBuffer 帧（下行） / JSON 输入·控制（上行）               │
│  ArkTS 胶水层  frames.ets / input.ets / storage.ets / log.ets                       │
│     ↕  import easyrdp from 'libeasyrdp.so'   （NAPI，napi-rs 生成 .d.ts）             │
│  libeasyrdp.so = napi 层 + easyrdp-rdp(native) + easyrdp-core                        │
│     + libfreerdp2 / libwinpr2 / libfreerdp-client2 / cliprdr / drdynvc / rdpgfx（静态）│
│     + libssl / libcrypto（静态, no-module, legacy 内置）+ libz.so（系统）+ libc.so    │
└────────────────────────────────────┬────────────────────────────────────────────────┘
                                     │ wss://easyrdp.cn/tunnel/{resource_id}
                                     │ Authorization: Bearer <JWT>（原生 tokio + rustls，可带自定义头）
                                     ▼
                   EasyRDP-gateway（零改动）── TCP / agent-wire/1 ──▶ 目标机 :3389
```

### 3.2 NAPI 接口草案（`libeasyrdp.so` → `Index.d.ts`）

```ts
export interface EngineInfo { nativeReady: boolean; freerdp: string; openssl: string; target: string }
export interface GatewayConfig { hostname: string; port: number; useTls: boolean; allowSelfSigned?: boolean;
  resourceId?: string; auth: 'token' | 'password'; token?: string; username?: string; otpCode?: string;
  fallbacks?: { hostname: string; port: number; useTls: boolean }[] }
export interface SessionProfile { host: string; port: number; username?: string; password?: string;
  resolution: { kind: 'custom'; w: number; h: number }; colorDepth: 32 | 24 | 16;
  redirectClipboard: boolean; gateway?: GatewayConfig; configDir: string }
export interface SessionCallbacks {
  onFrame(buf: ArrayBuffer): void;            // 帧二进制协议（§3.3），零拷贝 external ArrayBuffer
  onCursor(hotX: number, hotY: number, w: number, h: number, rgba: ArrayBuffer): void;
  onClipboardText(text: string): void;
  onDisconnected(reason: string, gatewayConfigured: boolean): void;  // 文案走 map_session_error
  onLog(line: string): void;                  // debug_log → hilog
}
export interface Session {
  connect(profile: SessionProfile): Promise<void>;
  sendInput(ev:
    | { type: 'mouseMove'; x: number; y: number }
    | { type: 'mouseButton'; button: 'left' | 'right' | 'middle'; down: boolean; x: number; y: number }
    | { type: 'wheel'; delta: number } | { type: 'wheelHorizontal'; delta: number }
    | { type: 'key'; code: string; down: boolean }            // "VK:0xNN"（物理键盘，复用桌面映射）
    | { type: 'unicode'; ch: number; down: boolean }          // 新增：软键盘 UTF-16 码元
    | { type: 'sas' }): void;
  sendClipboardText(text: string): Promise<void>;
  syncKeyboardLeds(flags: number): void;
  disconnect(): void;
}
export function engineInfo(): EngineInfo;
export function createSession(cb: SessionCallbacks): Session;
```

实现选型：**napi-rs（官方 ohos 目标）** 为主，`#[napi]` + `ThreadsafeFunction<Vec<u8>>` 推帧；备选为 ~300 行手写 C shim（`napi_create_external_arraybuffer` + TSFN）。`.so` 放 `entry/libs/arm64-v8a/`，`Index.d.ts` 放 `entry/src/main/ets/types/libeasyrdp/`，`import easyrdp from 'libeasyrdp.so'`。

### 3.3 帧通道（ArrayBuffer 频率 / 内存拷贝）

- **帧格式**：复用 `session.rs:553-592` 的 LE 二进制协议（建议下沉为 `easyrdp_rdp::frame_wire`，桌面 Tauri Channel 与鸿蒙 NAPI 共用一份实现与单测），新增 `kind=2 FULL_BGRA`（手机不做 JPEG 解码；首帧/周期兜底全帧也走 raw BGRA）。
- **拷贝链**：① 引擎 `FramebufferEvent` → 打包 `Vec<u8>`（1 次 memcpy，delta 拼接）→ ② `Buffer::from(Vec)` external（**0 拷贝**，所有权移交 JS，finalizer 释放）→ ③ ArkTS `postMessage(ArrayBuffer)` 到 ArkWeb（**1 次结构化克隆**）→ ④ JS `ImageData.putImageData` 写入画布（1 次）。全帧 1280×720 BGRA 3.5 MB、delta 典型 50~300 KB。
- **频率**：沿用 16 ms 合并窗口（≤60 Hz）；NAPI 侧按 `seq` 只保留最新未消费帧（背压丢弃旧帧），手机默认节流到 30 fps；全帧节拍 100 ms 仅桌面 JPEG 路径需要，手机改为"首帧 + 分辨率变化 + 增量过大"触发。
- **渲染（ArkWeb）**：`<canvas>` 固定为远程分辨率，CSS transform 缩放；delta 直接 `putImageData(rect)`；备选 ArkTS 原生 `PixelMap.writePixels(region)` + `Canvas.drawImage(pixelMap)`（Phase 2 评估）。

### 3.4 输入回注

ArkTS `TouchTest`/手势识别 → `sendInput` → `InputEvent` → `freerdp_input_send_*`。坐标换算：`rx = clamp((sx - offsetX) / scale, 0, W-1)`。软键盘：隐藏 `TextInput` 接收 IME 提交文本 → 引擎 `send_unicode_text` 逐 UTF-16 码元经 `freerdp_input_send_unicode_keyboard_event` 成对注入 **down(flags=0) → up(flags=0x8000)**。flags 语义更正（2026-12-03 引擎实测核实，FreeRDP 2.11.2）：`TS_UNICODE_KEYBOARD_EVENT`（MS-RDPBCGR 2.2.8.1.1.3.1.1.2）的 flags **只有 KbFlagsRelease=0x8000**（置位=抬起，不置位=按下）；本文旧版「`KBD_FLAGS_UNICODE=0x400`」是 `TS_KEYBOARD_EVENT`（scancode 键盘事件）承载 Unicode 时的旧语义，FreeRDP 2.x 直连路径不使用。发送前置条件：能力集协商确认 `INPUT_FLAG_UNICODE`（`settings->UnicodeInput` 为真），否则引擎返回明确错误；控制字符（U+0000..U+001F、U+007F）跳过不经此通道（应走 VK 扫描码）。中文/非 ASCII 文本按 WM_CHAR 语义到达远端。物理键盘：`onKeyEvent` → W3C `code` → 现有 `typing.rs`/`"VK:0xNN"` 映射。

### 3.5 网关：零改动

原生 WS 可带 `Authorization` 头 → 现有 `auth_guard` 直接通过；`/api/auth/login`（含 `otp_required`）与 `gateway_bridge.rs` 全部复用；证书校验落 `webpki-roots`。注意 JWT TTL 600 s 与隧道生命周期无关（仅握手时校验）。

### 3.6 引擎 ohos 化改造清单（Phase 1，均为小改）

| # | 位置 | 改造 | 量 |
|---|---|---|---|
| 1 | `ffi.rs:166` `ensure_openssl_legacy_provider` | 增加 `cfg(target_env="ohos")` 分支：与 Windows 相同的 `OSSL_PROVIDER_load(NULL,"legacy")`（静态 no-module 构建已含 legacy） | 0.2 人日 |
| 2 | `ffi.rs:210` `register_static_addin_provider` | ohos 分支同 Windows：`freerdp_register_addin_provider(freerdp_channels_load_static_addin_entry, 0)`（两符号已在 `libfreerdp2.a`，POC nm 已核实） | 0.1 人日 |
| 3 | `ffi.rs:4392` 非 Windows 事件循环 | 改 `freerdp_get_event_handles` + `poll()`（HANDLE 即 fd 指针，xfreerdp 同款），100 ms 超时；空闲 CPU≈0 | 0.5 人日 |
| 4 | `ffi.rs:3717` `ConfigPath` | ohos 用应用沙箱 `filesDir`（ArkTS 传入 `profile.configDir`） | 0.2 人日 |
| 5 | `lib.rs:504-610` 分辨率来源 | ohos 不走 GDI：由 ArkTS 传 `display.getDefaultDisplaySync()` 尺寸 × DPR 取整后 `Resolution::Custom` | 0.2 人日 |
| 6 | `ffi.rs` 剪贴板 | ohos 仅上行/下行文本事件（`ClipboardText` 已有），不写本地 Win32 | 0（已天然） |
| 7 | `lib.rs:329` `debug_log` | ohos 写沙箱日志文件 + 经 NAPI `onLog` 转 hilog | 0.2 人日 |
| 8 | `EasyRDP-rdp/build.rs` | 新增 `target_env=ohos` + native 分支：`cc` 编译 vendored cliprdr/drdynvc/rdpgfx（或直接链 §4.1 步骤 2 的 cmake 产物），输出 `rustc-link-lib=static=…` 与 `link-search` | 0.5 人日 |
| 9 | `EasyRDP-core/build.rs` | **实测阻断点**：vendor `libfko fko_user.c:81` `#ifdef _XOPEN_SOURCE → cuserid()`，musl `features.h` 恒定义 `_XOPEN_SOURCE` 但 **musl 无 `cuserid`** → 编译错（int→char*）。修复：`#if defined(_XOPEN_SOURCE) && !defined(__MUSL__)`（POC 已用此补丁通过），或 build.rs 对 ohos 定义 `_FKO_NO_CUSERID` | 0.1 人日 |
| 10 | `easyrdp-core/src/secret.rs` | 非 Windows 已有 `enc:` AES-256-GCM + 0600 密钥文件路径（`secret.rs:1-16`），ohos 应用沙箱天然私有 → 只需把密钥/配置路径指向沙箱 `filesDir`（可选升级为 `@ohos.security.asset`/HUKS） | 0.2 人日 |
| 11 | 新增 `InputEvent::UnicodeKey` + ffi 映射 `freerdp_input_send_unicode_keyboard_event`——**已落地（P4UX-T1）**：`EasyRDP-rdp/src/ffi.rs` `send_unicode_text`，UTF-16 码元 down(flags=0)/up(flags=0x8000) 成对注入 + `UnicodeInput` 能力判定 + 控制字符跳过计数；flags 语义更正（仅 KbFlagsRelease=0x8000，无 0x400）见 §3.4 | 软键盘/中文 | 0.3 人日（已完成） |
| 12 | 新增 `frame_wire` 模块（从 `session.rs` 下沉 `build_frame_message` + kind=2） | 共用协议 | 0.5 人日 |
| 13 | `ffi.rs:4091` `ensure_winsock_started()` 调用点 | **实测阻断点**：函数仅 `#[cfg(windows)]` 定义（`ffi.rs:222`），非 Windows native 首次编译即 E0425。补 `#[cfg(not(windows))] fn ensure_winsock_started() {}` 或给调用点加 cfg | 0.1 人日 |

---

## 4. 问题 C：交叉编译步骤草案、Top-3 风险、POC 方案与结果

### 4.1 构建链（五步，全部本轮验证）

> 约定：`NDK=C:\Program Files\Huawei\DevEco Studio\sdk\default\openharmony\native`，`LLVM=%NDK%\llvm\bin`，`SYSROOT=%NDK%\sysroot`，`SHORT=C:/PROGRA~1/Huawei/DEVECO~1/sdk/default/OPENHA~1/native`（8.3 短路径，规避空格）。

**步骤 0 · 工具链自检**
```powershell
& "$LLVM\clang.exe" --target=aarch64-linux-ohos --sysroot="$SYSROOT" -fPIC -shared -o hello.so hello.c
& "$LLVM\llvm-readelf.exe" -h hello.so          # ELF64 / AArch64 / DYN；NEEDED libc.so
```

**步骤 1 · OpenSSL（静态，legacy 内置）** — 在 WSL(Ubuntu 22.04) 内用 Unix perl + GNU make 驱动，`clang.exe` 经 interop：
```bash
# 包装脚本（相对路径 + 固定 sysroot；AR/RANLIB 用无空格包装）
cat > ohos-clang.sh <<'EOF'
#!/bin/bash
exec "/mnt/c/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/native/llvm/bin/clang.exe" \
  --target=aarch64-linux-ohos --sysroot="C:/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/native/sysroot" -D__MUSL__ "$@"
EOF
cd openssl-src   # 源码须与构建目录同盘且无空格（相对路径跨盘会生成 ../../../../../../b/… 导致 clang.exe 找不到文件）
perl Configure linux-aarch64 no-asm no-shared no-tests no-docs no-engine no-dso no-module \
  --prefix=$OUT/install --openssldir=$OUT/install/ssl CC=$PWD/../ohos-clang.sh AR=$PWD/../ohos-ar.sh RANLIB=$PWD/../ohos-ranlib.sh
make -j8 build_libs && make install_sw     # 产物 libcrypto.a / libssl.a + include/openssl（含 configuration.h）
```
关键点：`no-module`（provider 静态内置，运行期无需 `OPENSSL_MODULES`）、`no-asm`（规避跨平台 perl asm 生成；RC4/AES 纯 C 对 RDP 足够）、`-D__MUSL__`。

**步骤 2 · FreeRDP 2.11.2（仅库）** — SDK cmake + ninja，自写工具链文件：
```powershell
# ohos.toolchain.cmake 要点
set(CMAKE_SYSTEM_NAME Linux); set(CMAKE_SYSTEM_PROCESSOR aarch64)
set(CMAKE_C_COMPILER "$NDK/llvm/bin/clang.exe"); set(CMAKE_AR "$LLVM/llvm-ar.exe") ; set(CMAKE_RANLIB "$LLVM/llvm-ranlib.exe")
set(OHOS_FLAGS "--target=aarch64-linux-ohos --sysroot=C:/PROGRA~1/.../native/sysroot -D__MUSL__ -fPIC -ffunction-sections -fdata-sections")
set(CMAKE_C_FLAGS_INIT "${OHOS_FLAGS}"); set(CMAKE_SHARED_LINKER_FLAGS_INIT "${OHOS_FLAGS} -fuse-ld=lld -Wl,--gc-sections -Wl,-z,max-page-size=16384")
set(CMAKE_FIND_ROOT_PATH "C:/PROGRA~1/.../native/sysroot")
```
```powershell
cmake -S <freerdp-2.11.2> -B build -G Ninja -DCMAKE_TOOLCHAIN_FILE=ohos.toolchain.cmake -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF `
  -DOPENSSL_ROOT_DIR=<openssl>/install -DOPENSSL_USE_STATIC_LIBS=TRUE `
  -DZLIB_LIBRARY=$SYSROOT/usr/lib/aarch64-linux-ohos/libz.so -DZLIB_INCLUDE_DIR=$SYSROOT/usr/include `
  -DWITH_CLIENT=OFF -DWITH_SERVER=OFF -DWITH_CLIENT_COMMON=ON -DWITH_CHANNELS=ON -DBUILTIN_CHANNELS=ON `
  -DWITH_X11=OFF -DWITH_WAYLAND=OFF -DWITH_MANPAGES=OFF -DWITH_GSSAPI=OFF -DWITH_FFMPEG=OFF -DWITH_OPENH264=OFF `
  -DWITH_WINPR_TOOLS=OFF -DWITH_SSE2=OFF -DWITH_NEON=OFF -DWITH_CCACHE=OFF -DWITH_CLANG_FORMAT=OFF -DBUILD_TESTING=OFF `
  -DWITH_INTERNAL_MD4=ON -DCHANNEL_CLIPRDR=ON -DCHANNEL_DRDYNVC=ON -DCHANNEL_RDPGFX=ON <其余 CHANNEL_*=OFF>
ninja -C build winpr freerdp freerdp-client     # libwinpr2.a / libfreerdp2.a / libfreerdp-client2.a + 通道 .a
```

**步骤 3 · Rust 引擎（cargo，env-only 覆盖，不改仓库配置）**
```powershell
$env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_LINKER = "$LLVM\clang.exe"
$env:CARGO_TARGET_AARCH64_UNKNOWN_LINUX_OHOS_RUSTFLAGS = '-C link-arg=--target=aarch64-linux-ohos -C link-arg=--sysroot=SHORT/sysroot -C link-arg=-fuse-ld=lld -C link-arg=-Wl,--gc-sections -C link-arg=-Wl,-z,max-page-size=16384 -L native=<freerdp dirs…> -L native=<openssl>/lib -l static=rdpgfx-client -l static=drdynvc-client -l static=cliprdr-client -l static=freerdp-client2 -l static=freerdp2 -l static=winpr2 -l static=ssl -l static=crypto -L native=SHORT/sysroot/usr/lib/aarch64-linux-ohos -l dylib=z'
$env:SYSTEM_DEPS_LINK='static'; SYSTEM_DEPS_{FREERDP2,WINPR2,FREERDP_CLIENT2}_NO_PKG_CONFIG=1 + _LIB + _LIB_DIR
$env:CC_aarch64_unknown_linux_ohos  = "$LLVM\clang.exe --target=aarch64-linux-ohos --sysroot=SHORT/sysroot -D__MUSL__"   # ring / libfko
cargo build -p easyrdp-rdp --features native --target aarch64-unknown-linux-ohos --release
```
产品化时把上述 env 固化为 `.cargo/config.toml [target.aarch64-unknown-linux-ohos]` + `build.rs` ohos 分支（§3.6 #8）。

**步骤 4 · NAPI 层**：napi-rs `napi build --target aarch64-unknown-linux-ohos`（`OHOS_NDK_HOME` 指向 `…/openharmony`），或 C shim 用步骤 0 命令编译并 `-shared -L$SYSROOT/usr/lib/aarch64-linux-ohos -lace_ndk.z`。

**步骤 5 · HAP**：`.so` → `entry/libs/arm64-v8a/`，`hvigorw.bat assembleHap -p product=default`（签名材料已在 `build-profile.json5` `signingConfigs`，现壳已出 59 KB 签名 HAP）。

### 4.2 Top-3 风险与缓解

| # | 风险 | 级别 | 缓解 |
|---|---|---|---|
| 1 | **构建链复杂度**：OpenSSL 不在 NDK、Windows 宿主空格路径（cmake/ninja 不转义 `--sysroot`、OpenSSL Makefile 不转义 `AR`）、OpenSSL Configure 需 Unix perl、源码跨盘相对路径、`no-manpages`/`-GNinja` 等 OpenSSL 3.x 不支持的开关、musl `cuserid` 缺失 | 中（**本轮已逐项打通**） | 固化为 `scripts/ohos-build.ps1` + `ohos.toolchain.cmake` + WSL 内核；CI 用 Linux 容器更简单；全部产物入 `%TEMP%`/CI cache |
| 2 | **真机运行时未验证**：NLA/CredSSP 实连、rustls(wss 桥) 与 OpenSSL(RDP TLS) 双 TLS 栈共存、winPR 句柄/线程/事件在 musl 的语义、`poll` 事件循环、`OSSL_PROVIDER_load` 在静态 no-module 下的实际行为 | **高（下一个必做验证）** | Phase 1 真机/模拟器 POC：先 LAN 直连 NLA（跳过网关）→ 再经 `wss` 网关 → 再 OTP/故障转移；保留 `IgnoreCertificate=TRUE`；hilog 打点 `freerdp_get_last_error` |
| 3 | **帧通道性能与 UX**：ArkWeb `putImageData` 吞吐、WebMessagePort 克隆开销、软键盘/中文、手势误触、后台切前台断连策略 | 中 | 基线 1280×720@15fps 测帧率/CPU/内存/延迟；NAPI 背压丢旧帧；备选 ArkTS `PixelMap` 原生渲染；UX 按 §5 规范 |

次级风险：`.so` 体积（实测 ≈8 MB，可接受）；H.264/AVC444 无解码后端（服务端自动回退 Planar，带宽 +30~60%）；`ring`/`rustls` 在 ohos 的 aarch64 asm 编译（**本轮已随真实引擎构建验证通过**）；macOS/Linux 宿主的构建脚本差异（WSL 路径不适用，但 Linux 宿主本身即 Unix perl，更简单）。

### 4.3 POC 验证方案与结果（最小可编译目标 → 逐级放大）

**最小可编译目标定义**：① clang 产 AArch64 ELF；② Rust cdylib 链通；③ OpenSSL 静态库；④ FreeRDP 静态库含 NLA/通道入口符号；⑤ 真实引擎 crate 编译+链接。全部产物在 `C:\Users\ZhenAn\AppData\Local\Temp\easyrdp-ohos-poc\`。

| # | 目标 | 命令/方法 | 结果 |
|---|---|---|---|
| ① | 最小 C 程序 | `clang.exe --target=aarch64-linux-ohos --sysroot=… -fPIC -shared -o hello.so hello.c` | **通过**：`hello.so` 13,488 B，`ELF64 / AArch64 / DYN`，`NEEDED libc.so`，导出 `easyrdp_poc_probe/libc`；可执行链接 14,968 B；`-static` 1.03 MB；`epoll/pthread/dlopen/socket/clock_gettime` 头均可用；预定义宏 `__OHOS__=1 __aarch64__=1 __linux__=1` |
| ② | Rust cdylib | `cargo build --release --target aarch64-unknown-linux-ohos`，`.cargo/config.toml` 指定 OHOS clang 为 linker（`--target/--sysroot/-fuse-ld=lld/-z,max-page-size=16384`） | **通过**：`libohos_cdylib_poc.so` 312,784 B（LTO+strip），仅 `NEEDED libc.so`，导出 3 个 `extern "C"`；`std::thread/Mutex/TcpListener` 编译 OK；staticlib 8.2 MB |
| ③ | OpenSSL 3.6.5 → aarch64-ohos | WSL perl + make，`linux-aarch64 no-asm no-shared no-tests no-docs no-engine no-dso no-module`，`clang.exe` interop | **通过**：全量 C 编译 2 m 40 s（-j8），`libcrypto.a` 9,554,544 B / `libssl.a` 1,883,318 B（AArch64 ELF64，12,806 个文本符号，`EVP_md4`/`OSSL_PROVIDER_load` 在库，legacy provider 对象已链入 libcrypto.a）。踩坑：Strawberry perl 拒绝 Unix 目标；Git perl 缺模块；`--generator=Ninja`/`-GNinja` 被 3.x 当编译 flag；`no-manpages` 不支持；跨盘相对路径；AR 路径含空格 |
| ④ | FreeRDP 2.11.2 → aarch64-ohos | SDK cmake 3.28 + ninja，自写 `ohos.toolchain.cmake`，选项见 §4.1 步骤 2 | **通过**：configure 25 s；build 326/326；`libfreerdp2.a` 2,830 KB / `libwinpr2.a` 2,464 KB / `libfreerdp-client2.a` 273 KB / cliprdr 81 KB / drdynvc 48 KB / rdpgfx 82 KB；16 条告警全为 const 限定符；**零 implicit-declaration**；符号核实：`freerdp_connect`、`freerdp_get_event_handles`、`freerdp_check_event_handles`、`nla_client_begin`、`freerdp_reconnect`、`freerdp_input_send_unicode_keyboard_event`、`freerdp_input_send_mouse_event`、`gdi_init`、`freerdp_register_addin_provider`、`freerdp_channels_load_static_addin_entry`、`cliprdr_VirtualChannelEntryEx`、`drdynvc_VirtualChannelEntryEx`、`rdpgfx_DVCPluginEntry` 均为 `T`。踩坑：`--sysroot` 含空格被 ninja 拆词 → 8.3 短路径；`FindZLIB` 不搜 `usr/lib/aarch64-linux-ohos` → 显式 `ZLIB_LIBRARY` |
| ⑤ | 真实引擎 crate `easyrdp-rdp --features native` | 在 `%TEMP%` 的**补丁副本**上 `cargo build`（仓库未动）：env-only 覆盖 linker/RUSTFLAGS/system-deps/cc；补丁共 2 行（libfko `cuserid` musl 守卫、`ensure_winsock_started` 非 Windows 空实现） | **通过**：rlib 编译 + `freerdp_probe` 全量链接（ELF 8.02 MB stripped），见 §4.3.6 |
| ⑥ | 模拟器/真机运行（NLA 实连、出帧） | 未做（本轮无设备会话） | **待 Phase 1** |

#### 4.3.6 真实引擎 crate 的 ohos 构建结果（⑤）

> 脚本 `%TEMP%\easyrdp-ohos-poc\build-rust-native-ohos.ps1`；日志 `cargo-native-ohos.log` / `cargo-native-ohos-link.log`。在 `%TEMP%\easyrdp-ohos-poc\client-poc\`（crates 的**补丁副本**，仓库未动）上执行，全部覆盖均为环境变量（linker / RUSTFLAGS / system-deps / cc），未改任何仓库配置。

| 步骤 | 结果 | 说明 |
|---|---|---|
| 依赖树编译 | **通过** | `ring 0.17.14`（rustls 后端，aarch64 asm 经 `CC_aarch64_unknown_linux_ohos` 编译）、`tokio`/`mio`/`socket2`/`libc`（ohos target）、`rustls 0.22`/`rustls-native-certs`/`webpki-roots`、`tokio-tungstenite`、`jpeg-encoder(simd)`、`serde` 等全部为 `aarch64-unknown-linux-ohos` 编译成功 |
| `easyrdp-core`（libfko 经 cc） | **通过（需 1 行补丁）** | 阻断点：`vendor/libfko-2.6.10/fko_user.c:81` `#ifdef _XOPEN_SOURCE → cuserid(NULL)`；musl `features.h` 恒定义 `_XOPEN_SOURCE`，而 musl **无 `cuserid`**（实测 OHOS clang 下加 `-D_XOPEN_SOURCE=700` 亦未声明）→ `int`→`char*` 编译错。补丁：`#if defined(_XOPEN_SOURCE) && !defined(__MUSL__)`（走 `getlogin()`）。产品化应落入 `EasyRDP-core/build.rs` 的 ohos 分支或 vendor 守卫（§3.6 #9） |
| `easyrdp-rdp`（rlib，`--features native`） | **通过（需 1 行补丁）** | 阻断点：`ffi.rs:4091` 无条件调用 `ensure_winsock_started()`，而该函数仅 `#[cfg(windows)]` 定义（`ffi.rs:222`）→ 非 Windows native 首次被编译即 E0425。补丁：追加 `#[cfg(not(windows))] fn ensure_winsock_started() {}`（§3.6 #13）。此后编译通过：`Finished release [optimized] in 15.3s`，仅 7 条既有告警（unused_mut/unused_imports，与 ohos 无关） |
| 全量链接（`--example freerdp_probe`） | **通过** | 引擎 + `libfreerdp2/libwinpr2/libfreerdp-client2` + cliprdr/drdynvc/rdpgfx + `libssl/libcrypto`（静态）+ libc.so 解析为单一 ELF：`freerdp_probe` **10.52 MB（未 strip）/ 8.02 MB（strip 后，text 7.74 MB）**，`ELF64 / AArch64 / PIE(DYN)`，`NEEDED` 仅 `libc.so`；链接产物中 `freerdp_connect`(T)、`nla_client_begin`(t)、`OSSL_PROVIDER_load`(T) 已解析。`--gc-sections` 后未引用的 `libz.so` 被剔除（lld `--as-needed`） |
| 运行 | 未执行 | `freerdp_probe` 为行为探针（`freerdp_new/free`、未连接 `send_input` 安全性、连接 127.0.0.1 随机端口的失败事件路径），需在模拟器/真机运行（Phase 1） |

**结论**：路线 2 的"编译 + 链接"链路已完整打通到真实引擎 crate；产品代码只需 **2 处单行补丁 + §3.6 的小改造** 即可在 ohos 目标出 `.so`。最终 `libeasyrdp.so` 体积预估 **≈8 MB**（NAPI 层另加 ~0.2 MB），HAP 压缩后约 4~5 MB。

---

## 5. 问题 D：手机端 UX 设计要点

### 5.1 触控映射（默认"直接触控"模式，提供"触控板"模式切换）

| 手势 | 行为 | 实现要点 |
|---|---|---|
| 单击（按下 ≤150 ms 抬起、位移 <10 px） | **左键** down/up 于触点 | 不要在 touch-down 立即点击，否则拖动误触；`sendInput(mouseButton left down/up)` |
| 双击（两次 tap 间隔 <300 ms、距离 <30 px） | **左键双击** | 连发两对 down/up；服务端按双击间隔处理 |
| 长按（≥500 ms 无移动） | **右键**（先 move 到触点，再 right down/up） | 触觉反馈 `vibrator`；长按期间移动则取消 |
| 拖动（按下后移动 ≥10 px） | 鼠标移动；"拖拽模式"下左键按住移动 | 默认拖动=移动光标不按键，避免误拖窗口；工具栏可切换"鼠标左键锁定" |
| 双指上下滑 | **滚轮**：dy 累积每 60 px 发一次 `wheel(±120)` | 120 = 一格（与桌面 `Wheel` 语义一致）；横扫 `wheelHorizontal` |
| 双指捏合 | 视图缩放（不是 RDP 事件），0.5×~4× | 缩放中心锁定双指中点；缩放结束后再把触点映射到远程坐标 |
| 双指拖动 / 单指"查看模式" | 视图平移 | 远程分辨率 > 视口时用；工具栏切"平移/触控" |
| 三指/四指 | 预留：三指上滑 = Ctrl+Alt+End（SAS）、四指切换会话 | 需用户显式开启，避免与系统手势冲突 |

坐标：`rx = clamp((sx - offsetX)/scale, 0, W-1)`；DPR 由 ArkTS `display` 取整；默认远程分辨率 **1280×720**（手机竖屏看横桌面 16:9 适配最佳），平板 1600×900/1920×1080。

### 5.2 软键盘注入

- 物理/蓝牙键盘：`onKeyEvent` → W3C `code` → `"VK:0xNN"`（复用桌面 `typing.rs`/session 映射）→ 扫描码 PDU；`sync_keyboard_leds` 保持 NumLock/CapsLock。
- 软键盘：隐藏 `TextInput` 捕获 IME **提交文本**（非按键），逐 UTF-16 码元经 `TS_UNICODE_KEYBOARD_EVENT` 成对注入 down(flags=0)/up(flags=0x8000)——该事件 flags 仅 KbFlagsRelease=0x8000，无 0x400 位（语义更正见 §3.4，引擎实现 `ffi.rs send_unicode_text` 为准）；Enter/Backspace/Esc/方向键等控制键改走扫描码；组合键工具条（Ctrl/Alt/Shift/Win 粘滞）。
- 中文：本地 IME 组合完成后发送，远端按 Unicode 字符接收（不经远端 IME），与微软 RD Mobile 行为一致。

### 5.3 缩放与平移

画布尺寸 = 远程分辨率；CSS `transform: translate(offset) scale(s)`；`scale` 范围 0.5~4；双击捏合后保留缩放；旋转/折叠屏变化时重算 `offset` 使视口中心不动；提供"适应屏幕 / 100%"按钮。

### 5.4 性能预期（基线）

| 指标 | 预期 | 依据 |
|---|---|---|
| 帧率 | 办公操作 15~30 fps；视频播放 20~30 fps（受服务端编码与端侧合成限制） | 引擎 delta 合并窗口 16 ms（上限 60 Hz）；手机 NAPI 背压节流 30 fps |
| 码率（RDP 原生流） | 静止 <100 kbps；办公 0.5~3 Mbps；视频 5~10 Mbps | MS-RDPEGFX Planar/RemoteFX 压缩；无 AVC444 回退 Planar 带宽 +30~60% |
| 端侧 CPU | 720p 合成 + 通道 ≈ 15~30%（单大核）；1080p 高动态 ≈ 40~60% | GDI 软件合成（与桌面同路径） |
| 端侧内存 | 引擎 ~60~120 MB/会话（全帧 BGRA 3.5 MB×2 + 缓冲） | `FramebufferEvent` 克隆路径 |
| 延迟 | 局域网 <40 ms；经网关 wss +30~60 ms | 桌面实测口径类推 |

优化项（Phase 3）：FreeRDP `AutoReconnectionEnabled` 断线续接；OHOS `libnative_media_vdec.so` 硬解接入 GFX AVC420（带宽减半）；`PixelMap` 原生渲染替代 ArkWeb 画布。

---

## 6. 问题 B（备用）：若采用路线 1 的网关协议草案 / 壳选型 / 工作量

> 本节为路线 1 的设计储备，**不作为当前实施目标**。

### 6.1 `rdp-stream/1` 协议草案

**承载**：`GET /rdp/{resource_id}/stream`（WS）；认证用一次性票据：`POST /api/rdp/ticket {resource_id}` → `{ticket, expires_in:30}`（Bearer JWT 换，避免 token 进 URL 日志；浏览器 WS 不能带自定义头），WS `?ticket=` 或 `Sec-WebSocket-Protocol: bearer.<ticket>`。

**帧格式**（WS Binary）：`u8 type | u8 flags | u16BE seq | u32BE payload_len | payload`；控制面 JSON 放 type=0x01 的 payload（或 Text 帧）。

| type | 名称 | 方向 | payload |
|---|---|---|---|
| 0x01 | CTRL(JSON) | 双向 | `{"op":…,"sid":…,"ts":…,…}`，op ∈ hello / caps / start / started / stop / stopped / pause / resume / ping / pong / resize / error / end |
| 0x02 | FRAME_JPEG | GW→手机 | `u32 w, u32 h, u8 quality, JPEG` |
| 0x03 | FRAME_H264 | GW→手机 | Annex-B AU（含 SPS/PPS 关键帧周期由 `caps` 协商） |
| 0x04 | FRAME_CURSOR | GW→手机 | `u16 w, u16 h, u16 hx, u16 hy, RGBA` |
| 0x05 | INPUT_MOUSE | 手机→GW | `u16 x, u16 y, u8 button(1/2/4), u8 flags(1=down,2=move,4=wheel), i16 wheel` |
| 0x06 | INPUT_KEY | 手机→GW | `u16 scan, u32 unicode, u8 flags(1=down,2=ext,4=unicode)` |
| 0x07 | CLIPBOARD | 双向 | `u8 fmt(1=text), UTF-8` |
| 0x08 | HEARTBEAT | 双向 | `u64 ts`（10 s 周期，3 次判死） |
| 0x09 | ACK/NACK | 手机→GW | `u16 seq`（可选，用于码率自适应） |

**会话生命周期**：`hello`（client caps: 分辨率/编码/帧率）→ `start`（GW 建 libfreerdp 实例 + NLA）→ `started{sid, w, h, codec}` → 帧/输入 → 手机 WS 断：会话保留 `resume_ttl=120 s` → 同票据重连 `resume{sid}` 续播关键帧 → 超时 `end{reason}` 释放。与 `/tunnel` 并存：`[[resources]] mode = "direct" | "agent" | "stream"`，审计事件前缀 `stream_*`。

**错误码**：`1000 ok`；`2xxx` 认证（2001 票据无效/过期，2002 角色拒绝，2003 OTP 需要）；`3xxx` 资源（3001 不存在，3002 后端不可达，3003 配额满）；`4xxx` 会话（4001 RDP 连接失败，4002 NLA 失败，4003 会话不存在，4004 简历过期）；`5xxx` 编码（5001 编码器初始化失败，5002 不支持的 codec）；`6xxx` 协议（6001 类型未知，6002 载荷越界，6003 序列错乱）。

### 6.2 手机端壳选型

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| ArkWeb canvas + 页面内 `WebSocket` | 零原生、复用 Web UI | 浏览器 WS **不能带 Authorization 头** → 必须票据/子协议；H.264 解码依赖 WebCodecs 可用性未知 | 仅 JPEG 路径的快速验证 |
| **原生 WS（`@ohos.net.webSocket`，支持 header + ArrayBuffer）+ ArkTS Canvas（`PixelMap`）** | 自定义头直连现有 `auth_guard`；`image.createImageSource(buffer).createPixelMap()` 硬件解码；H.264 可走 `AVCodec` + XComponent | 帧多一次 ArkTS→渲染拷贝 | **路线 1 若实施选此** |

### 6.3 路线 1 工作量分解（人日）

| 项 | 人日 |
|---|---|
| 渲染节点（libfreerdp 无头 + 帧捕获 + JPEG/H.264 编码 + 会话租约） | 10 |
| 网关：`/rdp/*/stream`、票据、`mode` 分流、审计、配额、多节点调度 | 6 |
| 协议实现（两端 `rdp-stream/1`、重连续播、码率自适应） | 5 |
| 手机壳（原生 WS + PixelMap 渲染 + 输入） | 6 |
| UX（触控/键盘/缩放，同 §5） | 4 |
| 合计 | **31**（+ 运维监控 ~4 + 持续服务器成本） |

---

## 7. 路线 2 工作量分解与里程碑

> **进度标注（2026-12-03 收尾更新）**：状态列为落地情况；「模拟器」= x86_64 API 19 Emulator（hdc 127.0.0.1:5555）实测，「真机」= aarch64 实体设备（待验收，清单见 `docs/真机验收清单-EasyRDP.md`）。

| Phase | 内容 | 人日 | 里程碑 / 验收 | 状态（2026-12-03） |
|---|---|---|---|---|
| P0 构建链固化 | `scripts/ohos-build.ps1`（OpenSSL→FreeRDP→cargo→napi→HAP）、`ohos.toolchain.cmake`、`.cargo/config.toml [target.aarch64-unknown-linux-ohos]`、产物缓存 | 2 | 一键产出 `libeasyrdp.so` 并入 HAP（本轮 POC 已覆盖 80%） | **已落地**（`easyrdp-client/scripts/build-ohos.ps1` + `package-release.ps1`；arm64-v8a/x86_64 双 ABI `libeasyrdp_napi.so` 已入 HAP） |
| P1 引擎 ohos 化 | §3.6 #1~#9、#12、#13；`poll` 事件循环；hilog；真机 LAN 直连 NLA 出帧；再经网关 wss（含 OTP/故障转移） | 6 | 模拟器/真机连上目标机并稳定出帧 ≥15 fps | **已落地（模拟器）**：NLA 直连 xrdp 稳定出帧；ohos 事件循环已调（33ms 节拍）；网关 wss/OTP/故障转移未接（遗留）；真机待验收 |
| P2 NAPI 层 | napi-rs 工程、`Session` API、TSFN 帧、`.d.ts`、背压节流 | 3 | ArkTS 能收帧并回注鼠标/键盘 | **已落地**：`crates/easyrdp-ohos`（rdpConnect/rdpInputMouse/rdpInputKey/rdpInputUnicode/rdpSendClipboardText/rdpDisconnect/rdpSetLogDir，per-连接独立 TSFN） |
| P3 壳与 UI | ArkWeb 复用 Web UI、WebMessagePort、登录/网关/OTP、配置存储（含 `secret.rs` ohos 方案）、生命周期 | 6 | 完整登录→连接→操作→断开流程 | **已落地**：`RdpConnectPage.ets` 产品化页（表单/最近连接/命名会话/横竖屏）；凭据走 Asset 加密存储（`securestore.ets`，HUKS/Asset 迁移已完成，替代设计版 `secret.rs` 文件密钥方案）；ArkWeb 网关路径未启用（遗留） |
| P4 UX | §5 手势、软键盘 Unicode（#11）、缩放平移、工具栏、横竖屏 | 5 | 触控可用性评审通过 | **已落地（模拟器可验项）**：单击/双击/长按右键/拖拽/双指滚动/捏合缩放平移/组合键工具栏/软键盘 Unicode 键入；多指真机专属项待验收 |
| P4UX/P4.5（追加批） | Unicode 键入通道（#11）、剪贴板上行/下行按钮、视图缩放状态会话独立 | — | 中文键入 + 剪贴板双向 | **已落地**（P4UX-T1/T2：`send_unicode_text` + `rdpSendClipboardText` + `s:clip` 下行；P4.5 捏合缩放平移按会话独立） |
| P5 稳定性 | ARC 自动重连、多会话切换、剪贴板、崩溃日志、性能基线（720p/1080p） | 4 | 断网恢复、内存/CPU 达标 | **已落地（模拟器）**：ARC 3 次指数退避（2/4/8s）+ 错误分类；720p 基线达标；1080p 单会话 ≈1.9~4 fps（模拟器基线，p45 遗留→本轮 T3 重测）；剪贴板双向按钮 |
| P5.5（追加批） | 多会话并行基座：`RtSession` 表（上限 4）+ 会话 tab chips + per-session TSFN 路由/ARC/统计 | — | ≥2 会话并行稳定 | **已落地**：RT_MAX=4；2 会话并行验证稳定（hmtest attach + hmtest2 独立）；4 会话并行本轮 T2 实测 |
| P6 发布 | 签名、HAP 打包脚本、版本跟随 R-20261202-001、真机回归 | 3 | `软件端\v0.6.x\…\cn.easyrdp.client.hap` | **部分落地**：签名 HAP `cn.easyrdp.client` 0.6.3/60300 已产出（`entry-default-signed.hap`）；**真机回归待验收**（→ T4 清单） |
| **合计** | | **29** | 单人 6~7 周（含 20% 缓冲 ≈ 35） | P0–P5.5 已完成；P6 真机回归未完 |

**三处 ohos 修复入库状态（§3.6/#4.3.6 POC 补丁 → 产品代码，均 2026-12-03 入库、工作区未 git commit）**：

| # | 修复 | 位置 | 状态 |
|---|---|---|---|
| ① | libfko `cuserid` musl 守卫（`#if defined(_XOPEN_SOURCE) && !defined(__MUSL__)`） | `EasyRDP-core/vendor/libfko-2.6.10/fko_user.c:81` | **已入库** |
| ② | `ensure_winsock_started` 非 Windows 空桩（修 E0425） | `EasyRDP-rdp/src/ffi.rs`（`#[cfg(not(windows))] fn ensure_winsock_started() {}`） | **已入库** |
| ③ | `ensure_openssl_legacy_provider` 非 Windows 分支：default+legacy **成对**显式加载（只加载 legacy 会关掉 default 隐式自动加载 → SHA256/DRBG 缺失 → 0x2000D transport failed，真机 0x2000D 真因定位） | `EasyRDP-rdp/src/ffi.rs`（`#[cfg(not(windows))]` 分支，与 Windows 分支同构） | **已入库** |

---

## 8. 决策记录（ADR）

| ID | 决策 | 状态 | 理由 / 替代方案 |
|---|---|---|---|
| ADR-01 | 帧源采用**路线 2 端侧 FreeRDP**，路线 1 降为可选 | 采纳 | 网关零改动、NLA 端到端、零 OPEX、引擎 100% 复用；POC 已打通编译/链接链路。替代：路线 1（31 人日 + OPEX + 凭据托管） |
| ADR-02 | 壳 = **ArkWeb（既有 Web UI）+ NAPI + WebMessagePort** | 采纳（Phase 1） | 复用全部前端；二进制经 ArrayBuffer 一次克隆。替代：纯 ArkTS Canvas（Phase 2 视性能评估） |
| ADR-03 | NAPI 层用 **napi-rs**（官方 ohos 目标） | 采纳 | 类型化 `.d.ts`、TSFN、零拷贝 Buffer；替代：手写 C shim（备选，~300 行） |
| ADR-04 | OpenSSL **静态 + `no-module`**，legacy provider 内置；FreeRDP `WITH_INTERNAL_MD4=ON` | 采纳 | 运行期无需 `OPENSSL_MODULES`；MD4/RC4 可用；`.so` 自包含 |
| ADR-05 | FreeRDP 仅编译 **libfreerdp + winpr + client/common + cliprdr/drdynvc/rdpgfx**，`BUILTIN_CHANNELS=ON`，无 H.264 后端 | 采纳 | 与 Windows 静态构建等价；服务端自动回退 Planar；后续可接 OHOS 硬解 |
| ADR-06 | 帧协议**下沉核心 crate 共用**，新增 `FULL_BGRA`，手机不做 JPEG | 采纳 | 去 JPEG 编解码 CPU；桌面不受影响 |
| ADR-07 | 事件循环改 `poll()` 事件驱动 | 采纳（P1） | 手机空闲 CPU≈0；xfreerdp 同款 |
| ADR-08 | 网关协议**不改**：`Authorization: Bearer` 由原生 WS 承载 | 采纳 | 复用 `auth_guard`；避免浏览器 WS 无自定义头问题 |
| ADR-09 | 软键盘走 **Unicode 键事件**（新增 `InputEvent::UnicodeKey`） | 采纳 | 支持中文/IME；现有 `typing.rs` VK 路径仅限 US 布局 |
| ADR-10 | 构建链在 **WSL（Unix perl）+ SDK cmake/ninja** 上固化；Windows 宿主一律用 8.3 短路径/无空格包装 | 采纳 | 本轮实测的最短可行路径；CI 建议 Linux 容器 |

---

## 9. 附录

### 9.1 POC 产物与日志（`%TEMP%\easyrdp-ohos-poc\`）

- `hello.c / hello.so / hello / hello_static`：步骤 0 产物
- `rs/`：Rust cdylib POC（`.cargo/config.toml` 含 linker 配置）
- `openssl-src/`（vcpkg `nssl-3.6.5` 源副本，仅 %TEMP%）、`openssl-ohos/install/{lib,include}`：OpenSSL aarch64-ohos 静态库与头
- `ohos-clang.sh / ohos-ar.sh / ohos-ranlib.sh / ohos-clang.cmd`：编译器包装
- `ohos.toolchain.cmake`：FreeRDP cmake 工具链；`build-openssl-ohos.sh`、`build-freerdp-ohos.ps1`、`build-rust-native-ohos.ps1`：构建脚本
- `freerdp-ohos/`：FreeRDP 静态库；`client-poc/`：客户端 crate 补丁副本（1 行 musl 守卫）；`cargo-target/`：Rust 产物
- 日志：`build-openssl-ohos.log`、`freerdp-configure.log`、`freerdp-build.log`、`freerdp-poc-run.log`、`cargo-native-ohos.log`、`cargo-native-ohos-link.log`

### 9.2 参考

- [napi.rs — Cross build（OpenHarmony 目标由 OHOS SDK 自动配置）](https://napi.rs/docs/cross-build)
- [HarmonyOS — Establishing a Data Channel Between the Application and the Frontend Page（WebMessagePort）](https://developer.huawei.com/consumer/en/doc/doccenter-capabilities/web-app-page-data-channel)
- [HarmonyOS — WebMessagePort 接口参考](https://developer.huawei.com/consumer/en/doc/harmonyos-references/arkts-apis-webview-webmessageport)
- [HarmonyOS — @ohos.net.webSocket](https://developer.huawei.com/consumer/en/doc/harmonyos-references-v5/js-apis-websocket-V5)
- [build_in_harmonyos — FreeRDP 3.32.2 HarmonyOS PC (arm64) 适配笔记](https://gitcode.com/OpenHarmonyPCDeveloper/build_in_harmonyos/merge_requests/16958)
- [build_in_harmonyos — freerdp 3.26.0 适配笔记](https://gitcode.com/ningyu405/build_in_harmonyos/blob/07aeba1e7cad10030747ee10a0c3567b38533208/archives/f/freerdp/3.26.0/notes.md)
- 仓库内：`easyrdp-client/docs/GATEWAY-F4.md`、`网关使用说明书.md`、`docs/需求变更记录池.md`（R-20261202-001）
