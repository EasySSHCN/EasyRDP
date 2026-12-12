// =========================================================================
// EasyRDP 移动端帧解码器（frame_wire 二进制协议）
//
// 协议权威源：easyrdp-client/src-tauri/src/session.rs build_frame_message
// （session.rs:560-592，全小端）：
//
//   u8  kind           0=JPEG 全帧 / 1=delta(BGRA 打包) / 2=raw BGRA 全帧
//   u32 width
//   u32 height
//   u32 seq
//   u16 rect_count
//   u32 payload_len
//   rects: rect_count × (u32 x, u32 y, u32 w, u32 h)   （kind=0/2 全帧时 n=0）
//   payload: payload_len 字节
//     kind=0 → JPEG 完整帧字节
//     kind=1 → 各矩形 BGRA 按序打包（矩形序 = rects 序，每矩形 w*h*4 字节）
//     kind=2 → 整帧 BGRA（w*h*4）
//
// 传输形态（session.rs:59-94 PULL 模式）：前端定时 invoke
// session_pull_frame(sessionId) 拉取 ArrayBuffer —— 后端把队列内全部帧
// 排空并**首尾拼接**返回；空队列返回 1 字节占位 0xFF（不可解析 → 返回 []）。
// 前端按 payload_len 迭代切分，保序解析（与桌面 rdp-view.js:364-392 同构）。
//
// kind=2 后端当前不产发（doc 仅列 0/1），解码器防御性支持（任务规格含 2）。
// =========================================================================

/**
 * 把一次 pull 响应切分为帧对象数组。
 * @param {ArrayBuffer} buf session_pull_frame 返回（可能含多帧拼接）
 * @returns {{kind:number,width:number,height:number,seq:number,
 *            rects:{x:number,y:number,w:number,h:number}[],
 *            payload:Uint8Array}[]}
 */
export function parseFrames(buf) {
  const frames = [];
  if (!buf || buf.byteLength <= 1) return frames; // 空响应 = 0xFF 占位（session.rs:79-83）
  const dv = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const total = buf.byteLength;
  let off = 0;
  // 帧头 = kind(1)+w(4)+h(4)+seq(4)+rect_count(2)+payload_len(4) = 19 字节
  while (off + 19 <= total) {
    const kind = dv.getUint8(off);
    const width = dv.getUint32(off + 1, true);
    const height = dv.getUint32(off + 5, true);
    const seq = dv.getUint32(off + 9, true);
    const rectCount = dv.getUint16(off + 13, true);
    const payloadLen = dv.getUint32(off + 15, true);
    const rectsStart = off + 19;
    const rectsBytes = rectCount * 16;
    const payloadStart = rectsStart + rectsBytes;
    if (payloadStart + payloadLen > total) break; // 防御：截断帧丢弃（与桌面 rdp-view.js:378 一致）
    const rects = [];
    for (let i = 0; i < rectCount; i++) {
      const ro = rectsStart + i * 16;
      rects.push({
        x: dv.getUint32(ro, true),
        y: dv.getUint32(ro + 4, true),
        w: dv.getUint32(ro + 8, true),
        h: dv.getUint32(ro + 12, true),
      });
    }
    frames.push({
      kind,
      width,
      height,
      seq,
      rects,
      payload: u8.subarray(payloadStart, payloadStart + payloadLen),
    });
    off = payloadStart + payloadLen;
  }
  return frames;
}

/** JPEG 全帧解码 → ImageBitmap（替代桌面 Blob URL + Image 路径，免 DOM Image）。 */
export async function decodeJpeg(payload) {
  const blob = new Blob([payload], { type: "image/jpeg" });
  return createImageBitmap(blob);
}

/**
 * BGRA → RGBA ImageData（BGRA 打包序，session.rs:558；
 * 通道交换与桌面 rdp-view.js:522-525 一致：R↔B，A 缺省补 255）。
 * @param {Uint8Array} payload 矩形/整帧 BGRA 字节
 * @param {number} w 矩形宽
 * @param {number} h 矩形高
 */
export function bgraToImageData(ctx, payload, w, h) {
  const n = w * h;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  // 防御：payload 不足时按可得字节处理（与桌面 rdp-view.js:516 截断语义一致）
  const lim = Math.min(n, Math.floor(payload.length / 4));
  for (let i = 0; i < lim; i++) {
    const o = i * 4;
    d[o] = payload[o + 2];     // R ← B
    d[o + 1] = payload[o + 1]; // G
    d[o + 2] = payload[o];     // B ← R
    d[o + 3] = payload[o + 3] || 255;
  }
  return img;
}

/**
 * 帧合成器：离屏画布持有会话全分辨率画面（w×h 由首帧定），
 * 增量帧先贴离屏，再按脏区把离屏内容搬运到可视画布（尊重缩放/平移变换）。
 *
 * 用法：
 *   const comp = new FrameCompositor(viewCtx);
 *   const ok = await comp.apply(frame);   // 逐帧（保序）
 *   comp.flush();                          // 一批帧处理完后搬运到可视画布
 *   const info = comp.info();              // {width,height} 会话分辨率
 */
export class FrameCompositor {
  /** @param {CanvasRenderingContext2D} viewCtx 可视画布 ctx */
  constructor(viewCtx) {
    this.viewCtx = viewCtx;
    this.off = document.createElement("canvas");
    this.offCtx = this.off.getContext("2d");
    this.w = 0;
    this.h = 0;
    this.dirty = null; // {x,y,w,h} 累积脏区（视口裁剪用，简化为包围盒）
    this.lastKind = -1;
  }

  /** 应用单帧。返回 false = 帧非法或解码失败（调用方继续下一帧）。 */
  async apply(frame) {
    const { kind, width, height } = frame;
    if (!width || !height) return false;
    // ---- 首帧 / 分辨率变化：重建离屏 ----
    // 真机现象：首进画布 10–20s 才铺满，中途亮度还会"回退"（4.18%→3.30%）。
    // 根因：旧实现只要声明的 width/height 与当前离屏不同就**立刻重建离屏**，
    // 而重建 = 整块清黑，已累积的 tile 全丢；一旦引擎侧尺寸声明抖动
    // （多显示器/协商回退/单帧脏包），画面就会反复回退到只剩最后几块 tile。
    // 修法：全帧（kind=0/2）自带完整图像 → 立即重建；delta（kind=1）的尺寸
    // 声明必须连续两帧一致才认定真的换分辨率，单帧抖动按旧背板继续画（宁可裁掉
    // 边缘也不清屏）。
    if (width !== this.w || height !== this.h) {
      const isFull = kind === 0 || kind === 2;
      const confirmed = this._pSize && this._pSize.w === width && this._pSize.h === height;
      if (this.w === 0 || isFull || confirmed) {
        this._pSize = null;
        this.w = width;
        this.h = height;
        this.off.width = width;
        this.off.height = height;
        this.dirty = { x: 0, y: 0, w: width, h: height };
      } else {
        this._pSize = { w: width, h: height };
        if (!this._sizeJitterLogged) {
          this._sizeJitterLogged = true;
          console.error(`[mob] frame size jitter ${width}x${height} != ${this.w}x${this.h}（未清屏，等确认）`);
        }
      }
    }
    this.lastKind = kind;
    if (kind === 0) {
      // JPEG 全帧
      try {
        const bmp = await decodeJpeg(frame.payload);
        this.offCtx.drawImage(bmp, 0, 0, width, height);
        bmp.close?.();
      } catch {
        return false;
      }
      this.dirty = { x: 0, y: 0, w: width, h: height };
      return true;
    }
    if (kind === 2) {
      // raw BGRA 全帧（防御支持）
      this.offCtx.putImageData(bgraToImageData(this.offCtx, frame.payload, width, height), 0, 0);
      this.dirty = { x: 0, y: 0, w: width, h: height };
      return true;
    }
    if (kind === 1) {
      // delta：各矩形 BGRA 按序打包（矩形序 = rects 序）
      let off = 0;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const r of frame.rects) {
        const bytes = r.w * r.h * 4;
        if (off + bytes > frame.payload.length) break; // 防御：数据与矩形不符截断（桌面同款）
        const img = bgraToImageData(this.offCtx, frame.payload.subarray(off, off + bytes), r.w, r.h);
        this.offCtx.putImageData(img, r.x, r.y);
        off += bytes;
        if (r.x < minX) minX = r.x;
        if (r.y < minY) minY = r.y;
        if (r.x + r.w > maxX) maxX = r.x + r.w;
        if (r.y + r.h > maxY) maxY = r.y + r.h;
      }
      if (maxX > minX) {
        const d = this.dirty;
        if (!d) {
          this.dirty = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        } else {
          const x2 = Math.max(d.x + d.w, maxX), y2 = Math.max(d.y + d.h, maxY);
          d.x = Math.min(d.x, minX); d.y = Math.min(d.y, minY);
          d.w = x2 - d.x; d.h = y2 - d.y;
        }
      }
      return true;
    }
    return false; // 未知 kind
  }

  /**
   * 把离屏画面的当前视图（缩放 scale / 平移 ox,oy，视口为可视画布像素尺寸）
   * 搬运到可视画布。只绘制视口相交的源区域，避免 4K 离屏整帧重绘。
   */
  flush(view = { scale: 1, ox: 0, oy: 0, vw: 0, vh: 0 }) {
    const ctx = this.viewCtx;
    const { scale, ox, oy } = view;
    const vw = view.vw || this.viewCtx.canvas.width;
    const vh = view.vh || this.viewCtx.canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#000000"; // --rdp-stage 恒黑
    ctx.fillRect(0, 0, vw, vh);
    if (!this.w || !this.h) return;
    // 视口 → 源坐标裁剪
    const sx = Math.max(0, -ox / scale);
    const sy = Math.max(0, -oy / scale);
    const sw = Math.min(this.w - sx, vw / scale);
    const sh = Math.min(this.h - sy, vh / scale);
    if (sw <= 0 || sh <= 0) return;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.drawImage(this.off, sx, sy, sw, sh, sx, sy, sw, sh);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  /** 会话分辨率（首帧前为 0,0）。 */
  info() {
    return { width: this.w, height: this.h, lastKind: this.lastKind };
  }
}

/**
 * 帧源：rAF 节流的 PULL 循环 + fps 统计。
 * （PULL 模式，无需 Tauri Channel —— lead 侦察确认 session.rs:1288 传输重构）
 */
export class FrameSource {
  /**
   * @param {string} sessionId
   * @param {(buf:ArrayBuffer)=>Promise<void>} onBuffer 一次 pull 响应（多帧拼接）
   * @param {(fps:number)=>void} [onFps] 每秒回调
   */
  constructor(sessionId, onBuffer, onFps) {
    this.sid = sessionId;
    this.onBuffer = onBuffer;
    this.onFps = onFps;
    this.stopped = false;
    // ---- 统计（本实例自计；浮层与 watchdog 只读这里，不读全局日志/别的实例）----
    // 真机缺陷「首连 fps=0」（2026-12-12）：旧实现只有一个 _frames，既当
    // 「拉到非空响应次数」又当「帧数」，而且 fps 只在 loop() 的背压 return 之后
    // 结算 → 首连突发期队列常满，结算块永不执行，fps 永远是构造值 0。
    // 第一次改法：pulled（拉到次数）与 frames（解出并可合成的帧数）分开计数，
    // 结算交给独立的 _tick()。
    //
    // ★ 二次修正（R-20261212-002，真机 IT9-04/05 复现：12s 恒 `fps=0 pps=0 st=boot`，
    //   而 fill=25.7% 画面已上屏、pull# 仍从 29 涨到 31）——只把结算搬到 ticker 不够，
    //   真正的错在三处**语义**：
    //   ① `pps` 取「非空响应/s」：静态桌面时引擎帧槽基本只回 1 字节占位
    //      （session.rs:79-83「空 = 无新帧」）→ pps 恒 0，看着像"拉帧死了"，其实
    //      循环 30 次/秒在转；
    //   ② 状态机 `idle` 分支以 `pps>0` 为条件、`boot` 是兜底分支，而 `sincePull`
    //      只要循环活着就恒小 → 画面一静止，st 就从 ok **倒退回 boot** 永久卡住
    //      （离线打桩复现：t=1.5s st=ok → t=3.0s 起 st=boot 直到 12s，pull# 仍增长）；
    //   ③ fps/pps 都是「上一个 1s 结算窗口的整数」：帧落在别的窗口就是 0，且 ticker
    //      一旦被节流/异常打断读数就冻死——这就是"卡片 2fps、浮层 fps=0"同时成立的
    //      来源（两处不是两套实现，而是同一数值在不同时刻的快照）。
    //   本次改法：**滑动 1s 时间窗 + 读时自算**（_tryTimes/_dataTimes/_frameTimes），
    //   任何一次 stats() 都按调用时刻重算 → ticker 死活都不影响读数正确性；ticker 只
    //   负责每秒给薄条/卡片推一次 onFps。状态一律由「累计事实 + 新鲜度」判定：
    //   合成出过第一帧即 ok/idle，`boot` 被压到「启动 6s 内且从未出帧」，再往上
    //   是 `noframe`（拉取活着但 6s 没出过帧 = 真故障，可直接判 FAIL）。
    this._pulled = 0;      // 累计非空拉取次数 → 浮层 pull#N（本实例，不串台）
    this._frames = 0;      // 累计解出并可合成的帧数
    this._pulledWin = 0;   // （兼容保留）上一窗口内的非空拉取次数
    this._framesWin = 0;   // （兼容保留）上一窗口内的帧数
    this._fps = 0;         // 最近一次结算的 fps（兼容保留；真值由 stats() 现算）
    this._pps = 0;         // 最近一次结算的 pps（同上）
    this._idleWin = 0;     // 连续「有拉取但 0 帧」的窗口数（静态桌面判定）
    this._err = 0;         // 连续拉取失败次数
    this._t0 = 0;          // start() 时刻
    this._lastTick = 0;    // 结算节拍起点（start() 里置位，不在构造里）
    this._lastPullAt = 0;  // 最近一次**真正 invoke** 的时刻
    this._lastLoopAt = 0;  // 最近一次**循环迭代**的时刻（含背压早退）→ 拉帧活性看这个
    this._lastDataAt = 0;  // 最近一次拉到非空响应时刻
    this._firstFrameAt = 0;// 首次「合成成功 ≥1 帧」的时刻 → 状态机的分水岭
    this._ticker = null;   // 1Hz 节拍定时器（只推 onFps，与拉帧循环解耦）
    this._pending = null;
    // 滑动 1s 时间窗：元素是 performance.now() 毫秒，读时裁剪、读时求和
    this.STAT_WINDOW_MS = 1000;
    this._tryTimes = [];   // 每次 session_pull_frame 尝试
    this._dataTimes = [];  // 每次拉到非空响应
    this._frameTimes = []; // 每帧「合成成功」记一条（同一批 applied 帧记 applied 条）
    // ---- 拉帧/渲染解耦（R-20261211-003 D1 修法）----
    // 旧实现里 `await this.onBuffer(buf)` 直接坐在拉帧循环里：JPEG 解码、
    // 多 tile putImageData、整幅 flush 全部占用拉帧时间片 → 真机 pull 只有
    // ~9 次/秒（thinbar 9 fps 即此值）。而 Rust 帧槽容量仅 8
    // （session.rs:1475-1477 `if q.len() >= 8 { q.pop_front() }` 丢最旧帧），
    // RDP 首屏会给引擎**突发**几十上百个 delta 批 → 前端每秒只排空 9 批，
    // 其余 delta 被原生丢弃；delta 是增量语义（不重叠 rect），丢一帧 = 永久
    // 缺一块，只能等远端重绘补齐 → 这就是"铺满要 10–20s、只剩一小片"的来源。
    // 修法：拉起下一轮拉帧之后，再让渲染在后台 FIFO 协程里消费（顺序不变）。
    this._q = [];            // 待渲染的 pull 响应（ArrayBuffer，已保序）
    this._draining = false;
    this.maxBacklog = 4;     // 背压上限：渲染积压 4 批就暂缓拉帧（防内存膨胀）
    this._appliedFrames = 0; // 累计已渲染帧数（历史日志口径，保留）
  }

  start() {
    console.error(`[mob] frameSource started sid=${this.sid} pullLoop=on pipeline=on`);
    this._err = 0;
    this._t0 = performance.now();
    this._lastTick = this._t0;
    this._lastLoopAt = this._t0;   // 拉帧活性起点（stats().state=stall 的比较基准）
    this._firstFrameAt = 0;        // 重新启动 = 重新等首帧（watchdog 重建走这条）
    this._tryTimes.length = 0;
    this._dataTimes.length = 0;
    this._frameTimes.length = 0;
    // ★ 真机缺陷「首连 fps=0」根因 + A 修法（2026-12-12）
    //   现象：同一装机、同一 192.168.200.26:3389，**第 1 条会话**进画布浮层
    //     `fill=25.8% fps=0 size=1152x2376 scale=0.300 ox=0 oy=288 pull#31`，
    //     pull#31 说明拉帧在跑、fill 还在涨（渲染协程在画），唯 fps=0；
    //     第 2 条会话 `fps=21` 正常。
    //   根因：旧实现把 1Hz 统计写在 loop() 里，且位置在**背压 return 之后**
    //     （旧 278-281 背压 return / 旧 312-319 统计块）。首连时引擎给的是
    //     首屏突发（几十上百个 delta 批，见下方 D1 注释），渲染协程追不上 →
    //     `_q.length >= maxBacklog` 长期成立 → 每次迭代都在背压处 return，
    //     统计块永不执行 → this.fps 停在构造值 0，_pullSeq 也停在突发时
    //     达到的 31。所以是「统计被饿死」，不是「没有帧」：静态画面看不出、
    //     动态内容会定格时也无法从浮层分辨（LEAD 强调的用户可见危害）。
    //   改法：统计节拍独立成 250ms 定时器（窗口 1000ms，见 _tick），loop()
    //     只负责拉帧，两者不再互相阻塞。
    this._startTicker();
    const loop = async () => {
      if (this.stopped) return;
      // 拉帧活性打点：**每一轮迭代**都刷新（含下面的背压早退）。
      // 为什么不能只看 _lastPullAt：背压分支直接 return，压根不发 invoke；若拿
      // "上次 invoke 时刻"判活，密集帧 + 慢渲染时会被误判成 stall（真机首屏即此场景）。
      this._lastLoopAt = performance.now();
      // 背压：渲染积压到上限时暂缓拉帧（否则 JS 侧队列无限增长）。
      // 正常路径 backlog 恒为 0～1，等价满速拉帧；渲染一旦追上立即恢复。
      if (this._q.length >= this.maxBacklog) {
        this._pending = setTimeout(loop, 6);
        return;
      }
      let ok = true;
      let got = false;
      this._lastPullAt = performance.now();
      this._pushTime(this._tryTimes, this._lastPullAt); // pps 的分子：本次尝试
      try {
        const buf = await window.__TAURI__.core.invoke("session_pull_frame", { sessionId: this.sid });
        if (this.stopped) return;
        this._lastPullAt = performance.now();
        this._err = 0;
        if (buf && buf.byteLength > 1) {
          got = true;
          // pulled 与 frames 严格分开：这里只记「拉到非空响应」。
          // 尾部 1 字节 0xFF 占位（session.rs:79-83「空 = 无新帧」）不计数。
          this._pulled++;
          this._pulledWin++;
          this._lastDataAt = performance.now();
          this._pushTime(this._dataTimes, this._lastDataAt); // dps 的分子：本次有数据
          // ★ 只入队、不解析、不渲染——解析与绘制交给 _drain()，
          //   拉帧频率从此只受 IPC RTT 限制（真机预期 30~60 次/秒，旧实现 9 次/秒）。
          this._q.push(buf);
        }
      } catch (e) {
        // R-20261211-003 真机缺陷 D1 根因：首次连接时引擎帧通道尚未就绪，
        // 第一次 session_pull_frame 会抛错；旧实现据此**永久停表**（stopped=true），
        // 画布从此恒 0 fps、整屏黑（真机 F03 4s / F04 9s 实证）；而退出重进的
        // 新 FrameSource 在通道就绪后立即可拉帧（F06 桌面完整出画）。
        // 改为指数退避重试，仅连续失败 60 次才放弃；真正的断开由事件层通知。
        // 二次修正（首连 fps=0 同案）：旧「60 次即 stopped」是 D1 的残留自杀开关——
        // 首连窗口期恰好连续失败 60 次（≈50s）就会永久定格且浮层恒 fps=0，
        // 与 D1 长尾同源。改为**不停表**：退避封顶 1s 一直重试，是否真死由
        // canvas 侧 watchdog（stall ≥3s 重建 FrameSource）与断开事件判定，
        // 浮层 st=retry 可直读。
        ok = false;
        this._err = (this._err || 0) + 1;
        this._lastPullAt = performance.now();
        console.error(`[mob] pull FAILED #${this._err} sid=${this.sid} err=${e && (e.message || e)}`);
        if (this._err === 60) {
          console.error(`[mob] pull still failing 60x sid=${this.sid}（继续 1s 退避重试，不再永久停表）`);
        }
      }
      // 先把渲染协程踢起来（异步、不阻塞本循环）；无积压时不建协程
      if (this._q.length) this._kickDrain();
      // 有帧时立即下一轮（追帧），无帧时节流 33ms（≈30Hz，与桌面一致）；
      // 失败时退避 50ms→1s，等引擎帧通道就绪。
      const delay = ok ? (got ? 0 : 33) : Math.min(1000, 50 * this._err);
      this._pending = setTimeout(loop, delay);
    };
    loop();
  }

  /**
   * 独立统计节拍（250ms 轮询）。
   *
   * 职责已收窄：**只负责把 onFps 推给薄条/卡片**，不再承担任何"结算"。
   * 为什么：旧实现在这里 `_fps=_framesWin; _pps=_pulledWin; _framesWin=0;`——
   * 读数正确性完全押在"这个定时器每秒准点到"上；它一旦被 WebView 节流、被长任务
   * 顶掉或被自己的异常打断，浮层就永久停在最后一组旧值（真机 12s 不动即此形态）。
   * 现在 fps/pps 由 stats() 按调用时刻从滑动窗现算，ticker 死活只影响推送频率。
   * 另：`_tick` 整体包 try/catch 且**先排下一拍再结算**，单次异常不会断链。
   */
  _startTicker() {
    if (this._ticker) { clearTimeout(this._ticker); this._ticker = null; }
    const t = () => {
      if (this.stopped) return;
      this._ticker = setTimeout(t, 250);
      try { this._tick(performance.now()); } catch (e) {
        console.error(`[mob] tick FAILED sid=${this.sid} err=${e && (e.message || e)}`);
      }
    };
    this._ticker = setTimeout(t, 250);
  }

  /**
   * 每秒一次的推送节拍（1Hz）。
   * 结算口径：
   *   fps = 近 STAT_WINDOW_MS 内「合成成功」的帧数（_frameTimes 窗内条数）
   *   pps = 近窗内**拉取尝试**次数（_tryTimes）—— 注意不再是非空响应数：
   *         静态桌面时引擎只回 1 字节占位，按"非空"计数会让健康循环显示 pps=0；
   *   dps = 近窗内**非空响应**次数（_dataTimes）—— 引擎到底有没有新帧看这个。
   * 三者分开后，浮层能一眼区分：拉帧死了（pps=0）/ 引擎无新帧（dps=0,fps=0）/
   * 帧到了但解不出（dps>0,fps=0）。
   */
  _tick(now) {
    if (this.stopped) return;
    if (!this._lastTick) { this._lastTick = now; return; }
    if (now - this._lastTick < this.STAT_WINDOW_MS) return;
    this._lastTick = now;
    const s = this.stats(now);       // 读时现算（滑动 1s 窗）
    this._fps = s.fps;               // 兼容字段：给旧打点用
    this._pps = s.pps;
    if (s.pps > 0 && s.fps === 0) this._idleWin++; else this._idleWin = 0;
    try {
      this.onFps?.(s.fps, s);
    } catch (e) {
      // onFps 抛错绝不能带崩统计/拉帧（旧实现在 loop() 里调用，一抛整条循环即死）
      console.error(`[mob] onFps FAILED sid=${this.sid} err=${e && (e.message || e)}`);
    }
  }

  /** 裁剪滑动窗并返回**窗内**条目数（读时自算，不依赖 ticker）。 */
  _prune(arr, now, win) {
    const cut = now - (win || this.STAT_WINDOW_MS);
    let i = 0;
    while (i < arr.length && arr[i] < cut) i++;
    if (i) arr.splice(0, i);
    return arr.length;
  }

  /** 记一条时间戳并顺带裁剪（长时间静止时数组也不会无界增长）。 */
  _pushTime(arr, now) {
    arr.push(now);
    return this._prune(arr, now, this.STAT_WINDOW_MS);
  }

  /**
   * 本实例自计统计（诊断浮层与 watchdog 的唯一数据源）。
   * 刻意不读 window.__MOB_LOG__：那是**全局**环缓冲，多会话并存时会取到别的
   * 实例的 `pull #N`，与本地 fps 拼在一行会自相矛盾。
   *
   * 状态机（R-20261212-002 二次修正，判定只用「累计事实 + 新鲜度」，不再用窗口计数）：
   *   stop    已停表
   *   retry   拉取连续失败（err>0），退避重试中
   *   stall   循环 2.5s 没迭代（真死了；背压早退也算迭代，不会误判）
   *   ok      近 1s 合成出过帧 —— **有帧即 ok，不等窗口结算**
   *   idle    出过帧但这一秒没有新帧 = 静态桌面（正常，不是故障）
   *   noframe  拉取活着、但启动 ≥6s 从未出过一帧 = 真故障，可直接判 FAIL
   *   boot    启动 6s 内的首窗口（唯一允许"什么都不怪"的窗口）
   * 关键点：`boot` 只能在**从未出帧且 <6s** 时出现，出过帧的实例永远不会退回 boot
   * （上一版 boot 是兜底分支，画面一静止就从 ok 倒退成 boot 并永久卡住）。
   */
  stats(nowMs) {
    const now = nowMs || performance.now();
    const win = this.STAT_WINDOW_MS;
    // 读时现算：即使 ticker 被节流/打断，这里仍是真值（这就是"统计与拉帧解耦"）
    const fps = this._prune(this._frameTimes, now, win); // 近窗合成帧数
    const pps = this._prune(this._tryTimes, now, win);   // 近窗拉取尝试数
    const dps = this._prune(this._dataTimes, now, win);  // 近窗非空响应数
    const sinceData = this._lastDataAt ? now - this._lastDataAt : -1;
    const sincePull = this._lastPullAt ? now - this._lastPullAt : -1;
    const sinceLoop = this._lastLoopAt ? now - this._lastLoopAt : -1;
    const sinceFrame = this._firstFrameAt ? now - this._firstFrameAt : -1;
    const ageMs = this._t0 ? Math.round(now - this._t0) : 0;
    let state;
    if (this.stopped) state = "stop";
    else if (this._err > 0) state = "retry";
    else if (sinceLoop > 2500) state = "stall";
    else if (fps > 0) state = "ok";
    else if (this._firstFrameAt) state = "idle";
    else if (ageMs >= 6000) state = "noframe";
    else state = "boot";
    return {
      sid: this.sid,
      pullSeq: this._pulled,
      pulled: this._pulled,
      frames: this._frames,
      fps,
      pps,
      dps,
      err: this._err || 0,
      idleWin: this._idleWin || 0,
      state,
      windowMs: win,
      ageMs,                                   // 启动以来（up=）
      upMs: ageMs,
      sinceFirstFrameMs: sinceFrame < 0 ? -1 : Math.round(sinceFrame), // age= 首帧以来
      sinceDataMs: sinceData < 0 ? -1 : Math.round(sinceData),
      sincePullMs: sincePull < 0 ? -1 : Math.round(sincePull),
      sinceLoopMs: sinceLoop < 0 ? -1 : Math.round(sinceLoop),
    };
  }

  /** 渲染协程：单实例、严格 FIFO，保证帧序与拉取序一致。 */
  _kickDrain() {
    if (this._draining || this.stopped) return;
    this._draining = true;
    (async () => {
      try {
        while (this._q.length && !this.stopped) {
          const buf = this._q.shift();
          let applied = 0;
          try { applied = (await this.onBuffer(buf)) || 0; } catch (e) {
            console.error(`[mob] onBuffer FAILED sid=${this.sid} err=${e && (e.stack || e.message || e)}`);
          }
          this._appliedFrames += applied;
          this._frames += applied;      // 累计帧数（浮层 frames= 的直接来源）
          this._framesWin += applied;   // （兼容保留）上一窗口帧数
          // ★ 有帧即记账：首帧落地的**同一个 tick** 就能被 stats() 读到，
          //   状态随之 ok —— 不再等 1s 窗口结算（旧实现在首连突发/静态屏时
          //   永远等不到结算，浮层才恒 fps=0 st=boot）。
          if (applied > 0) {
            const tNow = performance.now();
            if (!this._firstFrameAt) this._firstFrameAt = tNow; // age= 的零点
            for (let k = 0; k < applied; k++) this._frameTimes.push(tNow);
            this._prune(this._frameTimes, tNow, this.STAT_WINDOW_MS);
          }
          // 真机排查打点：每 30 次非空响应打一条（bytes=响应字节数 applied=本次真正合成
          // 成功的帧数（来自 onBuffer 返回值，canvas.onFrames 返回"合成成功"数）；
          // backlog=渲染队列长度，total=累计合成帧数）
          if (this._pulled % 30 === 1) {
            console.error(`[mob] pull #${this._pulled} bytes=${buf.byteLength} applied=${applied} backlog=${this._q.length} total=${this._appliedFrames}`);
          }
        }
      } finally {
        this._draining = false;
        // 竞态兜底：排空收尾瞬间新数据可能刚入队
        if (this._q.length && !this.stopped) this._kickDrain();
      }
    })();
  }

  stop() {
    this.stopped = true;
    if (this._pending) clearTimeout(this._pending);
    if (this._ticker) { clearTimeout(this._ticker); this._ticker = null; }
    if (this._q) this._q.length = 0; // 丢未渲染积压，避免停表后协程继续画
  }
}
