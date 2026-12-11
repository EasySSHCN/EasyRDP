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
    this.view = saved && typeof saved.scale === "number"
      ? saved
      : { scale: 1, ox: 0, oy: 0 };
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
      ["⏻", "mob.dock.disconnect", () => this.confirmDisconnect()],     // 断开（二次确认）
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
    this.source = new FrameSource(this.sid, (buf) => this.onFrames(buf), (fps) => this.onFps(fps));
    this.source.start();
    return root;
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
    for (let i = 0; i < frames.length; i++) {
      if (i !== lastFullIdx && frames[i].kind === 0) continue;
      try { await this.comp.apply(frames[i]); } catch (e) {
        console.error(`[mob] frame apply FAILED kind=${frames[i].kind} err=${e && (e.message || e)}`);
      }
    }
    this.comp.flush(this.viewWithSize());
    // 真机排查打点：首帧（黑屏定位——首帧没来=pull/引擎问题，来了仍黑=绘制问题）
    if (!this._firstFrameLogged && frames.length) {
      this._firstFrameLogged = true;
      const f = frames[frames.length - 1];
      console.error(`[mob] first frame kind=${f.kind} ${f.width}x${f.height} canvas=${this.canvas.width}x${this.canvas.height}`);
    }
    // 首帧后触控板指针仍取会话中心
    if (!this._centered && this.comp.info().width) {
      this._centered = true;
      this.tp.x = this.comp.info().width / 2;
      this.tp.y = this.comp.info().height / 2;
    }
    return frames.length; // FrameSource 打点用（pull #N bytes=B frames=F）
  }

  onFps(fps) {
    this.fps = fps;
    if (this.fpsEl) this.fpsEl.textContent = t("mob.fps.badge", { n: fps }); // i18n：{n} fps（§4.6）
    this.fpsEl.style.display = this.showFps ? "" : "none";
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

  /** 视口坐标 → 会话坐标。 */
  toSession(px, py) {
    return { x: (px - this.view.ox) / this.view.scale, y: (py - this.view.oy) / this.view.scale };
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
        const s = this.toSession(px, py);
        input.mouseMove(this.sid, Math.round(s.x), Math.round(s.y));
        input.mouseButton(this.sid, "left", true, Math.round(s.x), Math.round(s.y));
        p.lockHeld = true;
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
          const s = this.toSession(px, py);
          input.mouseMove(this.sid, Math.round(s.x), Math.round(s.y));
          p.dragMoved = true;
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
      const s = this.toSession(p.x, p.y);
      input.mouseButton(this.sid, "left", false, Math.round(s.x), Math.round(s.y));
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

  /** 点击序列：move → down → up（远端光标先到位再点击，与桌面 rdp-view.js:631-654 一致）。 */
  sendClick(button, sx, sy) {
    const x = Math.round(sx), y = Math.round(sy);
    input.mouseMove(this.sid, x, y);
    input.mouseButton(this.sid, button, true, x, y);
    input.mouseButton(this.sid, button, false, x, y);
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
    this.destroyed = true;
    this.source?.stop();
    clearTimeout(this.chromeTimer);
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
