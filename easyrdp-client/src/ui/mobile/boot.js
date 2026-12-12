// =========================================================================
// EasyRDP 移动端引导（Android 判定 → 挂载移动 UI 层；桌面完全零动作）
//
// 判定（任务规格）：matchMedia("(pointer:coarse)") 且 UA 含 "Android"。
//   - Android 真机 WebView：pointer:coarse ✓ + UA Android ✓
//   - 桌面 Windows WebView2：pointer:fine → 零动作
//   - 触屏 Windows 笔记本（coarse 潜在误判）：UA 无 Android → 零动作
//
// 挂载动作：
//   1. 注入 ui/mobile/mobile.css（桌面 style.css 保持不动，作用域隔离见 css 头注释）
//   2. body 加 "mobile-mode"（mobile.css 文件底部的桌面根节点隐藏规则随之生效）
//   3. 动态 import app.js 并挂载 #mob-root
//
// index.html 的 is-mobile class（HTML 头部 UA 打标）是纯 CSS 适配标记，与本
// 引导互不影响；桌面 main.js 仍在运行（隐藏 DOM 上绑定事件，用户不可见，
// 桌面路径零改动纪律）。
// =========================================================================

(async function () {
  try {
    const coarse = window.matchMedia && window.matchMedia("(pointer:coarse)").matches;
    const isAndroid = /Android/i.test(navigator.userAgent || "");
    if (!coarse || !isAndroid) return; // 桌面：完全零动作

    // 0) 真机诊断桥（R-20261211-003）：release 包没有 console 输出，canvas/页面
    //    的 [mob] 打点全看不见 → 把 console.error/warn 限流转发到 Rust debug_log，
    //    logcat 里以 `[frontend:mob]` 前缀可读（frontend_log 已是既有命令，零 Rust 改动）。
    try {
      const core = window.__TAURI__ && window.__TAURI__.core;
      if (core && typeof core.invoke === "function") {
        let budget = 400;
        const forward = (level, args) => {
          if (budget <= 0) return;
          budget -= 1;
          let line = "";
          try {
            line = Array.prototype.map.call(args, (a) => {
              if (typeof a === "string") return a;
              try { return JSON.stringify(a); } catch (e) { return String(a); }
            }).join(" ");
          } catch (e) { line = "(unserializable)"; }
          core.invoke("frontend_log", { sessionId: "mob", line: `[${level}] ${line}` }).catch(() => {});
        };
        // release 包 logcat/python 通道都不可靠时，把日志留在页面内（画布诊断浮层消费）
        window.__MOB_LOG__ = window.__MOB_LOG__ || [];
        const keep = (args) => {
          try {
            const line = Array.prototype.map.call(args, (a) => (typeof a === "string" ? a : String(a))).join(" ");
            window.__MOB_LOG__.push(line);
            if (window.__MOB_LOG__.length > 200) window.__MOB_LOG__.shift();
          } catch (e) { /* ignore */ }
        };
        const origErr = console.error.bind(console);
        const origWarn = console.warn.bind(console);
        console.error = function () { origErr.apply(null, arguments); keep(arguments); forward("E", arguments); };
        console.warn = function () { origWarn.apply(null, arguments); keep(arguments); forward("W", arguments); };
        window.__EASYRDP_LOG_BRIDGE__ = true;
      }
    } catch (e) { /* 桥不可用时不阻断引导 */ }

    // 1) 样式（动态 link：桌面环境不加载 mobile.css，零成本）
    //    先 tokens.generated.css（design-tokens.json 单源生成，方案 §8.3），再 mobile.css 消费
    if (!document.querySelector('link[data-mob-tokens]')) {
      const tl = document.createElement("link");
      tl.rel = "stylesheet";
      tl.href = "ui/mobile/tokens.generated.css?v=2026121102";
      tl.dataset.mobTokens = "1";
      document.head.appendChild(tl);
    }
    if (!document.querySelector('link[data-mob-css]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "ui/mobile/mobile.css?v=2026121102";
      link.dataset.mobCss = "1";
      document.head.appendChild(link);
    }

    // 2) 隐藏桌面根节点（mobile.css: body.mobile-mode > .titlebar/.layout）
    document.body.classList.add("mobile-mode");

    // 3) 挂载移动根（先占位防白屏，app.js mount() 内填充）
    const root = document.createElement("div");
    root.id = "mob-root";
    document.body.appendChild(root);

    const app = await import("./app.js?v=2026121104");
    await app.mount(root);
  } catch (err) {
    // 引导失败时把错误画在界面上（与 index.html:603 防呆条同风格，便于截图反馈）
    console.error("[mobile-boot]", err);
    const bar = document.createElement("div");
    bar.style.cssText =
      "position:fixed;inset:auto 0 0 0;max-height:45%;overflow:auto;z-index:99999;" +
      "background:#3a1a1a;color:#ffb4b4;font:12px/1.6 Consolas,monospace;padding:10px;white-space:pre-wrap;";
    bar.textContent = "EasyRDP 移动端启动失败：\n" + (err && (err.stack || err.message || String(err)));
    document.body.appendChild(bar);
  }
})();
