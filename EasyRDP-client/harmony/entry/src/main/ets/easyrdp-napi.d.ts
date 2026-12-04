declare module 'libeasyrdp_napi.so' {
  // napi-ohos 命名约定：Rust snake_case 导出为 camelCase
  // TSFN 消息协议（onEvent 回调 (err, msg) 的 msg）：
  //   "f:<base64 JPEG>|W=<w>|H=<h>|SEQ=<n>|SRC=jpeg|delta|TS=<ms>"  帧
  //   "s:closed:<原因>"   会话断开（含连接失败原因）
  //   "s:clip:<text>"     远端剪贴板文本
  //   "s:stats:frames=<n>|fps=<f>|deltaSend=<n>|avgSendMs=<ms>|up=<s>" 周期统计
  //   "s:error:<原因>"    泵级错误（编码失败等）
  const bridge: {
    version(): string;
    rdpSetLogDir(dir: string): void;
    rdpConnect(host: string, port: number, username: string, password: string,
      width: number, height: number,
      onEvent: (err: Error | null, msg: string) => void): number;
    rdpInputMouse(sessionId: number, x: number, y: number, button: string, action: string): void;
    rdpInputKey(sessionId: number, keyCode: string, down: boolean): void;
    /** P4UX-T1 Unicode 键入通道：文本按 UTF-16 码元 TS_UNICODE_KEYBOARD_EVENT 注入（中文） */
    rdpInputUnicode(sessionId: number, text: string): void;
    /** P4UX-T2b 剪贴板上行：手机剪贴板文本 → CLIPRDR 公告，远端 Ctrl+V 取 UTF-16LE */
    rdpSendClipboardText(sessionId: number, text: string): void;
    rdpDisconnect(sessionId: number): void;
  };
  export default bridge;
}
