// =========================================================================
// EasyRDP 移动端输入接口层（Android / Tauri 2）
//
// 封装第一步侦察确认的真实后端通道（easyrdp-client/src-tauri/src/session.rs）：
//   - session_input(sessionId, input)  —— input 为 serde tag="type" 的
//     InputPayload（session.rs:182-196）：
//       { type:"MouseMove",      x, y }                    // u32 绝对坐标
//       { type:"MouseButton",    button, down, x, y }      // button: "left"|"right"
//       { type:"Wheel",          delta }                   // i32，一格 120
//       { type:"WheelHorizontal",delta }
//       { type:"Key",            code, down }              // code = W3C e.code
//                                                          // 或 "VK:0xNN" 直通
//                                                          //（session.rs:1100-1105）
//   - send_win_key(sessionId)        —— Win 键（MetaLeft down→100ms→up）
//   - sync_keyboard_leds(sessionId)  —— LED 同步（keydown CapsLock 等后调用）
//   - session_clipboard_set(sessionId, text) —— 写远端剪贴板
//   - session_stop(sessionId)        —— 断开
//
// ⚠ 后端缺口（对接点，见交付报告）：
//   - Unicode/IME 文本：已接通。sendUnicode() 经 session_input
//     { type:"Unicode", text } → InputPayload::Unicode（session.rs）→ 引擎
//     RdpSession::send_unicode_text（TS_UNICODE_KEYBOARD_EVENT 逐 UTF-16
//     码元注入）；远端协商 UnicodeInput 为假时后端报错，前端降级写远端
//     剪贴板提示 Ctrl+V（返回 false）。
//   - SAS：已接通。sendSas() 经 session_input { type:"Sas" } → 后端
//     InputPayload::Sas → InputEvent::Sas 直达引擎（session.rs forward_input），
//     引擎按 MS-RDPBCGR 扩展扫描码序列发送、由远端 TermSrv 服务端合成 SAS；
//     通道调用失败时回退 VK 直通序列（VK:0x1D / 0x38 / 0x2E）保底。
//
// 所有 invoke 命令名均出现在 lib.rs:1889-1952 generate_handler! 清单中。
// =========================================================================

/** 底层 invoke 封装：与桌面 main.js 同款 window.__TAURI__.core.invoke。 */
async function rawInvoke(cmd, args) {
  return window.__TAURI__.core.invoke(cmd, args);
}

/** 鼠标移动（会话坐标系绝对坐标）。 */
export function mouseMove(sid, x, y) {
  return rawInvoke("session_input", { sessionId: sid, input: { type: "MouseMove", x, y } });
}

/** 鼠标按键。button ∈ "left" | "right"（后端字符串透传）。 */
export function mouseButton(sid, button, down, x, y) {
  // 真机排查打点（error 级才进 logcat Console 通道）
  console.error(`[mob] sendMouseButton button=${button} ${down ? "down" : "up"} @(${Math.round(x)},${Math.round(y)})`);
  return rawInvoke("session_input", {
    sessionId: sid,
    input: { type: "MouseButton", button, down, x, y },
  }).catch((err) => {
    console.error(`[mob] sendMouseButton FAILED button=${button} err=${err && (err.message || err)}`);
    throw err; // 语义不变：失败继续向上抛
  });
}

/** 垂直滚轮：delta 正值向下滚动一格（一格 = ±120，与桌面 rdp-view.js:670 一致）。 */
export function wheel(sid, delta) {
  return rawInvoke("session_input", { sessionId: sid, input: { type: "Wheel", delta: Math.round(delta) } });
}

/** 水平滚轮：delta 正值向右。 */
export function wheelHorizontal(sid, delta) {
  return rawInvoke("session_input", { sessionId: sid, input: { type: "WheelHorizontal", delta: Math.round(delta) } });
}

/**
 * 单键：code 传 W3C KeyboardEvent.code（走 vk_from_code 映射）或
 * "VK:0xNN" 直通（session.rs forward_input 两条路径均支持）。
 * 静默失败容忍：后端对未识别按键返回 Ok（忽略）。
 */
export function key(sid, code, down) {
  return rawInvoke("session_input", { sessionId: sid, input: { type: "Key", code, down } });
}

/**
 * 组合键：codes 顺序按下 → 逆序抬起（末键先行）。
 * 修饰键在前、主键在后由调用方保证。失败不抛（画布层自行 toast）。
 */
export async function keyCombo(sid, codes) {
  try {
    for (const c of codes) await key(sid, c, true);
    if (codes.length) await key(sid, codes[codes.length - 1], false);
    for (let i = codes.length - 2; i >= 0; i--) await key(sid, codes[i], false);
  } catch { /* 后端会话可能已断开 */ }
}

/** Win 键独立按压（后端 send_win_key：MetaLeft down→100ms→up，session.rs:1174）。 */
export function sendWinKey(sid) {
  return rawInvoke("send_win_key", { sessionId: sid });
}

/** 键盘 LED 同步（keydown CapsLock/NumLock 后调用，与桌面 rdp-view.js:689 一致）。 */
export function syncLeds(sid) {
  return rawInvoke("sync_keyboard_leds", { sessionId: sid }).catch(() => {});
}

/**
 * SAS（Ctrl+Alt+Del）：后端 InputPayload::Sas → InputEvent::Sas 直达引擎
 * （session.rs forward_input；引擎按 MS-RDPBCGR 扩展扫描码序列发送，
 * TermSrv 服务端合成 SAS）。失败时回退 VK 直通序列保底。
 */
export async function sendSas(sid) {
  try {
    await rawInvoke("session_input", { sessionId: sid, input: { type: "Sas" } });
  } catch {
    await keyCombo(sid, ["VK:0x1D", "VK:0x38", "VK:0x2E"]);
  }
}

/**
 * Unicode/IME 文本（后端通道已接通）：InputPayload::Unicode（session.rs）
 * → 引擎 RdpSession::send_unicode_text（ffi.rs，TS_UNICODE_KEYBOARD_EVENT
 * 逐 UTF-16 码元 down/up 成对注入）。远端能力协商 UnicodeInput 为假时
 * 后端返回明确错误——此处回退降级：写远端剪贴板提示 Ctrl+V，返回 false。
 */
export async function sendUnicode(sid, text) {
  if (!text) return true;
  try {
    await rawInvoke("session_input", { sessionId: sid, input: { type: "Unicode", text } });
    return true;
  } catch {
    try { await setRemoteClipboard(sid, text); } catch { /* 写剪贴板也失败则静默 */ }
    return false;
  }
}

/** 写远端剪贴板（session_clipboard_set，session.rs:1256）。 */
export function setRemoteClipboard(sid, text) {
  return rawInvoke("session_clipboard_set", { sessionId: sid, text });
}

/** 断开会话（session_stop，session.rs:1230）。调用方先走 UI 二次确认。 */
export function stopSession(sid) {
  return rawInvoke("session_stop", { sessionId: sid });
}

/** 活跃会话 id 列表（session_active_ids，session.rs:1250）。 */
export function activeSessionIds() {
  return rawInvoke("session_active_ids", {});
}

/** 前端日志（session/frontend_log，诊断对齐桌面 rdp-view.js:718）。 */
export function frontendLog(sid, line) {
  return rawInvoke("frontend_log", { sessionId: sid, line }).catch(() => {});
}
