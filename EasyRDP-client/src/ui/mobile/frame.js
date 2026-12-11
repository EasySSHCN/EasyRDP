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
    // 首帧 / 分辨率变化：重建离屏（delta 帧带全尺寸声明）
    if (width !== this.w || height !== this.h) {
      this.w = width;
      this.h = height;
      this.off.width = width;
      this.off.height = height;
      this.dirty = { x: 0, y: 0, w: width, h: height };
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
    this._frames = 0;
    this._fps = 0;
    this._lastTick = performance.now();
    this._pending = null;
  }

  start() {
    console.error(`[mob] frameSource started sid=${this.sid} pullLoop=on`);
    const loop = async () => {
      if (this.stopped) return;
      try {
        const buf = await window.__TAURI__.core.invoke("session_pull_frame", { sessionId: this.sid });
        if (this.stopped) return;
        if (buf && buf.byteLength > 1) {
          this._frames++;
          // 真机排查打点：每 30 次 pull 打一条（bytes=响应字节数 frames=本次解析帧数，
          // 帧数由 onBuffer 返回值提供——canvas.onFrames 返回 parseFrames 结果长度）
          this._pullSeq = (this._pullSeq || 0) + 1;
          let applied = 0;
          try { applied = (await this.onBuffer(buf)) || 0; } catch (e) {
            console.error(`[mob] onBuffer FAILED sid=${this.sid} err=${e && (e.stack || e.message || e)}`);
          }
          if (this._pullSeq % 30 === 1) {
            console.error(`[mob] pull #${this._pullSeq} bytes=${buf.byteLength} frames=${applied}`);
          }
        }
      } catch (e) {
        // 会话不存在/已结束：停止拉帧（断开由事件层通知）
        console.error(`[mob] pull FAILED sid=${this.sid} err=${e && (e.message || e)}`);
        this.stopped = true;
        return;
      }
      const now = performance.now();
      if (now - this._lastTick >= 1000) {
        this._fps = this._frames;
        this._frames = 0;
        this._lastTick = now;
        this.onFps?.(this._fps);
      }
      // 有帧时立即下一轮（追帧），无帧时节流 33ms（≈30Hz，与桌面一致）
      this._pending = setTimeout(loop, this._fps > 0 ? 0 : 33);
    };
    loop();
  }

  stop() {
    this.stopped = true;
    if (this._pending) clearTimeout(this._pending);
  }
}
