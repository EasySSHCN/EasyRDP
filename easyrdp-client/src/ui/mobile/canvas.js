// =========================================================================
// EasyRDP 移动端会话画布（M4，方案 §6）
//
// 组成：
//   - FrameSource/FrameCompositor（frame.js）：PULL 拉帧 + 离屏合成 + 视口绘制
//   - 手势层（pointer events）：直接触控 / 触控板双模式（§6.2/§6.3）
//   - 顶部薄条（3s 自动隐藏）+ dock 七键（§6.1）
//   - 软键盘增强条：粘滞修饰键 + 系统键横滑行 + IME 隐藏输入（§6.4）
//   - 组合键面板 / 剪贴板面板（底部抽屉，§6.5/§6.6）
//
// 双指手势判定规则（方案 §6.2 的落地取舍，见 handleTwoPointerMove）：
//   会话缩放 == 1（未放大）→ 双指整体滑动 = 滚轮；
//   会话缩放 > 1 → 双指捏合 = 缩放（0.5~4×）、双指拖动 = 平移。
//
// 本轮补齐（方案 §6.2 新增项 / §6.3 / §6.6）：
//   - 左缘 24dp 内起手右滑 ≥40px → 工具抽屉（showToolsDrawer，与 dock 七键同源）
//   - 触控板：指针位置可视层 + 加速度曲线 + 长按后滑动=左键拖拽
//   - dock 长按 500ms：名称气泡（§4.6①「图标为主 + 长按弹名称」）
//   - 剪贴板抽屉：文件上下行入口（session_clipboard_files_send/poll）
//   - 信息面板：网络时长 + 累计下行流量（图形帧字节实测，非估算）
//
// 输入一律经 input.js（session_input 真实通道）；命令清单见 input.js 头注释。
// i18n：仅引用词典既有 mob.* key；本文件新增的少量 key（mob.canvas.info /
// mob.canvas.traffic / mob.canvas.trafficHint / mob.canvas.trafficHintEst /
// mob.clip.recvFiles / mob.clip.fileRecvOk / mob.clip.fileUnsupported /
// mob.clip.fileFail / mob.touch.leftlock / mob.touch.sas3）由词典代理补齐，
// 缺 key 时 t() 回退 key 本身（i18n.js:65）。
// =========================================================================

import { t } from "../i18n.js?v=2026111602"; // 与桌面 main.js 同 URL 规格（i18n 单实例）
import * as input from "./input.js";
import { parseFrames, FrameCompositor, FrameSource } from "./frame.js";

/* ---------------- localStorage 小助手（移动 UI 独立命名空间 mob.*） ---------------- */
const LS_GET = (k, d) => {
  try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; }
};
const LS_SET = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 配额/隐私模式忽略 */ } };

/* ---------------- VK 直通表（session.rs forward_input 支持 "VK:0xNN"） ---------------- */
const VK = {
  Ctrl: "VK:0x1D", Alt: "VK:0x38", Shift: "VK:0x2A", Win: "VK:0x5B",
  Del: "VK:0x2E", Tab: "VK:0x09", Esc: "VK:0x1B", Enter: "VK:0x0D",
  Space: "VK:0x20", Backspace: "VK:0x08",
  Home: "VK:0x24", End: "VK:0x23", PgUp: "VK:0x21", PgDn: "VK:0x22",
  Left: "VK:0x25", Up: "VK:0x26", Right: "VK:0x27", Down: "VK:0x28",
  Insert: "VK:0x2D", PrtSc: "VK:0x37",
};
// 组合串（桌面 customCombos 同格式："Ctrl+Alt+Del"，settings.js:732）→ VK 序列
function comboToVks(comboStr) {
  return String(comboStr || "").split("+").map((s) => s.trim()).filter(Boolean).map((name) => {
    if (VK[name]) return VK[name];
    if (/^[A-Z]$/.test(name)) return "VK:0x" + (0x41 + name.charCodeAt(0) - 65).toString(16).toUpperCase();
    if (/^[0-9]$/.test(name)) return "VK:0x" + (0x30 + Number(name)).toString(16).toUpperCase();
    if (/^F([1-9]|1[0-2])$/.test(name)) return "VK:0x" + (0x70 + Number(name.slice(1)) - 1).toString(16).toUpperCase();
    return null;
  }).filter(Boolean);
}
// 粘滞修饰键 → 直通 code（Ctrl/Alt/Shift/Win）
const MOD_VK = { ctrl: VK.Ctrl, alt: VK.Alt, shift: VK.Shift, win: VK.Win };

/* ---------------- DOM 小助手 ---------------- */
function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
function btn(cls, text, onClick) {
  const b = h("button", cls, text);
  b.addEventListener("click", onClick);
  return b;
}

/* ---------------- 三档灵敏度（§6.3 触控板） ---------------- */
const SENS = [0.6, 1.0, 1.6];

/* ---------------- 手势常量（§6.2 新增项 / §6.3） ---------------- */
const EDGE_DP = 24;      // 左缘唤出区宽度（Android WebView 中 1 CSS px ≈ 1dp）
const EDGE_SWIPE = 40;   // 边缘起手后右滑阈值（≥40px 才唤出）
const LONG_PRESS_MS = 500; // 长按判定（§6.2 表格）
const TP_FADE_MS = 1500;   // 触控板指针指示点松手后淡出延时（§6.3）
const DOCK_TIP_MS = 500;   // dock 长按出名称气泡（§4.6①）
const DOCK_LONG_ACT_MS = 900; // dock 长按次级动作（👆 → 触控设置面板）

/* ---------------- 画布「非黑占比」采样参数（诊断浮层 fill%） ----------------
 * 为何要这个指标：LEAD 的 D1/黑屏判据是「连接后 5s 画面非黑 ≥50%、10s ≥90%」，
 * 而 release 包读不到 console、logcat 也不落前端日志——原来的浮层只能看到
 * pull/fps/size，无法回答"画布到底亮了没有"（fps>0 但整屏黑是真实出现过的）。
 * 直接把"非黑像素占比"算出来画在浮层首行，截图即可得到可复算的数值。
 */
const FILL_MIN_STRIDE = 8;      // 基础步长：每 8 像素取 1 点（1152x2376 → 144x297）
const FILL_MAX_SAMPLES = 24000; // 采样点上限；超限按 sqrt(w*h/上限) 自适应放大步长
const FILL_NONBLACK_SUM = 24;   // r+g+b > 24 记为「非黑」（与 LEAD 验收口径一致）
const FILL_INTERVAL_MS = 500;   // 统计节流：最多 2 次/秒，与浮层刷新同一节奏

/**
 * 触控板加速度曲线（§6.3「加速度曲线，可调灵敏度」）。
 * 输入 = 手指速度（CSS px/ms），输出 = 位移增益。
 * 分段依据（微软 RD / 各类触控板惯例取整后的三段）：
 *   慢速（≤0.25）→ 0.55 精修，压住抖动、小目标可点；
 *   中速（0.25~0.8）→ 线性升到 1.0（1:1 跟手区）；
 *   快速（0.8~2.0）→ 线性升到 1.8（跨屏移动）；
 *   甩动（>2.0）→ 缓增到上限 3.2（长距离快速位移，防一次滑飞整屏）。
 */
function accelGain(speed) {
  if (!(speed > 0)) return 1;
  if (speed <= 0.25) return 0.55;
  if (speed <= 0.8) return 0.55 + ((speed - 0.25) * 0.45) / 0.55;
  if (speed <= 2.0) return 1.0 + ((speed - 0.8) * 0.8) / 1.2;
  return Math.min(3.2, 1.8 + (speed - 2.0) * 0.7);
}

/** 流量/时长的小格式助手（用户可见单位，非文案）。 */
function fmtBytes(n) {
  const b = Math.max(0, Number(n) || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1048576).toFixed(1)} MB`;
  return `${(b / 1073741824).toFixed(2)} GB`;
}
function fmtDuration(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  const pad = (v) => String(v).padStart(2, "0");
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

export class SessionCanvas {
  /**
   * @param {object} opts
   *   conn        连接视图（ConnectionView，lib.rs:65）
   *   session     SessionStartView（session.rs:1077）
   *   onExit()    薄条「⤓」退回会话页（会话保活，不断开）
   *   onClosed(reason)  会话结束（事件/手动断开）
   *   onReconnect()     「⋯」信息面板重连入口
   *   toast(msg, kind)  全局 toast（app 注入）
   */
  constructor(opts) {
    this.opts = opts;
    this.sid = opts.session.session_id || opts.session.sessionId;
    this.conn = opts.conn;
    this.root = null;
    this.destroyed = false;
    // 视图状态：缩放/平移（会话独立持久化，§6.2 P4.5）
    const saved = LS_GET(`mob.zoom.${opts.conn.id}`, null);
    // 真机现象（D1）：首进画布只有左上/右上"一小片壁纸碎片"，10–20s 才像完整桌面。
    // 根因：无持久化时 view 默认 {scale:1,ox:0,oy:0} = 100%，而真机 canvas 物理
    // 1152x2376（CSS 384x792 @dpr3）对 1280x720 会话 —— 1:1 只装得下左上 384x720，
    // clampView（下方）把 ox 钳到 0、oy 居中，于是"首帧只显示桌面左上 1/3"。
    // 修法：记住"是否有用户持久化缩放"；无持久化时在拿到首帧真实分辨率后
    // 自动归一为 fit（见 onFrames → initFirstView），保证首帧整屏可辨识。
    this._savedView = saved && typeof saved.scale === "number" ? saved : null;
    this.view = this._savedView ? saved : { scale: 1, ox: 0, oy: 0 };
    this._viewInit = false;   // 首帧 fit 归一是否已完成
    this._flushRaf = 0;       // rAF 合并 flush 的句柄
    this._flushTimer = 0;     // rAF 丢失时的兜底 flush 定时器
    // 触控模式：direct | trackpad（默认直接触控，§6.2）
    this.touchMode = LS_GET("mob.touch.mode", "direct");
    this.trackpadSensIdx = LS_GET("mob.trackpad.sens", 1);
    this.leftLock = LS_GET("mob.touch.leftlock", false);
    this.showFps = LS_GET("mob.fps.badge", true);
    this.sas3 = LS_GET("mob.touch.sas3", false); // 三指上滑发 SAS（默认关，§6.2 新增）
    // 手势状态
    this.pointers = new Map();
    this.lastTapAt = 0;
    this.lastTapX = 0;
    this.lastTapY = 0;
    this.gest = null;          // 双指/三指手势上下文
    this.tp = { x: 0, y: 0, hold: false }; // 触控板远端虚拟指针
    this.chromeTimer = 0;
    this.moveThrottleAt = 0;
    // 键盘增强条状态（§6.4 粘滞 + 双击锁定）
    this.sticky = new Set();
    this.locked = new Set();
    // 剪贴板面板
    this.remoteClip = "";
    this.sessionStartAt = Date.now();
    // 会话统计（信息面板「网络时长 / 累计流量」，§6.1 ⋯）
    // rxBytes 为 session_pull_frame 响应实测字节（图形帧下行），非估算
    this.rxBytes = 0;
    this.rxFrames = 0;
    // dock 名称气泡（§4.6① 长按弹名称）
    this.dockTip = null;
    this.dockTipTimer = 0;
    // 触控板指针指示点淡出定时器（§6.3）
    this.tpFadeTimer = 0;
    this.fps = 0;
    this.disconnected = false;
    // 诊断浮层的「非黑占比」状态（fill%，见 attachDiagOverlay/computeFillPercent）
    this._fillPct = null;   // 最近一次统计结果（null = 尚无效像素或读取失败）
    this._fillAt = 0;       // 最近一次统计时刻（ms，节流用）
    this._fillRaf = 0;      // 采样 rAF 句柄（与 _diagTimer 共用节奏，销毁时取消）
    this._fillOff = null;   // 复用的降采样小画布（避免每次新建 canvas 对象）
  }

  /* ================= 挂载 ================= */
  mount() {
    const o = this.opts;
    const root = h("div", "m-canvas-page");
    this.root = root;

    const stage = h("div", "m-canvas-stage");
    const canvas = h("canvas", "m-canvas");
    stage.appendChild(canvas);
    // §6.3：触控板模式的指针位置可视层（十字指示点，仅 trackpad 模式显示）
    this.tpDot = h("div", "m-tp-pointer m-hidden");
    stage.appendChild(this.tpDot);
    root.appendChild(stage);
    this.stage = stage;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.comp = new FrameCompositor(this.ctx);

    // ---- 顶部薄条（§6.1：退回/会话名/fps/⋯）----
    const thin = h("div", "m-thinbar");
    thin.appendChild(btn("m-thinbar-btn", "⤓", () => this.opts.onExit()));
    const name = h("span", "m-thinbar-name ell auto-shrink", this.conn.name || this.conn.host);
    thin.appendChild(name);
    const fps = h("span", "m-thinbar-fps", t("mob.fps.badge", { n: 0 }));
    this.fpsEl = fps;
    thin.appendChild(fps);
    thin.appendChild(btn("m-thinbar-btn", "⋯", () => this.showInfoSheet()));
    root.appendChild(thin);
    this.thinbar = thin;

    // ---- dock 七键（§6.1）----
    // §4.6①：dock 以图标为主、不写文字（天然免疫 en/ko 词条长度差异），
    // 长按 500ms 弹该键名称气泡；继续按住至 900ms 才执行次级动作（👆 → 触控设置）。
    const dock = h("div", "m-dock");
    const dockBtns = [
      ["⌨", "mob.dock.kbd", () => this.toggleKbbar()],                  // 软键盘
      ["⊞", "mob.dock.combo", () => this.showComboSheet()],             // 组合键
      ["📋", "mob.dock.clip", () => this.showClipSheet()],              // 剪贴板
      ["👆", "mob.dock.touch", () => this.toggleTouchMode(), () => this.showTouchSheet()], // 点按切换/长按设置
      ["⛶", "mob.dock.fit", () => this.fitOrHundred()],                 // 适应屏幕 / 100%
      ["📷", "mob.dock.screenshot", () => this.screenshot()],           // 截图
      // R-20261211-003 真机取证：原 ⏻（U+23FB）在 EMUI/鸿蒙系统字体无字形，
      // dock 第 7 键渲染成空白 → 用户找不到断开入口。改用电emoji（字形必有）。
      ["🔌", "mob.dock.disconnect", () => this.confirmDisconnect()],     // 断开（二次确认）
    ];
    this.dockBtnEls = [];
    for (const [ico, labelKey, onClick, onLong] of dockBtns) {
      const b = btn("m-dock-btn", ico, onClick);
      b.dataset.labelKey = labelKey; // 长按气泡取词条
      let tipTimer = 0, actTimer = 0;
      b.addEventListener("pointerdown", () => {
        // 长按 500ms 弹名称气泡；继续按住至 900ms 才执行次级动作（👆 → 触控设置面板），
        // 让气泡有完整的可读窗口，避免与旧 450ms 长按入口抢同一时间点。
        tipTimer = setTimeout(() => this.showDockTip(b, labelKey), DOCK_TIP_MS);
        if (onLong) actTimer = setTimeout(() => { this.hideDockTip(); onLong(); }, DOCK_LONG_ACT_MS);
      });
      const cancel = () => { clearTimeout(tipTimer); clearTimeout(actTimer); this.hideDockTip(); };
      b.addEventListener("pointerup", cancel);
      b.addEventListener("pointerleave", cancel);
      b.addEventListener("pointercancel", cancel);
      dock.appendChild(b);
      this.dockBtnEls.push(b);
    }
    root.appendChild(dock);
    this.dock = dock;
    this.modeBtn = this.dockBtnEls[3];

    // ---- 软键盘增强条（§6.4，默认收起）----
    this.kbbar = this.buildKbbar();
    this.kbbar.classList.add("m-hidden");
    root.appendChild(this.kbbar);
    // IME 隐藏输入框（收 IME 文本 → sendUnicode 降级通道）
    this.imeInput = h("input", "m-ime-input");
    this.imeInput.type = "text";
    this.imeInput.autocomplete = "off";
    // P1-6：组合中间态过滤——composition 进行中不发、不清输入框；
    // compositionend 或非组合 input（e.isComposing=false，Android 提交常走
    // 此路径且无组合事件）才提交。两条到达路径都汇入 onImeText，空值早退
    // 天然防 compositionend 后补发的 input 二次发送。
    this.imeComposing = false;
    this.imeInput.addEventListener("compositionstart", () => { this.imeComposing = true; });
    this.imeInput.addEventListener("compositionend", () => {
      this.imeComposing = false;
      this.onImeText();
    });
    this.imeInput.addEventListener("input", (e) => {
      if (this.imeComposing || e.isComposing) return;
      this.onImeText();
    });
    root.appendChild(this.imeInput);

    document.getElementById("mob-root").appendChild(root);

    // 事件监听（手势 + 尺寸 + 远端事件）
    stage.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    stage.addEventListener("pointermove", (e) => this.onPointerMove(e));
    stage.addEventListener("pointerup", (e) => this.onPointerUp(e));
    stage.addEventListener("pointercancel", (e) => this.onPointerUp(e, true));
    stage.addEventListener("wheel", (e) => this.onNativeWheel(e), { passive: false });
    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);
    window.addEventListener("orientationchange", this._onResize);

    // 远端事件：剪贴板推送 / 断开（与桌面 rdp-view.js:248 同名事件）
    this.unlisten = null;
    try {
      const ev = window.__TAURI__.event;
      ev.listen(`rdp-session-${this.sid}`, (e) => this.onSessionEvent(e)).then((un) => { this.unlisten = un; });
    } catch { /* __TAURI__ 未注入极端场景 */ }

    this.resize();
    // 崩溃级修复：mount 时页面刚插入 DOM，布局可能未稳（stage rect=0 → 画布 1x1 黑屏），
    // 一帧后补量一次；orientationchange/resize 监听已覆盖后续变化。
    requestAnimationFrame(() => this.resize());
    this.showChrome();
    // 触控板虚拟指针初始为会话中心（首帧后修正分辨率）
    this.tp.x = (o.session.width || 1280) / 2;
    this.tp.y = (o.session.height || 720) / 2;

    // PULL 拉帧循环（session.rs:59，无 Channel）
    // onFps 现在带第二参 stats（本 source 实例自计：pull#/fps/pps/err/state）——
    // 浮层与薄条都以它为准，避免多会话并存时读到别的实例的计数（串台）。
    this.source = new FrameSource(this.sid, (buf) => this.onFrames(buf), (fps, st) => this.onFps(fps, st));
    this.source.start();
    this.startFrameWatchdog();

    // D1 加固（真机复验：首进画布整屏黑、仅右上角一小片壁纸，tcp 已建立但无画面）：
    // 除 resize 重试外，再做分档「补量尺寸 + 重绘 + 强制合成」——WebView 首绘停滞时，
    // 尺寸与 flush 都正确也不会自动重画，必须外部触发一次合成。
    [150, 500, 1100, 2000].forEach((ms) => setTimeout(() => {
      if (this.destroyed) return;
      try {
        this.resize();
        this.comp.flush(this.viewWithSize());
        document.body.style.opacity = "0.999";
        requestAnimationFrame(() => { document.body.style.opacity = ""; });
        console.error(`[mob] canvas kick ${ms}ms size=${this.canvas.width}x${this.canvas.height} stage=${this.stage.getBoundingClientRect().width}x${this.stage.getBoundingClientRect().height}`);
      } catch (e) {
        console.error(`[mob] canvas kick ${ms}ms failed: ${e && (e.message || e)}`);
      }
    }, ms));

    // 诊断浮层（R-20261211-003 取证通道）：release 包既不落 logcat 也拿不到 console，
    // 把页面内的 __MOB_LOG__ 环缓冲直接画在画布上，截图即可取证 pull/fps/尺寸真值。
    this.attachDiagOverlay();
    return root;
  }

  /**
   * 画布内诊断浮层：首行是「非黑占比 + 拉帧统计」摘要，其后是最近的 [mob] 日志
   * （半透明，不影响交互）。
   *
   * 首行格式（R-20261212-002 二次修正，2026-12-12）：
   *   `fill=42.7% pull#211 frames=212 fps=21 pps=30 dps=21 st=ok age=12.3s up=13.1s size=1152x2376 scale=0.300 ox=0 oy=288`
   *   fill   —— 画布非黑像素占比（r+g+b > 24），LEAD 判据 5s≥50% / 10s≥90% 的直接读数
   *   pull#  —— 本实例累计「拉到非空响应」次数（数据批数；不再读全局日志，避免串台）
   *   frames —— 本实例累计「合成成功」帧数（画面真的被画出来的次数）
   *   fps    —— 近 1s 合成帧数（**读时现算**，不依赖 ticker；有帧即 >0）
   *   pps    —— 近 1s 拉取**尝试**次数（拉帧循环活不活看这个：静态桌面也应 25~30）
   *   dps    —— 近 1s 非空响应次数（引擎有没有新帧；0 = 远端画面没变化）
   *   st     —— ok 在出帧 / idle 出过帧但这一秒没新帧（静态桌面，**正常**）/
   *             noframe 拉取活着但启动 6s 从未出帧（**真故障，可直接判 FAIL**）/
   *             retry 拉取连续失败 / stall 循环 2.5s 没迭代 / boot 启动 6s 内首窗口 / stop
   *   age    —— 首帧以来秒数（`-` = 至今没有首帧）→ 真机"6s 内是否有帧"直接读它
   *   up     —— 启动以来秒数（配合 age 判首窗口）
   *   size   —— 可视画布物理像素（宽x高；1x1 即布局未稳的黑屏根因）
   *   scale/ox/oy —— 当前视图（CSS 语义）
   *
   * 定时：沿用既有 _diagTimer（500ms），不新增第二条 timer；统计本身再排到一次
   * requestAnimationFrame 里——rAF 回调位于本显示帧"布局+绘制之后"的空闲窗口，
   * 不会插在 pull 解析 / 整幅 flush 中间把一次拉帧卡成两次。
   */
  attachDiagOverlay() {
    try {
      const box = document.createElement("div");
      // ---- B 修法：浮层压高度（防遮挡视频矩形）----
      // 真机现象（2026-12-12）：浮层 max-height:34%、9~11 行，底边到 y≈907（物理像素），
      //   而视频矩形顶边 y0 = oy*dpr = 288*3 = 864 → 浮层已经压进画面顶部 43 物理像素，
      //   既挡内容也让 fill 复算失真。
      // 改法：静态上限降到 28% + overflow:hidden；行数上限 6 行（超出丢最早，见
      //   renderDiagOverlay）；再叠加动态上限 `view.oy - 8` px（渲染时每帧重算，
      //   见 diagOverlayCap），保证浮层底边 < 视频矩形顶边；若可让带不足 60px
      //   （视频占满顶部）则退化为 3 行。
      // 复算约定：浮层仍会遮挡视频矩形顶部时（退化 3 行场景 / 旧版截图），
      //   PC 侧 fill 复算必须用 scripts\shot-fill.ps1 -IgnoreTopPx 扣除浮层高度，
      //   否则分母里混进被遮挡的黑区，fill 会被低估。
      box.style.cssText = [
        "position:absolute", "left:0", "right:0", "top:0",
        "max-height:28%", "overflow:hidden", "z-index:38",
        "background:rgba(0,0,0,.55)", "color:#9fe89f",
        "font:10px/1.35 monospace", "padding:2px 4px", "pointer-events:none",
        "white-space:pre-wrap",
      ].join(";");
      this.root.appendChild(box);
      this._diagBox = box;
      const tick = () => {
        if (this.destroyed) return;
        this._diagTimer = setTimeout(tick, FILL_INTERVAL_MS);
        if (this._fillRaf) return;   // 本窗口已有一次采样待跑 → 合并，不叠加
        this._fillRaf = requestAnimationFrame(() => {
          this._fillRaf = 0;
          this.renderDiagOverlay();
        });
      };
      tick();
    } catch (e) { /* 浮层失败不影响画布 */ }
  }

  /** 渲染诊断浮层（首行 fill% 摘要 + 置顶 fg= 结论行 + 最近 9 条 [mob]/pull 日志）。 */
  renderDiagOverlay() {
    const box = this._diagBox;
    if (this.destroyed || !box) return;
    // 节流：距上次统计不足 500ms 就沿用上次结果（rAF 抖动/重排不会加倍统计）
    const now = Date.now();
    if (!this._fillAt || now - this._fillAt >= FILL_INTERVAL_MS - 30) {
      this._fillAt = now;
      try {
        this._fillPct = this.computeFillPercent();  // null = 无有效像素 / 读取失败
      } catch (e) {
        // 跨域污染、尺寸 0、getImageData 抛异常 → 显示 fill=n/a（只记一次，避免刷屏）
        this._fillPct = null;
        if (!this._fillErrLogged) {
          this._fillErrLogged = true;
          console.error(`[mob] fill sample FAILED err=${e && (e.message || e)}`);
        }
      }
    }
    // fg= 行（前台保活结论 fg=ok / fg=err:<原因> / fg=timeout）必须纳入：它是真机 D4
    // 唯一判据，且会被高频 pull 打点顶出可见行数窗口（现为 6 行）→ 过滤放开 + 渲染时置顶（下方）
    const logs = (window.__MOB_LOG__ || [])
      .filter((l) => l.indexOf("[mob]") >= 0 || l.indexOf("pull") >= 0 || l.indexOf("fg=") >= 0);
    // ---- 拉帧统计：改为「本 source 实例自计 + 读时滑动窗」（A 修法二次修正）----
    // 真机现象（IT9-04/05，2026-12-12 01:41–01:43）：首条会话浮层 12s 恒
    //   `fps=0 pps=0 st=boot`，可 fill=25.7%（画面早铺好）、pull# 还在涨（29→31）。
    // 根因（详见 frame.js 构造函数「二次修正」注释）：pps 只数非空响应（静态桌面恒 0）、
    //   状态机 boot 是兜底分支（画面一静止就从 ok 倒退成 boot 并永久卡住）、fps 是上一
    //   结算窗口的整数（帧落在别的窗口就读 0）。
    // 本节改法：直接展示本地累计计数 + 读时窗算值，四个数彼此可校验：
    //   pps（循环活）↔ pull#/dps（引擎有没有数据）↔ frames/fps（画没画上去）。
    const st = this.sourceStats();
    const srcPull = st ? st.pullSeq : "-";
    const srcFrames = st ? st.frames : 0;
    const srcFps = st ? st.fps : (this._fpsLast || 0);
    const srcPps = st ? st.pps : 0;
    const srcDps = st ? st.dps || 0 : 0;
    // st 状态：见 renderDiagOverlay 上方注释（ok/idle/noframe/retry/stall/boot/stop）
    const srcState = this.frameStalled ? "stall" : (st ? st.state : "boot");
    // age = 首帧以来秒数（`-` = 至今无首帧）：真机"6s 内是否有帧"就判这一个字段
    const ageStr = st && st.sinceFirstFrameMs >= 0
      ? `${(st.sinceFirstFrameMs / 1000).toFixed(1)}s`
      : "-";
    const upStr = st && st.ageMs > 0 ? `${(st.ageMs / 1000).toFixed(1)}s` : "-";
    // 薄条/卡片与浮层同源：这里按 500ms 节奏把实时 fps 推给 badge。
    // onFps 只有 1Hz，且源停表后会停在最后一个非零窗口（真机"卡片 2fps、浮层 fps=0"
    // 正是这个时间差）；卡片读 canvas.fps 走下面的 getter，天然同源。
    if (this.fpsEl && st) this.fpsEl.textContent = t("mob.fps.badge", { n: srcFps });
    const pct = this._fillPct;
    const fill = pct === null || pct === undefined ? "fill=n/a" : `fill=${pct.toFixed(1)}%`;
    const w = this.canvas ? this.canvas.width : 0;
    const hgt = this.canvas ? this.canvas.height : 0;
    // ---- 视图参数 scale/ox/oy（D4V 判读增强）----
    // 真机现象：浮层只有 fill/fps/size，判"画面为何变小/偏到左上"（fit 是否生效、滚轮缩放
    //   落到多少）只能靠 console 的 "view init"/"first frame" 打点；而 release 包不落
    //   logcat、console 读不到 → 每次质疑都要重打包再证。
    // 改法：首行尾部补 scale/ox/oy —— 数据取自 comp（this.comp.info()：会话真实分辨率）
    //   与 view（this.view：当前 CSS 语义缩放/偏移），命名与取整沿用既有打点
    //   （scale 3 位小数、ox/oy 四舍五入取整）；comp 尺寸未知（首帧未到，info()=0,0）时
    //   输出 scale=n/a，不谎报 0.000/0/0。
    // 影响：仅浮层文本多约 30 字符；不新增取样、不新增 timer、不碰绘制路径。
    let viewStr = " scale=n/a";
    try {
      const info = this.comp && typeof this.comp.info === "function" ? this.comp.info() : null;
      if (info && info.width > 0 && info.height > 0 && this.view) {
        viewStr = ` scale=${Number(this.view.scale).toFixed(3)}`
          + ` ox=${Math.round(this.view.ox)} oy=${Math.round(this.view.oy)}`;
      }
    } catch (e) { /* 浮层取不到视图参数只降级为 scale=n/a，不影响画布 */ }
    // 字段顺序：fill 先（LEAD 判据主读数），然后 pull#/frames/fps/pps/dps 一组
    // 可互校的拉帧计数，再 st/age/up 三个状态与时间戳，最后 size 与视图参数。
    const head = `${fill} pull#${srcPull} frames=${srcFrames} fps=${srcFps} pps=${srcPps} dps=${srcDps}`
      + ` st=${srcState} age=${ageStr} up=${upStr} size=${w}x${hgt}${viewStr}`;
    // fg= 结论置顶（最近 2 条），其余按时间顺序取最近若干条——判 D4 时截图无需翻找。
    // B 修法：总行数受 diagOverlayCap() 限制（正常 6 行 / 视频占满顶部 3 行），
    //   超出**丢最早**的日志（fg= 结论行已置顶，不会被丢）。
    const cap = this.diagOverlayCap();
    box.style.maxHeight = `${cap.px}px`; // 每帧重算：view.oy 变了（缩放/旋转）也跟着变
    const fgLines = logs.filter((l) => l.indexOf("fg=") >= 0).slice(-2);
    const restMax = Math.max(1, cap.lines);
    const rest = fgLines.length
      ? logs.filter((l) => fgLines.indexOf(l) < 0).slice(-restMax)
      : logs.slice(-restMax);
    box.textContent = [head].concat(fgLines, rest).slice(0, cap.lines).join("\n");
  }

  /** 本实例的拉帧统计快照（source 存在则以它为准，否则退回最近一次回调快照）。 */
  sourceStats() {
    try {
      if (this.source && typeof this.source.stats === "function") return this.source.stats();
    } catch { /* 已销毁/已停 */ }
    return this.srcStats || null;
  }

  /**
   * 浮层高度与行数上限（B 修法）。
   * 视频矩形顶边（CSS px）= 画布页顶 + view.oy：.m-canvas-stage 是 .m-canvas-page
   * 唯一的流内子节点（thinbar/dock/kbbar 均为 absolute），所以 stage 顶 = 页顶，
   * 而 view.oy 是 CSS 语义平移量（paintNow 里 ×dpr 才换算成物理像素）。
   * 因此：浮层底边 < 矩形顶边 ⇔ max-height ≤ oy - 8（px）。
   * 可让带 ≥60px → 最多 6 行（且不超页高 28%）；不足 → 只留 3 行最小取证带。
   */
  diagOverlayCap() {
    const pageH = (this.root && this.root.clientHeight) || 0;
    const rectTop = Math.round(Number(this.view && this.view.oy) || 0);
    const dyn = rectTop - 8;
    if (dyn >= 60) {
      const pct = pageH > 0 ? Math.round(pageH * 0.28) : dyn;
      return { px: Math.min(dyn, Math.max(60, pct)), lines: 6 };
    }
    return { px: 44, lines: 3 }; // 视频占满顶部：3 行；复算需 -IgnoreTopPx
  }

  /**
   * 统计画布「非黑占比」（百分比；无有效像素/读取异常返回 null）。
   *
   * 为何不用整幅 getImageData：1152x2376 有 2.74M 像素、readback 约 11 MB，
   * 每 500ms 做一次会把拉帧循环卡出锯齿（真机 pull 本来就只有 ~9 次/秒）。
   * 做法：把可视画布 drawImage 进一张按步长缩小的小画布（每个输出像素 =
   * stride×stride 块的均值，缩放算力在 GPU 上），再对小图 getImageData——
   * 采样点 ≤ FILL_MAX_SAMPLES、读取量 ~90 KB。
   * 判据与 PC 侧 scripts\shot-fill.ps1 完全一致：r+g+b > 24 记为非黑。
   */
  computeFillPercent() {
    const c = this.canvas;
    if (!c) return null;
    const w = c.width | 0;
    const hgt = c.height | 0;
    if (w < 2 || hgt < 2) return null;   // 1x1 / 0 尺寸（布局未稳）→ 无有效像素
    // 步长自适应：基础 8 像素取 1 点；点数超上限时继续放大步长
    const stride = Math.max(FILL_MIN_STRIDE, Math.ceil(Math.sqrt((w * hgt) / FILL_MAX_SAMPLES)));
    const dw = Math.max(1, Math.floor(w / stride));
    const dh = Math.max(1, Math.floor(hgt / stride));
    let off = this._fillOff;
    if (!off) { off = document.createElement("canvas"); this._fillOff = off; }
    if (off.width !== dw || off.height !== dh) { off.width = dw; off.height = dh; }
    // willReadFrequently：小图每 500ms 读一次，交给 CPU 侧后备存储避免反复回读 GPU
    const octx = off.getContext("2d", { willReadFrequently: true });
    if (!octx) return null;
    octx.clearRect(0, 0, dw, dh);
    octx.drawImage(c, 0, 0, w, hgt, 0, 0, dw, dh);
    const data = octx.getImageData(0, 0, dw, dh).data; // 抛异常 → 调用方兜 fill=n/a
    const total = dw * dh;
    let nonblack = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] + data[i + 1] + data[i + 2] > FILL_NONBLACK_SUM) nonblack++;
    }
    return total ? (nonblack * 100) / total : null;
  }

  /* ================= 帧管线 ================= */
  async onFrames(buf) {
    const frames = parseFrames(buf);
    // 会话统计（⋯ 信息面板「累计流量」）：pull 响应字节即图形帧下行实测字节，
    // 直接累加真实值，无需"帧数×平均帧字节"的估算（估算仅在上报文案里标注）
    if (buf && buf.byteLength > 1) this.rxBytes += buf.byteLength;
    this.rxFrames += frames.length;
    // 队列中多条 JPEG 全帧只解码最后一条（中间全帧必被覆盖，省解码）
    let lastFullIdx = -1;
    for (let i = 0; i < frames.length; i++) if (frames[i].kind === 0) lastFullIdx = i;
    let applied = 0;
    for (let i = 0; i < frames.length; i++) {
      if (i !== lastFullIdx && frames[i].kind === 0) continue;
      try { if (await this.comp.apply(frames[i])) applied++; } catch (e) {
        console.error(`[mob] frame apply FAILED kind=${frames[i].kind} err=${e && (e.message || e)}`);
      }
    }
    // 首帧视图归一（必须在 flush 之前：scale/ox/oy 决定"这一帧落到屏幕哪一块"）
    if (!this._viewInit) this.initFirstView();
    // ★ D1 修法②：rAF 合并整幅重绘。
    //   现象：首帧起每批 tile 后都整幅重绘（旧 358 行无条件 flush），pull 一快就有
    //   多批落在同一显示帧里，重复的整幅 drawImage 占满渲染线程 → 反而拖慢拉帧、
    //   加剧原生帧槽（容量 8）溢出丢 delta。
    //   修法：标脏 + 每显示帧最多重绘一次；"首内容"这一次立即同步重绘，
    //   保证第一帧一定在 ≤3s 内上屏（不等 rAF）。
    this.scheduleFlush(!this._firstPaintDone);
    // 真机排查打点：首帧（黑屏定位——首帧没来=pull/引擎问题，来了仍黑=绘制问题）
    if (!this._firstFrameLogged && frames.length) {
      this._firstFrameLogged = true;
      const f = frames[frames.length - 1];
      const info = this.comp.info();
      console.error(`[mob] first frame kind=${f.kind} ${f.width}x${f.height} canvas=${this.canvas.width}x${this.canvas.height} comp=${info.width}x${info.height} scale=${this.view.scale.toFixed(3)} ox=${Math.round(this.view.ox)} oy=${Math.round(this.view.oy)} view=${this._savedView ? "saved" : "auto-fit"}`);
    }
    // 有帧但画布仍是 1x1（布局未稳期挂载）→ 立刻补量尺寸，避免"有帧仍全黑"
    if (frames.length && (this.canvas.width <= 1 || this.canvas.height <= 1)) this.resize();
    // 首帧后触控板指针仍取会话中心
    if (!this._centered && this.comp.info().width) {      this._centered = true;
      this.tp.x = this.comp.info().width / 2;
      this.tp.y = this.comp.info().height / 2;
    }
    // 返回「真正合成成功」的帧数（不是 parseFrames 的条数）：
    // FrameSource 用它累加 frames/fps —— 帧到了但解不出/尺寸非法时 fps 必须为 0，
    // 否则又会出现"fps>0 而画面定格"的假健康读数。
    return applied;
  }

  /**
   * 首帧视图归一（D1 修法③）——对齐 clampView/fit 的首帧初始化时序。
   *
   * 真机现象：首进画布只见"一小片壁纸碎片"，20s 后桌面才铺满且是局部放大。
   * 根因：view 默认 {scale:1,ox:0,oy:0}（100%），而 clampView 在 w*scale > vw 时
   * 把 ox 钳成 0 → 竖屏手机上只显示 1280 宽桌面的最左 384px，且首帧的真实分辨率
   * 这时才知道（comp.info() 在首帧前是 0,0），旧代码从未用真实分辨率重算过视图。
   * 修法：拿到真实分辨率后，无持久化缩放 ⇒ 自动 fit（不套 0.5 下限，否则竖屏
   * 1280→384 的 0.3 倍会被裁掉两侧）；有持久化缩放 ⇒ 尊重用户，只重算一次 clamp。
   */
  initFirstView() {
    const w = this.comp.info().width;
    const oh = this.comp.info().height;
    if (!w || !oh) return;                    // 真实分辨率还没到
    const vw = this.vwCss || 0;               // 只认 CSS 像素：view.scale 是 CSS 语义，
    const vh = this.vhCss || 0;               // canvas.width 是物理像素（×dpr），不可兜底
    if (vw < 2 || vh < 2) return;             // 布局未稳：等下一次 resize/帧再归一
    this._viewInit = true;
    if (!this._savedView) {
      const fit = Math.min(vw / w, vh / oh);
      if (fit > 0) this.view.scale = Math.min(4, Math.max(0.05, fit));
      this.view.ox = 0;
      this.view.oy = 0;
    }
    this.clampView();
    console.error(`[mob] view init ${w}x${oh} scale=${this.view.scale.toFixed(3)} ox=${Math.round(this.view.ox)} oy=${Math.round(this.view.oy)} viewport=${Math.round(vw)}x${Math.round(vh)} src=${this._savedView ? "saved" : "auto-fit"}`);
  }

  /**
   * 合并整幅重绘（D1 修法②）：immediate=true 立即画（首内容 / 用户操作），
   * 否则每个显示帧最多一次。兜底 120ms：WebView 后台或 rAF 被节流时也能出画。
   */
  scheduleFlush(immediate) {
    if (this.destroyed) return;
    if (immediate) {
      if (this._flushRaf) { cancelAnimationFrame(this._flushRaf); this._flushRaf = 0; }
      if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = 0; }
      this.paintNow();
      return;
    }
    if (this._flushRaf || this._flushTimer) return; // 已有一次待执行 → 合并
    this._flushRaf = requestAnimationFrame(() => {
      this._flushRaf = 0;
      if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = 0; }
      this.paintNow();
    });
    this._flushTimer = setTimeout(() => {
      this._flushTimer = 0;
      if (this._flushRaf) { cancelAnimationFrame(this._flushRaf); this._flushRaf = 0; }
      this.paintNow();
    }, 120);
  }

  /** 整幅搬运（离屏 → 可视画布），所有 flush 的唯一出口。 */
  paintNow() {
    if (this.destroyed) return;
    try {
      this.comp.flush(this.viewWithSize());
      this._firstPaintDone = true;
    } catch (e) {
      console.error(`[mob] flush FAILED: ${e && (e.message || e)}`);
    }
  }

  /**
   * 帧率（fps）：**读时**取本实例 FrameSource 的滑动窗统计 → 与诊断浮层同源。
   *
   * 为什么不再用「onFps 推来的普通字段」：那是上一结算窗口的快照，会一直停在最后
   * 一次"有帧"的窗口。真机 IT9-04/07（2026-12-12 01:41/01:42）就是同一时刻卡片读
   * `2 fps`、浮层读 `fps=0 st=boot` —— 不是两套实现，而是同一数值的不同时刻快照，
   * 读数互相矛盾的观感由此而来。改成读时取值后，卡片（app.js:2075）、薄条 badge、
   * 浮层三处永远是同一个数。
   * source 已销毁（离开画布）时退回最后快照，保留「离开画布后保留最后值」语义。
   */
  get fps() {
    const st = this.sourceStats();
    return st ? st.fps : (this._fpsLast || 0);
  }

  set fps(v) { this._fpsLast = Number(v) || 0; }

  onFps(fps, st) {
    this.fps = fps; // 走上面的 setter：存"最后值"快照（源销毁后的兜底显示）
    // 最近一次统计快照（浮层 sourceStats() 的兜底；也是 watchdog 的判据）
    if (st) this.srcStats = st;
    if (this.fpsEl) this.fpsEl.textContent = t("mob.fps.badge", { n: fps }); // i18n：{n} fps（§4.6）
    if (this.fpsEl) this.fpsEl.style.display = this.showFps ? "" : "none";
  }

  /**
   * 帧通道 watchdog（首连 fps=0 同案的第二道保险）。
   *
   * 真机现象：第 1 条会话进画布 6s 内 fps=0，第 2 条 fps=21；静态画面下看不出来，
   * 动态内容会定格时才暴露——也就是「fps=0」这个读数本身分不清"静态桌面（正常）"
   * 与"帧通道死了（定格）"。
   * 根因（与 frame.js start() 注释同案）：旧实现在背压/失败路径上根本不结算统计；
   * 另一个独立成因是 D1 残留的 `_err>=60 → stopped=true` 自杀开关——首连窗口期
   * 通道就绪慢，连续失败 60 次就永久停表，画布定格、浮层恒 0。
   * 改法：3s / 6s / 12s 三档检查本实例统计：
   *   · 拉到过帧、或 3s 内仍在拉取且无错 → 正常，什么都不做（静态桌面 fps=0 属 idle，
   *     **不得**当故障重建，否则静止画面会把拉帧循环反复重启）；
   *   · 从未拉到 + 拉取也在失败/停了 → **重建 FrameSource**（只重启 JS 侧拉帧循环，
   *     不重连 RDP、不重开会话、无黑屏代价，最多 2 次）；
   *   · 两次重建仍无帧 → 置 frameStalled（浮层 st=stall 直读），把"重连"留给
   *     用户经 ⋯ 信息面板手动触发——自动重建 session 会打断已建立的桌面且需
   *     重新协商（秒级黑屏），不作为默认行为。
   */
  startFrameWatchdog() {
    this._wdTimers = [];
    this._srcRebuilds = this._srcRebuilds || 0;
    [3000, 6000, 12000].forEach((ms) => {
      this._wdTimers.push(setTimeout(() => this.checkFrameChannel(ms), ms));
    });
  }

  /** 单次 watchdog 判定（见 startFrameWatchdog 注释）。 */
  checkFrameChannel(afterMs) {
    if (this.destroyed) return;
    let st = null;
    try { st = this.source && this.source.stats ? this.source.stats() : this.srcStats; } catch { st = this.srcStats; }
    if (!st) return;
    // 判"活着"看**拉帧循环迭代**，不看 fps、也不看"非空响应数"：
    //   · 静态桌面 fps 本就该是 0（st=idle），拿 fps 当健康判据会反复重建拉帧循环；
    //   · 引擎无新帧时只回 1 字节占位（session.rs:79-83），pulled 也不涨 —— 旧判据
    //     在这种"循环很健康但没数据"的首连窗口会误判成故障（st 卡 boot 的同源错位）。
    // sinceLoopMs 由每一轮 loop() 迭代刷新（含背压早退），是唯一真实的活性信号。
    const alive = st.err === 0
      && (st.pps > 0 || st.pulled > 0 || (st.sinceLoopMs >= 0 && st.sinceLoopMs < 3000));
    if (alive) return;
    if (this._srcRebuilds >= 2) {
      this.frameStalled = true;
      console.error(`[mob] frame channel UNRESPONSIVE after=${afterMs}ms pulled=${st.pulled} err=${st.err} age=${st.ageMs}ms rebuilds=${this._srcRebuilds} state=${st.state}（画布保留，重连由 ⋯ 面板触发）`);
      return;
    }
    this._srcRebuilds++;
    console.error(`[mob] framesource REBUILD #${this._srcRebuilds} after=${afterMs}ms reason=pulled=${st.pulled} err=${st.err} state=${st.state} age=${st.ageMs}ms`);
    try { this.source && this.source.stop(); } catch { /* 已停 */ }
    this.source = new FrameSource(this.sid, (buf) => this.onFrames(buf), (fps, s) => this.onFps(fps, s));
    this.source.start();
  }

  viewWithSize() {
    const dpr = window.devicePixelRatio || 1;
    return {
      scale: this.view.scale * dpr,
      ox: this.view.ox * dpr,
      oy: this.view.oy * dpr,
      vw: this.canvas.width,
      vh: this.canvas.height,
    };
  }

  resize() {
    if (this.destroyed) return;
    const dpr = window.devicePixelRatio || 1;
    const r = this.stage.getBoundingClientRect();
    // 真机排查打点：布局未稳时 stage 可能为 0 尺寸（画布 1x1 = 黑屏直接根因）
    console.error(`[mob] resize canvas=${Math.max(1, Math.round(r.width * dpr))}x${Math.max(1, Math.round(r.height * dpr))} stage=${r.width}x${r.height} dpr=${dpr}${r.width < 2 || r.height < 2 ? " ZERO-STAGE!" : ""}`);
    // R-20261211-003 真机 P0（首进画布纯黑，须回会话页「续接」再进才出画面）：
    // 进度页被移除后立刻 mount 画布，此时 stage 仍是 0 尺寸（布局未提交），
    // 原来只补量一帧 rAF —— 真机上这一帧同样为 0，画布被钉在 1x1，
    // 之后只有玩家手动重进画布触发 resize 才恢复。改为持续重试到拿到有效尺寸。
    if (r.width < 2 || r.height < 2) {
      this._rsRetry = (this._rsRetry || 0) + 1;
      if (this._rsRetry <= 120) { // ≈2s @60fps，足够覆盖页面切换/转场
        if (!this._rsTimer) {
          this._rsTimer = requestAnimationFrame(() => { this._rsTimer = 0; this.resize(); });
        }
        return;
      }
      console.error(`[mob] resize gave up after zero-stage retries=${this._rsRetry}`);
    } else {
      this._rsRetry = 0;
    }
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
    this.vwCss = r.width;
    this.vhCss = r.height;
    this.clampView();
    this.comp.flush(this.viewWithSize());
  }

  /** 视口 clamp：缩放后画面不飞出视口；小于视口时居中。 */
  clampView() {
    const w = this.comp.info().width || this.opts.session.width || 0;
    const hgt = this.comp.info().height || this.opts.session.height || 0;
    if (!w || !hgt) return;
    const vw = this.vwCss || 360;
    const vh = this.vhCss || 640;
    const s = this.view.scale;
    const maxX = Math.max(0, w * s - vw);
    const minX = -maxX;
    const maxY = Math.max(0, hgt * s - vh);
    const minY = -maxY;
    let ox = this.view.ox, oy = this.view.oy;
    if (w * s <= vw) ox = (vw - w * s) / 2; else ox = Math.min(0, Math.max(minX, ox));
    if (hgt * s <= vh) oy = (vh - hgt * s) / 2; else oy = Math.min(0, Math.max(minY, oy));
    this.view.ox = ox;
    this.view.oy = oy;
  }

  saveView() {
    this.clampView();
    LS_SET(`mob.zoom.${this.conn.id}`, this.view);
    this.comp.flush(this.viewWithSize());
  }

  /* ================= 手势层（§6.2 直接触控 / §6.3 触控板） ================= */
  localPos(e) {
    const r = this.stage.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  }

  /** 视口坐标 → 会话坐标（**原始浮点，可能越界**；要发给远端请用 toSessionSafe）。 */
  toSession(px, py) {
    return { x: (px - this.view.ox) / this.view.scale, y: (py - this.view.oy) / this.view.scale };
  }

  /* ================= 输入坐标裁剪（E-1，真机第 10 窗 IT10 实测） =================
   * 现象（verification\it10-20261212\REPORT.md「新观察 1」）：
   *   在画布**上部**（视频矩形上方的留白区）点按时报
   *   `[mob] sendMouseButton FAILED … invalid value: integer '-162', expected u32`，
   *   日志同时给出 remote=(556,-162) —— 远端光标不动、点击无效。
   * 根因：toSession() 只做 `(p - o) / scale` 的线性换算，**不校验边界**。当缩放 <1 且
   *   画面居中（clampView 里 `oy = (vh - h*scale)/2 > 0`，本窗 scale=0.300 / oy=288）时，
   *   落在左/上/右/下留白里的触点会换算出负坐标，原样送进 session_input；Rust 侧
   *   InputPayload::MouseMove / MouseButton 的 x,y 是 **u32**（session.rs:189 / :191，
   *   只读确认，不改 Rust），serde 直接以 invalid value 拒绝**整帧**，点击被丢弃。
   * 改法：所有发给远端的坐标统一走 toSessionSafe() → clampRemote()：
   *   取整后 clamp 到 0..width-1 / 0..height-1；非有限值（NaN/Inf）或会话分辨率尚未
   *   就绪时**丢帧**（只留一条 [mob] drop 打点），绝不再把负值/NaN 交给 Rust。
   * ======================================================================= */

  /** 会话真实分辨率：首帧前 comp.info() 为 0，回退 session 配置（与 clampView 同款取法）。 */
  remoteSize() {
    const info = this.comp && typeof this.comp.info === "function" ? this.comp.info() : null;
    return {
      w: (info && info.width) || this.opts.session.width || 0,
      h: (info && info.height) || this.opts.session.height || 0,
    };
  }

  /** 会话坐标 → 可发送的整数坐标；越界裁剪到屏幕内，非有限值/尺寸未知返回 null（丢帧）。 */
  clampRemote(x, y) {
    const { w, h } = this.remoteSize();
    if (!(w > 0) || !(h > 0)) return null;              // 分辨率未知：宁可丢帧也不发脏值
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null; // NaN/Inf：丢帧
    return {
      x: Math.min(w - 1, Math.max(0, Math.round(x))),
      y: Math.min(h - 1, Math.max(0, Math.round(y))),
    };
  }

  /** 视口坐标 → 已裁剪的会话整数坐标；不可发送时返回 null（并留一条丢帧打点）。 */
  toSessionSafe(px, py) {
    const s = this.toSession(px, py);
    const c = this.clampRemote(s.x, s.y);
    if (!c) {
      const { w, h } = this.remoteSize();
      console.error(`[mob] drop pointer out-of-range raw=(${Math.round(s.x)},${Math.round(s.y)}) remote=${w}x${h} scale=${this.view.scale} ox=${Math.round(this.view.ox)} oy=${Math.round(this.view.oy)}`);
    }
    return c;
  }

  onPointerDown(e) {
    const { px, py } = this.localPos(e);
    if (this.disconnected) {
      // 真机排查打点：事件到达但会话已断（区分"事件没来"与"被丢弃"）
      console.error(`[mob] pointerdown IGNORED disconnected pointer=(${px},${py})`);
      return;
    }
    console.error(`[mob] pointerdown pointer=(${px},${py}) pointers=${this.pointers.size + 1} mode=${this.touchMode}`);
    e.preventDefault();
    this.stage.setPointerCapture?.(e.pointerId);
    this.showChrome();
    const p = { id: e.pointerId, x0: px, y0: py, x: px, y: py, t0: performance.now(), moved: false, longFired: false };
    this.pointers.set(e.pointerId, p);

    if (this.pointers.size === 1) {
      // §6.2 新增项：左缘 24dp 内起手 → 边缘右滑唤出工具抽屉。
      // 「左缘判定优先」：命中即先占位（p.edge），后续达到 40px 位移立即结算为
      // 抽屉手势并吞掉光标拖动/点按，不与「按下拖动=移动光标」抢同一根手指。
      if (px <= EDGE_DP) {
        p.edge = { x0: px, y0: py };
        console.error(`[mob] edge-start x=${px} (${EDGE_DP}dp 唤出区)`);
      }
      if (this.touchMode === "direct" && this.leftLock && !p.edge) {
        // 左键锁定（§6.2）：按下即按下左键，拖动拖拽，抬起释放
        // E-1：走 toSessionSafe —— 留白区按下会被夹到屏幕边缘而不是发负值（丢帧则不胜任 lockHeld）
        const c = this.toSessionSafe(px, py);
        if (c) {
          input.mouseMove(this.sid, c.x, c.y);
          input.mouseButton(this.sid, "left", true, c.x, c.y);
          p.lockHeld = true;
        }
      } else {
        // 长按 ≥500ms（§6.2）：
        //   直接触控 → 立即右键 + 震动；
        //   触控板   → 只挂起裁决（p.tpHold），移动=左键拖拽、静止=抬起时右键（§6.3）
        p.longTimer = setTimeout(() => {
          if (!p.moved && !p.longFired && this.pointers.size === 1) {
            p.longFired = true;
            navigator.vibrate?.(30);
            if (this.touchMode === "direct") {
              const s = this.toSession(px, py);
              console.error(`[mob] longpress -> right click remote=(${Math.round(s.x)},${Math.round(s.y)})`);
              this.sendClick("right", s.x, s.y);
            } else {
              // 触控板：长按后是否移动此刻未知，延后到 move/up 裁决
              p.tpHold = true;
              console.error(`[mob] longpress(trackpad) hold-pending @(${Math.round(this.tp.x)},${Math.round(this.tp.y)})`);
            }
          }
        }, LONG_PRESS_MS);
      }
      if (this.touchMode === "trackpad") {
        p.tpLast = { x: px, y: py, t: performance.now() };
      }
    } else if (this.pointers.size === 2) {
      // 双指手势开始：取消单指挂起判定
      const arr = [...this.pointers.values()];
      for (const q of arr) { clearTimeout(q.longTimer); q.gestureUsed = true; }
      const [a, b] = arr;
      const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      this.gest = {
        d0: d, scale0: this.view.scale,
        view0: { ...this.view }, c0: { x: cx, y: cy },
        wheelAcc: 0, wheelAccX: 0, t0: performance.now(),
        twoTap: true,
      };
    } else if (this.pointers.size === 3 && this.sas3) {
      const arr = [...this.pointers.values()];
      this.gest3 = { y0: (arr[0].y + arr[1].y + arr[2].y) / 3 };
    }
  }

  onPointerMove(e) {
    if (this.disconnected) return;
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    this.showChrome();
    const { px, py } = this.localPos(e);
    const dx = px - p.x, dy = py - p.y;
    p.x = px; p.y = py;
    // §6.2 新增项：边缘右滑优先结算（≥40px）——唤出工具抽屉并吞掉本次手势，
    // 不进入 handleSingleDrag（否则左缘滑动会先把远端光标拖走再弹抽屉）
    if (p.edge) {
      // 多指介入（第二指落下）→ 边缘手势让位给双指缩放/滚动
      if (this.pointers.size > 1) {
        p.edge = null;
      } else {
        if (!p.edgeFired && px - p.edge.x0 >= EDGE_SWIPE) {
          p.edgeFired = true;
          p.gestureUsed = true;         // 阻断 tap
          clearTimeout(p.longTimer);    // 阻断边缘长按右键
          console.error(`[mob] edge-swipe dx=${Math.round(px - p.edge.x0)} -> tools drawer`);
          this.showToolsDrawer();
        }
        if (Math.hypot(px - p.x0, py - p.y0) >= 10) p.moved = true;
        return;                          // 边缘手势不驱动远端指针/滚轮
      }
    }
    if (Math.hypot(px - p.x0, py - p.y0) >= 10) {
      if (!p.moved) { p.moved = true; clearTimeout(p.longTimer); }
      // P1-4：2→1 后剩余指针仍属当前手势（gestureUsed），不再驱动单指 drag
      if (this.pointers.size === 1 && !p.gestureUsed) this.handleSingleDrag(p, px, py, dx, dy);
    }
    if (this.pointers.size === 2) this.handleTwoPointerMove();
    // P1-4：2→1 后剩余指针的位移继续参与双指点按否决（手势结算延迟到末指抬起）
    else if (this.pointers.size === 1 && this.gest) this.checkTwoTapDrift();
    if (this.pointers.size === 3 && this.gest3) {
      const arr = [...this.pointers.values()];
      const cy = (arr[0].y + arr[1].y + arr[2].y) / 3;
      // P1 修复：fired 必须参与判定——否则三指持续上滑时每个 pointermove 都会
      // 重发一次 SAS（一次手势刷出几十次 Ctrl+Alt+Del，远端直接被反复打断）。
      if (!this.gest3.fired && this.gest3.y0 - cy > 80) { // 三指上滑 → SAS（默认关）
        this.gest3.fired = true;
        input.sendSas(this.sid);
        this.opts.toast?.(t("mob.combo.sas"), "ok");
      }
    }
  }

  /** 单指拖动：直接=绝对移动（16ms 节流）；触控板=相对移动+加速度（§6.3）。 */
  handleSingleDrag(p, px, py, dx, dy) {
    const now = performance.now();
    if (this.touchMode === "direct") {
      if (p.lockHeld || !p.longFired) {
        if (now - this.moveThrottleAt >= 16) {
          this.moveThrottleAt = now;
          // E-1：拖动同样裁剪（手指划到留白区时旧实现会持续发负坐标 → 整段拖动无效）
          const c = this.toSessionSafe(px, py);
          if (c) {
            input.mouseMove(this.sid, c.x, c.y);
            p.dragMoved = true;
          }
        }
      }
    } else {
      // §6.3 长按后滑动 = 左键按住拖拽：进入拖拽的第一帧先在当前指针位置按下左键，
      // 之后每帧移动，抬起时统一 up（见 onPointerUp 的 tpDrag 分支）。
      if (p.tpHold && !p.tpDrag) {
        p.tpDrag = true;
        input.mouseMove(this.sid, Math.round(this.tp.x), Math.round(this.tp.y));
        input.mouseButton(this.sid, "left", true, Math.round(this.tp.x), Math.round(this.tp.y));
        console.error(`[mob] trackpad hold -> left DOWN @(${Math.round(this.tp.x)},${Math.round(this.tp.y)})`);
      }
      // 触控板：相对指针 + 分段加速度曲线（accelGain，灵敏度三档仍为乘数）
      const dt = Math.max(1, now - (p.tpLast?.t || now));
      const speed = Math.hypot(dx, dy) / dt;
      const factor = accelGain(speed) * SENS[this.trackpadSensIdx];
      const w = this.comp.info().width || this.opts.session.width || 1280;
      const hgt = this.comp.info().height || this.opts.session.height || 720;
      this.tp.x = Math.min(w - 1, Math.max(0, this.tp.x + dx * factor));
      this.tp.y = Math.min(hgt - 1, Math.max(0, this.tp.y + dy * factor));
      input.mouseMove(this.sid, Math.round(this.tp.x), Math.round(this.tp.y));
      p.tpLast = { x: px, y: py, t: now };
      p.tpMoved = true;
      this.updateTpPointer(true); // §6.3 指针位置可视层跟随
    }
  }

  /* ---------------- 触控板指针指示点（§6.3 a） ---------------- */
  /** 会话坐标 → 视口坐标后定位指示点；show=false 时按 1.5s 淡出。 */
  updateTpPointer(show) {
    if (!this.tpDot) return;
    // 仅触控板模式显示（直接触控是绝对映射，指针无独立意义）
    if (this.touchMode !== "trackpad") { this.tpDot.classList.add("m-hidden"); return; }
    const vx = this.tp.x * this.view.scale + this.view.ox;
    const vy = this.tp.y * this.view.scale + this.view.oy;
    this.tpDot.style.transform = `translate(${Math.round(vx)}px, ${Math.round(vy)}px)`;
    this.tpDot.classList.remove("fade");
    clearTimeout(this.tpFadeTimer);
    if (show) { this.tpDot.classList.remove("m-hidden"); return; }
    // 松手后 1.5s 淡出（§6.3 a）
    this.tpFadeTimer = setTimeout(() => {
      if (this.destroyed) return;
      this.tpDot.classList.add("fade");
      this.tpFadeTimer = setTimeout(() => this.tpDot.classList.add("m-hidden"), 220);
    }, TP_FADE_MS);
  }

  /** 点按闪光：触控板点按时在指针位置短暂亮一下指示点（无位移也给出反馈）。 */
  flashTpPointer() {
    if (this.touchMode !== "trackpad") return;
    this.updateTpPointer(true);
    this.updateTpPointer(false);
  }

  /**
   * P1-4：双指点按否决判定——任一参与手势的指针从自身按下点位移 ≥10px
   * （滚动/捏合/平移都表现为指位移）才置 twoTap=false；亚像素抖动不误杀。
   */
  checkTwoTapDrift() {
    const g = this.gest;
    if (!g || !g.twoTap) return;
    for (const q of this.pointers.values()) {
      if (Math.hypot(q.x - q.x0, q.y - q.y0) >= 10) { g.twoTap = false; return; }
    }
  }

  /**
   * 双指手势（判定规则见文件头注释）：
   * scale==1 → 中心位移驱动滚轮（60px 一格 ±120）；
   * scale>1 → 距离比驱动捏合缩放（围绕双指中心）+ 中心位移平移。
   */
  handleTwoPointerMove() {
    const arr = [...this.pointers.values()];
    if (arr.length < 2) return;
    const [a, b] = arr;
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    const g = this.gest;
    if (!g) return;
    // P1-4：twoTap 不再被任意 pointermove 无条件否决，只认真实位移
    this.checkTwoTapDrift();

    if (this.view.scale <= 1.001 && this.touchMode === "direct") {
      // 滚轮：累计中心位移，每 60px 发一格
      g.wheelAcc += cy - g.c0.y;
      g.wheelAccX += cx - g.c0.x;
      g.c0 = { x: cx, y: cy };
      while (Math.abs(g.wheelAcc) >= 60) {
        const dir = g.wheelAcc > 0 ? 1 : -1;
        input.wheel(this.sid, dir * 120);
        g.wheelAcc -= dir * 60;
      }
      while (Math.abs(g.wheelAccX) >= 60) {
        const dir = g.wheelAccX > 0 ? 1 : -1;
        input.wheelHorizontal(this.sid, dir * 120);
        g.wheelAccX -= dir * 60;
      }
      return;
    }
    if (this.view.scale <= 1.001 && this.touchMode === "trackpad") {
      // 触控板模式双指滑动也=滚轮（§6.3）
      g.wheelAcc += cy - g.c0.y;
      g.c0 = { x: cx, y: cy };
      while (Math.abs(g.wheelAcc) >= 60) {
        const dir = g.wheelAcc > 0 ? 1 : -1;
        input.wheel(this.sid, dir * 120);
        g.wheelAcc -= dir * 60;
      }
      return;
    }
    // 捏合缩放 0.5~4×（以手势起点为焦点锚）+ 平移（中心位移）
    const ns = Math.min(4, Math.max(0.5, g.scale0 * (d / g.d0)));
    const dx = cx - g.c0.x, dy = cy - g.c0.y; // 双指中心位移 = 平移量
    // 焦点保持：手势起点 c0 视口坐标下的会话点，缩放前后都落在当前中心 c 下
    //   p = (c0 - view0.o) / scale0 ；  o' = c - p * ns
    this.view.scale = ns;
    this.view.ox = cx - ((g.c0.x - g.view0.ox) / g.scale0) * ns;
    this.view.oy = cy - ((g.c0.y - g.view0.oy) / g.scale0) * ns;
    void dx; void dy; // 平移已并入焦点式（o' 随 c 移动），保留变量仅为可读性
    this.clampView();
    this.comp.flush(this.viewWithSize());
  }

  onPointerUp(e, cancelled) {
    const { px, py } = this.localPos(e);
    const p = this.pointers.get(e.pointerId);
    console.error(`[mob] pointerup pointer=(${px},${py}) pointers=${this.pointers.size} mode=${this.touchMode} cancelled=${!!cancelled} known=${!!p}`);
    if (!p) return;
    e.preventDefault();
    clearTimeout(p.longTimer);
    this.pointers.delete(e.pointerId);

    if (p.lockHeld) {
      // E-1：抬起同样裁剪（按下与抬起必须落在同一屏幕范围内，否则 Rust 先拒 up）
      const c = this.toSessionSafe(p.x, p.y);
      if (c) input.mouseButton(this.sid, "left", false, c.x, c.y);
      p.lockHeld = false;
    }

    // §6.3 c：触控板长按裁决——移动过 = 左键拖拽结束（补 up）；
    // 未移动 = 右键单击（替代旧实现在长按瞬间直接发右键）。
    if (this.touchMode === "trackpad") {
      if (p.tpDrag) {
        input.mouseButton(this.sid, "left", false, Math.round(this.tp.x), Math.round(this.tp.y));
        console.error(`[mob] trackpad hold -> left UP @(${Math.round(this.tp.x)},${Math.round(this.tp.y)})`);
        p.tpDrag = false;
      } else if (p.tpHold && !cancelled) {
        console.error(`[mob] longpress(trackpad) no-move -> right click @(${Math.round(this.tp.x)},${Math.round(this.tp.y)})`);
        navigator.vibrate?.(30);
        this.sendClick("right", this.tp.x, this.tp.y);
      }
      p.tpHold = false;
      this.updateTpPointer(false); // 松手后 1.5s 淡出（§6.3 a）
    }

    const size = this.pointers.size;
    if (size === 0) {
      // P1-4：手势统一延迟到末指抬起结算（twoTap/滚动/捏合的最终语义在此判定）
      if (this.gest3) {
        if (!this.gest3.fired) { /* 未达位移：视为无操作 */ }
        this.gest3 = null;
        this.gest = null; // 三指手势随末指抬起一并结算，防 gest 残留吞掉后续单指 tap
        return;
      }
      if (this.gest) {
        const g = this.gest;
        this.gest = null;
        // 双指点按（两指 tap 间隔内、无滚动无捏合位移）= 右键 + 震动（§6.2/§6.3）
        const dt = performance.now() - g.t0;
        if (g.twoTap && dt < 220) {
          navigator.vibrate?.(30);
          const s = this.touchMode === "trackpad"
            ? { x: this.tp.x, y: this.tp.y }
            : this.toSession(g.c0.x, g.c0.y);
          console.error(`[mob] two-finger tap -> right click remote=(${Math.round(s.x)},${Math.round(s.y)})`);
          this.sendClick("right", s.x, s.y);
        } else {
          this.saveView(); // 缩放/平移持久化（会话独立，§6.2）
        }
        return;
      }
      // 单指 tap（直接/触控板共用：≤150ms 且位移 <10px，§6.2）
      const dt = performance.now() - p.t0;
      if (!cancelled && !p.moved && !p.longFired && !p.gestureUsed && dt <= 150) {
        this.handleTap(p);
      }
      return;
    }
    // P1-4：2→1 / 3→2 抬指不再提前清手势或强置 moved=true——剩余指针并入当前
    // 手势（gestureUsed 防其触发单指 drag/tap），末指抬起时统一结算
    for (const q of this.pointers.values()) {
      q.gestureUsed = true;
      clearTimeout(q.longTimer);
    }
  }

  /** 单击 / 双击（§6.2：双击 = 左键双击）。 */
  handleTap(p) {
    const now = performance.now();
    const isDouble = now - this.lastTapAt <= 300 &&
      Math.hypot(p.x0 - this.lastTapX, p.y0 - this.lastTapY) <= 40;
    this.lastTapAt = isDouble ? 0 : now;
    this.lastTapX = p.x0; this.lastTapY = p.y0;

    let s;
    if (this.touchMode === "trackpad") {
      s = { x: this.tp.x, y: this.tp.y }; // 触控板点按作用于虚拟指针位置
      this.flashTpPointer();              // §6.3 a：点按也闪一下指示点
    } else {
      s = this.toSession(p.x0, p.y0);
    }
    console.error(`[mob] tap -> left click remote=(${Math.round(s.x)},${Math.round(s.y)}) double=${isDouble} mode=${this.touchMode}`);
    if (isDouble) {
      this.sendClick("left", s.x, s.y);
      this.sendClick("left", s.x, s.y);
    } else {
      this.sendClick("left", s.x, s.y);
    }
    // 点画布同时唤出控件（§3「点按画布空白处唤出」——不阻塞远端点击）
    this.showChrome();
  }

  /**
   * 点击序列：move → down → up（远端光标先到位再点击，与桌面 rdp-view.js:631-654 一致）。
   * E-1：所有点击（单指 tap / 双击 / 长按右键 / 双指 tap）都从这里出口，因此裁剪只做一处；
   * 越界坐标由 clampRemote 夹到屏幕边缘，NaN/分辨率未知则整串丢帧（不发出半套 down/up）。
   */
  sendClick(button, sx, sy) {
    const c = this.clampRemote(sx, sy);
    if (!c) {
      console.error(`[mob] drop click button=${button} raw=(${Math.round(sx)},${Math.round(sy)})`);
      return;
    }
    input.mouseMove(this.sid, c.x, c.y);
    input.mouseButton(this.sid, button, true, c.x, c.y);
    input.mouseButton(this.sid, button, false, c.x, c.y);
  }

  /** 物理滚轮（桌面外接鼠标 / 触控板手势被浏览器透传时）。 */
  onNativeWheel(e) {
    e.preventDefault();
    // P1-5：与桌面 rdp-view.js:668-670 同款——浏览器 deltaY 正值向下，协议
    // delta 正值向上，取负转发；横向 deltaX 正值向右，方向一致不取负
    if (e.deltaY) input.wheel(this.sid, Math.max(-240, Math.min(240, -Math.round(e.deltaY))));
    if (e.deltaX) input.wheelHorizontal(this.sid, Math.round(e.deltaX));
  }

  /* ================= 远端事件 / 断开 ================= */
  onSessionEvent(e) {
    const payload = e.payload || {};
    if (payload.kind === "clipboard") {
      this.remoteClip = payload.text || "";
      this.opts.toast?.(t("mob.clip.readRemote") + " ✓", "ok");
    } else if (payload.kind === "disconnected") {
      this.disconnected = true;
      this.destroy();
      this.opts.onClosed?.(payload.reason || t("mob.err.disconnected"));
    }
  }

  confirmDisconnect() {
    this.showDialog(
      t("mob.dock.disconnect"),
      t("mob.session.confirmDisconnect"),
      [
        { label: t("mob.action.cancel") },
        {
          label: t("mob.action.confirm"), danger: true,
          action: async () => {
            try { await input.stopSession(this.sid); } catch { /* 已断开容错 */ }
            this.disconnected = true;
            this.destroy();
            this.opts.onClosed?.(null); // null = 主动断开（app 层显示成功 toast）
          },
        },
      ],
    );
  }

  /* ================= dock / 薄条行为 ================= */
  toggleTouchMode() {
    this.touchMode = this.touchMode === "direct" ? "trackpad" : "direct";
    LS_SET("mob.touch.mode", this.touchMode);
    this.opts.toast?.(this.touchMode === "direct" ? t("mob.touch.direct") : t("mob.touch.trackpad"));
    this.updateModeBtn();
    this.updateTpPointer(this.touchMode === "trackpad"); // §6.3 a：切模式同步指针层显隐
  }

  updateModeBtn() {
    this.modeBtn?.classList.toggle("on", this.touchMode === "trackpad");
  }

  /**
   * dock 名称气泡（§4.6①：dock 无文字标签 + 长按弹名称，规避 en/ko 词条长度差异）。
   * 位置按被长按的按钮 rect 计算，气泡挂在 root 上（不被 dock 的 overflow 裁剪）。
   */
  showDockTip(btnEl, key) {
    this.hideDockTip();
    const rootR = this.root.getBoundingClientRect();
    const r = btnEl.getBoundingClientRect();
    const tip = h("div", "m-dock-tip", t(key));
    tip.style.left = `${Math.round(r.left - rootR.left + r.width / 2)}px`;
    tip.style.top = `${Math.round(r.top - rootR.top - 8)}px`;
    this.root.appendChild(tip);
    this.dockTip = tip;
    // 兜底：按住超时仍未抬手时自动消失，避免气泡滞留（正常路径为 pointerup/leave）
    this.dockTipTimer = setTimeout(() => this.hideDockTip(), 2500);
  }

  hideDockTip() {
    clearTimeout(this.dockTipTimer);
    this.dockTip?.remove();
    this.dockTip = null;
  }

  /**
   * 工具抽屉（§6.2 新增项「边缘右滑唤出工具抽屉」的落地）。
   * 内容与 dock 七键同源：名字取 dock 同一批 mob.dock.* 词条，动作复用同一方法；
   * 👆 一项落到触控设置面板（模式/灵敏度/左键锁定/三指 SAS）。
   */
  showToolsDrawer() {
    const body = this.openSheet(t("mob.tab.tools"));
    const items = [
      ["⌨", "mob.dock.kbd", () => this.toggleKbbar()],
      ["⊞", "mob.dock.combo", () => this.showComboSheet()],
      ["📋", "mob.dock.clip", () => this.showClipSheet()],
      ["👆", "mob.dock.touch", () => this.showTouchSheet()],
      ["⛶", "mob.dock.fit", () => this.fitOrHundred()],
      ["📷", "mob.dock.screenshot", () => this.screenshot()],
      ["⏻", "mob.dock.disconnect", () => this.confirmDisconnect()],
    ];
    for (const [ico, key, action] of items) {
      const row = btn("m-sheet-item", undefined, () => {
        this.closeSheet();
        action();
      });
      row.appendChild(h("span", "m-sheet-ico", ico));
      row.appendChild(h("span", "auto-shrink", t(key)));
      body.appendChild(row);
    }
  }

  /** 适应屏幕 / 100% 切换（dock ⛶）。 */
  fitOrHundred() {
    if (this.view.scale !== 1) {
      this.view.scale = 1;
    } else {
      // 适应屏幕：fit = 视口/远程尺寸的适配比，直接作为缩放（clamp 0.5~4×）。
      // P1-3：旧实现 1/Math.min(fit,1) 在 fit<1（视口小于远程画面）时反向放大，
      // 且兜底强制 ≥2 导致"适应屏幕"永远不贴合
      const w = this.comp.info().width || this.opts.session.width || 1;
      const hgt = this.comp.info().height || this.opts.session.height || 1;
      const fit = Math.min((this.vwCss || 360) / w, (this.vhCss || 640) / hgt);
      this.view.scale = fit > 0 ? Math.min(4, Math.max(0.5, fit)) : 1;
    }
    this.saveView();
    this.showChrome();
  }

  /** 截图：离屏全分辨率画布 → save_canvas_screenshot（lib.rs:800，唯一截图命令）。 */
  async screenshot() {
    try {
      const data = this.comp.off.toDataURL("image/png");
      const path = await window.__TAURI__.core.invoke("save_canvas_screenshot", { pngBase64: data });
      this.opts.toast?.(`${t("mob.dock.screenshot")} ✓ ${path || ""}`, "ok");
    } catch (err) {
      // Android：后端落盘目录依赖 USERPROFILE（lib.rs:808），缺失时回退 temp 可能失败
      this.opts.toast?.(`${t("mob.dock.screenshot")}: ${err}`, "bad");
    }
  }

  /** 薄条/dock 3s 自动隐藏（§6.1；kbbar 打开时保持可见）。 */
  showChrome() {
    this.thinbar.classList.remove("hidden");
    this.dock.classList.remove("hidden");
    clearTimeout(this.chromeTimer);
    this.chromeTimer = setTimeout(() => {
      if (this.destroyed || this.kbbarOpen) return;
      this.thinbar.classList.add("hidden");
      this.dock.classList.add("hidden");
    }, 3000);
  }

  /* ================= 软键盘增强条（§6.4） ================= */
  buildKbbar() {
    const bar = h("div", "m-kbbar");
    // 第一行：粘滞修饰键（点亮=下次键入组合；双击=锁定）
    const row1 = h("div", "m-kbrow");
    this.stickyEls = {};
    for (const m of ["ctrl", "alt", "shift", "win"]) {
      const label = t(`mob.kbd.sticky.${m}`);
      const b = btn("m-kbkey", label, () => this.toggleSticky(m));
      b.dataset.mod = m;
      let lastTap = 0;
      b.addEventListener("pointerdown", (e) => {
        const now = performance.now();
        if (now - lastTap <= 300) { // 双击锁定
          if (this.locked.has(m)) this.locked.delete(m); else this.locked.add(m);
          this.renderSticky();
          e.preventDefault();
        }
        lastTap = now;
      });
      row1.appendChild(b);
      this.stickyEls[m] = b;
    }
    // IME 输入按钮（收系统键盘文本 → sendUnicode 降级通道）
    row1.appendChild(btn("m-kbkey grow", "⌨ " + t("mob.kbd.ime"), () => { // 词典待补 key
      this.imeInput.focus();
    }));
    bar.appendChild(row1);

    // 第二行：Esc/Tab/方向/Del/Home/End/F1~F12 横滑行
    const row2 = h("div", "m-kbrow");
    const sysKeys = [
      ["Esc", "Escape"], ["Tab", "Tab"],
      ["←", "ArrowLeft"], ["↑", "ArrowUp"], ["↓", "ArrowDown"], ["→", "ArrowRight"],
      ["Del", "Delete"], ["Home", "Home"], ["End", "End"],
      ["F1", "F1"], ["F2", "F2"], ["F3", "F3"], ["F4", "F4"], ["F5", "F5"],
      ["F6", "F6"], ["F7", "F7"], ["F8", "F8"], ["F9", "F9"], ["F10", "F10"],
      ["F11", "F11"], ["F12", "F12"],
    ];
    for (const [label, code] of sysKeys) {
      row2.appendChild(btn("m-kbkey", label, () => this.pressMainKey(code)));
    }
    bar.appendChild(row2);
    return bar;
  }

  toggleSticky(m) {
    if (this.locked.has(m)) { this.locked.delete(m); this.sticky.delete(m); }
    else if (this.sticky.has(m)) this.sticky.delete(m);
    else this.sticky.add(m);
    this.renderSticky();
  }

  renderSticky() {
    for (const m of Object.keys(this.stickyEls)) {
      const b = this.stickyEls[m];
      b.classList.toggle("lock", this.locked.has(m));
      b.classList.toggle("on", this.sticky.has(m) && !this.locked.has(m));
    }
  }

  /**
   * 主键按压：粘滞/锁定修饰键先行，发送后清除非锁定粘滞（§6.4）。
   *
   * P0 修复（§6.4「发送后自动熄灭」）：旧实现 `if (!this.locked.size) this.sticky.clear()`
   * 只在**没有任何锁定键**时才清空 sticky——只要存在一个锁定键，其它已点亮的粘滞键
   * 发送后仍保持点亮，下一次键入被再次叠加，真机表现为"莫名多出 Ctrl/Alt"。
   * 正确语义：发送后逐个熄灭**未锁定**的 sticky，locked 一律保留点亮（锁定的定义
   * 就是持续生效），因此这里逐项删除而不做整体判断。
   */
  async pressMainKey(code) {
    const mods = [...new Set([...this.locked, ...this.sticky])];
    const seq = mods.map((m) => MOD_VK[m]).concat([code]);
    await input.keyCombo(this.sid, seq);
    if (mods.includes("win")) await input.syncLeds(this.sid);
    for (const m of [...this.sticky]) if (!this.locked.has(m)) this.sticky.delete(m);
    this.renderSticky();
  }

  toggleKbbar() {
    this.kbbarOpen = !this.kbbarOpen;
    this.kbbar.classList.toggle("m-hidden", !this.kbbarOpen);
    this.dockBtnEls[0].classList.toggle("on", this.kbbarOpen);
    if (this.kbbarOpen) {
      clearTimeout(this.chromeTimer); // 键盘条打开时薄条/dock 不自动隐藏
    } else {
      this.imeInput.blur();
      this.showChrome();
    }
  }

  /**
   * IME 文本提交：仅组合结束/非组合 input 到达此处（P1-6，mount 内已过滤
   * isComposing）。后端 Unicode 通道 → sendUnicode（input.js），协商失败
   * 降级写远端剪贴板（Ctrl+V 提示）。空值早退 = compositionend 与其后
   * 补发 input 的双触发安全。
   */
  async onImeText() {
    const v = this.imeInput.value;
    this.imeInput.value = "";
    if (!v) return;
    const typed = await input.sendUnicode(this.sid, v);
    if (!typed) {
      // TODO(backend): session_input 增补 {type:"Unicode"} 直打通道后移除降级提示
      this.opts.toast?.(`${t("mob.clip.writeRemote")} ✓ (Ctrl+V)`, "ok");
    }
  }

  /* ================= 抽屉/对话框基元 ================= */
  closeSheet() {
    this.sheetMask?.remove();
    this.sheet?.remove();
    this.sheetMask = null;
    this.sheet = null;
  }

  openSheet(title) {
    this.closeSheet();
    const mask = h("div", "m-sheet-mask");
    mask.addEventListener("click", () => this.closeSheet());
    const sheet = h("div", "m-sheet");
    sheet.addEventListener("click", (e) => e.stopPropagation());
    sheet.appendChild(h("div", "m-sheet-handle"));
    sheet.appendChild(h("div", "m-sheet-title", title));
    const body = h("div", "m-sheet-body");
    sheet.appendChild(body);
    this.root.appendChild(mask);
    this.root.appendChild(sheet);
    this.sheetMask = mask;
    this.sheet = sheet;
    return body;
  }

  showDialog(title, body, actions) {
    const mask = h("div", "m-dialog-mask");
    const dlg = h("div", "m-dialog");
    dlg.appendChild(h("div", "m-dialog-title", title));
    dlg.appendChild(h("div", "m-dialog-body", body));
    const btns = h("div", "m-dialog-btns");
    for (const a of actions) {
      const b = btn(`m-btn${a.danger ? " danger" : ""}`, a.label, () => {
        mask.remove();
        a.action?.();
      });
      btns.appendChild(b);
    }
    dlg.appendChild(btns);
    mask.appendChild(dlg);
    this.root.appendChild(mask);
  }

  /* ================= 组合键面板（§6.5） ================= */
  showComboSheet() {
    const body = this.openSheet(t("mob.dock.combo"));
    // SAS 大按钮（安全诉求最高频，§6.5）
    body.appendChild(btn("m-sas-btn", t("mob.combo.sas"), async () => {
      await input.sendSas(this.sid);
      this.opts.toast?.(t("mob.combo.sas"), "ok");
      this.closeSheet();
    }));
    // Win 系列网格（VK 直通，见 VK 表）
    const grid = h("div", "m-combo-grid");
    const presets = [
      ["Win", () => input.sendWinKey(this.sid)],
      ["Win+D", ["Win+D"]], ["Win+E", ["Win+E"]],
      ["Win+R", ["Win+R"]], ["Win+L", ["Win+L"]],
      ["Alt+Tab", ["Alt+Tab"]], ["Ctrl+Shift+Esc", ["Ctrl+Shift+Esc"]],
    ];
    for (const [label, combo] of presets) {
      grid.appendChild(btn("m-combo-btn", label, async () => {
        if (Array.isArray(combo)) await input.keyCombo(this.sid, comboToVks(combo[0]));
        else combo();
        this.opts.toast?.(label + " ✓", "ok");
      }));
    }
    body.appendChild(grid);
    // 我的组合键（桌面 customCombos 同格式 [{name, keys}]，settings.js:732）
    body.appendChild(h("div", "m-section-hint", t("mob.combo.mine")));
    const mine = LS_GET("mob.combos", []);
    const grid2 = h("div", "m-combo-grid");
    for (const c of mine) {
      const b = btn("m-combo-btn", c.name + "\n" + c.keys, async () => {
        await input.keyCombo(this.sid, comboToVks(c.keys));
        this.opts.toast?.(c.name + " ✓", "ok");
      });
      // 长按删除
      let lt = 0;
      b.addEventListener("pointerdown", () => {
        lt = setTimeout(() => {
          LS_SET("mob.combos", mine.filter((x) => x !== c));
          this.opts.toast?.(t("mob.action.delete") + " ✓");
          this.showComboSheet();
        }, 600);
      });
      b.addEventListener("pointerup", () => clearTimeout(lt));
      b.addEventListener("pointerleave", () => clearTimeout(lt));
      grid2.appendChild(b);
    }
    body.appendChild(grid2);
    body.appendChild(btn("m-btn block", "＋ " + t("mob.combo.new"), () => this.showComboCaptureSheet()));
  }

  /** 自定义组合键录入（§6.5：虚拟按键点选，规避系统快捷键抑制）。 */
  showComboCaptureSheet() {
    const body = this.openSheet(t("mob.combo.new"));
    const picked = [];
    const row = h("div", "m-capture-row");
    const renderRow = () => {
      row.textContent = "";
      if (!picked.length) row.appendChild(h("span", "m-section-hint", "…"));
      for (const p of picked) row.appendChild(h("span", "m-capture-chip", p));
    };
    renderRow();
    body.appendChild(row);
    const grid = h("div", "m-combo-grid");
    const keys = ["Ctrl", "Alt", "Shift", "Win", "Del", "Tab", "Esc", "Enter",
      "A", "C", "V", "X", "L", "D", "E", "R", "F5"];
    for (const k of keys) {
      grid.appendChild(btn("m-combo-btn", k, () => {
        if (picked.length >= 4) return;
        picked.push(k);
        renderRow();
      }));
    }
    body.appendChild(grid);
    const nameInput = h("input", "m-input");
    nameInput.placeholder = t("mob.combo.mine");
    body.appendChild(nameInput);
    body.appendChild(btn("m-btn primary block", t("mob.action.save"), () => {
      const keysStr = picked.join("+");
      if (!keysStr) { this.closeSheet(); return; }
      const mine = LS_GET("mob.combos", []);
      mine.push({ name: nameInput.value.trim() || keysStr, keys: keysStr });
      LS_SET("mob.combos", mine);
      this.closeSheet();
      this.showComboSheet();
    }));
  }

  /* ================= 剪贴板面板（§6.6） ================= */
  showClipSheet() {
    const body = this.openSheet(t("mob.dock.clip"));
    const ta = h("textarea", "m-input");
    const row = h("div", "m-btn-row");
    row.appendChild(btn("m-btn", "⬇ " + t("mob.clip.readRemote"), () => {
      // 读远端 = 展示事件通道最近推送内容（rdp-session-<sid> kind=clipboard）
      if (!this.remoteClip) this.opts.toast?.(t("mob.clip.readRemote") + ": -", "");
      ta.value = this.remoteClip;
    }));
    row.appendChild(btn("m-btn primary", "⬆ " + t("mob.clip.writeRemote"), async () => {
      try {
        await input.setRemoteClipboard(this.sid, ta.value);
        this.opts.toast?.(t("mob.clip.writeRemote") + " ✓", "ok");
      } catch (err) {
        this.opts.toast?.(String(err), "bad");
      }
    }));
    body.appendChild(row);
    ta.rows = 5;
    ta.placeholder = t("mob.clip.preview.ph");
    ta.value = this.remoteClip;
    ta.style.marginTop = "10px";
    body.appendChild(ta);

    // ---- 文件上下行（§6.6 第三/第四入口，替换旧的文件传输占位注释）----
    // 契约（Rust 侧并行新增，本层只按契约调用）：
    //   session_clipboard_files_send(sessionId, paths) → FileContents 上行
    //   session_clipboard_files_poll(sessionId)        → { ok, files[], reason? } 下行
    const fileRow = h("div", "m-btn-row");
    fileRow.style.marginTop = "10px";
    // 上行：<input type="file" multiple> 选择本地文件后把路径交后端
    fileRow.appendChild(btn("m-btn", "📎 " + t("mob.clip.sendFiles"), () => this.pickLocalFiles()));
    // 下行：拉取远端正在复制的文件集合并列出文件名
    fileRow.appendChild(btn("m-btn", "⬇ " + t("mob.clip.recvFiles"), () => this.pollRemoteFiles()));
    body.appendChild(fileRow);
    // 落地目录提示（mob.clip.dirHint："远端文件将保存到下载/EasyRDP"）
    body.appendChild(h("div", "m-section-hint", t("mob.clip.dirHint")));
  }

  /** §6.6 上行：选择本地文件 → session_clipboard_files_send。 */
  pickLocalFiles() {
    const picker = h("input", "m-hidden");
    picker.type = "file";
    picker.multiple = true;
    picker.style.display = "none";
    picker.addEventListener("change", async () => {
      const list = Array.from(picker.files || []);
      picker.remove();
      if (!list.length) return;
      // WebView 对 <input type=file> 的 File 对象不保证暴露绝对路径：
      // 优先 file.path（Tauri 注入），退回 name（后端按 basename 处理/提示）。
      const paths = list.map((f) => f.path || f.webkitRelativePath || f.name).filter(Boolean);
      try {
        await window.__TAURI__.core.invoke("session_clipboard_files_send", { sessionId: this.sid, paths });
        this.opts.toast?.(`${t("mob.clip.sendFiles")} ✓ ${paths.length}`, "ok");
      } catch (err) {
        console.error(`[mob] files_send FAILED err=${err && (err.message || err)}`);
        this.opts.toast?.(`${t("mob.clip.fileFail")}: ${err && (err.message || err)}`, "bad");
      }
    });
    // 用户取消选择：移除临时 input，避免在 root 上累积
    picker.addEventListener("cancel", () => picker.remove());
    this.root.appendChild(picker);
    picker.click();
  }

  /** §6.6 下行：session_clipboard_files_poll → { ok, files[], reason? }。 */
  async pollRemoteFiles() {
    let res;
    try {
      res = await window.__TAURI__.core.invoke("session_clipboard_files_poll", { sessionId: this.sid });
    } catch (err) {
      console.error(`[mob] files_poll FAILED err=${err && (err.message || err)}`);
      this.opts.toast?.(`${t("mob.clip.fileFail")}: ${err && (err.message || err)}`, "bad");
      return;
    }
    const files = Array.isArray(res?.files) ? res.files : [];
    if (!res?.ok) {
      // reason → 词条：unsupported（远端未协商文件通道）/ 缺省走通用失败
      const key = String(res?.reason || "").toLowerCase().includes("unsupported")
        ? "mob.clip.fileUnsupported"
        : "mob.clip.fileFail";
      this.opts.toast?.(t(key), "bad");
      return;
    }
    if (!files.length) { this.opts.toast?.(t("mob.clip.noFiles"), ""); return; }
    this.opts.toast?.(t("mob.clip.fileRecvOk", { n: files.length }), "ok");
    // 列出文件名（只显示 basename，避免暴露远端完整路径）
    const body = this.sheet?.querySelector(".m-sheet-body");
    if (!body) return;
    const list = h("div", "m-clip-filelist");
    for (const f of files) {
      const name = String(f && (f.name || f.path) || "").split(/[\\/]/).pop();
      if (name) list.appendChild(h("div", "m-clip-file", name));
    }
    body.appendChild(list);
  }

  /* ================= 信息面板（薄条 ⋯） ================= */
  showInfoSheet() {
    const body = this.openSheet(t("mob.canvas.info")); // 词典待补 key（缺失回退 key 本身）
    const info = this.comp.info();
    // 网络时长：从会话建立（mount 时刻）起计时，格式 hh:mm:ss
    const uptime = Date.now() - this.sessionStartAt;
    // 累计流量：session_pull_frame 响应字节实测累加（图形帧下行）；
    // 若后端未回传字节（rxBytes=0 但已收帧），退化为「收帧数 × 平均帧字节」估算并标注
    const avgFrameBytes = 24 * 1024; // 640×360 JPEG 级平均帧，仅用于估算兜底
    const estimated = this.rxBytes <= 0 && this.rxFrames > 0;
    const trafficBytes = estimated ? this.rxFrames * avgFrameBytes : this.rxBytes;
    // fps 行的标签取自 mob.fps.badge（"{n} fps"）去掉占位符 → "fps"，保持四语一致；
    // 词典缺 key 时 t() 回退 key 本身，此时用通用单位 "fps" 兜底（非文案）
    const rawFpsLabel = t("mob.fps.badge", { n: "" }).trim();
    const fpsLabel = !rawFpsLabel || rawFpsLabel === "mob.fps.badge" ? "fps" : rawFpsLabel;
    const rows = [
      [t("mob.canvas.res"), `${info.width || this.opts.session.width} × ${info.height || this.opts.session.height}`],
      [t("mob.canvas.codec"), info.lastKind === 1 ? "BGRA delta" : info.lastKind === 0 ? "JPEG" : info.lastKind === 2 ? "BGRA full" : "-"],
      [t("mob.canvas.duration"), fmtDuration(uptime)],                 // 网络时长（从会话开始计时）
      [t("mob.canvas.traffic"), estimated ? `≈ ${fmtBytes(trafficBytes)}` : fmtBytes(trafficBytes)],
    ];
    for (const [k, v] of rows) {
      const line = h("div", "m-set-row");
      line.appendChild(h("span", "auto-shrink", k));
      line.appendChild(h("span", "m-set-val", v));
      body.appendChild(line);
    }
    // 引擎统计（保留原有 fps 实时值，归入「引擎统计」分区）
    body.appendChild(h("div", "m-section-hint", t("mob.canvas.infoStats")));
    const fpsLine = h("div", "m-set-row");
    fpsLine.appendChild(h("span", "auto-shrink", fpsLabel));
    fpsLine.appendChild(h("span", "m-set-val", t("mob.fps.badge", { n: this.fps })));
    body.appendChild(fpsLine);
    // 流量口径说明（估算时明确标注，避免误读为整机会话流量）
    body.appendChild(h("div", "m-section-hint", estimated ? t("mob.canvas.trafficHintEst") : t("mob.canvas.trafficHint")));
    body.appendChild(btn("m-btn block", t("mob.session.reconnect"), () => {
      this.closeSheet();
      this.opts.onReconnect?.();
    }));
  }

  /* ================= 触控设置面板（dock 👆 长按） ================= */
  showTouchSheet() {
    const body = this.openSheet(t("mob.dock.touch"));
    // 模式切换
    const row = h("div", "m-btn-row");
    for (const m of ["direct", "trackpad"]) {
      const b = btn("m-btn" + (this.touchMode === m ? " primary" : ""), t(`mob.touch.${m}`), () => {
        this.touchMode = m;
        LS_SET("mob.touch.mode", m);
        this.updateModeBtn();
        this.updateTpPointer(m === "trackpad"); // §6.3 a：切模式同步指针层显隐
        this.showTouchSheet();
      });
      row.appendChild(b);
    }
    body.appendChild(row);
    // 触控板灵敏度三档（§6.3；文案用 mob.set.pointerSens 低/中/高，替换原裸数字）
    body.appendChild(h("div", "m-section-hint", t("mob.set.pointerSens")));
    const sensRow = h("div", "m-btn-row");
    ["mob.set.pointerSens1", "mob.set.pointerSens2", "mob.set.pointerSens3"].forEach((labelKey, i) => {
      const b = btn("m-btn" + (this.trackpadSensIdx === i ? " primary" : ""), t(labelKey), () => {
        this.trackpadSensIdx = i;
        LS_SET("mob.trackpad.sens", i);
        this.showTouchSheet();
      });
      sensRow.appendChild(b);
    });
    body.appendChild(sensRow);
    // 左键锁定（§6.2 dock 开「左键锁定」= 按住拖拽）；文案走词条，去掉硬编码 " · Lock"
    const lockRow = h("div", "m-set-row");
    lockRow.appendChild(h("span", "auto-shrink", t("mob.touch.leftlock")));
    const sw = h("button", "m-switch" + (this.leftLock ? " on" : ""));
    sw.addEventListener("click", () => {
      this.leftLock = !this.leftLock;
      LS_SET("mob.touch.leftlock", this.leftLock);
      sw.classList.toggle("on", this.leftLock);
    });
    lockRow.appendChild(sw);
    body.appendChild(lockRow);
    // 三指上滑 SAS（默认关，§6.2 新增）；文案走词条，去掉硬编码 "3×↑ SAS"
    const sasRow = h("div", "m-set-row");
    sasRow.appendChild(h("span", "auto-shrink", t("mob.touch.sas3")));
    const sw2 = h("button", "m-switch" + (this.sas3 ? " on" : ""));
    sw2.addEventListener("click", () => {
      this.sas3 = !this.sas3;
      LS_SET("mob.touch.sas3", this.sas3);
      sw2.classList.toggle("on", this.sas3);
    });
    sasRow.appendChild(sw2);
    body.appendChild(sasRow);
  }

  /* ================= 销毁（退回会话页 / 断开 / 远端断开共用） ================= */
  destroy() {
    if (this.destroyed) return;
    // 先冻结帧率快照，再停表：canvas.fps 现在是**读时取自 source**（见 fps getter），
    // source 一 stop，stats().fps 会随滑动窗衰减成 0 → 卡片「离开画布后保留最后值」就丢了。
    // 因此这里在停表**之前**取一次真值存进 _fpsLast，随后把 source 置空（getter 走快照）。
    try { this.fps = this.fps || 0; } catch { /* 极端场景取不到即跳过 */ }
    this.destroyed = true;
    this.source?.stop();
    this.source = null;
    clearTimeout(this.chromeTimer);
    // 尺寸重试 rAF（D1 修复引入）必须显式取消，否则画布销毁后仍在跑空转
    if (this._rsTimer) { cancelAnimationFrame(this._rsTimer); this._rsTimer = 0; }
    // 合并重绘的 rAF/兜底定时器（D1 修法②引入）同样必须显式取消：
    // 否则销毁后仍会 flush 一次已解绑的 ctx，并在 GC 前占住整个离屏位图
    if (this._flushRaf) { cancelAnimationFrame(this._flushRaf); this._flushRaf = 0; }
    if (this._flushTimer) { clearTimeout(this._flushTimer); this._flushTimer = 0; }
    if (this._diagTimer) { clearTimeout(this._diagTimer); this._diagTimer = 0; }
    // 帧通道 watchdog 的 3s/6s/12s 三档定时器（首连 fps=0 修法引入）必须显式取消，
    // 否则画布销毁后仍会重建 FrameSource（对已关闭的 sid 反复 invoke）
    for (const t of (this._wdTimers || [])) clearTimeout(t);
    this._wdTimers = [];
    // fill% 采样的 rAF（浮层首行指标引入）同样要取消：否则销毁后仍可能 drawImage /
    // getImageData 一次已解绑的画布，并在 GC 前占住降采样小画布与浮层节点
    if (this._fillRaf) { cancelAnimationFrame(this._fillRaf); this._fillRaf = 0; }
    this._fillOff = null;
    this._diagBox = null;
    // dock 名称气泡 / 触控板指针淡出定时器同样需要显式清理
    clearTimeout(this.dockTipTimer);
    clearTimeout(this.tpFadeTimer);
    this.hideDockTip();
    // P1 修复：window 级监听必须显式解绑——root.remove() 只回收 stage 内的节点，
    // window 监听是长生命周期引用：每次进出画布残留一份 SessionCanvas 闭包
    //（含离屏画布与整幅位图），多会话切换后内存单调增长。
    try {
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("orientationchange", this._onResize);
    } catch { /* 极端环境无 window */ }
    // 手势挂起定时器（长按右键）不随 DOM 移除失效，需显式清理
    for (const p of this.pointers.values()) clearTimeout(p.longTimer);
    this.pointers.clear();
    this.gest = null;
    this.gest3 = null;
    try { this.unlisten?.(); } catch { /* 已分离 */ }
    this.root?.remove();
  }
}
