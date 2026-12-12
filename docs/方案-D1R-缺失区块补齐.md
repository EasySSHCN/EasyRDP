# 方案-D1R：首进画布「缺失区块」补齐 — 现状取证 / 两条修法 / 推荐实施

> 立项：LEAD 派单 `d1r-planner`（2026-12-12 00:0x）｜定性：**major**
> 现象（真机 00:01–00:09 实测）：`pull #1 bytes=101077 frames=8 backlog=0`，6s 与 10s 两拍 contentFill 同为 **43.0%**（分母＝视频视图矩形 1152×648），截图判读为「只画出右半带、左侧整片黑、后续不补齐」。
> 本文件性质：**只读调研 + 方案**。未改任何源码、未构建、未连真机（无 cargo / gradle / adb / hdc）。
> 前置文件：`EasyRDP\AGENTS.md`（移动端构建口径铁律）、`verification\mobile-ui-20261211\FILL-REPORT.md`、`scripts\shot-fill.ps1`。

---

## 0. 结论摘要（先读这一节）

| 项 | 结论 |
|---|---|
| 帧槽关键行号 | `session.rs:1475-1477`（容量 8 + `pop_front()` 丢最旧）、`session.rs:70-80`（pull 排空拼接）、`session.rs:1466-1488`（入槽闭包）、`session.rs:1557-1592`（16ms 合并批） |
| 是否已有全帧刷新能力 | **有一半**：引擎侧 `ffi.rs:3631 send_refresh_rect_full_in()` 已能发全屏 RefreshRect PDU，但它是**私有函数**，唯一调用点是 `ffi.rs:3992-3994`（鼠标抬起）；`session.rs` 中 `refresh/invalidate/redraw` **0 命中**，`RdpSession` trait（`lib.rs:108-170`）无刷新方法，`invoke_handler`（`src-tauri\src\lib.rs:2020-2052`）无刷新命令 → **前端目前无法请求全帧** |
| 推荐方案 | **B 为主（前端完整度检测 + 复用现有 RefreshRect，改动面最小、可自愈）+ A 为后续结构修复（帧槽策略，解除 delta 复启用的前提）**；第一步不是改代码，而是**先做判据标定**（见 §2.4） |
| 是否需动 vendored FreeRDP | **不需要**。`RefreshRect` 走 `update->RefreshRect` 回调 + `FreeRDP_RefreshRect` settings 开关，两者在现有 `sys::` 绑定里已可用（`ffi.rs:3642-3657`、`3669`）；只需在 `apply_profile_settings` 里把开关**显式打开**，无需新增 patch / 重新 bindgen |
| 本方案的**首要发现** | 对 6s/10s 截图做像素级复核后，视频矩形内其实是**完整、无缺块的 Windows 锁屏壁纸**（沙滩透过岩拱 + 头像 + `xmmaster` + `欢迎`）；43.2% 是这块**暗壁纸的真实非黑率**，「左侧整片黑」是壁纸左半的深色岩体。即：**contentFill 判据本身无法区分「暗画面」与「缺块」**，D1R 的"缺失区块"结论需要用**可控亮屏场景**重新标定后才能定案（§2 有完整证据链）。「丢最旧破坏 delta 语义」的结构缺陷仍然真实存在且必须修（§1.3），但它**不是本次 43.0% 的直接成因** |

---

## 1. 现状取证（代码级）

### 1.1 帧槽：容量 8、丢最旧、pull 排空拼接

**入槽（泵线程）** — `easyrdp-client\src-tauri\src\session.rs:1465-1488`：

```rust
// 入槽辅助：组帧后覆盖帧槽（前端拉走即清）
let mut push = |kind: u8, w: u32, h: u32, rects: &[RectPayload], payload: &[u8]| {
    seq += 1;
    if kind == 1 { push_delta += 1; } else { push_count += 1; }
    let msg = build_frame_message(kind, seq, w, h, rects, payload);
    PUMP_PUSH.fetch_add(1, Ordering::Relaxed);
    let mut q = frame_slot.lock().unwrap();
    if q.len() >= 8 { q.pop_front(); }        // ← 容量硬编码 8，满了丢「最旧」
    q.push_back(msg);
    ...
};
```

- 帧槽本体：`session.rs:498 pub frame_slot: Arc<Mutex<VecDeque<Vec<u8>>>>`，创建于 `session.rs:872`，由 `session.rs:1049/1060` 传入事件泵。
- **容量 8 无字节上限**：`Vec<u8>` 元素大小不受控（全帧 64KB、delta 批可达 2MB，见 `session.rs:172`），8 个大帧最坏 ≈16MB/会话。

**出槽（前端 invoke 拉取）** — `session.rs:63-97`：

```rust
pub fn session_pull_frame(session_id: String, sessions: State<ActiveSessions>)
    -> Result<tauri::ipc::Response, String> {
    ...
    let mut q = h.frame_slot.lock().unwrap();
    let mut body = Vec::new();
    for m in q.drain(..) { body.extend_from_slice(&m); }   // 一次排空、首尾拼接
    ...
    if out.is_empty() { out.push(0xFF); }                  // 空 = 1 字节占位
```

**线格式** — `session.rs:588-611 build_frame_message()`，每帧 19 字节头 + 可选 rects + payload：

```text
u8 kind(0=JPEG 全帧 / 1=delta BGRA 打包) | u32 width | u32 height | u32 seq
u16 rect_count | u32 payload_len | rects[rect_count]×16B | payload[payload_len]
```

前端按 `payload_len` 迭代切分：`src\ui\mobile\frame.js:34-74 parseFrames()`（`byteLength<=1` 视为空，`frame.js:36`）。

> **诊断缺陷（顺带记一笔，非本缺陷成因）**：`session.rs:88-95` 的采样日志把两个占位都填成了 `out.len()`：
> `"[pull] session={session_id} frames={} bytes={}" , out.len(), out.len()` → `debug.log` 里的 `frames=` 恒等于 `bytes=`，**不可用**。
> 真机读数里的 `frames=8` 来自前端打点 `frame.js:344-346` 的 `[mob] pull #N bytes=… frames=… backlog=…`（`applied` = `onFrames` 返回值 = `parseFrames` 结果长度）。

### 1.2 16ms 增量合并批（delta 路径）

`session.rs:169-172`：

```rust
const DELTA_FLUSH_INTERVAL: Duration = Duration::from_millis(16);
const DELTA_FLUSH_BYTES: usize = 2 * 1024 * 1024;
```

`DeltaBatch`（`session.rs:614-631`）把 16ms 窗口内（或累计 2MB）的多个 `Delta` 事件**按 rect 顺序拼接**成一条 kind=1 消息入槽（`session.rs:1557-1592`）；全帧到达时**先冲刷 pending delta 再入槽**（`session.rs:1506-1516`），保持事件时序。

### 1.3 「丢最旧」对 delta 语义的破坏机理

三层缓冲串联，任何一层"丢帧"性质不同：

```
FreeRDP 回调线程           发射线程(mpsc)          泵线程(帧槽 VecDeque≤8)        前端
on_bitmap_update  ──FrameTask──▶ 编码/直发 ──Event──▶ push() ──drain──▶ session_pull_frame ──▶ parseFrames
   （写合成缓冲 + 组 delta）      （满则 send 失败丢弃）      （满了 pop_front）              （FIFO → 渲染协程）
      ffi.rs:2828-3067            ffi.rs:3059-3064        session.rs:1475-1477          frame.js:240-361
```

1. **delta 是"不可重叠增量"**：kind=1 的 payload 只含本批 rect 的 BGRA（`frame.js:176-201` 逐 rect `putImageData`），**不携带背板**。丢一批 = 那批 rect 在离屏画布上永久停在旧像素（首帧则是纯黑基底）。
2. **丢帧丢的是"已合成好的输出"，不是源数据**：合成缓冲 `FrameComposer.pixels` / `primary_buffer` 在 `on_bitmap_update` 里已被写入（`ffi.rs:2960-2977`），所以**只要之后还有全帧发出，缺块就会被覆盖修复**。
3. **致命的组合条件**：全帧兜底只在 `on_bitmap_update` 内部判定（`ffi.rs:3017-3020`）：

```rust
let need_full = composer.needs_full
    || composer.last_full.map_or(true, |t| t.elapsed() >= FULL_FRAME_FALLBACK);  // 500ms
```

   → **远端画面静止（无新 bitmap 包）时，兜底全帧永不触发**。此时"帧槽丢掉的 delta"就是**永久缺块**，唯一出口是远端再次重绘同一区域，或客户端主动请求全帧刷新（当前**没有**这条通道，见 §1.4）。这正是「丢一帧 = 该区域永久缺块」的准确成立条件。
4. **现状还有一个放大器**：`ffi.rs:3059-3064` 发射队列满时 `let _ = tx.send(task)` **静默丢弃**（注释："队列满时丢弃该帧而非阻塞 FreeRDP 接收线程"），仅落一条 `[frame-stats] delta 丢弃：路由未注册` 之外的日志 —— 即 drop 点有三处（mpsc / 帧槽 / 前端 `maxBacklog=4` 背压挡拉取 `frame.js:278-281`），**只有前端那处有日志**。

### 1.4 当前实际跑的是哪条通路（关键前提）

`ffi.rs:2272-2290`：

```rust
fn deltas_disabled() -> bool {
    *DISABLE_DELTAS.get_or_init(|| {
        // GHOSTFIX4-R023（2026-11-16 晚真机裁决）：增量管线**默认停用**。
        ...
        let enabled = std::env::var("EASYRDP_ENABLE_DELTAS").ok().as_deref() == Some("1");
        let disabled = !enabled;
```

- **默认 delta 关闭**：全仓检索 `EASYRDP_ENABLE_DELTAS` 只命中 `ffi.rs` 自身（2269/2281/2282/2285/2286/3012），**`scripts\*.ps1`、`tauri.conf.json`、gradle 配置里都没有设置** → 真机运行的是**全帧模式**。
- 全帧模式下的发射链：`on_bitmap_update` 提前返回（`ffi.rs:3009-3011`），改由 `on_update_end_paint` 节流快照 `primary_buffer`（`ENPAINT_FULL_THROTTLE_IDLE_MS = 100ms`，`ffi.rs:2512-2514`；运动期 33ms），并带 pending 补发（`ffi.rs:2610-2656`）与双路校验和一致性检查（`ffi.rs:3044-3053`，不一致则**本次不发**、留待重试）。
- 服务端位图缓存也被关掉（`ffi.rs:3818-3819 BitmapCacheEnabled=false / BitmapCacheV3Enabled=false`）→ 可排除"缓存未命中导致黑块"这一类解释。

**推论（重要，与派单表述有冲突，必须记录）**：全帧模式下每一帧 kind=0 都是**整幅快照**，前端 `canvas.js:463-466` 只解码批内最后一条全帧、整幅 `drawImage` 覆盖离屏（`frame.js:158-169`）→ **丢帧不可能在画布上留下"永久缺块"**。所以 43.0% 两拍不变，无法用"帧槽丢 delta"解释；必须另有解释（§2）。

### 1.5 全帧刷新能力核查（派单指定项）

| 检索面 | 结果 |
|---|---|
| `session.rs` 中 `refresh|invalidate|redraw` | **0 命中**（`Select-String` 计数 0） |
| `crates\EasyRDP-rdp\src\*.rs` 中 refresh 类 | 命中 `ffi.rs:3631 send_refresh_rect_full_in()`：发全屏 RefreshRect PDU（MS-RDPBCGR 2.2.11.2.1），检查 `update->RefreshRect` 回调已注册 + `FreeRDP_RefreshRect` 能力位开启，区域取 `gdi` 尺寸 |
| 调用点 | **仅一处**：`ffi.rs:3992-3994`（鼠标**抬起**时触发，GHOSTFIX-20261115 残影兜底）`if !*down { self.send_refresh_rect_full_in(instance, &log); }` |
| trait 层 | `crates\EasyRDP-rdp\src\lib.rs:108-170` `RdpSession` 只有 `connect / disconnect / events / set_password / send_input / send_unicode_text / send_clipboard_* / sync_keyboard_leds` → **无刷新方法** |
| 命令层 | `src-tauri\src\lib.rs:2020-2052` `invoke_handler` 注册了 `session_input`(2044) / `session_stop`(2049) / `session_pull_frame`(2052) → **无刷新命令**；前端 `frame.js` 只 invoke `session_pull_frame` |
| settings 层 | `FreeRDP_RefreshRect` 在 `apply_profile_settings`（`ffi.rs:3780-3920` 区间）**从未被 set**，只有 `ffi.rs:3651` 的 `get_bool` 读取 → 是否可用取决于 FreeRDP 默认值，代码里明确留了"未开启（跳过）"分支（`ffi.rs:3652-3657`） |

**结论**：全帧刷新能力**引擎里有、链路上没有**。要做前端兜底，必须新增一条 `session_request_full_frame` 命令 → trait 方法 → 复用 `send_refresh_rect_full_in` + 强制一次本地快照全帧。**不需要动 vendored FreeRDP**（`update->RefreshRect`、`FreeRDP_RefreshRect`、`_RECTANGLE_16`、`freerdp_settings_get/set_bool` 都已在现有 `sys::` 绑定中）。

---

## 2. 真机证据复核（像素级，含与派单表述的差异）

证据文件：`verification\mobile-ui-20261211\K04-canvas-6s.png`（00:01:54）、`K05-canvas-10s.png`（00:02:00），均为 1152×2376。

### 2.1 分母矩形（视频视图矩形）精确复算

K04 叠加层原文：

```
fill=11.7% fps=14 size=1152x2376 pull#1
[mob] view init 1280x720 scale=0.300 ox=0 oy=288 viewport=384x792 src=auto-fit
[mob] first frame kind=0 1280x720 canvas=1152x2376 comp=1280x720 scale=0.300 ox=0 oy=288 view=auto-fit
[mob] pull #1 bytes=101077 frames=8 backlog=0 pps=0 total=8
```

→ 远端 1280×720，`scale=0.300`（CSS px / 源 px）、`ox=0`、`oy=288`（CSS）、`dpr=3`。
视频矩形设备像素 = `[ox·dpr, oy·dpr] – [(ox+srcW·scale)·dpr, (oy+srcH·scale)·dpr]` = `(0, 864) – (1152, 1512)`，即 **1152×648**（与派单分母一致）。

### 2.2 复算结果（已实跑 `scripts\shot-fill.ps1`）

```powershell
cd B:\Users\ZhenAn\Documents\deepseek-harness\default-workspace\EasyRDP
.\scripts\shot-fill.ps1 -Path .\verification\mobile-ui-20261211\K04-canvas-6s.png  -CropTopPx 864 -CropBottomPx 864 -Stride 1
.\scripts\shot-fill.ps1 -Path .\verification\mobile-ui-20261211\K05-canvas-10s.png -CropTopPx 864 -CropBottomPx 864 -Stride 1
```

实测输出（逐字）：

```
fill=43.2% pixels=746496 nonblack=322321 size=1152x2376
fill=43.2% pixels=746496 nonblack=322321 size=1152x2376
```

`746496 = 1152×648`（分母严格等于视频矩形）；两拍 **nonblack 计数完全相同** → 画面逐像素一致。
（叠加层写 `11.7%` 是因为 `canvas.js:428-453 computeFillPercent()` 把**整个 canvas 1152×2376** 当分母；43.0%/43.2% 才是视频矩形口径 —— 两个数不矛盾，但以后必须统一口径，见 §5.3。）

### 2.3 视频矩形内究竟是什么（决定性证据）

把 `(0,864)–(1152,1512)` 裁出来看（`%TEMP%\d1r-videorect.png`）：画面是**一张完整、连续、无缺块的 Windows 10 锁屏壁纸**，可见「透过岩拱的沙滩/海」+ 居中头像 + `xmmaster` + `欢迎`，四边与视频矩形严格对齐，无错位、无拉伸、无分块。

量化旁证：

| 检验 | 结果 | 判读 |
|---|---|---|
| 逐行首个亮像素列（`sum>80`，每 24 行取样） | 278, 290, 319, 329, … 434, 463, 488, 521, 542（跨度 278–683） | **有机曲线边界**（岩拱造型），不是 tile 网格的直边 |
| 列剖面（32 设备像素一格） | 0% → 2.3% → 16.4% → 38.8% → 64.1% → 81.3% → 86.5% → 48.4% | 平滑亮度渐变（壁纸明暗），**没有 64px 台阶**（缺块会呈 0↔满 的跳变） |
| 左上角列 0–191 | 全列 `r+g+b` 最大值 = 0 | 壁纸暗部被压到纯黑（JPEG 平坦块量化后逐字节 0），非"未绘制"证据 |
| 10s 叠加层 | `pull#121 frames=1 bytes=63951 pps=15~24` | 4 秒内 120 次成功拉帧、**每次 1 条 63,951 字节全帧**、20–30 pull/s → **管线活着，没有冻结** |

**结论**：`43.2%` 是这块**暗锁屏壁纸的真实非黑率**（岩体+暗部占 57%），而**不是**丢帧造成的缺块；6s 与 10s 相同，是因为**远端停在锁屏静止画面**（无输入、无动画推进），不是客户端停更。
派单里"远端画面只画出右半带、左侧整片黑、后续不补齐"是对该壁纸左半深色岩体的读图误判。

### 2.4 由此得出的判据缺陷（必须先修判据，再谈修代码）

`contentFill`（`r+g+b>24` 的非黑占比）**只在"远端本来就是亮的"这一前提下有效**：LEAD 的 `5s≥50% / 10s≥90%` 是在已登录桌面场景标定的（历史实测：`A15-canvas`=45.5%、`F06`=87.3%、纯黑 `A12/F04`=0.0%）。遇到暗壁纸/锁屏/深色主题，**满分也只有 40%~50%**，判据必然误报。因此：

- **不能**用"43.0% 不涨"直接认定缺块，也不能用"≥90%"当通用门槛；
- 必须先做**可控亮屏标定**（§5.2 场景 A），再跑验收。

---

## 3. 两条修法对比

### 3.1 方案 A：Rust 侧帧槽策略（扩容 + 丢增量保整帧 + tile 覆盖合并 + backlog>0 合成全帧）

**做法（4 处，全部在 `session.rs` + `ffi.rs`）**

| 步 | 文件:函数 | 改动 |
|---|---|---|
| A1 | `session.rs:1465-1488`（`push` 闭包） | 帧槽改为**按字节预算 + 分区**：`full` 单槽（最多 1 条，永不丢）+ `delta` 环形（预算 12MB，条数≤32）；入槽前算 `msg.len()`，超预算按 A2 策略淘汰 |
| A2 | 同上 | **丢增量保整帧**：队列满时优先丢最旧 `kind==1`；仅当队列里没有 delta 时才丢最旧 full；丢弃计数落 `[frame-stats] dropped_full/dropped_delta`（现只有前端有日志，见 §1.3-4） |
| A3 | `session.rs` 新增 `merge_delta_rects()` | **同 tile 覆盖合并**：把一批 delta 的 rect 按 64×64 tile 归并（`HashMap<(u16,u16), RectPayload>`），同 tile 只保留**最新像素**，再按行序重排拼接；消息数下降、语义不变（delta 可安全覆盖） |
| A4 | `ffi.rs:3017-3020` + `session.rs` pump 收尾 | **backlog>0 合成全帧**：泵线程发现 `frame_slot.len()>0` 且 `last_full` 年龄 > 1s 时，调 `request_full_refresh()`（A/B 共用接口）强制 `needs_full=true`，让引擎吐一帧整幅快照 |

- **工作量**：A1/A2 约 120 行 + 单测（`session.rs:2008-2050` 已有 `frame_slot_put_take_semantics` 可扩展），A3 约 80 行 + 单测，A4 约 30 行 → **中**（1 人日左右，不含构建）。
- **风险**：**中高**。`push` 在热路径上（每 16ms），加锁区间变长 / 归并排序若写错会直接退化成"卡顿或帧序错乱"；A4 会与 `GHOSTFIX` 系列的 pending/节流逻辑交互（`ffi.rs:2610-2656`、`3044-3053`），是本项目历史上残影问题的高发区。
- **需重编 .so**：**是**（aarch64 native 库，冷编 27–47min / 增量 10–27min，按 `AGENTS.md` 铁律）。
- **协议侧配合**：A1–A3 **不需要**；A4 需要 RefreshRect 能力（同 B，见 §3.2）。
- **对内存与延迟**：内存从"8 帧×不限大小"变为"full 1 帧 + delta ≤12MB"→ 更可控（现状最坏 ≈16MB，改后 ≈12MB+0.1MB）；延迟：A3 归并会把同 tile 的多次更新压成一次（**降低**前端 `putImageData` 次数），但队列淘汰策略在极端突发下会**丢掉中间视觉状态**（用户感知为"跳帧"，不影响正确性）。

### 3.2 方案 B：前端兜底（完整度检测 → 周期请求全帧）

**前置事实**：本项目"纯前端改动"**不存在** —— Tauri v2 `generate_context!()` 把 `frontendDist(../src)` 编译期内嵌进 `libeasyrdp_app_lib.so`（`AGENTS.md` 移动端构建口径铁律：只 gradle 重打包不会生效）。**B 也必须重编 .so**，区别只在**改动面与风险**。

**做法（6 步，跨 4 层）**

| 步 | 文件:函数 | 改动 |
|---|---|---|
| B1 | `crates\EasyRDP-rdp\src\lib.rs:108-170`（`trait RdpSession`） | 新增 `fn request_full_refresh(&mut self) -> Result<(), RdpError> { Err(RdpError("当前引擎不支持全帧刷新".into())) }`（默认实现，stub 自动兼容） |
| B2 | `crates\EasyRDP-rdp\src\ffi.rs`（`impl RdpSession for FreerdpSession`，与 `send_input`(3944) 同级） | 实现 `request_full_refresh`：① 复用 `send_refresh_rect_full_in`(3631) 发全屏 RefreshRect；② **同时**置 `FRAME_COMPOSERS[ctx].needs_full=true; .pending=true;` 让发射线程立刻走 `snapshot_primary_frame` 出一次本地全帧（不依赖服务端应答，双保险）。跨线程安全沿用 `send_input` 的既有约定（`ffi.rs:3944-3957` 已在调用线程解引用 instance）；更稳做法是把请求 `mpsc` 投给 worker 线程执行，方案评审时二选一 |
| B3 | `ffi.rs::apply_profile_settings`（`ffi.rs:3780-3920` 区间，紧邻 `BitmapCacheEnabled=false` 的 3818 行） | **显式** `settings_set_bool(settings, sys::FreeRDP_RefreshRect, true)?;` —— 否则 `ffi.rs:3652-3657` 会按能力位未开启**静默跳过**，B 的主路径失效 |
| B4 | `src-tauri\src\session.rs`（仿 `session_stop`/`session_input` 取 handle） | 新增 `#[tauri::command] pub fn session_request_full_frame(session_id, sessions) -> Result<(), String>`：取 `RdpSession` 句柄 → 调 B1 方法；**并先清空 `frame_slot`**（否则旧帧（≤8 条）会与刚合成的全帧混排，前端"只解码最后一条全帧"的优化 `canvas.js:463-466` 会把新全帧的正确性掩盖）；返回前落一条 `[refresh] requested ok/fail` 日志 |
| B5 | `src-tauri\src\lib.rs:2020-2052`（`invoke_handler`） | 注册 `session::session_request_full_frame`（紧跟 2052 行 `session_pull_frame`） |
| B6 | `src\ui\mobile\canvas.js::onFrames`(456-489) + `frame.js::FrameSource`(240-361) + 诊断浮层(384-416) | **完整度检测**：a) 记录 `lastFullAt / fullsApplied / lastFill`；b) 触发条件三选一 —— ① `kind=0` 全帧已应用但 `fill` 两拍（≥1.5s）差值 ≤1% 且 < 场景阈值；② `lastFrameAge > 2s` 而 `pull` 仍在成功；③ 用户手势（触摸抬起）后 1.5s 内 `fill` 无变化。c) 触发后 `invoke("session_request_full_frame")`，**退避 3s、单会话最多 3 次**（防抖，防把服务端刷成刷新风暴）。d) 浮层首行追加 `ref=req/ok/fail` 与 `fulls=N`，供截图直读 |

- **工作量**：B1/B2/B4/B5 约 90 行 Rust + B3 一行 + B6 约 80 行 JS + 单测（`frame.js` 可像 `fill-js-test.mjs` 那样打桩单测）→ **中偏小**（0.5–1 人日，不含构建）。
- **风险**：**低—中**。新增命令是"只读触发"，不改帧序、不改编码路径、不碰 `GHOSTFIX` 节流逻辑；风险集中在 ① RefreshRect 会让服务端重发全屏（带宽/CPU 抖动，故加退避与次数上限）② B2 的跨线程解引用（可改为 mpsc 投递消除）。
- **需重编 .so**：**是**（同 A）。
- **协议侧配合**：**需要"客户端 settings 打开 RefreshRect + 服务端支持该 PDU"**。Windows RDP 服务端（含 192.168.200.26）支持 `Refresh Rect PDU`（mstsc 也依赖它），无需改服务端配置；但**若服务端拒绝，B 的 ② 本地强制快照仍然有效**（这正是双保险的意义）。
- **对内存与延迟**：一次性全帧编码（1280×720 q75 ≈ 64KB、编码 ~10–20ms，走发射线程不阻塞接收线程 `ffi.rs:2665-2728`）→ 可忽略；触发频率受退避限制（≤1 次/3s、≤3 次/会话）。

### 3.3 对比表

| 维度 | A：Rust 帧槽策略 | B：前端兜底 + 全帧刷新 |
|---|---|---|
| 解决的根因 | 丢帧本身（结构） | 丢帧后的**不可恢复性**（自愈） |
| 改动层 | `session.rs` 热路径 + `ffi.rs` 兜底判定 | trait/ffi 新增方法 + 命令 + 前端检测 |
| 代码量 | ~230 行（含单测） | ~170 行（含单测） |
| 风险 | 中高（热路径、残影高发区） | 低—中（旁路触发） |
| 需重编 .so | 是 | 是（前端内嵌，无法绕开） |
| 协议侧配合 | A1–A3 不需要；A4 需要 | 需要（RefreshRect 能力位 + 服务端支持；本地快照兜底可独立生效） |
| 能否覆盖"引擎/服务端侧漏绘" | 否 | **能**（这就是 B 的独特价值） |
| 对内存/延迟 | 内存更可控、延迟略降 | 可忽略 |
| 可否先上 | 建议第二阶段 | **建议第一阶段** |

---

## 4. 推荐方案

### 4.1 选型

**主：B（前端完整度检测 + 复用现有 RefreshRect + 本地强制快照），兜底：A（帧槽策略）。**
理由：
1. 本次证据显示缺块**不是**帧槽丢帧造成的（§2.3），而"缺块不可自愈"是**任何**漏绘（服务端漏发、快照一致性检查丢弃 `ffi.rs:3044-3053`、mpsc 满丢帧 `3059-3064`、进程内任何一环）的公共后果 —— **只有主动刷新能兜住全部来源**，A 只能兜住自己那一层。
2. B 不动帧序/编码/节流，**不重开 GHOSTFIX 残影战线**（这是本项目最贵的历史债）。
3. A 的真正价值是**解除 delta 复启用的封条**（`ffi.rs:2274-2283` 明确写着 delta 因残影被停用）：等 B 上线、自愈通道验证有效后，再按 A 把帧槽改成"丢增量保整帧 + tile 合并"，才能安全地重新打开 delta 拿回带宽/流畅度。**A 是 delta 的前置条件，不是本缺陷的止血手段。**

### 4.2 分步实施清单（文件:函数级）

**阶段 0（0 代码，必须先做）：判据标定 —— 把"缺块"与"暗画面"分开**
- 0.1 远端（192.168.200.26）登录后**最大化一个白底窗口**（记事本/白色图片全屏），确保画面 `contentFill` 的理论上限 ≥90%。
- 0.2 同一会话连拍 4 拍（3s / 6s / 10s / 15s），每拍 `screencap` + `shot-fill.ps1`（参数见 §5.3）。
- 0.3 结论判定：白底场景 6s≥50%、10s≥90% → **D1R 判为误报**，缺陷关闭、只保留 §1.3 的结构性隐患走阶段 2；仍停在 43% → 缺块成立，直接进阶段 1。
- 0.4 顺带取证（只读）：`debug.log` 里 `[frame-stats] pump 5s: full=N delta=M`，`M==0` 即确认全帧模式（与 §1.4 推论互验）。

**阶段 1：B 实现（1 次构建窗口）**
1. `crates\EasyRDP-rdp\src\lib.rs` → `trait RdpSession` 加 `request_full_refresh()`（默认 Err）。
2. `crates\EasyRDP-rdp\src\ffi.rs` → `impl RdpSession for FreerdpSession::request_full_refresh()`：`send_refresh_rect_full_in`(3631) + 置 `needs_full/pending`。
3. `ffi.rs::apply_profile_settings`（≈3818 行处）→ `settings_set_bool(..., sys::FreeRDP_RefreshRect, true)`。
4. `src-tauri\src\session.rs` → 新命令 `session_request_full_frame`（清槽 + 调方法 + 落日志）。
5. `src-tauri\src\lib.rs:2052` 之后 → 注册命令。
6. `src\ui\mobile\canvas.js::onFrames` / `frame.js::FrameSource` / 浮层 → 检测 + 退避请求 + `fulls/ref` 打点。
7. 门禁：`node --check`（canvas.js 复制为 .mjs）+ `frame.js` 打桩单测（仿 `fill-js-test.mjs`）+ `cargo test -p easyrdp-rdp`（仅本地 run，不在本方案范围）。

**阶段 1.5：构建与真机（另开窗口）**
8. `easyrdp-client\scripts\build-android.ps1 -Mode lib`（单实例，冷编 27–47min）。
9. `gradlew :app:assembleUniversalRelease --offline -x rustBuild*`。
10. 装包 → **先看顶栏 `<版本>+<新标记>`** 是否等于本次标记（`AGENTS.md` 铁律，不等就不要判缺陷）。
11. 按 §5 验收；把 `ref=ok/req` 计数与 `fill` 四拍写进 `verification\`。

**阶段 2：A 实现（delta 复启用前置，独立排期）**
12. `session.rs:1465-1488` 帧槽分区 + 字节预算 + 丢增量保整帧 + 丢弃计数。
13. `session.rs` 新增 `merge_delta_rects()`（64 tile 归并）。
14. `ffi.rs:3017-3020` + pump 收尾：`backlog>0` 且全帧超龄 → 调 `request_full_refresh()`。
15. 之后才评估 `EASYRDP_ENABLE_DELTAS=1` 压测（带宽/残影回归）。

### 4.3 为什么"先评审再动 .so"

1. **构建代价极高且不可回退**：aarch64 冷编 27–47min（本轮实测 32m08s，`BUILD-REPORT-2.md`），期间 rustc 峰值工作集 8.8GB、机器仅剩 5GB 空闲；同机**同一项目同时只允许一个构建**（`AGENTS.md` 并发纪律），一次返工=挤掉半个测试窗口。
2. **前端编译期内嵌**：`src/` 任何改动都必须重编 .so 才可能生效（`AGENTS.md` 铁律）。这意味着"先改前端试一下"在本项目**不存在**——评审是唯一低成本的验证点。
3. **判据尚未标定**（§0 首行发现）：如果 43% 是暗壁纸的真值，那么改了半天帧管线，验收数字**仍然是 43%**，会被误判"修了没用"→ 必须先把判据与场景定死（阶段 0）。
4. **触及 `GHOSTFIX` 高发区**：A 的 A4 与 pending/节流（`ffi.rs:2610-2656`）、快照一致性（`3044-3053`）强交互；这些路径历史上反复回摆（R020/021/022/023、TILEGHOST-20261116），**评审比真机试错便宜一个数量级**。
5. **协议行为需先确认**：`FreeRDP_RefreshRect` 默认值、服务端是否应答，都应在评审时定"证据怎么取"，否则一次构建窗口可能全都花在"到底有没有发出去"上。

---

## 5. 验收判据

### 5.1 判据（修订版，替换原 `6s≥50% / 10s≥90% / 6s≠10s`）

**T0 定义**：首条 `kind=0` 全帧 `apply()` 成功时刻（浮层 `first frame kind=0 …` 行时间戳）。

| 编号 | 场景 | 判据 | 为什么这样改 |
|---|---|---|---|
| V1 | **可控亮屏**（远端已登录 + 白底窗口最大化） | 6s `fill ≥ 50%`、10s `fill ≥ 90%`、15s `≥ 92%` | 保留 LEAD 原口径，但**先保证理论上限 ≥90%**，否则分数无意义（§2.4） |
| V2 | 同上 | 6s ≠ 10s（差值 ≥5 个百分点）**且** 10s < 15s 或已达标 | "仍在收敛"只有在**远端有变化**时才有意义；静止画面下 6s==10s 是正确行为（§2.3 已实证） |
| V3 | 任意（含暗壁纸） | **自愈判据**：手机侧人为 `clearRect` 一块 300×300 后 3s 内 `fill` 回到注入前水平 ±2% | 直接验证 B 的核心承诺：缺块能自愈（也是唯一与"暗壁纸"无关的判据） |
| V4 | 任意 | `fulls` 单调递增、`lastFrameAge < 1.5s`、`ref=fail` 计数 = 0 | 证明链路与刷新通道都活着 |
| V5 | 暗壁纸/锁屏（本缺陷现场） | 视频矩形 `fill` 与"仅裁视频矩形的截图像素"逐拍一致（±1%），且**不得出现 64px 网格台阶或 0↔满 跳变** | 用几何特征而非绝对占比判"缺块"（§2.3 的列剖面法） |

> 一句话：**绝对占比判"亮不亮"，几何特征判"缺不缺"，注入法判"能不能自愈"。** 三者不可互相替代。

### 5.2 判别"缺块"的几何法（可脚本化，供后续实现）

在视频矩形内按 32 设备像素做列/行剖面（本次已实测，见 §2.3）：

- 缺块 → 出现**周期性台阶**（64 源 px ≈ 57.6 设备 px 一格），剖面呈 0% ↔ 80% 跳变；
- 暗画面 → 剖面**平滑**（本次实测 0%→86.5%→48.4%）。
判读脚本可用 `System.Drawing` + `LockBits`（同 `shot-fill.ps1` 手法，1 秒级）。

### 5.3 用 `scripts\shot-fill.ps1` 复算（含分母矩形推导）

**该脚本只有 `-CropTopPx` / `-CropBottomPx` / `-Stride`，没有左右裁剪**，因此：

**推导公式**（源分辨率 `srcW×srcH`、视图 `scale/ox/oy`（CSS）、`dpr`、截图高 `H`）：

```
视频矩形（设备像素）：
  x0 = round(ox * dpr)                      y0 = round(oy * dpr)
  x1 = round((ox + srcW * scale) * dpr)     y1 = round((oy + srcH * scale) * dpr)
CropTopPx    = y0
CropBottomPx = H - y1
若 x0 > 0 或 x1 < W（宽度不满屏）→ 脚本无法直接裁，先用一次性 System.Drawing 水平裁再喂给脚本
  （或后续给 shot-fill.ps1 增加 -CropLeftPx/-CropRightPx，属新增参数，需 LEAD 批）
Stride: 复算用 1（精确）；日常抽检用 4（≈1 秒）
```

**本次实例（K04/K05，已实跑验证）**：

```
srcW×srcH = 1280×720, scale = 0.300, ox = 0, oy = 288, dpr = 3, H = 2376
x0 = 0            y0 = 864
x1 = 384*3 = 1152 y1 = (288+216)*3 = 1512
CropTopPx = 864   CropBottomPx = 2376-1512 = 864   宽度 1152 = 全宽 → 无需水平裁
```

```powershell
.\scripts\shot-fill.ps1 -Path .\verification\mobile-ui-20261211\K04-canvas-6s.png -CropTopPx 864 -CropBottomPx 864 -Stride 1
# fill=43.2% pixels=746496 nonblack=322321 size=1152x2376
#   ↑ 746496 == 1152×648（分母严格等于视频矩形）
```

**口径纪律（本次教训）**：叠加层 `11.7%`（`canvas.js:428-453` 分母 = 整个 canvas 1152×2376）与 PC 侧 `43.2%`（分母 = 视频矩形 1152×648）**永远不是同一个数**。汇报时必须写清分母，或统一改为视频矩形口径。

---

## 6. 待决 / 需 LEAD 决策项

| # | 事项 | 建议 |
|---|---|---|
| D1 | **D1R 是否成立** | 先做阶段 0 标定（白底场景 4 拍）再定案；当前证据倾向于"误报 + 判据缺陷"，但结构隐患（§1.3）另案保留 |
| D2 | 是否批 B 的构建窗口（1 次 aarch64 lib + 1 次 gradle） | 阶段 0 有结论后再批，避免白烧一个窗口 |
| D3 | `shot-fill.ps1` 是否加 `-CropLeftPx/-CropRightPx` | 建议加（当前只能处理"视频矩形满宽"的布局；横屏/多窗口布局会卡住） |
| D4 | B2 的跨线程实现（直接解引用 vs mpsc 投递） | 建议 mpsc 投递到 worker 线程（消除 UB 风险，代价 +20 行） |
| D5 | A 是否随本缺陷一起做 | 建议**拆开**：A 作为"delta 复启用"的前置任务单独排期 |

---

## 附：本次调研边界

- 只读：未改任何源码；未新建/改动 `docs\` 既有文件（本文件为唯一新增）；未跑 cargo / gradle / adb / hdc；未连真机。
- 已执行的写操作仅限：`%TEMP%` 下两张诊断图片（裁切用）、本方案文件。
- 证据时间戳：`K04-canvas-6s.png` 2026-12-12 00:01:54、`K05-canvas-10s.png` 00:02:00、`ffi.rs` 2026-12-11 12:42:19、`session.rs` 12:42:28、`frame.js` 21:41:59、`canvas.js` 2026-12-12 00:07:24、`libeasyrdp_app_lib.so` 23:55:14（SHA256 `8F48BFD6…001E3`）。
- **注意**：`canvas.js` 的 mtime（00:07:24）**晚于** 本次 .so（23:55:14）→ 真机上跑的是 23:55 版前端；任何前端改动都必须重编 .so 才可能生效。
