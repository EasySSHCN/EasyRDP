//! EasyRDP HarmonyOS (P0) 原生桥
//! 产物: libeasyrdp_napi.so  (x86_64-unknown-linux-ohos 模拟器 / aarch64 真机)
//! ArkTS: import bridge from 'libeasyrdp_napi.so'
//!
//! 架构（P0-1/P0-2）：
//! - 引擎 = easyrdp-rdp（FreeRDP FFI，`--features native`）：`create_session()`
//!   返回 `Box<dyn RdpSession>`（Send），`connect()` 内部自起 worker 线程跑
//!   freerdp_connect + 事件循环（非 Windows 20ms 轮询），帧/断开事件经
//!   `event_channel::Receiver::try_recv()` 非阻塞消费（Receiver 可 Clone，
//!   泵线程与 JS 线程互不阻塞）。
//! - 下行（RDP → ArkTS）：泵线程消费事件 → JPEG（Framebuffer 事件引擎已编好；
//!   Delta 事件取 NativeFrame 全帧 BGRA 画布 + 脏矩形回填 → jpeg-encoder 重编）
//!   → base64 → TSFN（ThreadsafeFunction<String>，EasySSH H2 同款协议）。
//! - 上行（ArkTS → RDP）：JS 线程锁会话互斥 → `send_input`（FreeRDP 从任意
//!   线程发送输入，ffi.rs:3749-3752 既有机制）。
//! - 生命周期：rdpConnect 注册 TSFN 并返回 sessionId；rdpDisconnect 置 stop +
//!   disconnect（join worker）；Disconnected 事件/泵退出 → "s:closed:<原因>"。
//!
//! TSFN String 协议（ArkTS d.ts 同步维护）：
//!   "f:<base64 JPEG>|W=<w>|H=<h>|SEQ=<n>|SRC=jpeg|delta|TS=<ms>"   帧
//!   "s:closed:<原因>"        会话断开（含连接失败原因映射）
//!   "s:clip:<text>"          远端剪贴板文本（P4UX-T2a 上限 64 KiB，char 边界截断）
//!   "s:stats:frames=<n>|fps=<f>|deltaSend=<n>|avgSendMs=<ms>|initSkip=<n>" 3s 周期统计
//!   "s:error:<原因>"         事件泵级错误（编码失败等）
//!
//! 首帧门控：引擎 ACTIVE 初始全帧为空画布（纯色），NativeFrame/Framebuffer 同内容
//! 并行发射；画布非纯色前不透传全帧 JPEG（initSkip 计数），首帧即人工可辨画面。

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use jpeg_encoder::{ColorType, Encoder, SamplingFactor};
use napi_derive_ohos::napi;
use napi_ohos::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode};
use napi_ohos::{Error, Result};

use easyrdp_rdp::event_channel::Receiver as EventReceiver;
use easyrdp_rdp::{create_session, native_ready, InputEvent, RdpSession};
use easyrdp_core::profile::{Redirect, Resolution, SessionProfile};

/// Delta → 全帧 JPEG 重编节流（P0 静态登录画面 150ms ≈ 6.7fps 上限足够）。
const DELTA_MIN_INTERVAL: Duration = Duration::from_millis(150);
/// 首帧稳定窗：首个非纯色画布出现后，等 300ms 再从画布编码首帧——
/// 避免「标题栏已画/正文未到」的中间态冒充首帧（P1-3 落实）。
const FIRST_FRAME_SETTLE: Duration = Duration::from_millis(300);
/// 泵轮询周期（引擎事件循环 20ms，泵取 8ms 避免滞后）。
const PUMP_TICK: Duration = Duration::from_millis(8);
/// 统计消息周期。
const STATS_INTERVAL: Duration = Duration::from_millis(3000);
/// 远端剪贴板文本下行上限（P4UX-T2a：200 字节 → 64 KiB）。单个 UTF-16 码元
/// ≤4 字节 UTF-8，64 KiB 可容纳约 16k 汉字，覆盖常见剪贴板场景；TSFN String
/// 经 NAPI UTF-8 拷贝入 JS，64 KiB 量级单次调用开销可忽略（无需 base64/分块）。
const CLIP_TEXT_MAX_BYTES: usize = 64 * 1024;

fn tsfn_send(tsfn: &ThreadsafeFunction<String>, msg: String) {
    // CalleeHandled 模式：JS 回调收到 (null, msg)
    let _ = tsfn.call(Ok(msg), ThreadsafeFunctionCallMode::NonBlocking);
}

fn err(reason: impl Into<String>) -> Error {
    Error::from_reason(reason.into())
}

// ---------------------------------------------------------------------------
// 会话注册表：sessionId -> { 引擎会话, 泵 stop, 闭环标记 }
// JS 线程经 Mutex 访问 send_input/disconnect；泵线程只持 Receiver 副本。
// ---------------------------------------------------------------------------
struct SessionEntry {
    session: Arc<Mutex<Box<dyn RdpSession>>>,
    stop: Arc<AtomicBool>,
    ended: Arc<AtomicBool>,
}

static SESSIONS: OnceLock<Mutex<HashMap<u32, SessionEntry>>> = OnceLock::new();
static NEXT_ID: AtomicU32 = AtomicU32::new(1);

fn sessions() -> &'static Mutex<HashMap<u32, SessionEntry>> {
    SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn lookup_session(id: u32) -> Result<Arc<Mutex<Box<dyn RdpSession>>>> {
    sessions()
        .lock()
        .map_err(|_| err("会话注册表 poisoned"))?
        .get(&id)
        .map(|e| Arc::clone(&e.session))
        .ok_or_else(|| err(format!("会话不存在: {id}")))
}

// ---------------------------------------------------------------------------
// WLog 文件日志环境（NLA/协商排障）：OHOS 上写入应用沙箱。ArkTS 侧先调
// rdpSetLogDir(context.filesDir)（可选），未设置时退回
// /data/storage/el2/base/files（entry 模块 filesDir 的规范路径）。
// ---------------------------------------------------------------------------

/// WLog/证书库等数据目录（rdpSetLogDir 设置；connect 前调用）。
/// 同时设 EASYRDP_WLOG_DIR（WLog 文件日志）与 EASYRDP_DATA_DIR
/// （引擎 ConfigPath fallback：证书库 known_hosts/certs 落此目录）。
#[napi]
pub fn rdp_set_log_dir(dir: String) {
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    std::env::set_var("EASYRDP_WLOG_DIR", &dir);
    std::env::set_var("EASYRDP_DATA_DIR", &dir);
}

fn setup_wlog_file_logging() {
    static WLOG_ENV_CONFIGURED: OnceLock<()> = OnceLock::new();
    WLOG_ENV_CONFIGURED.get_or_init(|| {
        let dir = std::env::var_os("EASYRDP_WLOG_DIR")
            .map(std::path::PathBuf::from)
            .filter(|p| p.is_dir())
            .unwrap_or_else(|| std::path::PathBuf::from("/data/storage/el2/base/files"));
        if std::env::var_os("WLOG_LEVEL").is_none() {
            // NLA 排障需要 DEBUG 级（安全层协商/addin 加载均在此级输出）。
            std::env::set_var("WLOG_LEVEL", "DEBUG");
        }
        if std::env::var_os("WLOG_APPENDER").is_none() {
            std::env::set_var("WLOG_APPENDER", "FILE");
        }
        if std::env::var_os("WLOG_FILEAPPENDER_OUTPUT_FILE_PATH").is_none() {
            std::env::set_var("WLOG_FILEAPPENDER_OUTPUT_FILE_PATH", dir.to_string_lossy().as_ref());
        }
        if std::env::var_os("WLOG_FILEAPPENDER_OUTPUT_FILE_NAME").is_none() {
            std::env::set_var("WLOG_FILEAPPENDER_OUTPUT_FILE_NAME", "freerdp.log");
        }
    });
}

// ---------------------------------------------------------------------------
// 引擎事件泵：Receiver try_recv → JPEG → TSFN
// ---------------------------------------------------------------------------

struct PumpCtx {
    receiver: EventReceiver,
    tsfn: ThreadsafeFunction<String>,
    stop: Arc<AtomicBool>,
    ended: Arc<AtomicBool>,
}

/// 脏矩形 BGRA 回填到全帧画布（同 easyrdp-rdp RectUpdate 打包约定：
/// 每 rect w*h*4 字节 top-down 紧凑排列）。
fn paint_delta(canvas: &mut [u8], canvas_w: u32, rects: &[easyrdp_rdp::RectUpdate], pixels: &[u8]) -> Result<bool> {
    let cw = canvas_w as usize;
    let mut off = 0usize;
    for r in rects {
        let rw = r.w as usize;
        let rh = r.h as usize;
        let bytes = rw.checked_mul(rh).and_then(|v| v.checked_mul(4)).ok_or_else(|| err("rect 尺寸溢出"))?;
        if off + bytes > pixels.len() {
            return Err(err("delta 像素长度不符"));
        }
        let src = &pixels[off..off + bytes];
        if r.x as usize + rw > cw || (r.y as usize + rh) * cw + r.x as usize + rw > canvas.len() / 4 * 4 {
            // 越界 rect（协商窗口变化瞬态）：跳过该 rect，不污染画布。
            off += bytes;
            continue;
        }
        for row in 0..rh {
            let dst_off = ((r.y as usize + row) * cw + r.x as usize) * 4;
            let src_off = row * rw * 4;
            canvas[dst_off..dst_off + rw * 4].copy_from_slice(&src[src_off..src_off + rw * 4]);
        }
        off += bytes;
    }
    Ok(true)
}

/// BGRA32 top-down → JPEG（q75 / 4:2:0，frame_jpeg.rs 同款参数）。
fn encode_jpeg(width: u32, height: u32, bgra: &[u8]) -> Result<Vec<u8>> {
    let expected = width as usize * height as usize * 4;
    if bgra.len() != expected {
        return Err(err(format!("像素长度不符: 期望 {expected} 实际 {}", bgra.len())));
    }
    let mut out = Vec::with_capacity(expected / 16);
    let mut encoder = Encoder::new(&mut out, 75);
    encoder.set_sampling_factor(SamplingFactor::F_2_2);
    encoder
        .encode(bgra, width as u16, height as u16, ColorType::Bgra)
        .map_err(|e| err(format!("JPEG 编码失败: {e}")))?;
    Ok(out)
}

fn send_frame(tsfn: &ThreadsafeFunction<String>, seq: u64, w: u32, h: u32, src: &str, jpeg: &[u8], ts_ms: u128) {
    tsfn_send(
        tsfn,
        format!("f:{}|W={w}|H={h}|SEQ={seq}|SRC={src}|TS={ts_ms}", B64.encode(jpeg)),
    );
}

fn pump(mut ctx: PumpCtx) {
    let mut canvas: Option<(u32, u32, Vec<u8>)> = None;
    // 首帧门控 v2（P0-4 + P1-3）：引擎在 ACTIVE 时会用仍为空的画布发射初始全帧
    // （NativeFrame+Framebuffer 并行，ffi.rs FrameTask::Full），画面为纯色（实测 xrdp:
    // 纯黑→背景色 #003058→对话框）。首个**非纯色**画布出现后进入 300ms 稳定窗，
    // 窗内全帧透传与画布重编全部挂起；窗到期即从画布编码首帧（保证首帧 =
    // 稳定窗结束时刻的完整画面），之后恢复正常透传。initSkip 计全部窗前跳帧。
    let mut content_at: Option<Instant> = None;
    let mut first_frame_sent = false;
    let mut init_frames_skipped: u64 = 0;
    let mut pending_delta = false;
    let mut delta_canvas_dirty = false;
    let mut last_frame_at = Instant::now();
    let mut seq: u64 = 0;
    let mut frames_sent: u64 = 0;
    let mut delta_sent: u64 = 0;
    let mut send_ms_total: u128 = 0;
    let started = Instant::now();
    let mut last_stats = Instant::now();

    /// 画布纯色检测（BGRA4 字节步进全扫，1280x720 ≈ 3.7MB，release <1ms）。
    fn canvas_uniform(bgra: &[u8]) -> bool {
        if bgra.len() < 4 {
            return true;
        }
        let p0 = &bgra[0..4];
        bgra.chunks_exact(4).all(|p| p == p0)
    }

    /// 从当前画布编码一帧并发送（首帧稳定窗到期 / delta 节流共用）。
    fn send_canvas_frame(
        ctx: &PumpCtx,
        canvas: Option<&(u32, u32, Vec<u8>)>,
        seq: &mut u64,
        frames_sent: &mut u64,
        delta_sent: &mut u64,
        send_ms_total: &mut u128,
        started: &Instant,
        last_frame_at: &mut Instant,
    ) {
        let Some((cw, ch, buf)) = canvas else { return };
        let t0 = Instant::now();
        match encode_jpeg(*cw, *ch, buf) {
            Ok(jpeg) => {
                *seq += 1;
                *frames_sent += 1;
                *delta_sent += 1;
                *send_ms_total += t0.elapsed().as_millis();
                send_frame(&ctx.tsfn, *seq, *cw, *ch, "delta", &jpeg, started.elapsed().as_millis());
                *last_frame_at = Instant::now();
            }
            Err(e) => {
                tsfn_send(&ctx.tsfn, format!("s:error:encode:{}", e.reason));
            }
        }
    }

    loop {
        if ctx.stop.load(Ordering::Relaxed) {
            if !ctx.ended.swap(true, Ordering::SeqCst) {
                tsfn_send(&ctx.tsfn, "s:closed:user disconnect".into());
            }
            break;
        }

        // 非阻塞消费当前积压事件（不睡眠在锁上）
        loop {
            match ctx.receiver.try_recv() {
                None => break,
                Some(ev) => match ev {
                    easyrdp_rdp::FramebufferEvent::NativeFrame { width, height, pixels } => {
                        // 全帧 raw BGRA：内容门控判定 + 更新画布（JPEG 全帧由 Framebuffer 事件承载）。
                        if content_at.is_none() && !canvas_uniform(&pixels) {
                            content_at = Some(Instant::now());
                        }
                        canvas = Some((width, height, pixels));
                        delta_canvas_dirty = false;
                    }
                    easyrdp_rdp::FramebufferEvent::Framebuffer { width, height, pixels, .. } => {
                        // 引擎已编码的全帧 JPEG：首帧稳定窗结束后才透传。
                        if !first_frame_sent {
                            init_frames_skipped += 1;
                        } else {
                            seq += 1;
                            frames_sent += 1;
                            send_frame(&ctx.tsfn, seq, width, height, "jpeg", &pixels, started.elapsed().as_millis());
                            last_frame_at = Instant::now();
                        }
                    }
                    easyrdp_rdp::FramebufferEvent::Delta { width, height, rects, pixels } => {
                        // 脏矩形：回填画布，节流后整帧重编 JPEG（BGRA→JPEG 路径）。
                        if let Some((cw, ch, ref mut buf)) = canvas {
                            if cw == width && ch == height {
                                if paint_delta(buf, cw, &rects, &pixels).is_ok() {
                                    pending_delta = true;
                                    delta_canvas_dirty = true;
                                }
                            } else {
                                // 分辨率变化瞬态：丢弃本批 delta，等 NativeFrame 重建画布。
                            }
                        }
                    }
                    easyrdp_rdp::FramebufferEvent::Cursor { width, height, .. } => {
                        // P0 不下发光标位图（仅占位计数，避免 TSFN 大包刷屏）。
                        let _ = (width, height);
                    }
                    easyrdp_rdp::FramebufferEvent::Pointer { .. } => {}
                    easyrdp_rdp::FramebufferEvent::ClipboardText(text) => {
                        let mut t = text;
                        // P4UX-T2a：截断放宽 200 → 64 KiB（字节），并按 char
                        // 边界回退——旧实现 t.truncate(200) 会在多字节 UTF-8
                        // 汉字中间切断（String::truncate 遇非边界 panic，先
                        // len 检查后截断的实际风险是切半字符 + panic 隐患）。
                        if t.len() > CLIP_TEXT_MAX_BYTES {
                            let mut cut = CLIP_TEXT_MAX_BYTES;
                            while !t.is_char_boundary(cut) {
                                cut -= 1;
                            }
                            let lost = t.len() - cut;
                            t.truncate(cut);
                            tsfn_send(&ctx.tsfn, format!("s:error:clip truncated {lost}B over {CLIP_TEXT_MAX_BYTES}"));
                        }
                        tsfn_send(&ctx.tsfn, format!("s:clip:{t}"));
                    }
                    easyrdp_rdp::FramebufferEvent::Disconnected(reason) => {
                        ctx.ended.store(true, Ordering::SeqCst);
                        tsfn_send(&ctx.tsfn, format!("s:closed:{reason}"));
                        return;
                    }
                },
            }
        }

        // 首帧稳定窗到期：从画布编码首帧（窗内的透传/重编全部挂起，见门控 v2 注释）。
        if !first_frame_sent {
            if let Some(t) = content_at {
                if t.elapsed() >= FIRST_FRAME_SETTLE {
                    first_frame_sent = true;
                    send_canvas_frame(
                        &ctx, canvas.as_ref(), &mut seq, &mut frames_sent, &mut delta_sent,
                        &mut send_ms_total, &started, &mut last_frame_at,
                    );
                    pending_delta = false;
                    delta_canvas_dirty = false;
                }
            }
        }

        // Delta 节流发送：首帧已发、画布已脏且距上次帧 ≥150ms → 整帧 JPEG。
        //（引擎增量管线默认停用（GHOSTFIX4-R023），此路径当前仅在未来
        // EASYRDP_ENABLE_DELTAS=1 时激活；全帧透传不受影响。）
        if first_frame_sent && pending_delta && delta_canvas_dirty && last_frame_at.elapsed() >= DELTA_MIN_INTERVAL {
            send_canvas_frame(
                &ctx, canvas.as_ref(), &mut seq, &mut frames_sent, &mut delta_sent,
                &mut send_ms_total, &started, &mut last_frame_at,
            );
            pending_delta = false;
            delta_canvas_dirty = false;
        }

        // 周期统计（帧率初步数据）
        if last_stats.elapsed() >= STATS_INTERVAL && frames_sent > 0 {
            let elapsed_s = started.elapsed().as_secs_f64().max(0.001);
            let avg_send_ms = if delta_sent > 0 { send_ms_total / delta_sent as u128 } else { 0 };
            tsfn_send(
                &ctx.tsfn,
                format!(
                    "s:stats:frames={frames_sent}|fps={:.1}|deltaSend={delta_sent}|avgSendMs={avg_send_ms}|up={:.0}s|initSkip={init_frames_skipped}",
                    frames_sent as f64 / elapsed_s,
                    elapsed_s
                ),
            );
            last_stats = Instant::now();
        }

        std::thread::sleep(PUMP_TICK);
    }
}

// ---------------------------------------------------------------------------
// NAPI 导出面（P0-2 最小首帧集）
// ---------------------------------------------------------------------------

/// 构建信息：确认引擎 native 能力已链入（version() 冒烟）。
#[napi]
pub fn version() -> String {
    let engine = if native_ready() { "native=ok(freerdp linked)" } else { "native=stub" };
    format!("easyrdp-ohos {} | {} | napi-ohos | ohos-musl", env!("CARGO_PKG_VERSION"), engine)
}

/// 建立 RDP 会话（同步返回 sessionId；会话线程在引擎内部，事件经 TSFN 上报）。
/// 连接失败不以 Err 上抛（同步段无法感知异步连接结果），而是经
/// onEvent "s:closed:<映射原因>" 上报（引擎既有事件路径）。
///
/// # Safety
/// napi 由 napi-derive 生成入口，无裸指针暴露。
#[napi]
pub fn rdp_connect(
    host: String,
    port: u32,
    username: String,
    password: String,
    width: u32,
    height: u32,
    on_event: ThreadsafeFunction<String>,
) -> Result<u32> {
    if host.trim().is_empty() {
        return Err(err("host 不能为空"));
    }
    let port16 = u16::try_from(port).map_err(|_| err("port 超出 1-65535"))?;
    if port16 == 0 {
        return Err(err("port 超出 1-65535"));
    }
    let w = width.clamp(320, 4096);
    let h = height.clamp(240, 4096);

    setup_wlog_file_logging();

    let mut profile = SessionProfile::default();
    profile.host = host.trim().to_string();
    profile.port = port16;
    profile.username = username;
    profile.resolution = Resolution::Custom { w, h };
    profile.redirect = Redirect::default(); // clipboard=true（xrdp CLIPRDR 冒烟保留）
    profile.color_depth = 32;

    let mut session = create_session();
    session.set_password(&password);
    // 同步段失败：网关未配置（None）时仅 host 空/重复连接等本地校验。
    session.connect(&profile).map_err(|e| err(format!("connect: {}", e.0)))?;
    let receiver = session
        .events()
        .map(|r| r.clone_receiver())
        .ok_or_else(|| err("引擎无事件通道（stub 构建不应出现）"))?;

    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let stop = Arc::new(AtomicBool::new(false));
    let ended = Arc::new(AtomicBool::new(false));

    let session = Arc::new(Mutex::new(session));
    sessions()
        .lock()
        .map_err(|_| err("会话注册表 poisoned"))?
        .insert(id, SessionEntry {
            session,
            stop: Arc::clone(&stop),
            ended: Arc::clone(&ended),
        });

    std::thread::Builder::new()
        .name(format!("easyrdp-pump-{id}"))
        .spawn(move || pump(PumpCtx { receiver, tsfn: on_event, stop, ended }))
        .map_err(|e| err(format!("pump 线程启动失败: {e}")))?;

    Ok(id)
}

/// 鼠标输入：action ∈ "move"|"down"|"up"|"wheelUp"|"wheelDown"；
/// button ∈ "left"|"right"|"middle"（move/wheel 忽略）。
#[napi]
pub fn rdp_input_mouse(
    session_id: u32,
    x: u32,
    y: u32,
    button: String,
    action: String,
) -> Result<()> {
    let session = lookup_session(session_id)?;
    let ev = match action.as_str() {
        "move" => InputEvent::MouseMove { x, y },
        "down" => InputEvent::MouseButton { button: button.clone(), down: true, x, y },
        "up" => InputEvent::MouseButton { button, down: false, x, y },
        "wheelUp" => InputEvent::Wheel { delta: 120 },
        "wheelDown" => InputEvent::Wheel { delta: -120 },
        other => return Err(err(format!("未知鼠标 action: {other}"))),
    };
    let mut s = session.lock().map_err(|_| err("会话锁 poisoned"))?;
    s.send_input(&ev).map_err(|e| err(e.0))
}

/// 键盘输入：key_code 为引擎约定 "VK:0xNN"（parse_vk_code 格式）。
#[napi]
pub fn rdp_input_key(session_id: u32, key_code: String, down: bool) -> Result<()> {
    let session = lookup_session(session_id)?;
    let ev = InputEvent::Key { code: key_code, down };
    let mut s = session.lock().map_err(|_| err("会话锁 poisoned"))?;
    s.send_input(&ev).map_err(|e| err(e.0))
}

/// Unicode 键入通道（P4UX-T1，设计文档 §3.6 #11）：一段 UTF-8 文本（软键盘
/// IME 提交的中文/非 ASCII 文本）按 UTF-16 码元逐个经 TS_UNICODE_KEYBOARD_EVENT
/// down/up 注入远端。控制键（Enter/退格等）仍走 rdpInputKey（VK 扫描码路径）。
/// 服务端未确认 INPUT_FLAG_UNICODE 能力时返回错误（引擎侧明确判定）。
#[napi]
pub fn rdp_input_unicode(session_id: u32, text: String) -> Result<()> {
    let session = lookup_session(session_id)?;
    let mut s = session.lock().map_err(|_| err("会话锁 poisoned"))?;
    s.send_unicode_text(&text).map_err(|e| err(e.0))
}

/// 剪贴板上行（P4UX-T2b）：手机剪贴板文本 → 引擎 CLIPRDR 缓存并公告
/// CF_UNICODETEXT FormatList；远端 Ctrl+V 时经 FormatDataRequest 回传
/// UTF-16LE。对称于下行 s:clip（远端剪贴板 → 手机）。
#[napi]
pub fn rdp_send_clipboard_text(session_id: u32, text: String) -> Result<()> {
    let session = lookup_session(session_id)?;
    let mut s = session.lock().map_err(|_| err("会话锁 poisoned"))?;
    s.send_clipboard_text(&text).map_err(|e| err(e.0))
}

/// 断开并回收会话（幂等；泵线程随后回调 "s:closed:user disconnect"）。
#[napi]
pub fn rdp_disconnect(session_id: u32) -> Result<()> {
    let entry = sessions()
        .lock()
        .map_err(|_| err("会话注册表 poisoned"))?
        .remove(&session_id)
        .ok_or_else(|| err(format!("会话不存在: {session_id}")))?;
    entry.stop.store(true, Ordering::SeqCst);
    let mut s = entry.session.lock().map_err(|_| err("会话锁 poisoned"))?;
    s.disconnect().map_err(|e| err(e.0))
}
