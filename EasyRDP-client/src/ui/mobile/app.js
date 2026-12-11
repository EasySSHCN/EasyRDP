// =========================================================================
// EasyRDP 移动端应用骨架（Android / Tauri 2，方案 §3/§5）
//
// 结构：
//   - 4 Tab（连接 M1 / 会话 M3 / 工具 M6 入口 / 我的 M7，角标=活跃会话数）
//   - 栈式路由（pushPage/popPage）+ Android 返回键 history state 法
//     （画布内返回：先收抽屉 → 退回会话页，会话保活，永不直接断开，§3 规则）
//   - 页面：M1 连接中心 / M2 表单 / M10 进度 / 画布（canvas.js）/ M3 / M6 / M7
//   - 语言：localStorage mob.lang → navigator.language ∈ 四语 → zh-CN（§4.6）
//   - 主题：深/浅/跟随系统 + a1/a2/a3 强调色 → documentElement.dataset.theme /
//     data-theme-accent（与桌面 settings.js:108 同机制同构；持久化 mob.*）
//
// 只调用侦察确认存在的命令（lib.rs:1901-1971 注册表 + session.rs/snapshot.rs）；
// 后端暂缺的命令走 callOpt 探测 + 明确降级，缺口清单见交付报告（不伪造成功）。
// 已接线（方案 §5）：M6 导入/导出/灾备包、M5 模板库、M2 网关/敲门/高级真表单、
// M3 快照+时长+帧率+断线置灰+4 会话上限、M1 卡片七项菜单、M9 OTP/NLA 补填、
// M10 真实阶段时间戳+错误分类+日志、M7 生物闸门/蜂窝提醒/默认分辨率/Git 同步、
// 系统分享（easyrdp:openUrl / easyrdp:openFile + 冷启动 mobile_share_take）。
// =========================================================================

import { t, initI18n, setLang, getLang, SUPPORTED_LANGS } from "../i18n.js?v=2026111602"; // 与桌面同 URL 规格（i18n 单实例）
import { SessionCanvas } from "./canvas.js";
import * as input from "./input.js";

const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);

/* ---------------- 本地存储助手（移动独立命名空间） ---------------- */
const LS_GET = (k, d) => {
  try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; }
};
const LS_SET = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 忽略 */ } };
const LS_STR = (k, d) => { const v = LS_GET(k, d); return typeof v === "string" ? v : d; };

/* ---------------- 后端能力探测 / 缺口降级（方案 §5 M6、P2） ----------------
 * 导入导出相关后端命令已在 src-tauri/src/mobile_export.rs 实现
 * （mobile_import_stage / mobile_export_payload / mobile_export_dir /
 *  import_dr_package / mobile_credential_read）。此处仍保留 callOpt 探测：
 * 老版本安装包 / 命令被 ACL 拒绝时按「明确降级」继续（提示需要哪条命令），
 * 绝不伪造成功。先调命令、失败或缺参才降级——见下方各调用点。 */
const capGaps = new Map(); // cmd -> 首次错误信息（去重，避免刷屏）
function isMissingCommand(err) {
  const s = String(err == null ? "" : err);
  return /not found|unknown command|not allowed by ACL|does not exist/i.test(s);
}
/** 调用命令：{ok,value} / {ok:false,missing:true} / {ok:false,error}（不改后端语义）。 */
async function callOpt(cmd, args) {
  try {
    return { ok: true, value: await invoke(cmd, args) };
  } catch (err) {
    const missing = isMissingCommand(err);
    if (missing) capGaps.set(cmd, String(err));
    return { ok: false, missing, error: String(err) };
  }
}

/* ---------------- 文件 / 剪贴板 / 文本下载（M6 导出两路） ---------------- */
function readFileText(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ""));
    fr.onerror = () => reject(fr.error || new Error("read failed"));
    fr.readAsText(file);
  });
}
/** 文本落盘为设备文件路径（导入命令是路径式的，见 stageText 注释）。 */
async function stageText(name, text) {
  const r = await callOpt("mobile_import_stage", { name, text });
  if (r.ok && typeof r.value === "string" && r.value.trim()) return r.value.trim();
  return "";
}
/** Blob + a[download]（§5 M6 导出第一路；Android WebView 落到下载目录）。 */
function downloadText(filename, text, mime) {
  try {
    const blob = new Blob([text], { type: mime || "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1200);
    return true;
  } catch (err) {
    toast(String(err), "bad");
    return false;
  }
}
/** 复制到剪贴板（§5 M6 导出第二路；老 WebView 回退 textarea + execCommand）。 */
async function copyText(text) {
  const s = String(text == null ? "" : text);
  try {
    if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(s); return true; }
  } catch { /* 回退 */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = s;
    ta.style.cssText = "position:fixed;left:-9999px;top:0;";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch { return false; }
}

/* ---------------- 错误分类（方案 §5 M10：失败步定位用真实错误码） ---------------- */
/** 返回 { step: 步骤 key, key: 词典 key, code: 机器码 }；忽略大小写匹配后端原文。 */
function classifyError(raw) {
  const s = String(raw == null ? "" : raw);
  if (/otp_required/i.test(s)) return { step: "gateway", key: "mob.otp.title", code: "otp_required" };
  if (/knock_invalid/i.test(s)) return { step: "knock", key: "err.network", code: "knock_invalid" };
  if (/knock_timeout/i.test(s)) return { step: "knock", key: "err.network", code: "knock_timeout" };
  if (/fingerprint|tls|证书|self.?signed|handshake|certificate/i.test(s)) return { step: "gateway", key: "err.tls", code: "tls" };
  if (/gateway|resource_id|jwt|bearer|token|网关|閘道/i.test(s)) return { step: "gateway", key: "err.network", code: "gateway" };
  if (/nla|credssp|logon|password|凭据|认证|驗證|인증/i.test(s)) return { step: "nla", key: "err.nla", code: "nla" };
  if (/logoff|注销|已关闭会话/i.test(s)) return { step: "nla", key: "err.serverLogoff", code: "logoff" };
  if (/dns|connect|refused|timeout|unreachable|network|网络/i.test(s)) return { step: "resolve", key: "err.network", code: "network" };
  return { step: "negotiate", key: "err.unknown", code: "unknown" };
}

/* ---------------- 全局状态 ---------------- */
const state = {
  root: null,
  pageHost: null,
  tabbar: null,
  badgeEl: null,
  connections: [],
  groups: [],
  tab: "connections",       // 当前 Tab
  stack: [],                // 页面栈 [{name, data}]
  canvas: null,             // SessionCanvas 实例
  canvasOpen: false,
  // session_id -> { conn, startedAt, fps, external }（画布返回后会话保活展示）
  sessionConns: new Map(),
  // session_id -> { conn, reason, at }（断线会话：置灰 + 原因 + 重连，§5 M3）
  deadSessions: new Map(),
  probeLog: [],             // M10 进度页/失败上报「查看日志」用（本次运行内的真实时序）
  bioPassed: false,         // 生物识别闸门是否已通过（§5 M7）
};

/** 会话上限（方案 §5 M3：显式 4 个上限，新建/继续前判断）。 */
const MAX_SESSIONS = 4;

/** 记录一条真实时序日志（M10「查看日志」/失败排查）。 */
function logStep(line) {
  const ts = new Date().toISOString().slice(11, 23);
  state.probeLog.push(`[${ts}] ${line}`);
  if (state.probeLog.length > 200) state.probeLog.shift();
}

/* ---------------- DOM 助手 ---------------- */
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

/* ---------------- toast ---------------- */
let toastTimer = 0;
export function toast(msg, kind) {
  if (!state.root) return;
  state.root.querySelector(".m-toast")?.remove();
  const el = h("div", "m-toast" + (kind ? " " + kind : ""), String(msg));
  state.root.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
}

/* ---------------- 语言（§4.6：首启跟随系统 ∈ 四语，否则 zh-CN） ---------------- */
function resolveLang() {
  const saved = LS_STR("mob.lang", "");
  if (saved && SUPPORTED_LANGS.some((l) => l.code === saved)) return saved;
  const nav = (navigator.language || "").toLowerCase();
  const hit = SUPPORTED_LANGS.find((l) => nav === l.code.toLowerCase() || nav.startsWith(l.code.toLowerCase() + "-"));
  return hit ? hit.code : "zh-CN";
}

/* ---------------- 主题（深/浅/跟随系统 + 三强调色，与桌面 data-* 同机制） ---------------- */
const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
function applyMobTheme() {
  const theme = LS_STR("mob.theme", "dark");        // dark | light | system
  const accent = LS_STR("mob.accent", "a1");        // a1 | a2 | a3
  const dark = theme === "light" ? false : theme === "system" ? systemDark.matches : true;
  const html = document.documentElement;
  html.dataset.theme = dark ? "dark" : "light";
  html.dataset.themeAccent = accent;
  // 深色预绘背景（index.html:2 内联 #0f1117）在浅色主题下的修正；桌面 DOM 已隐藏不受影响
  html.style.background = dark ? "#0f1117" : "#f4f5f8";
}
systemDark.addEventListener?.("change", () => {
  if (LS_STR("mob.theme", "dark") === "system") applyMobTheme();
});

/* ---------------- 数据刷新 ---------------- */
async function refreshData() {
  try { state.connections = await invoke("list_connections"); } catch { state.connections = []; }
  try { state.groups = await invoke("list_groups"); } catch { state.groups = []; }
}
async function syncSessions() {
  let ids = [];
  try { ids = await input.activeSessionIds(); } catch { ids = []; }
  for (const id of ids) {
    if (!state.sessionConns.has(id)) {
      // session_id 与连接的映射：画布启动时记录；未知 id 尝试按 id 匹配连接
      const conn = state.connections.find((c) => c.id === id) || null;
      // external = 非本进程建立（桌面侧/上次运行遗留）：仍显示，但时长/快照可能取不到
      state.sessionConns.set(id, { conn, startedAt: 0, fps: 0, external: !conn });
    }
    // 重新活跃 = 从断线列表移回
    if (state.deadSessions.has(id)) state.deadSessions.delete(id);
  }
  for (const sid of [...state.sessionConns.keys()]) {
    if (!ids.includes(sid)) {
      // 会话消失：记为断线（置灰 + 原因 + 重连，§5 M3），不再直接丢弃
      const entry = state.sessionConns.get(sid);
      if (entry && !state.deadSessions.has(sid)) {
        state.deadSessions.set(sid, { conn: entry.conn, reason: t("mob.err.disconnected"), at: Date.now() });
      }
      state.sessionConns.delete(sid);
    }
  }
  updateBadge();
}

function updateBadge() {
  const n = state.sessionConns.size;
  if (!state.badgeEl) return;
  state.badgeEl.textContent = String(n);
  state.badgeEl.classList.toggle("hidden", n === 0);
}

/* ---------------- 版本角标 ---------------- */
async function appVersion() {
  try { return await window.__TAURI__.app.getVersion(); } catch { return "?"; }
}

/* ---------------- 生物识别闸门（方案 §5 M7：启动先校验，通过才渲染主界面） ---------------- */
/** 返回 true = 放行。force=true 表示用户主动点「重新验证」。 */
async function bioGate(force) {
  if (state.bioPassed && !force) return true;
  if (!force && !LS_GET("mob.bio.gate", false)) return true;
  const r = await callOpt("biometric_confirm", { reason: t("mob.bio.hint") });
  if (r.ok) {
    const ok = typeof r.value === "boolean" ? r.value : r.value?.ok !== false;
    if (ok) { state.bioPassed = true; logStep("bio gate passed"); }
    return ok;
  }
  if (r.missing) {
    // 命令缺失（Kotlin 侧待实现）→ 不把用户锁在门外：提示后放行并记录缺口
    toast(t("mob.bio.unavailable"), "bad");
    logStep(`bio gate degraded: ${r.error}`);
    state.bioPassed = true;
    return true;
  }
  return false;
}

/** 锁定页（闸门未通过时的唯一界面，不渲染任何连接数据）。 */
function renderLockScreen(root) {
  root.textContent = "";
  const page = h("div", "m-page m-lock");
  page.appendChild(h("div", "m-lock-ico", "🔒"));
  page.appendChild(h("div", "m-lock-title", t("mob.bio.title")));
  page.appendChild(h("div", "m-set-val", t("mob.bio.hint")));
  page.appendChild(btn("m-btn primary block", t("mob.bio.retry"), async () => {
    if (await bioGate(true)) {
      root.textContent = "";     // 清掉锁定页再重挂主界面（mount 可重入）
      await mount(root);
    } else toast(t("mob.bio.fail"), "bad");
  }));
  root.appendChild(page);
}

/* ---------------- 系统分享桥（方案 §5 M6 / P1 分享接入） ----------------
 * 原生侧（Kotlin）webView.evaluateJavascript 派发：
 *   window.dispatchEvent(new CustomEvent('easyrdp:openUrl', {detail:{url}}))
 *   window.dispatchEvent(new CustomEvent('easyrdp:openFile', {detail:{name,text}}))
 * 冷启动待处理项：invoke("mobile_share_take") -> {kind,url?,name?,text?} | null（后端缺口命令）。 */
function installShareBridge() {
  if (state.shareBridgeBound) return;   // 闸门解锁后 mount 会重入，避免重复绑定
  state.shareBridgeBound = true;
  window.addEventListener("easyrdp:openUrl", (e) => { handleSharedUrl(e?.detail?.url); });
  window.addEventListener("easyrdp:openFile", (e) => { handleSharedFile(e?.detail?.name, e?.detail?.text); });
}
async function takeColdStartShare() {
  if (state.shareTaken) return;   // 冷启动只取一次（闸门解锁重入不重复消费）
  state.shareTaken = true;
  const r = await callOpt("mobile_share_take", {});
  if (!r.ok || !r.value) return;
  logStep(`share cold start: ${r.value.kind || "?"}`);
  if (r.value.kind === "url") handleSharedUrl(r.value.url);
  else handleSharedFile(r.value.name, r.value.text);
}
async function handleSharedUrl(url) {
  const u = String(url || "").trim();
  if (!u) return;
  try {
    const resp = await fetch(u);
    if (!resp.ok) throw new Error("HTTP " + resp.status);
    const text = await resp.text();
    const nm = decodeURIComponent((u.split("?")[0].split("/").pop() || "shared.rdp"));
    handleSharedFile(nm, text);
  } catch (err) {
    logStep(`share url failed: ${String(err)}`);
    toast(t("mob.share.bad"), "bad");
  }
}
function handleSharedFile(name, text) {
  const nm = String(name || "shared.rdp");
  const body = String(text == null ? "" : text);
  const lower = nm.toLowerCase();
  // .rdp（mstsc INI）/ .json（连接 JSON）→ 直接进导入向导并预填（方案 §5 M6）
  const looksRdp = /\.rdp$/.test(lower) || /\[MSTSC\]|full address\s*:\s*s:/i.test(body);
  const looksJson = /\.json$/.test(lower) || /^\s*[[{]/.test(body);
  if (looksRdp || looksJson) {
    openImportWizard({ prefill: [{ name: nm, text: body }], kind: looksRdp ? "rdp" : "json" });
    return;
  }
  toast(t("mob.share.bad"), "bad");
}

/* =========================================================================
 * 骨架挂载（boot.js 调用入口）
 * ========================================================================= */
export async function mount(root) {
  state.root = root;
  root.id = "mob-root";

  await initI18n(resolveLang()); // i18n 单实例（同 URL 规格）；setLang 后桌面隐藏 DOM 文案随之刷新，无害
  applyMobTheme();
  // 生物识别闸门（§5 M7）：开启时先校验，未通过只画锁定页
  if (!(await bioGate())) { renderLockScreen(root); return; }
  await refreshData();
  await syncSessions();

  // 页面容器（栈顶渲染点）
  state.pageHost = h("div", "");
  root.appendChild(state.pageHost);

  // 底部 Tab（连接/会话/工具/我的，§3）
  const tabs = [
    ["connections", "🔗", "mob.tab.connections"],
    ["sessions", "🖥", "mob.tab.sessions"],
    ["tools", "🧰", "mob.tab.tools"],
    ["profile", "👤", "mob.tab.profile"],
  ];
  const bar = h("div", "m-tabbar");
  state.tabButtons = [];
  for (const [key, ico, i18nKey] of tabs) {
    const b = btn("m-tab", "");
    b.appendChild(h("span", "m-tab-ico", ico));
    const label = h("span", "", t(i18nKey));
    b.appendChild(label);
    if (key === "sessions") {
      const badge = h("span", "m-badge hidden", "0");
      b.appendChild(badge);
      state.badgeEl = badge;
    }
    b.addEventListener("click", () => {
      if (state.canvasOpen) return;
      state.stack = [];
      state.tab = key;
      renderCurrent();
    });
    bar.appendChild(b);
    state.tabButtons.push({ key, b, i18nKey });
  }
  root.appendChild(bar);
  state.tabbar = bar;

  // Android 返回键（history state 法）
  bindBackKey();

  // 系统分享桥 + 冷启动待处理项（§5 M6 / P1 分享接入）
  installShareBridge();
  takeColdStartShare();

  renderCurrent();
}

/* =========================================================================
 * 渲染调度：栈顶 > Tab 页
 * ========================================================================= */
function renderCurrent() {
  for (const { key, b } of state.tabButtons) b.classList.toggle("active", key === state.tab && !state.stack.length);
  state.tabbar.style.display = state.canvasOpen ? "none" : "";
  const top = state.stack[state.stack.length - 1];
  const host = state.pageHost;
  host.textContent = "";
  if (top) {
    host.appendChild(renderPage(top.name, top.data));
  } else {
    switch (state.tab) {
      case "connections": host.appendChild(renderHome()); break;
      case "sessions": host.appendChild(renderSessions()); break;
      case "tools": host.appendChild(renderTools()); break;
      case "profile": host.appendChild(renderProfile()); break;
    }
  }
}

function renderPage(name, data) {
  switch (name) {
    case "form": return renderForm(data);
    case "progress": return data.host;      // M10 是自管理节点（startSession 内构建）
    case "templates": return renderTemplates();
    case "import": return renderImportWizard(data); // M6 导入向导（§5 M6）
    case "combos": return renderComboManager();
    case "feedback": return renderFeedback();
    default: return h("div", "m-page");
  }
}

function pushPage(name, data) {
  state.stack.push({ name, data });
  history.pushState({ mobRoot: true, layer: state.stack.length }, "");
  renderCurrent();
}

function popPage() {
  state.stack.pop();
  renderCurrent();
}

/* =========================================================================
 * Android 返回键（§3：画布内 → 抽屉 → 会话页；永不直接断开会话）
 * history state 法：常驻一层占位，popstate 一律由本处理器消费。
 * ========================================================================= */
function bindBackKey() {
  if (!history.state?.mobRoot) history.replaceState({ mobRoot: true, layer: 0 }, "");
  window.addEventListener("popstate", () => {
    // 1) 画布内：抽屉开着 → 先收抽屉
    if (state.canvasOpen && state.canvas) {
      if (state.canvas.sheet) {
        state.canvas.closeSheet();
      } else {
        // 2) 退回会话页（会话保活，不杀会话）
        exitCanvasToSessions();
      }
      // 补占位层，保证下一次返回仍由我们处理
      history.pushState({ mobRoot: true, layer: "canvas" }, "");
      return;
    }
    // 3) 页面栈回退
    if (state.stack.length) {
      popPage();
      history.pushState({ mobRoot: true, layer: state.stack.length }, "");
      return;
    }
    // 4) 已在 Tab 根：保持占位（避免 webview history 退出 App）
    history.pushState({ mobRoot: true, layer: 0 }, "");
  });
}

/* =========================================================================
 * M1 连接中心（§5 M1：搜索/收藏 chips/分组树/卡片/FAB）
 * ========================================================================= */
function renderHome() {
  const page = h("div", "m-page");
  const kw = { v: "" };

  // 顶栏：品牌 LOGO（与 Windows 端 src/icons/logo.png 同源）+ 产品名 + 版本角标 + 设置入口（→我的）
  const top = h("div", "m-topbar");
  const logo = document.createElement("img");
  logo.src = "icons/logo.png";
  logo.alt = "";
  logo.className = "m-topbar-logo";
  logo.onerror = () => { logo.style.display = "none"; };
  top.appendChild(logo);
  top.appendChild(h("span", "m-topbar-title", "EasyRDP"));
  const verTag = h("span", "m-set-val", "…");
  top.appendChild(verTag);
  appVersion().then((v) => { verTag.textContent = "v" + v; });
  top.appendChild(btn("m-iconbtn", "⚙", () => { state.tab = "profile"; state.stack = []; renderCurrent(); }));
  page.appendChild(top);

  // 搜索
  const searchRow = h("div", "m-search-row");
  const search = h("input", "m-input");
  search.type = "search";
  search.placeholder = t("mob.home.search.ph");
  search.addEventListener("input", () => { kw.v = search.value.trim().toLowerCase(); renderList(); });
  searchRow.appendChild(search);
  page.appendChild(searchRow);

  // 收藏 chips 横滑
  const chipRow = h("div", "m-chip-row");
  const favs = state.connections.filter((c) => c.favorite)
    .sort((a, b) => (a.fav_order || 0) - (b.fav_order || 0));
  for (const c of favs) {
    const chip = h("button", "m-chip");
    chip.appendChild(h("span", "m-chip-star", "★"));
    chip.appendChild(h("span", "ell", c.name || c.host));
    chip.addEventListener("click", () => startSession(c));
    chipRow.appendChild(chip);
  }
  if (favs.length) page.appendChild(chipRow);

  const listWrap = h("div", "m-content");
  page.appendChild(listWrap);

  // FAB 新建连接
  page.appendChild(btn("m-fab", "＋", () => pushPage("form", { conn: null })));

  function matchConn(c) {
    if (!kw.v) return true;
    return [c.name, c.host, c.username].some((s) => String(s || "").toLowerCase().includes(kw.v));
  }

  function cardOf(c) {
    const card = h("div", "m-card");
    const bar = h("span", "m-card-bar");
    if (c.group_color) bar.style.background = c.group_color;
    card.appendChild(bar);
    const main = h("div", "m-card-main");
    const title = h("div", "m-card-title");
    title.appendChild(h("span", "m-dot" + (c.favorite ? " ok" : "")));
    title.appendChild(h("span", "ell auto-shrink", c.name || c.host));
    main.appendChild(title);
    main.appendChild(h("div", "m-card-sub ell", `${c.host}:${c.port}${c.username ? " · " + c.username : ""}`));
    card.appendChild(main);
    card.appendChild(btn("m-iconbtn", "⋯", () => showCardActions(c)));
    card.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      startSession(c); // 点卡片直连（§5 M1）
    });
    return card;
  }

  function groupHeader(label, color, foldKey, bodyWrap) {
    const head = h("button", "m-group-head");
    const caret = h("span", "m-group-caret", "▾");
    head.appendChild(caret);
    if (color) {
      const dot = h("span", "m-group-dot");
      dot.style.background = color;
      head.appendChild(dot);
    }
    head.appendChild(h("span", "ell auto-shrink", label));
    head.addEventListener("click", () => {
      const folded = LS_GET(`mob.fold.${foldKey}`, false);
      LS_SET(`mob.fold.${foldKey}`, !folded);
      bodyWrap.classList.toggle("m-hidden", !folded);
      caret.textContent = folded ? "▾" : "▸";
    });
    return head;
  }

  function renderList() {
    listWrap.textContent = "";
    const conns = state.connections.filter(matchConn);
    if (!state.connections.length) {
      const empty = h("div", "m-empty");
      empty.appendChild(h("div", "m-empty-ico", "🖥"));
      empty.appendChild(h("div", "", t("mob.home.empty")));
      listWrap.appendChild(empty);
      return;
    }
    // 分组树：按 group_id 聚合（parent 嵌套一层，深层拍平到顶层组）
    const byId = new Map(state.groups.map((g) => [g.id, g]));
    const topGroups = state.groups.filter((g) => !g.parent || !byId.has(g.parent));
    const childrenOf = (gid) => {
      // 归属：组自身 + 所有后代组下的连接
      const set = new Set([gid]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const g of state.groups) if (g.parent && set.has(g.parent) && !set.has(g.id)) { set.add(g.id); changed = true; }
      }
      return conns.filter((c) => set.has(c.group_id));
    };
    let rendered = 0;
    for (const g of topGroups) {
      const items = childrenOf(g.id).filter(matchConn);
      if (!items.length && kw.v) continue;
      const foldKey = g.id;
      const folded = LS_GET(`mob.fold.${foldKey}`, false);
      const body = h("div", "");
      body.classList.toggle("m-hidden", folded);
      for (const c of items) body.appendChild(cardOf(c));
      listWrap.appendChild(groupHeader(`${g.name || g.id} (${items.length})`, g.color, foldKey, body));
      listWrap.appendChild(body);
      rendered += items.length;
    }
    // 未分组
    const ungrouped = conns.filter((c) => !c.group_id);
    if (ungrouped.length) {
      const foldKey = "__ungrouped__";
      const folded = LS_GET(`mob.fold.${foldKey}`, false);
      const body = h("div", "");
      body.classList.toggle("m-hidden", folded);
      for (const c of ungrouped) body.appendChild(cardOf(c));
      listWrap.appendChild(groupHeader(`${t("mob.home.group.ungrouped")} (${ungrouped.length})`, null, foldKey, body));
      listWrap.appendChild(body);
      rendered += ungrouped.length;
    }
    if (!rendered) listWrap.appendChild(h("div", "m-empty", t("mob.home.search.ph")));
  }

  renderList();
  return page;
}

/** 卡片「⋯」ActionSheet（§5 M1：七项 —— 连接/编辑/存为模板/移动到分组/复制凭据/收藏/删除）。 */
function showCardActions(c) {
  closeSheet();
  const mask = h("div", "m-sheet-mask");
  mask.addEventListener("click", closeSheet);
  const sheet = h("div", "m-sheet");
  sheet.addEventListener("click", (e) => e.stopPropagation());
  sheet.appendChild(h("div", "m-sheet-handle"));
  sheet.appendChild(h("div", "m-sheet-title ell", c.name || c.host));
  const add = (ico, label, action, danger) => {
    const b = h("button", "m-sheet-item" + (danger ? " danger" : ""));
    b.appendChild(h("span", "m-sheet-ico", ico));
    const wrap = h("span", "auto-shrink");
    wrap.appendChild(h("div", "", label));
    b.appendChild(wrap);
    b.addEventListener("click", () => { closeSheet(); action?.(); });
    sheet.appendChild(b);
  };
  add("▶", t("mob.card.menu.connect"), () => startSession(c));
  add("✎", t("mob.card.menu.edit"), () => pushPage("form", { conn: c }));
  // 存为模板：save_template_from_connection{id,name,description,tags}（服务端剥离凭据）
  add("🗂", t("mob.card.menu.saveTemplate"), () => {
    promptDialog(t("mob.card.menu.saveTemplate"), t("mob.tpl.namePh"), c.name || c.host, async (name) => {
      const r = await callOpt("save_template_from_connection", {
        id: c.id, name: name || c.name || c.host, description: "", tags: "",
      });
      if (r.ok) toast(t("mob.tpl.saved"), "ok");
      else toast(r.error, "bad");
    });
  });
  // 移动到分组：update_connection_meta{id, groupId}（空 = 无分组）
  add("📁", t("mob.card.menu.moveToGroup"), () => showGroupPicker(c));
  // 复制凭据：先过生物识别闸门（biometric_confirm），ok 后复制（§5 M1）
  add("🔑", t("mob.card.menu.copyCreds"), () => doCopyCredentials(c));
  add("★", t("mob.card.menu.fav.unfav"), async () => {
    const fav = !c.favorite;
    const favIds = state.connections.filter((x) => x.favorite && x.id !== c.id)
      .sort((a, b) => (a.fav_order || 0) - (b.fav_order || 0)).map((x) => x.id);
    const favOrder = fav ? favIds.length : 0;
    try {
      await invoke("update_connection_meta", { id: c.id, favorite: fav, favOrder, groupId: c.group_id, order: c.order });
      await refreshData(); renderCurrent();
    } catch (err) { toast(String(err), "bad"); }
  });
  add("🗑", t("mob.card.menu.delete"), async () => {
    confirmDialog(t("mob.action.delete"), `${c.name || c.host}\n${t("mob.conn.deleteHint")}`, async () => {
      try { await invoke("delete_connection", { id: c.id }); await refreshData(); renderCurrent(); }
      catch (err) { toast(String(err), "bad"); }
    });
  }, true);
  state.root.appendChild(mask);
  state.root.appendChild(sheet);
}

/** 分组选择弹层（移动到分组；列表来源 state.groups + 「无分组」）。 */
function showGroupPicker(c) {
  closeSheet();
  const mask = h("div", "m-sheet-mask");
  mask.addEventListener("click", closeSheet);
  const sheet = h("div", "m-sheet");
  sheet.addEventListener("click", (e) => e.stopPropagation());
  sheet.appendChild(h("div", "m-sheet-handle"));
  sheet.appendChild(h("div", "m-sheet-title ell", t("mob.conn.moveTitle", { n: c.name || c.host })));
  const pick = async (gid) => {
    closeSheet();
    try {
      await invoke("update_connection_meta", {
        id: c.id, favorite: c.favorite, favOrder: c.fav_order || 0, groupId: gid, order: c.order || 0,
      });
      await refreshData();
      renderCurrent();
      toast(t("mob.toast.saved"), "ok");
    } catch (err) { toast(String(err), "bad"); }
  };
  const mk = (label, gid) => {
    const b = h("button", "m-sheet-item");
    b.appendChild(h("span", "m-sheet-ico", "📁"));
    const wrap = h("span", "auto-shrink");
    wrap.appendChild(h("div", "", label));
    b.appendChild(wrap);
    if ((c.group_id || "") === gid) b.appendChild(h("span", "m-set-val", "✓"));
    b.addEventListener("click", () => pick(gid));
    body.appendChild(b);
  };
  const body = h("div", "m-sheet-body");
  sheet.appendChild(body);
  mk(t("mob.home.group.ungrouped"), "");
  for (const g of state.groups) mk(g.name || g.id, g.id);
  state.root.appendChild(mask);
  state.root.appendChild(sheet);
}

/** 复制凭据：生物识别闸门（始终先校验）→ mobile_credential_read（后端已实现，
 *  口令走既有本机加密存储解密）→ 剪贴板；命令缺失才降级为「仅复制账号@主机」。 */
async function doCopyCredentials(c) {
  // §5 M1：先走生物识别闸门，ok 后才复制
  const g = await callOpt("biometric_confirm", { reason: t("mob.bio.hint") });
  if (g.ok) {
    const ok = typeof g.value === "boolean" ? g.value : g.value?.ok !== false;
    if (!ok) { toast(t("mob.bio.fail"), "bad"); return; }
  } else if (!g.missing) {
    toast(g.error, "bad");
    return;
  } else {
    // 命令缺失（Kotlin 侧待实现）：明确提示后降级继续，不伪装「已校验」
    toast(t("mob.bio.unavailable"), "bad");
    logStep("copy creds: biometric_confirm missing, degraded");
  }
  const r = await callOpt("mobile_credential_read", { id: c.id });
  if (r.ok && r.value) {
    const user = r.value.username ?? c.username ?? "";
    const pass = r.value.password ?? "";
    const payload = pass ? `${user}\n${pass}` : user;
    if (await copyText(payload)) { toast(t("mob.export.copied"), "ok"); return; }
    toast(t("mob.export.copied"), "bad");
    return;
  }
  // 降级：命令缺失/失败时 ConnectionView 不含明文密码（lib.rs ConnectionView
  // 无 password 字段），只能复制账号与地址。
  const fallback = `${c.username || ""}@${c.host}:${c.port}`;
  await copyText(fallback);
  toast(t("mob.creds.needRead"), "bad");
  logStep(`copy creds degraded: ${r.error || "no value"}`);
}

function closeSheet() {
  state.root?.querySelector(".m-sheet-mask")?.remove();
  state.root?.querySelector(".m-sheet")?.remove();
}

function confirmDialog(title, body, onOk) {
  const mask = h("div", "m-dialog-mask");
  const dlg = h("div", "m-dialog");
  dlg.appendChild(h("div", "m-dialog-title", title));
  dlg.appendChild(h("div", "m-dialog-body", body));
  const btns = h("div", "m-dialog-btns");
  btns.appendChild(btn("m-btn", t("mob.action.cancel"), () => mask.remove()));
  btns.appendChild(btn("m-btn danger", t("mob.action.confirm"), () => { mask.remove(); onOk?.(); }));
  dlg.appendChild(btns);
  mask.appendChild(dlg);
  state.root.appendChild(mask);
}

/** 单行输入弹层（存为模板等；onOk(value)）。 */
function promptDialog(title, placeholder, defaultVal, onOk) {
  const mask = h("div", "m-dialog-mask");
  const dlg = h("div", "m-dialog");
  dlg.appendChild(h("div", "m-dialog-title", title));
  const inp = h("input", "m-input");
  inp.placeholder = placeholder || "";
  inp.value = defaultVal || "";
  dlg.appendChild(inp);
  const btns = h("div", "m-dialog-btns");
  btns.style.marginTop = "14px";
  btns.appendChild(btn("m-btn", t("mob.action.cancel"), () => mask.remove()));
  btns.appendChild(btn("m-btn primary", t("mob.action.confirm"), () => {
    const v = inp.value.trim();
    mask.remove();
    onOk?.(v);
  }));
  dlg.appendChild(btns);
  mask.appendChild(dlg);
  state.root.appendChild(mask);
  inp.focus();
}

/* =========================================================================
 * M2 表单用解析助手（网关地址拆分 / knockd.conf 行解析 / fwknop 密钥生成）
 * ========================================================================= */
/** 拆分网关地址：`https://host:port` / `wss://host:port` / `host:port` / `host`。
 *  返回 { host, port, useTls(布尔或 null=未指定) }；无法解析返回 null。 */
function parseGatewayAddress(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  let useTls = null;
  let rest = s;
  const m = s.match(/^(https?|wss?):\/\/\s*(.+)$/i);
  if (m) {
    useTls = /^(https|wss)$/i.test(m[1]);
    rest = m[2];
  }
  rest = rest.replace(/\/.*$/, "").trim(); // 去掉路径部分
  if (!rest) return null;
  const hp = rest.match(/^([^:/\s]+)(?::(\d{1,5}))?$/);
  if (!hp) return null;
  const host = hp[1];
  const port = hp[2] ? parseInt(hp[2], 10) : (useTls === false ? 80 : 443);
  if (!(port >= 1 && port <= 65535)) return null;
  return { host, port, useTls };
}

/** knockd.conf 简化按行解析：取 sequence / seq_timeout（其余行忽略）。 */
function parseKnockdConf(text) {
  const out = {};
  const seq = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.replace(/[#;].*$/, "").trim();
    if (!line || line.startsWith("[")) continue;
    const kv = line.match(/^([A-Za-z_]+)\s*=\s*(.+)$/);
    if (kv) {
      const k = kv[1].toLowerCase();
      const v = kv[2].trim();
      if (k === "sequence") {
        seq.push(...v.split(/[\s,]+/).map((x) => parseInt(x, 10)).filter((n) => n >= 1 && n <= 65535));
      } else if (k === "seq_timeout") {
        out.seqTimeout = parseInt(v, 10) || out.seqTimeout;
      }
      continue;
    }
    // 兜底：纯端口列表行（7000,8000,9000）
    if (/^[\d,\s]+$/.test(line)) {
      seq.push(...line.split(/[\s,]+/).map((x) => parseInt(x, 10)).filter((n) => n >= 1 && n <= 65535));
    }
  }
  out.sequence = seq;
  return out;
}

/** 随机密钥（fwknop --key-gen 同语义：32 字节 → base64，零依赖用 WebCrypto）。 */
function randomKeyBase64(bytes) {
  const n = bytes || 32;
  const buf = new Uint8Array(n);
  try {
    crypto.getRandomValues(buf);
  } catch {
    for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 256);
  }
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin);
}

/* =========================================================================
 * M2 连接表单（§5 M2：四段折叠；基本 / 网关 / 敲门 / 高级 均为真表单）
 * ========================================================================= */
function renderForm(data) {
  const editing = data?.conn || null;
  const page = h("div", "m-page");

  const top = h("div", "m-topbar");
  top.appendChild(btn("m-back", "←", () => popPage()));
  top.appendChild(h("span", "m-topbar-title auto-shrink ell", editing ? t("mob.form.title.edit") : t("mob.form.title.new")));
  page.appendChild(top);

  const content = h("div", "m-content");
  page.appendChild(content);

  const val = (sel, dflt) => editing?.[sel] ?? dflt ?? "";
  const fields = {};

  function field(labelKey, id, type, phKey) {
    content.appendChild(h("label", "m-label", t(labelKey)));
    const inp = h("input", "m-input");
    inp.type = type || "text";
    if (phKey) inp.placeholder = t(phKey);
    content.appendChild(inp);
    fields[id] = inp;
    return inp;
  }

  // ---- 基本 Section（§5 M2）----
  content.appendChild(h("div", "m-set-head", t("mob.form.section.basic")));
  fields.host = field("form.label.host", "host", "text", "form.ph.host");
  fields.host.value = val("host");
  fields.port = field("form.label.port", "port", "number");
  fields.port.value = val("port", 3389);
  fields.username = field("form.label.username", "username", "text", "form.ph.username");
  fields.username.value = val("username");
  fields.password = field("form.label.password", "password", "password", "form.ph.password");
  fields.password.value = editing?.password || ""; // 编辑视图不含明文（lib.rs:63），空 = 沿用已存
  fields.name = field("form.label.name", "name", "text", "form.ph.name");
  fields.name.value = val("name");

  // 分组（P1：下拉 = 已知组名 + 可输入；完整分组树管理 P2）
  content.appendChild(h("label", "m-label", t("form.label.group")));
  const groupNames = [...new Set(state.groups.map((g) => g.name).filter(Boolean))];
  fields.group = h("input", "m-input");
  fields.group.setAttribute("list", "mob-group-list");
  fields.group.value = val("group");
  const datalist = h("datalist");
  datalist.id = "mob-group-list";
  for (const n of groupNames) datalist.appendChild(h("option", "", n));
  content.appendChild(fields.group);
  content.appendChild(datalist);

  // 分辨率（§5 M2 + P3 修正：fit_window = 跟随屏幕；720p/1080p = 预设；custom = 自定义）
  content.appendChild(h("label", "m-label", t("mob.form.res.label")));
  const resSel = h("select", "m-input m-select");
  const resOpts = [
    ["fit_window", t("mob.form.res.followScreen")],
    ["720p", t("mob.form.res.720p")],
    ["1080p", t("mob.form.res.1080p")],
    ["custom", t("mob.form.res.custom")],
  ];
  for (const [v, label] of resOpts) {
    const opt = h("option", "", label);
    opt.value = v;
    resSel.appendChild(opt);
  }
  // 默认值：编辑取连接现值；新建取「设置 → 默认分辨率」（§5 M7）
  // 移动端无跨屏 fullscreen 语义 → 归一为 fit_window（跟随屏幕）
  const resNow = editing?.resolution_kind === "fullscreen" ? "fit_window" : (editing?.resolution_kind || LS_STR("mob.session.res", "fit_window"));
  resSel.value = ["fit_window", "720p", "1080p", "custom"].includes(resNow) ? resNow : "fit_window";
  content.appendChild(resSel);
  const customRow = h("div", "m-btn-row m-hidden");
  fields.customW = h("input", "m-input");
  fields.customW.type = "number";
  fields.customW.placeholder = "W";
  fields.customW.value = val("custom_w", "") || "";
  fields.customH = h("input", "m-input");
  fields.customH.type = "number";
  fields.customH.placeholder = "H";
  fields.customH.value = val("custom_h", "") || "";
  customRow.appendChild(fields.customW);
  customRow.appendChild(fields.customH);
  content.appendChild(customRow);
  resSel.addEventListener("change", () => customRow.classList.toggle("m-hidden", resSel.value !== "custom"));
  if (resSel.value === "custom") customRow.classList.remove("m-hidden");

  /* ---------------- 折叠区通用助手 ---------------- */
  const addField = (host, labelKey, type, phKey) => {
    host.appendChild(h("label", "m-label", t(labelKey)));
    const inp = h("input", "m-input");
    inp.type = type || "text";
    // phKey 可以是词典 key（mob.*）也可以是已译文案
    if (phKey) inp.placeholder = keyOrText(phKey);
    host.appendChild(inp);
    return inp;
  };
  const keyOrText = (k) => (typeof k === "string" && k.startsWith("mob.") ? t(k) : k);
  const switchRow = (host, labelKey, get, set) => {
    const row = h("div", "m-set-row");
    row.appendChild(h("span", "auto-shrink", typeof labelKey === "string" && labelKey.startsWith("mob.") ? t(labelKey) : labelKey));
    const sw = h("button", "m-switch" + (get() ? " on" : ""));
    sw.addEventListener("click", () => { const v = !get(); set(v); sw.classList.toggle("on", v); });
    row.appendChild(sw);
    host.appendChild(row);
    return sw;
  };
  const selectRow = (host, labelKey, options, value) => {
    host.appendChild(h("label", "m-label", typeof labelKey === "string" && labelKey.startsWith("mob.") ? t(labelKey) : labelKey));
    const sel = h("select", "m-input m-select");
    for (const [v, label] of options) {
      const o = h("option", "", label);
      o.value = v;
      sel.appendChild(o);
    }
    sel.value = String(value);
    host.appendChild(sel);
    return sel;
  };
  const sectionHead = (i18nKey, getSummary) => {
    const head = h("button", "m-group-head");
    const caret = h("span", "m-group-caret", "▸");
    head.appendChild(caret);
    head.appendChild(h("span", "auto-shrink", t(i18nKey)));
    const valEl = h("span", "m-set-val", getSummary());
    head.appendChild(valEl);
    content.appendChild(head);
    const body = h("div", "m-hidden");
    content.appendChild(body);
    head.addEventListener("click", () => {
      const folded = body.classList.toggle("m-hidden");
      caret.textContent = folded ? "▸" : "▾";
      valEl.textContent = getSummary();
    });
    return { head, body, valEl };
  };

  /* =========================================================================
   * 网关区（§5 M2：启用开关 / 地址自动拆分 / 认证方式 / Token / OTP /
   *          备用网关增删 / 连通性探测 gateway_health_check / TOFU 指纹）
   * ========================================================================= */
  const gv = editing?.gateway || null;
  const gw = {
    enabled: !!gv,
    host: gv?.host || "",
    port: gv?.port || 443,
    useTls: gv ? gv.use_tls !== false : true,
    auth: gv?.auth === "user_password" ? "user_password" : "token",
    resourceId: gv?.resource_id || "",
    allowSelfSigned: !!gv?.allow_self_signed,
    fingerprint: gv?.fingerprint || "",
    fallbacks: (gv?.fallbacks || []).map((f) => ({
      host: f.host, port: f.port || 443, useTls: f.use_tls !== false, allowSelfSigned: !!f.allow_self_signed,
    })),
  };
  const gwSum = () => (gw.enabled && gw.host ? `${gw.host}:${gw.port}` : t("mob.form.summary.off"));
  const gwSec = sectionHead("mob.form.section.gateway", gwSum);
  {
    const body = gwSec.body;
    switchRow(body, "mob.form.gw.enable", () => gw.enabled, (v) => { gw.enabled = v; gwSec.valEl.textContent = gwSum(); });
    // TLS 开关（地址里的 scheme 会反写它）
    const tlsRow = h("div", "m-set-row");
    tlsRow.appendChild(h("span", "auto-shrink", "TLS"));
    const tlsSw = h("button", "m-switch" + (gw.useTls ? " on" : ""));
    tlsSw.addEventListener("click", () => { gw.useTls = !gw.useTls; tlsSw.classList.toggle("on", gw.useTls); });
    tlsRow.appendChild(tlsSw);
    // 地址：支持粘贴 https://host:port / wss://host:port 自动拆分（scheme → useTls）
    const addr = addField(body, "mob.form.gw.addr", "text", "mob.gw.addrPaste");
    addr.value = gw.host ? `${gw.host}:${gw.port}` : "";
    const applyAddr = () => {
      const parsed = parseGatewayAddress(addr.value);
      if (!parsed) return;
      gw.host = parsed.host;
      gw.port = parsed.port;
      if (parsed.useTls !== null) { gw.useTls = parsed.useTls; tlsSw.classList.toggle("on", gw.useTls); }
      gwSec.valEl.textContent = gwSum();
    };
    addr.addEventListener("input", applyAddr);
    addr.addEventListener("change", applyAddr);
    body.appendChild(tlsRow);

    const authSel = selectRow(body, "mob.gw.auth", [
      ["token", t("mob.gw.auth.token")],
      ["user_password", t("mob.gw.auth.userpass")],
    ], gw.auth);
    const tokenWrap = h("div", "");
    const userWrap = h("div", "");
    const tokenInp = addField(tokenWrap, "mob.form.gw.token", "password", gv?.has_token ? t("mob.gw.keepStored") : "");
    const gwUser = addField(userWrap, "mob.gw.user", "text");
    gwUser.value = gv?.username || "";
    const gwPass = addField(userWrap, "mob.gw.pass", "password", gv?.has_password ? t("mob.gw.keepStored") : "");
    body.appendChild(tokenWrap);
    body.appendChild(userWrap);
    const syncAuth = () => {
      tokenWrap.classList.toggle("m-hidden", gw.auth !== "token");
      userWrap.classList.toggle("m-hidden", gw.auth !== "user_password");
    };
    authSel.addEventListener("change", () => { gw.auth = authSel.value; syncAuth(); });
    syncAuth();

    const otp = addField(body, "mob.form.gw.otp", "password");
    otp.inputMode = "numeric";
    otp.value = "";
    const resId = addField(body, "mob.gw.resource", "text");
    resId.value = gw.resourceId;
    resId.addEventListener("input", () => { gw.resourceId = resId.value.trim(); });
    // 凭据输入引用（collectArgs 读取：留空 = 后端沿用已存密文）
    gwSec._token = tokenInp;
    gwSec._user = gwUser;
    gwSec._pass = gwPass;
    gwSec._otp = otp;

    // 备用网关（增删）
    body.appendChild(h("div", "m-set-head", t("mob.gw.fallbacks")));
    const fbWrap = h("div", "");
    body.appendChild(fbWrap);
    const renderFallbacks = () => {
      fbWrap.textContent = "";
      gw.fallbacks.forEach((fb, i) => {
        const row = h("div", "m-btn-row");
        const inp = h("input", "m-input auto-shrink");
        inp.placeholder = "backup.example.com:443";
        inp.value = fb.host ? `${fb.host}:${fb.port}` : "";
        inp.addEventListener("change", () => {
          const p = parseGatewayAddress(inp.value);
          if (p) { fb.host = p.host; fb.port = p.port; if (p.useTls !== null) fb.useTls = p.useTls; }
        });
        row.appendChild(inp);
        row.appendChild(btn("m-btn danger", "✕", () => { gw.fallbacks.splice(i, 1); renderFallbacks(); }));
        fbWrap.appendChild(row);
      });
    };
    renderFallbacks();
    body.appendChild(btn("m-btn block", t("mob.gw.addFallback"), () => {
      gw.fallbacks.push({ host: "", port: 443, useTls: true, allowSelfSigned: false });
      renderFallbacks();
    }));

    // 连通性探测（gateway_health_check：并发 TCP+TLS，主网关 + 备用节点）
    const healthEl = h("div", "");
    body.appendChild(btn("m-btn block", t("mob.gw.health.check"), async () => {
      applyAddr();
      if (!gw.host) { healthEl.textContent = t("err.hostEmpty"); return; }
      healthEl.textContent = "…";
      const probe = [{ host: gw.host, port: gw.port, useTls: gw.useTls, allowSelfSigned: gw.allowSelfSigned }]
        .concat(gw.fallbacks.filter((f) => f.host).map((f) => ({
          host: f.host, port: f.port, useTls: f.useTls, allowSelfSigned: f.allowSelfSigned,
        })));
      const r = await callOpt("gateway_health_check", { gateways: probe });
      if (!r.ok) { healthEl.textContent = r.error; return; }
      healthEl.textContent = "";
      for (const hRow of (r.value || [])) {
        const line = hRow.ok
          ? `✓ ${hRow.host}:${hRow.port} · ${t("mob.gw.health.ok", { n: hRow.latencyMs })}`
          : `✕ ${hRow.host}:${hRow.port} · ${t("mob.gw.health.bad")}${hRow.error ? " · " + hRow.error : ""}`;
        healthEl.appendChild(h("div", "m-set-val", line));
      }
      logStep(`gateway_health_check: ${JSON.stringify(r.value || []).slice(0, 240)}`);
    }));
    body.appendChild(healthEl);

    // 自签名 + TOFU 指纹（手动固定优先于已存记录，backend GatewayArgs.fingerprint）
    switchRow(body, "mob.gw.selfSigned", () => gw.allowSelfSigned, (v) => { gw.allowSelfSigned = v; });
    body.appendChild(h("div", "m-section-hint", t("mob.form.gw.fpHint")));
    if (gv?.stored_fingerprint) {
      body.appendChild(h("div", "m-set-val ell auto-shrink", `stored: ${gv.stored_fingerprint}`));
    }
    const fpInp = addField(body, "mob.gw.fp", "text", "mob.gw.fpPh");
    fpInp.value = gw.fingerprint;
    fpInp.addEventListener("input", () => { gw.fingerprint = fpInp.value.trim(); });
  }

  /* =========================================================================
   * 敲门区（§5 M2：preConnectCommand / knockd 序列（可导入 conf）/ fwknop SPA）
   * ========================================================================= */
  const kv = editing?.knock || null;
  const knock = {
    enabled: !!kv?.enabled,
    type: kv?.knock_type === "spa" ? "spa" : "sequence",
    sequence: (kv?.sequence || []).join(" "),
    protocol: kv?.protocol === "tcp" ? "tcp" : "udp",
    seqTimeout: kv?.seq_timeout ?? 10,
    delayMs: kv?.delay_ms ?? 150,
    spaPort: kv?.spa_port ?? 62201,
    openPorts: kv?.open_ports || "tcp/3389",
    fwTimeout: kv?.fw_timeout ?? 30,
  };
  const knockSum = () => (knock.enabled ? (knock.type === "spa" ? "SPA" : knock.sequence || "…") : t("mob.form.summary.off"));
  const knSec = sectionHead("mob.form.section.knock", knockSum);
  {
    const body = knSec.body;
    switchRow(body, "mob.knock.enable", () => knock.enabled, (v) => { knock.enabled = v; knSec.valEl.textContent = knockSum(); });
    const pre = addField(body, "mob.form.knock.pre", "text");
    pre.value = editing?.pre_connect_command || "";
    const typeSel = selectRow(body, "mob.knock.type", [
      ["sequence", t("mob.knock.type.seq")],
      ["spa", t("mob.knock.type.spa")],
    ], knock.type);
    const seqWrap = h("div", "");
    const spaWrap = h("div", "");
    body.appendChild(seqWrap);
    body.appendChild(spaWrap);

    // 序列敲门（knockd）
    const seqInp = addField(seqWrap, "mob.form.knock.seq", "text");
    seqInp.placeholder = "7000 8000 9000";
    seqInp.value = knock.sequence;
    seqInp.addEventListener("input", () => { knock.sequence = seqInp.value; knSec.valEl.textContent = knockSum(); });
    const protoSel = selectRow(seqWrap, "mob.knock.proto", [["udp", "UDP"], ["tcp", "TCP"]], knock.protocol);
    protoSel.addEventListener("change", () => { knock.protocol = protoSel.value; });
    const seqTimeout = addField(seqWrap, "mob.knock.seqTimeout", "number");
    seqTimeout.value = knock.seqTimeout;
    seqTimeout.addEventListener("input", () => { knock.seqTimeout = parseInt(seqTimeout.value, 10) || 0; });
    const delay = addField(seqWrap, "mob.knock.delay", "number");
    delay.value = knock.delayMs;
    delay.addEventListener("input", () => { knock.delayMs = parseInt(delay.value, 10) || 0; });
    // knockd.conf 文本导入（按行解析，简化）
    const confBox = h("textarea", "m-input");
    confBox.rows = 4;
    confBox.placeholder = t("mob.knock.importPh");
    seqWrap.appendChild(h("label", "m-label", t("mob.knock.import")));
    seqWrap.appendChild(confBox);
    seqWrap.appendChild(btn("m-btn block", t("mob.knock.parse"), () => {
      const parsed = parseKnockdConf(confBox.value);
      if (parsed.sequence?.length) {
        knock.sequence = parsed.sequence.join(" ");
        seqInp.value = knock.sequence;
        knSec.valEl.textContent = knockSum();
      }
      if (parsed.seqTimeout) { knock.seqTimeout = parsed.seqTimeout; seqTimeout.value = parsed.seqTimeout; }
      toast(t("mob.knock.parsed", { n: parsed.sequence?.length || 0 }), "ok");
    }));

    // fwknop SPA
    const spaKey = addField(spaWrap, "mob.form.knock.spa", "password", kv?.has_key ? t("mob.gw.keepStored") : "");
    spaKey.value = "";
    spaWrap.appendChild(btn("m-btn block", "🎲 " + t("mob.knock.genKey"), () => {
      spaKey.value = randomKeyBase64(32); // fwknop --key-gen 同语义：32 字节 → base64
      spaKey.type = "text";
    }));
    const hmacKey = addField(spaWrap, "mob.knock.hmac", "password", kv?.has_hmac_key ? t("mob.gw.keepStored") : "");
    hmacKey.value = "";
    spaWrap.appendChild(btn("m-btn block", "🎲 " + t("mob.knock.genKey") + " (HMAC)", () => {
      hmacKey.value = randomKeyBase64(32);
      hmacKey.type = "text";
    }));
    const spaPort = addField(spaWrap, "mob.knock.spaPort", "number");
    spaPort.value = knock.spaPort;
    spaPort.addEventListener("input", () => { knock.spaPort = parseInt(spaPort.value, 10) || 0; });

    const syncType = () => {
      seqWrap.classList.toggle("m-hidden", knock.type !== "sequence");
      spaWrap.classList.toggle("m-hidden", knock.type !== "spa");
    };
    typeSel.addEventListener("change", () => { knock.type = typeSel.value; syncType(); knSec.valEl.textContent = knockSum(); });
    syncType();

    // 两种类型共用：放行端口 + 开门有效期
    const openPorts = addField(body, "mob.knock.openPorts", "text");
    openPorts.value = knock.openPorts;
    openPorts.addEventListener("input", () => { knock.openPorts = openPorts.value.trim(); });
    const fwTimeout = addField(body, "mob.knock.fwTimeout", "number");
    fwTimeout.value = knock.fwTimeout;
    fwTimeout.addEventListener("input", () => { knock.fwTimeout = parseInt(fwTimeout.value, 10) || 0; });

    knSec._refs = { pre, seqInp, protoSel, seqTimeout, delay, spaKey, hmacKey, spaPort, openPorts, fwTimeout };
  }

  /* =========================================================================
   * 高级区（§5 M2：色深 32/24/16、剪贴板开关、连接后命令、组合键预置）
   * 注：save_connection 的 SaveArgs 已接收 colorDepth / redirectClipboard /
   *     postConnectCommand（落库到 SessionProfile.color_depth / redirect.clipboard
   *     与 SavedConnection.post_connect_command）；回显优先取 ConnectionView 的
   *     color_depth / redirect_clipboard / post_connect_command，旧后端无这三个键时
   *     退回本地暂存（mob.adv.<id>）。
   * ========================================================================= */
  const advStash = LS_GET(`mob.adv.${editing?.id || "new"}`, {});
  const adv = {
    colorDepth: editing?.color_depth ?? advStash.colorDepth ?? 32,
    clipboard: editing?.redirect_clipboard ?? advStash.clipboard ?? (LS_GET("mob.clip.auto", true)),
    postCommand: editing?.post_connect_command ?? advStash.postCommand ?? "",
  };
  const advSum = () => `${adv.colorDepth}-bit${adv.clipboard ? " · 📋" : ""}`;
  const advSec = sectionHead("mob.form.section.advanced", advSum);
  {
    const body = advSec.body;
    const depthSel = selectRow(body, "mob.form.adv.depth", [["32", "32-bit"], ["24", "24-bit"], ["16", "16-bit"]], String(adv.colorDepth));
    depthSel.addEventListener("change", () => { adv.colorDepth = parseInt(depthSel.value, 10); advSec.valEl.textContent = advSum(); });
    switchRow(body, "mob.form.adv.clip", () => adv.clipboard, (v) => { adv.clipboard = v; advSec.valEl.textContent = advSum(); });
    const post = addField(body, "mob.form.adv.post", "text");
    post.value = adv.postCommand;
    post.addEventListener("input", () => { adv.postCommand = post.value; });
    body.appendChild(btn("m-btn block", "⌨ " + t("mob.adv.comboPreset"), () => pushPage("combos")));
    body.appendChild(h("div", "m-section-hint", t("mob.adv.pending")));
  }

  const err = h("div", "m-field-err m-hidden");
  content.appendChild(err);

  // 底部双按钮：保存 / 保存并连接（§5 M2）
  const row = h("div", "m-btn-row");
  row.style.padding = "16px 0";
  row.appendChild(btn("m-btn", t("mob.action.save"), () => doSave(false)));
  row.appendChild(btn("m-btn primary", t("mob.action.saveConnect"), () => doSave(true)));
  content.appendChild(row);

  async function collectArgs() {
    const host = fields.host.value.trim();
    const port = parseInt(fields.port.value, 10);
    if (!host) { err.textContent = t("err.hostEmpty"); err.classList.remove("m-hidden"); return null; }
    // P1-7：改用词典既有 key（桌面 main.js:72-75 同款）；badPort 占位 {v} = params 对象写法
    if (!(port >= 1 && port <= 65535)) {
      err.textContent = t("err.badPort", { v: fields.port.value.trim() || t("err.portEmpty") });
      err.classList.remove("m-hidden");
      return null;
    }
    // 网关：启用但地址为空 → 后端会拒（gateway.hostname 不能为空），前端先拦
    if (gw.enabled) {
      const p = parseGatewayAddress(gw.host ? `${gw.host}:${gw.port}` : "");
      if (!p || !p.host) {
        err.textContent = t("mob.gw.addrRequired");
        err.classList.remove("m-hidden");
        return null;
      }
      gw.host = p.host;
      gw.port = p.port;
    }
    // 敲门序列解析（空格/逗号分隔）
    const seqArr = String(knock.sequence || "").split(/[\s,]+/).map((x) => parseInt(x, 10))
      .filter((n) => n >= 1 && n <= 65535);
    const refs = knSec._refs || {};
    err.classList.add("m-hidden");
    // 高级字段本地暂存（后端 SaveArgs 尚未接收，见报告缺口）
    LS_SET(`mob.adv.${editing?.id || "new"}`, adv);
    return {
      id: editing?.id || "",
      name: fields.name.value.trim(),
      host,
      port,
      username: fields.username.value.trim(),
      password: fields.password.value,
      group: fields.group.value.trim(),
      resolutionKind: resSel.value === "720p" ? "custom" : resSel.value === "1080p" ? "custom" : resSel.value,
      customW: resSel.value === "720p" ? 1280 : resSel.value === "1080p" ? 1920 : parseInt(fields.customW.value, 10) || 0,
      customH: resSel.value === "720p" ? 720 : resSel.value === "1080p" ? 1080 : parseInt(fields.customH.value, 10) || 0,
      // 网关：null = 直连（取消勾选即清除），字段级真写入（token/password 留空 = 沿用已存）
      gateway: gw.enabled ? {
        host: gw.host,
        port: gw.port || 443,
        useTls: gw.useTls,
        auth: gw.auth,
        token: (gwAuthToken() || ""),
        username: (gwAuthUser() || ""),
        password: (gwAuthPass() || ""),
        resourceId: gw.resourceId,
        allowSelfSigned: gw.allowSelfSigned,
        fallbacks: gw.fallbacks.filter((f) => f.host).map((f) => ({
          host: f.host, port: f.port || 443, useTls: f.useTls, allowSelfSigned: f.allowSelfSigned,
        })),
        fingerprint: gw.fingerprint || "",
      } : null,
      preConnectCommand: refsPre(),
      knock: {
        enabled: knock.enabled,
        knockType: knock.type,
        sequence: seqArr,
        protocol: knock.protocol,
        seqTimeout: knock.seqTimeout,
        delayMs: knock.delayMs,
        spaPort: knock.spaPort,
        key: refs.spaKey ? refs.spaKey.value.trim() : "",
        hmacKey: refs.hmacKey ? refs.hmacKey.value.trim() : "",
        openPorts: knock.openPorts,
        fwTimeout: knock.fwTimeout,
      },
      favorite: editing?.favorite || false,
      favOrder: editing?.fav_order || 0,
      groupId: editing?.group_id || "",
      order: editing?.order || 0,
      monitor: editing?.monitor ?? null,
      multiMonitor: editing?.multi_monitor || false,
      // 高级区（SaveArgs 契约：colorDepth / redirectClipboard / postConnectCommand）
      colorDepth: adv.colorDepth,
      redirectClipboard: adv.clipboard,
      postConnectCommand: adv.postCommand,
      otpCode: refsOtp(),
    };
  }

  // 网关凭据输入引用（token/用户名/密码/OTP 在网关区局部作用域内创建）
  function gwAuthToken() { return gwSec._token?.value ?? ""; }
  function gwAuthUser() { return gwSec._user?.value ?? ""; }
  function gwAuthPass() { return gwSec._pass?.value ?? ""; }
  function refsOtp() { return gwSec._otp?.value?.trim() ?? ""; }
  function refsPre() { return knSec._refs?.pre?.value?.trim() ?? ""; }

  async function doSave(andConnect) {
    const args = await collectArgs();
    if (!args) return;
    try {
      const view = await invoke("save_connection", { args });
      await refreshData();
      if (andConnect) {
        const conn = state.connections.find((c) => c.id === view.id) || view;
        state.stack = [];
        renderCurrent();
        startSession(conn);
      } else {
        popPage();
        renderCurrent();
        toast(t("mob.action.save") + " ✓", "ok");
      }
    } catch (e) {
      err.textContent = String(e);
      err.classList.remove("m-hidden");
    }
  }

  return page;
}

/* =========================================================================
 * M10 连接进度页（§5 M10：真实阶段时间戳 + 真实返回值绑定 + 错误分类 + 查看日志）
 * 后端无 session:phase 事件通道（grep session.rs 只有 rdp-frame-<sid> /
 * rdp-native-view-open|failed-<sid>）→ 本次用「真实调用边界」驱动：
 *   解析目标：无敲门/无网关时用 test_connection（真实 DNS+TCP 探测，耗时即结果）；
 *   敲门/网关/NLA/协商：由 session_start 单次调用覆盖，成功=这些步全部 done，
 *                        失败按 classifyError 的真实错误码定位到具体步；
 *   首帧：绑定 session_start 返回的协商分辨率。
 * ========================================================================= */

/** 步骤表（随配置出现：敲门/网关未启用则不出现）。 */
function buildSteps(conn) {
  const steps = [{ key: "resolve", label: t("mob.progress.step.resolve") }];
  if (conn?.knock?.enabled) steps.push({ key: "knock", label: t("mob.progress.step.knock") });
  if (conn?.gateway) steps.push({ key: "gateway", label: t("mob.progress.step.gateway") });
  steps.push(
    { key: "nla", label: t("mob.progress.step.nla") },
    { key: "negotiate", label: t("mob.progress.step.negotiate") },
    { key: "firstFrame", label: t("mob.progress.step.firstFrame") },
  );
  return steps;
}

/** 会话数上限（§5 M3：显式 4；超限提示并引导去会话页断开）。 */
function sessionSlotOk() {
  if (state.sessionConns.size < MAX_SESSIONS) return true;
  confirmDialog(t("mob.session.cap"), t("mob.session.capHint"), () => {
    state.tab = "sessions";
    state.stack = [];
    renderCurrent();
  });
  return false;
}

/** 蜂窝网络首连提醒（§5 M7）：navigator.connection 判定非 Wi-Fi，首次提醒一次。 */
function cellularWarn() {
  if (!LS_GET("mob.cell.warn", true)) return Promise.resolve(true);
  if (LS_GET("mob.cell.suppress", false)) return Promise.resolve(true);
  const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const type = String(c?.type || "").toLowerCase();
  // 浏览器仅在部分内核暴露 type；未知时不打扰用户（不做假判定）
  if (!type || type === "wifi" || type === "ethernet") return Promise.resolve(true);
  return new Promise((resolve) => {
    const mask = h("div", "m-dialog-mask");
    const dlg = h("div", "m-dialog");
    dlg.appendChild(h("div", "m-dialog-title", t("mob.settings.cellular")));
    dlg.appendChild(h("div", "m-dialog-body", t("mob.cellular.warn")));
    const btns = h("div", "m-dialog-btns");
    btns.style.marginTop = "14px";
    const done = (ok) => { mask.remove(); resolve(ok); };
    btns.appendChild(btn("m-btn", t("mob.action.cancel"), () => done(false)));
    btns.appendChild(btn("m-btn", t("mob.cellular.once"), () => {
      LS_SET("mob.cell.suppress", true);
      done(true);
    }));
    btns.appendChild(btn("m-btn primary", t("mob.progress.ok"), () => done(true)));
    dlg.appendChild(btns);
    mask.appendChild(dlg);
    state.root.appendChild(mask);
  });
}

async function startSession(conn, otpTry) {
  if (state.canvasOpen) return;
  if (!sessionSlotOk()) return;
  if (!(await cellularWarn())) return;

  const steps = buildSteps(conn);
  const otpAttempt = otpTry || 0;

  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(h("span", "m-topbar-title auto-shrink ell", conn.name || conn.host));
  page.appendChild(top);
  const content = h("div", "m-content");
  const stepsEl = h("div", "m-steps");
  content.appendChild(stepsEl);
  const errEl = h("div", "m-field-err m-hidden");
  content.appendChild(errEl);
  const btnRow = h("div", "m-btn-row m-hidden");
  content.appendChild(btnRow);
  page.appendChild(content);
  // P0-2 取消泄漏修复：取消置位 + 尽力兜底 stop；session_start 返回后再判一次，
  // 已取消则立即停掉刚建立的会话并返回，不再 openCanvas 进画布拉帧
  let cancelled = false;
  let startedSid = "";
  page.appendChild(btn("m-btn block", t("mob.progress.cancel"), async () => {
    cancelled = true;
    if (startedSid) { try { await input.stopSession(startedSid); } catch { /* 已断 */ } }
    state.stack = state.stack.filter((x) => x.name !== "progress");
    renderCurrent();
  }));
  page.style.zIndex = "5";

  state.stack.push({ name: "progress", data: { host: page } });
  history.pushState({ mobRoot: true, layer: state.stack.length }, "");

  const stepEls = steps.map((s) => {
    const el = h("div", "m-step");
    el.appendChild(h("span", "m-step-ico", "○"));
    const wrap = h("div", "auto-shrink");
    wrap.appendChild(h("div", "", s.label));
    el.appendChild(wrap);
    stepsEl.appendChild(el);
    return el;
  });

  const setStep = (i, cls, sub) => {
    const el = stepEls[i];
    if (!el) return;
    el.className = "m-step " + cls;
    el.firstChild.textContent = cls === "done" ? "✓" : cls === "fail" ? "✕" : "●";
    const subEl = el.lastChild.querySelector(".m-step-sub") || h("div", "m-step-sub");
    subEl.textContent = sub || "";
    el.lastChild.appendChild(subEl);
  };
  const t0 = performance.now();
  const elapsed = () => `${Math.round(performance.now() - t0)}ms`;

  try {
    // ---- 步骤 1：解析目标（可直接探测时给出真实 TCP 耗时）----
    setStep(0, "active");
    if (!conn.gateway && !conn.knock?.enabled) {
      const p = await callOpt("test_connection", { host: conn.host, port: conn.port });
      logStep(`test_connection ${conn.host}:${conn.port} -> ${p.ok ? p.value + "ms" : p.error}`);
      setStep(0, "done", p.ok ? `${p.value}ms` : "");
    } else {
      // 目标在网关/敲门之后才可达：仅记真实时间戳，不做假探测
      setStep(0, "done", elapsed());
    }
    if (cancelled) return;
    logStep(`session_start -> ${conn.host}:${conn.port} steps=${steps.map((s) => s.key).join(",")} otp=${otpAttempt}`);

    // ---- 敲门/网关/NLA/协商 共由 session_start 覆盖：先点亮第一个待办步 ----
    const idxOf = (k) => steps.findIndex((s) => s.key === k);
    const pendingKeys = ["knock", "gateway", "nla"].map(idxOf).filter((i) => i >= 0);
    const firstPending = pendingKeys.length ? Math.min(...pendingKeys) : idxOf("nla");
    setStep(firstPending, "active");

    // 桌面 rdp-view.js:98 同款：session_start({ profileId, password: "" })
    // （密码为空 = 使用已加密存储的连接密码）
    const tCall = performance.now();
    const res = await invoke("session_start", { profileId: conn.id, password: "" });
    const callMs = Math.round(performance.now() - tCall);
    startedSid = res?.session_id || res?.sessionId || "";
    logStep(`session_start returned in ${callMs}ms sid=${startedSid} res=${JSON.stringify(res || {}).slice(0, 200)}`);
    if (cancelled) {
      if (startedSid) { try { await input.stopSession(startedSid); } catch { /* 已断 */ } }
      return;
    }
    // 真实返回值：敲门/网关（若启用）/NLA/协商 全部完成
    for (const i of pendingKeys) setStep(i, "done", `${callMs}ms`);
    const nonegIdx = idxOf("negotiate");
    if (nonegIdx >= 0) setStep(nonegIdx, "done", `${callMs}ms`);
    // 首帧：绑定协商分辨率（画布随即接管渲染）
    const ffIdx = idxOf("firstFrame");
    if (ffIdx >= 0) {
      const w = res?.width || res?.w || 0;
      const hh = res?.height || res?.h || 0;
      setStep(ffIdx, "done", w && hh ? `${w}×${hh}` : elapsed());
    }
    await new Promise((r) => setTimeout(r, 120)); // 让最后一帧渲染可见
    if (cancelled) {
      // 等待期间用户已取消：会话已在上面建立，兜底停掉
      if (startedSid) { try { await input.stopSession(startedSid); } catch { /* 已断 */ } }
      return;
    }
    state.stack = state.stack.filter((x) => x.name !== "progress");
    renderCurrent();
    openCanvas(conn, res);
  } catch (e) {
    const msg = String(e);
    const kind = classifyError(msg);
    logStep(`session_start failed [${kind.code}]: ${msg}`);
    // OTP 二次认证（桌面 main.js:883 同语义：错误串含 otp_required → 弹码重试）
    if (kind.code === "otp_required" && otpAttempt < 3) {
      state.stack = state.stack.filter((x) => x.name !== "progress");
      renderCurrent();
      promptOtp(conn, otpAttempt + 1, "");
      return;
    }
    // NLA 凭据缺失：弹补填层（用户名/密码 + 存入此连接）
    if (["nla", "logoff"].includes(kind.code) && otpAttempt < 3) {
      state.stack = state.stack.filter((x) => x.name !== "progress");
      renderCurrent();
      promptCreds(conn, msg);
      return;
    }
    // 失败：按真实错误码定位到具体步骤（§5 M10）
    const failIdx = steps.findIndex((s) => s.key === kind.step);
    setStep(failIdx >= 0 ? failIdx : steps.length - 1, "fail", t(kind.key));
    errEl.textContent = `${t(kind.key)}\n${msg}`;
    errEl.classList.remove("m-hidden");
    btnRow.classList.remove("m-hidden");
    btnRow.textContent = "";
    btnRow.appendChild(btn("m-btn primary", t("mob.progress.retry"), () => {
      state.stack = state.stack.filter((x) => x.name !== "progress");
      renderCurrent();
      startSession(conn);
    }));
    btnRow.appendChild(btn("m-btn", t("mob.progress.backEdit"), () => {
      state.stack = state.stack.filter((x) => x.name !== "progress");
      pushPage("form", { conn });
    }));
    btnRow.appendChild(btn("m-btn", t("mob.progress.viewLog"), () => showLogLayer()));
  }
}

/** 「查看日志」层（§5 M10）：本次运行的真实时序（含后端原文），可复制。 */
function showLogLayer() {
  const mask = h("div", "m-dialog-mask");
  const dlg = h("div", "m-dialog");
  dlg.appendChild(h("div", "m-dialog-title", t("mob.log.title")));
  const pre = h("pre", "m-log");
  pre.textContent = state.probeLog.length ? state.probeLog.slice(-60).join("\n") : t("mob.log.empty");
  dlg.appendChild(pre);
  const btns = h("div", "m-dialog-btns");
  btns.style.marginTop = "14px";
  btns.appendChild(btn("m-btn", t("mob.action.cancel"), () => mask.remove()));
  btns.appendChild(btn("m-btn primary", t("mob.export.copy"), async () => {
    if (await copyText(state.probeLog.join("\n"))) toast(t("mob.export.copied"), "ok");
  }));
  dlg.appendChild(btns);
  mask.appendChild(dlg);
  state.root.appendChild(mask);
}

/** OTP 重试入口：set_gateway_otp 失败则带错误重开（计数递增）。 */
function promptOtp(conn, attempt, errorText) {
  showOtpLayer(conn, {
    attempt,
    error: errorText,
    onSubmit: async (code) => {
      const s = await callOpt("set_gateway_otp", { code });
      if (!s.ok) { promptOtp(conn, attempt + 1, s.error); return; }
      startSession(conn, attempt);
    },
  });
}

/** NLA 凭据补填层（§5 M9：用户名/密码 + 存入此连接 → 后端加密存储）。 */
function promptCreds(conn, errorText) {
  const mask = h("div", "m-dialog-mask");
  const dlg = h("div", "m-dialog");
  dlg.appendChild(h("div", "m-dialog-title", t("mob.creds.title")));
  dlg.appendChild(h("div", "m-dialog-body ell", `${conn.name || conn.host}${errorText ? "\n" + String(errorText).slice(0, 120) : ""}`));
  dlg.appendChild(h("label", "m-label", t("mob.creds.user")));
  const user = h("input", "m-input");
  user.value = conn.username || "";
  dlg.appendChild(user);
  dlg.appendChild(h("label", "m-label", t("mob.creds.pass")));
  const pass = h("input", "m-input");
  pass.type = "password";
  dlg.appendChild(pass);
  const keepRow = h("label", "m-check-row");
  const keep = document.createElement("input");
  keep.type = "checkbox";
  keep.checked = true;
  keepRow.appendChild(keep);
  keepRow.appendChild(h("span", "auto-shrink", t("mob.creds.save")));
  dlg.appendChild(keepRow);
  const errEl = h("div", "m-field-err m-hidden");
  dlg.appendChild(errEl);
  const btns = h("div", "m-dialog-btns");
  btns.style.marginTop = "14px";
  btns.appendChild(btn("m-btn", t("mob.action.cancel"), () => mask.remove()));
  btns.appendChild(btn("m-btn primary", t("mob.creds.submit"), async () => {
    const u = user.value.trim();
    const p = pass.value;
    if (!u || !p) { errEl.textContent = t("err.hostEmpty"); errEl.classList.remove("m-hidden"); return; }
    mask.remove();
    if (keep.checked) {
      // 存入此连接：save_connection 加密落库（password → DPAPI/secret::protect）
      // 注意：网关配置按已存视图原样回传（token/password 留空 = 后端沿用密文），
      // 不能传 null（null 语义是「直连」，会抹掉已配网关）；knock 传 null = 沿用。
      const gv0 = conn.gateway;
      const a = await callOpt("save_connection", {
        args: {
          id: conn.id,
          name: conn.name || conn.host,
          host: conn.host,
          port: conn.port,
          username: u,
          password: p,
          group: conn.group || "",
          resolutionKind: conn.resolution_kind || "fit_window",
          customW: conn.custom_w || 0,
          customH: conn.custom_h || 0,
          favorite: !!conn.favorite,
          favOrder: conn.fav_order || 0,
          groupId: conn.group_id || "",
          order: conn.order || 0,
          monitor: conn.monitor ?? null,
          multiMonitor: !!conn.multi_monitor,
          preConnectCommand: conn.pre_connect_command || "",
          gateway: gv0 ? {
            host: gv0.host,
            port: gv0.port,
            useTls: gv0.use_tls !== false,
            auth: gv0.auth || "token",
            token: "",
            username: gv0.username || "",
            password: "",
            resourceId: gv0.resource_id || "",
            allowSelfSigned: !!gv0.allow_self_signed,
            fallbacks: (gv0.fallbacks || []).map((f) => ({
              host: f.host, port: f.port, useTls: f.use_tls !== false, allowSelfSigned: !!f.allow_self_signed,
            })),
            fingerprint: gv0.fingerprint || "",
          } : null,
          knock: null,
        },
      });
      if (!a.ok) logStep(`save creds failed: ${a.error}`);
      else await refreshData();
    }
    // 本次连接直接用补填的凭据（不依赖是否落库）
    try {
      const res = await invoke("session_start", { profileId: conn.id, password: p });
      openCanvas(conn, res);
    } catch (e2) {
      logStep(`session_start with creds failed: ${String(e2)}`);
      toast(String(e2), "bad");
    }
  }));
  dlg.appendChild(btns);
  mask.appendChild(dlg);
  state.root.appendChild(mask);
}

/** OTP 输入层（M9：6 位定长数字 + 重试计数 + 错误内联）。 */
function showOtpLayer(conn, opts) {
  const attempt = opts?.attempt || 1;
  const mask = h("div", "m-dialog-mask");
  const dlg = h("div", "m-dialog");
  dlg.appendChild(h("div", "m-dialog-title", t("mob.otp.title")));
  dlg.appendChild(h("div", "m-dialog-body ell", conn?.name || conn?.host || ""));
  const code = h("input", "m-otp-code");
  code.type = "text";
  code.inputMode = "numeric";
  code.maxLength = 6;
  code.autocomplete = "one-time-code";
  code.addEventListener("input", () => { code.value = code.value.replace(/\D/g, "").slice(0, 6); });
  dlg.appendChild(code);
  if (attempt > 1) dlg.appendChild(h("div", "m-set-val", t("mob.otp.retry", { n: attempt })));
  const errEl = h("div", "m-field-err");
  if (opts?.error) errEl.textContent = String(opts.error);
  dlg.appendChild(errEl);
  const btns = h("div", "m-dialog-btns");
  btns.style.marginTop = "14px";
  btns.appendChild(btn("m-btn", t("mob.action.cancel"), () => mask.remove()));
  btns.appendChild(btn("m-btn primary", t("mob.otp.submit"), () => {
    const v = code.value.trim();
    if (!/^\d{6}$/.test(v)) { errEl.textContent = t("mob.otp.badLen"); return; }
    mask.remove();
    opts?.onSubmit?.(v);
  }));
  dlg.appendChild(btns);
  mask.appendChild(dlg);
  state.root.appendChild(mask);
  code.focus();
}

/* =========================================================================
 * 画布（M4）打开/退出/断开
 * ========================================================================= */
function openCanvas(conn, sessionView) {
  if (state.canvasOpen) return;
  // 真机排查打点：进入画布（sid + 协商分辨率）
  console.error(`[mob] openCanvas sid=${sessionView.session_id || sessionView.sessionId} canvas=${sessionView.width}x${sessionView.height} demo=${sessionView.demo} native_view=${sessionView.native_view ?? sessionView.nativeView}`);
  const canvas = new SessionCanvas({
    conn,
    session: sessionView,
    toast,
    onExit: () => exitCanvasToSessions(),                       // ⤓ 会话保活
    onClosed: (reason) => {
      // canvas.js 事件/断开路径已自行 destroy()；此处只收壳 + 刷新会话列表
      const sid = canvas.sid;
      const e = state.sessionConns.get(sid);
      if (e) e.fps = canvas.fps || 0;
      closeCanvasHost();
      if (reason) {
        // 断线：置灰 + 原因 + 重连（§5 M3），不直接丢弃
        state.deadSessions.set(sid, { conn, reason: String(reason), at: Date.now() });
        state.sessionConns.delete(sid);
        toast(`${t("mob.err.disconnected")}: ${reason}`, "bad");
      } else {
        state.sessionConns.delete(sid);
        state.deadSessions.delete(sid);
        toast(t("mob.dock.disconnect") + " ✓", "ok");
      }
      logStep(`canvas closed sid=${sid} reason=${reason || "-"}`);
      syncSessions();
      renderCurrent();
    },
    onReconnect: async () => {
      // 重连 = 停旧 + 重新 start（信息面板入口）
      try { await input.stopSession(state.canvas.sid); } catch { /* 已断 */ }
      state.canvas.destroy();
      closeCanvasHost();
      await syncSessions();
      startSession(conn);
    },
  });
  // 会话条目：记录起始时刻（M3 时长）与帧率来源（M3 实时帧率）
  state.sessionConns.set(canvas.sid, { conn, startedAt: Date.now(), fps: 0, external: false });
  canvas.mount();
  state.canvas = canvas;
  state.canvasOpen = true;
  history.pushState({ mobRoot: true, layer: "canvas" }, "");
  renderCurrent(); // 隐藏 Tab
  canvas.updateModeBtn();
}

/** 薄条「⤓」/ 返回键：退回会话页，会话保活（不 stop）。 */
function exitCanvasToSessions() {
  rememberCanvasFps();
  state.canvas?.destroy();
  closeCanvasHost();
  state.tab = "sessions";
  state.stack = [];
  syncSessions();
  renderCurrent();
}

/** 画布关闭前把最后帧率存进会话条目（M3 实时帧率的历史值）。 */
function rememberCanvasFps() {
  const c = state.canvas;
  if (!c?.sid) return;
  const e = state.sessionConns.get(c.sid);
  if (e) e.fps = c.fps || 0;
}

/** 断开路径：stop + 关画布（canvas.js confirmDisconnect 内已 stop）。 */
function closeCanvasHost() {
  state.canvasOpen = false;
  state.canvas = null;
  renderCurrent();
}

/* =========================================================================
 * M3 会话页（§5 M3：快照缩略图 / 时长 / 实时帧率 / 4 上限 / 断线置灰+原因+重连）
 *   快照：snapshot::get_snapshot{profileId} -> {pngBase64,capturedAtMs}|null（取不到用灰块）
 *   帧率：画布 SessionCanvas.fps（同 sid 时实时），离开画布后保留最后值
 *   断线：onClosed(reason) 记入 state.deadSessions → 置灰 + 原因 + 重连（重连走 startSession）
 *   旧会话：state.sessionConns.external = 非本进程建立（桌面/上次运行），照常显示
 * ========================================================================= */
const thumbCache = new Map(); // conn.id -> dataURL|null（避免每秒重取）

function fmtDuration(startedAt) {
  if (!startedAt) return "—";
  const s = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function renderSessions() {
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(h("span", "m-topbar-title", t("mob.session.title")));
  const allBtn = btn("m-iconbtn", "⏻", async () => {
    for (const sid of [...state.sessionConns.keys()]) {
      try { await input.stopSession(sid); } catch { /* 已断 */ }
    }
    state.sessionConns.clear();
    state.deadSessions.clear();
    updateBadge();
    renderList();
  });
  allBtn.title = t("mob.session.disconnectAll");
  top.appendChild(allBtn);
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);
  const listWrap = h("div", "");
  content.appendChild(listWrap);

  // 时长走秒级 ticker（只改文本，不重建卡片/不重取快照）；离开本页自动停
  const tickEls = [];
  if (state.sessionsTimer) clearInterval(state.sessionsTimer);
  state.sessionsTimer = setInterval(() => {
    if (!listWrap.isConnected) { clearInterval(state.sessionsTimer); state.sessionsTimer = 0; return; }
    for (const { el, startedAt } of tickEls) {
      if (el.isConnected) el.textContent = t("mob.session.duration", { n: fmtDuration(startedAt) });
    }
  }, 1000);

  /** 快照缩略图：取不到（null/错误/无 profile）→ 灰块占位。 */
  function paintThumb(box, conn) {
    box.textContent = "";
    if (!conn?.id) { box.classList.add("m-thumb-empty"); box.appendChild(h("span", "", t("mob.session.thumbMissing"))); return; }
    const cached = thumbCache.get(conn.id);
    if (cached === null) {
      box.classList.add("m-thumb-empty");
      box.appendChild(h("span", "", t("mob.session.thumbMissing")));
      return;
    }
    if (cached) { const img = document.createElement("img"); img.src = cached; img.alt = ""; box.appendChild(img); return; }
    (async () => {
      const r = await callOpt("get_snapshot", { profileId: conn.id });
      const b64 = r.ok && r.value?.pngBase64 ? r.value.pngBase64 : "";
      if (b64) {
        const url = `data:image/png;base64,${b64}`;
        thumbCache.set(conn.id, url);
        if (box.isConnected) { box.textContent = ""; const img = document.createElement("img"); img.src = url; img.alt = ""; box.appendChild(img); }
      } else {
        thumbCache.set(conn.id, null);
        if (box.isConnected) { box.classList.add("m-thumb-empty"); box.textContent = ""; box.appendChild(h("span", "", t("mob.session.thumbMissing"))); }
      }
    })();
  }

  function card(sid, entry, dead) {
    const conn = entry?.conn || null;
    const cardEl = h("div", "m-card" + (dead ? " m-dead" : ""));
    // 左：快照缩略图（§5 M3）
    const thumb = h("div", "m-thumb");
    cardEl.appendChild(thumb);
    paintThumb(thumb, conn);

    const main = h("div", "m-card-main");
    main.appendChild(h("div", "m-card-title ell", conn?.name || sid.slice(0, 12)));
    main.appendChild(h("div", "m-card-sub ell", conn ? `${conn.host}:${conn.port}` : sid));
    // 时长 + 实时帧率
    const startedAt = entry?.startedAt || 0;
    const metaEl = h("div", "m-card-sub ell", t("mob.session.duration", { n: fmtDuration(startedAt) }));
    main.appendChild(metaEl);
    if (!dead) tickEls.push({ el: metaEl, startedAt });
    if (!dead) {
      const liveFps = state.canvas && state.canvas.sid === sid ? state.canvas.fps : (entry?.fps || 0);
      main.appendChild(h("div", "m-card-sub ell", t("mob.session.fps", { n: liveFps })));
      if (entry?.external) main.appendChild(h("div", "m-card-sub ell", t("mob.import.fromShare")));
    } else {
      main.appendChild(h("div", "m-card-sub ell", `${t("mob.session.dead")} · ${entry?.reason || ""}`));
    }
    cardEl.appendChild(main);

    if (!dead) {
      cardEl.appendChild(btn("m-btn", "▷ " + t("mob.session.resume"), () => {
        if (conn) resumeCanvas(conn, sid);
      }));
      cardEl.appendChild(btn("m-btn danger", t("mob.session.disconnect"), async () => {
        confirmDialog(t("mob.session.disconnect"), conn?.name || sid, async () => {
          try { await input.stopSession(sid); } catch { /* 已断 */ }
          state.sessionConns.delete(sid);
          updateBadge();
          renderList();
        });
      }));
    } else {
      // 断线：重连（复用 ARC 入口 startSession —— 旧会话在引擎侧已不存在）
      cardEl.appendChild(btn("m-btn primary", t("mob.session.reconnect"), () => {
        if (!conn) { toast(t("mob.session.emptyHint"), "bad"); return; }
        state.deadSessions.delete(sid);
        startSession(conn);
      }));
      cardEl.appendChild(btn("m-btn", t("mob.action.delete"), () => {
        state.deadSessions.delete(sid);
        renderList();
      }));
    }
    return cardEl;
  }

  function renderList() {
    listWrap.textContent = "";
    tickEls.length = 0;
    const live = [...state.sessionConns.entries()];
    const dead = [...state.deadSessions.entries()];
    if (!live.length && !dead.length) {
      const empty = h("div", "m-empty");
      empty.appendChild(h("div", "m-empty-ico", "🖥"));
      empty.appendChild(h("div", "", t("mob.session.empty")));
      empty.appendChild(h("div", "m-set-val", t("mob.session.emptyHint")));
      listWrap.appendChild(empty);
      return;
    }
    listWrap.appendChild(h("div", "m-set-val",
      t("mob.session.count.all", { n: live.length }) + ` / ${MAX_SESSIONS}`));
    for (const [sid, entry] of live) listWrap.appendChild(card(sid, entry, false));
    for (const [sid, entry] of dead) listWrap.appendChild(card(sid, entry, true));
  }

  syncSessions().then(renderList);
  renderList();
  return page;
}

/** 会话页「继续」：重新打开画布（会话已在后端活跃，无需 session_start；不占新会话额度）。 */
function resumeCanvas(conn, sid) {
  if (state.canvasOpen) return;
  const entry = state.sessionConns.get(sid);
  const view = {
    session_id: sid,
    sessionId: sid,
    width: conn?.custom_w || entry?.width || 1280,
    height: conn?.custom_h || entry?.height || 720,
    demo: false,
    native_ready: true,
    resolution_kind: "fit_window",
    native_view: false,
  };
  openCanvas(conn, view);
}

/* =========================================================================
 * M6 导入导出中心（方案 §5 M6：四入口全部接线，后端命令按实际签名调用）
 *   import_preview(paths) -> { entries[{source,entryIndex,name,host,port,username,duplicate}],
 *                              failures[{source,entryIndex,reason}] }
 *   import_commit({ args:{ paths, strategy:"skip|overwrite|keep_both",
 *                          items:[{source,entryIndex,groupId}] } })
 *        -> { added, skipped, overwritten, failed, failures[] }
 *   export_connections(path) -> n ｜ export_connection(id, path) ｜ export_dr_package(path) -> (..)
 * 设备路径问题（Android）：所有导入/导出命令都是「路径式」。WebView 的 <input type=file>
 * 不暴露设备路径 → 两级方案：
 *   ① 先请 Rust 把文本落到缓存目录：mobile_import_stage(name,text) -> path；
 *   ② 失败（老安装包无该命令 / 目录不可写）才改用 tauri-plugin-dialog 原生选择器
 *      （dialog:default 已授权，Android 侧插件会把所选文件缓存成本地真实路径）。
 * 导出文本（Blob + 剪贴板两路）走 mobile_export_payload(...)->{filename,text}。
 * ========================================================================= */

/** WebView 文件选择（input type=file，Android 通用）；返回 File[]。 */
function pickFiles(accept, multiple) {
  return new Promise((resolve) => {
    const inp = document.createElement("input");
    inp.type = "file";
    if (accept) inp.accept = accept;
    inp.multiple = !!multiple;
    inp.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(inp);
    let done = false;
    const finish = (files) => { if (done) return; done = true; inp.remove(); resolve(files); };
    inp.addEventListener("change", () => finish([...(inp.files || [])]));
    window.addEventListener("focus", () => setTimeout(() => finish([]), 1200), { once: true });
    inp.click();
  });
}

/** 原生选择器（tauri-plugin-dialog，Android 返回插件缓存后的真实路径）。缺失则空数组。 */
async function pickPathsViaDialog(filters, multiple) {
  try {
    const dlg = window.__TAURI__?.dialog;
    if (!dlg?.open) return [];
    const r = await dlg.open({ multiple: !!multiple, filters: filters || [] });
    if (r == null) return [];
    const arr = Array.isArray(r) ? r : [r];
    return arr.map(String).filter(Boolean);
  } catch (err) {
    logStep(`dialog.open failed: ${String(err)}`);
    return [];
  }
}

/** 打开导入向导（pushPage：返回键可退；prefill = 分享进来的 {name,text}）。 */
function openImportWizard(opts) {
  pushPage("import", opts || {});
}

function renderImportWizard(data) {
  const kind = data?.kind === "json" ? "json" : "rdp";
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(btn("m-back", "←", () => popPage()));
  top.appendChild(h("span", "m-topbar-title auto-shrink ell",
    t(kind === "json" ? "mob.transfer.json.title" : "mob.transfer.rdp.title")));
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);

  // 状态：paths 与 entries 一一对应（entries.source 即 path，提交时原样回传）
  const st = {
    files: [], paths: [], entries: [], failures: [],
    selected: new Set(), groupId: "", strategy: "skip", committed: false,
  };
  const statusEl = h("div", "m-set-val");
  statusEl.textContent = t("mob.import.loading");
  content.appendChild(statusEl);
  const listWrap = h("div", "");
  content.appendChild(listWrap);
  const errEl = h("div", "m-field-err m-hidden");
  content.appendChild(errEl);
  const formWrap = h("div", "m-hidden");
  content.appendChild(formWrap);

  // ---- 目标分组（用已加载分组）+ 去重策略三选一 ----
  formWrap.appendChild(h("label", "m-label", t("mob.import.target")));
  const groupSel = h("select", "m-input m-select");
  const optNone = h("option", "", t("mob.home.group.ungrouped"));
  optNone.value = "";
  groupSel.appendChild(optNone);
  for (const g of state.groups) {
    const o = h("option", "", g.name || g.id);
    o.value = g.id;
    groupSel.appendChild(o);
  }
  groupSel.addEventListener("change", () => { st.groupId = groupSel.value; });
  formWrap.appendChild(groupSel);

  formWrap.appendChild(h("label", "m-label", t("mob.import.strategy")));
  const strategyRow = h("div", "m-btn-row");
  const strategyDefs = [
    ["skip", "mob.transfer.dupe.skip"],
    ["overwrite", "mob.transfer.dupe.overwrite"],
    ["keep_both", "mob.transfer.dupe.keep"],
  ];
  const strategyBtns = [];
  for (const [v, k] of strategyDefs) {
    const b = btn("m-btn" + (st.strategy === v ? " primary" : ""), t(k), () => {
      st.strategy = v;
      strategyBtns.forEach(([vv, bb]) => bb.classList.toggle("primary", vv === v));
    });
    strategyBtns.push([v, b]);
    strategyRow.appendChild(b);
  }
  formWrap.appendChild(strategyRow);

  const submitBtn = btn("m-btn primary block", t("mob.import.submit"), doCommit);
  formWrap.appendChild(submitBtn);
  const reportWrap = h("div", "");
  formWrap.appendChild(reportWrap);

  const key = (e) => `${e.source}#${e.entryIndex}`;

  function showErr(msg) {
    errEl.textContent = String(msg);
    errEl.classList.remove("m-hidden");
    logStep(`import error: ${String(msg)}`);
  }

  /** 暂存不可用（命令缺失/写盘失败）降级提示：说明需要哪条命令（不伪造成功）。 */
  function showStageGap() {
    statusEl.classList.add("m-hidden");
    listWrap.textContent = "";
    const box = h("div", "m-card");
    const main = h("div", "m-card-main");
    main.appendChild(h("div", "m-card-title", t("mob.import.needStage")));
    main.appendChild(h("div", "m-card-sub ell2", st.files.map((f) => f.name).join("、")));
    box.appendChild(main);
    listWrap.appendChild(box);
    logStep(`import degraded: mobile_import_stage ${capGaps.get("mobile_import_stage") || ""}`);
  }

  /** 预览：列出条目（默认全选、重复项标注），失败逐条展示。 */
  async function loadPreview() {
    const r = await callOpt("import_preview", { paths: st.paths });
    if (!r.ok) {
      // JSON/rdp 解析失败：把后端原文（含 JSON Pointer）原样展示
      statusEl.classList.add("m-hidden");
      showErr(r.missing ? t("mob.import.needStage") : r.error);
      return;
    }
    st.entries = r.value?.entries || [];
    st.failures = r.value?.failures || [];
    st.selected = new Set(st.entries.map(key)); // 默认全选
    statusEl.classList.add("m-hidden");
    renderPreview();
    if (!st.entries.length) {
      showErr(t("mob.import.empty"));
      return;
    }
    formWrap.classList.remove("m-hidden");
  }

  function renderPreview() {
    listWrap.textContent = "";
    listWrap.appendChild(h("div", "m-set-val",
      t("mob.import.selected", { n: st.selected.size, total: st.entries.length })));
    for (const en of st.entries) {
      const row = h("label", "m-check-row");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = st.selected.has(key(en));
      cb.addEventListener("change", () => {
        if (cb.checked) st.selected.add(key(en)); else st.selected.delete(key(en));
        listWrap.firstChild.textContent = t("mob.import.selected", { n: st.selected.size, total: st.entries.length });
      });
      row.appendChild(cb);
      const main = h("div", "auto-shrink");
      main.appendChild(h("div", "ell", en.name || en.host));
      main.appendChild(h("div", "m-card-sub ell",
        `${en.host}:${en.port}${en.username ? " · " + en.username : ""}`));
      row.appendChild(main);
      if (en.duplicate) row.appendChild(h("span", "m-dup-tag", t("mob.import.dupTag")));
      listWrap.appendChild(row);
    }
    // 预览阶段就失败的条目（缺 Computer / JSON 非法 / 类型错）
    for (const f of st.failures) {
      const row = h("div", "m-field-err");
      row.textContent = `${f.source || ""}[${f.entryIndex ?? ""}]: ${f.reason || ""}`;
      listWrap.appendChild(row);
    }
  }

  async function doCommit() {
    if (st.committed) return;
    if (!st.selected.size) { showErr(t("mob.import.empty")); return; }
    submitBtn.disabled = true;
    const items = st.entries
      .filter((en) => st.selected.has(key(en)))
      .map((en) => ({ source: en.source, entryIndex: en.entryIndex, groupId: st.groupId }));
    logStep(`import_commit: paths=${st.paths.length} items=${items.length} strategy=${st.strategy}`);
    const r = await callOpt("import_commit", {
      args: { paths: st.paths, strategy: st.strategy, items },
    });
    submitBtn.disabled = false;
    if (!r.ok) { showErr(r.missing ? t("mob.import.needStage") : r.error); return; }
    st.committed = true;
    const v = r.value || {};
    reportWrap.textContent = "";
    reportWrap.appendChild(h("div", "m-set-head", t("mob.import.report")));
    reportWrap.appendChild(h("div", "m-set-val", t("mob.import.report.detail", {
      ok: v.added ?? 0, skip: v.skipped ?? 0, ow: v.overwritten ?? 0, fail: v.failed ?? 0,
    })));
    if ((v.failures || []).length) {
      reportWrap.appendChild(h("div", "m-set-head", t("mob.import.failures")));
      for (const line of v.failures) reportWrap.appendChild(h("div", "m-field-err", String(line)));
    }
    await refreshData();
    toast(t("mob.transfer.imported", { n: v.added ?? 0 }), "ok");
  }

  // ---- 初始化：分享预填 > WebView 选择 > 原生选择器（真实路径） ----
  (async () => {
    let items = (data?.prefill || []).slice();
    if (!items.length) {
      const files = await pickFiles(kind === "json" ? ".json,application/json" : ".rdp", true);
      if (files.length) {
        items = [];
        for (const f of files) {
          try { items.push({ name: f.name, text: await readFileText(f) }); }
          catch (e) { logStep(`read ${f.name} failed: ${String(e)}`); }
        }
      }
    }
    st.files = items;
    if (items.length) {
      // ① 文本落盘（缺口命令 mobile_import_stage）
      for (const it of items) {
        const p = await stageText(it.name, it.text);
        if (p) st.paths.push(p);
      }
      if (st.paths.length === items.length) { await loadPreview(); return; }
      // ② 落盘不可用 → 原生选择器拿真实路径，请用户重选同一批文件
      st.paths = [];
      showStageGap();
      const again = await pickPathsViaDialog(
        [{ name: kind === "json" ? "JSON" : "RDP", extensions: kind === "json" ? ["json"] : ["rdp"] }], true);
      if (again.length) { st.paths = again; listWrap.textContent = ""; await loadPreview(); }
      return;
    }
    // 用户没用 WebView 选择器（取消）→ 直接走原生选择器
    const paths = await pickPathsViaDialog(
      [{ name: kind === "json" ? "JSON" : "RDP", extensions: kind === "json" ? ["json"] : ["rdp"] }], true);
    if (!paths.length) { statusEl.classList.add("m-hidden"); toast(t("mob.action.cancel")); popPage(); return; }
    st.paths = paths;
    await loadPreview();
  })();

  return page;
}

/* ---------------- M6 导出（勾选连接 → JSON 文本 / .rdp；两路：下载 + 剪贴板） ---------------- */
function openExportSheet() {
  closeSheet();
  const mask = h("div", "m-sheet-mask");
  mask.addEventListener("click", closeSheet);
  const sheet = h("div", "m-sheet");
  sheet.addEventListener("click", (e) => e.stopPropagation());
  sheet.appendChild(h("div", "m-sheet-handle"));
  sheet.appendChild(h("div", "m-sheet-title", t("mob.transfer.export.title")));

  const body = h("div", "m-sheet-body");
  const selected = new Set(state.connections.map((c) => c.id)); // 默认全选
  const countEl = h("div", "m-set-val", t("mob.import.selected", { n: selected.size, total: state.connections.length }));
  body.appendChild(countEl);
  if (!state.connections.length) body.appendChild(h("div", "m-empty", t("mob.home.empty")));
  for (const c of state.connections) {
    const row = h("label", "m-check-row");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = true;
    cb.addEventListener("change", () => {
      if (cb.checked) selected.add(c.id); else selected.delete(c.id);
      countEl.textContent = t("mob.import.selected", { n: selected.size, total: state.connections.length });
    });
    row.appendChild(cb);
    const main = h("div", "auto-shrink");
    main.appendChild(h("div", "ell", c.name || c.host));
    main.appendChild(h("div", "m-card-sub ell", `${c.host}:${c.port}`));
    row.appendChild(main);
    body.appendChild(row);
  }
  sheet.appendChild(body);

  const btnRow = h("div", "m-btn-row");
  btnRow.style.padding = "10px 14px 16px";
  // ① JSON 文本（Blob 下载 + 复制剪贴板两路；后端 mobile_export_payload）
  btnRow.appendChild(btn("m-btn primary", t("mob.export.asJson"), () => doExportJson(selected)));
  // ② .rdp（优先 mobile_export_payload(kind=rdp) 拿文本；失败再逐条 export_connection）
  btnRow.appendChild(btn("m-btn", t("mob.export.asRdp"), () => doExportRdp([...selected])));
  sheet.appendChild(btnRow);

  state.root.appendChild(mask);
  state.root.appendChild(sheet);
}

/** 导出 JSON：优先拿到文本（下载 / 复制）；拿不到则走 export_connections(路径)。 */
async function doExportJson(selected) {
  const ids = [...selected];
  if (!ids.length) { toast(t("mob.import.empty"), "bad"); return; }
  closeSheet();
  logStep(`export json: ids=${ids.length}`);
  const r = await callOpt("mobile_export_payload", { kind: "json", ids });
  if (r.ok && r.value?.text) {
    const filename = r.value.filename || `easyrdp-export-${Date.now()}.json`;
    // 两路：下载 + 剪贴板（§5 M6）
    const okDl = downloadText(filename, r.value.text, "application/json;charset=utf-8");
    const okCp = await copyText(r.value.text);
    if (okDl) toast(t("mob.export.saved", { n: filename }), "ok");
    if (okCp) toast(t("mob.export.copied"), "ok");
    return;
  }
  // 降级（命令缺失 / 失败）：后端路径式导出（mobile_export_dir 或原生保存对话框给路径）
  // 注意：export_connections(path) 语义是「导出全部连接」，不按 ids 过滤 —— 降级路径
  // 会整库导出（含勾选外的连接）；按勾选导出以 mobile_export_payload 为准。
  const dir = await exportDir();
  if (!dir) { toast(t("mob.export.needDir"), "bad"); logStep("export degraded: no export dir"); return; }
  const path = `${dir}/easyrdp-connections-${Date.now()}.json`;
  const w = await callOpt("export_connections", { path });
  if (w.ok) toast(t("mob.export.saved", { n: path }), "ok");
  else toast(w.error, "bad");
}

/** 导出 .rdp：优先 mobile_export_payload(kind=rdp) 一次拿全文（下载+剪贴板）；
 *  失败再逐个 id 调 export_connection(id, path)（路径来自导出目录）。 */
async function doExportRdp(ids) {
  if (!ids.length) { toast(t("mob.import.empty"), "bad"); return; }
  closeSheet();
  logStep(`export rdp: ids=${ids.length}`);
  const p = await callOpt("mobile_export_payload", { kind: "rdp", ids });
  if (p.ok && p.value?.text) {
    const filename = p.value.filename || `easyrdp-connections-${Date.now()}.rdp`;
    const okDl = downloadText(filename, p.value.text, "text/plain;charset=utf-8");
    const okCp = await copyText(p.value.text);
    if (okDl) toast(t("mob.export.saved", { n: filename }), "ok");
    if (okCp) toast(t("mob.export.copied"), "ok");
    return;
  }
  // 降级：路径式逐条导出
  const dir = await exportDir();
  if (!dir) { toast(t("mob.export.needDir"), "bad"); return; }
  let ok = 0;
  for (const id of ids) {
    const c = state.connections.find((x) => x.id === id);
    const safe = String(c?.name || c?.host || id).replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
    const path = `${dir}/${safe}.rdp`;
    const r = await callOpt("export_connection", { id, path });
    if (r.ok) ok += 1; else logStep(`export_connection ${id} failed: ${r.error}`);
  }
  toast(t("mob.transfer.exported", { n: ok }), ok ? "ok" : "bad");
}

/** 导出目录：mobile_export_dir()（app_cache_dir/exports）→ 原生保存对话框选目录 → 空串 = 不可用。 */
async function exportDir() {
  const r = await callOpt("mobile_export_dir", {});
  if (r.ok && typeof r.value === "string" && r.value.trim()) return r.value.trim().replace(/\/+$/, "");
  try {
    const dlg = window.__TAURI__?.dialog;
    if (dlg?.save) {
      const p = await dlg.save({ defaultPath: "easyrdp-export.json" });
      if (p) return String(p).replace(/\/[^/]*$/, "");
    }
  } catch (err) { logStep(`dialog.save failed: ${String(err)}`); }
  return "";
}

/* ---------------- M6 灾备包（export_dr_package / 导入） ---------------- */
function openBackupSheet() {
  closeSheet();
  const mask = h("div", "m-sheet-mask");
  mask.addEventListener("click", closeSheet);
  const sheet = h("div", "m-sheet");
  sheet.addEventListener("click", (e) => e.stopPropagation());
  sheet.appendChild(h("div", "m-sheet-handle"));
  sheet.appendChild(h("div", "m-sheet-title", t("mob.transfer.backup.title")));
  const add = (ico, label, action) => {
    const b = h("button", "m-sheet-item");
    b.appendChild(h("span", "m-sheet-ico", ico));
    const wrap = h("span", "auto-shrink");
    wrap.appendChild(h("div", "", label));
    b.appendChild(wrap);
    b.addEventListener("click", () => { closeSheet(); action(); });
    sheet.appendChild(b);
  };
  add("📤", t("mob.backup.export"), doExportBackup);
  add("📥", t("mob.backup.import"), doImportBackup);
  state.root.appendChild(mask);
  state.root.appendChild(sheet);
}

async function doExportBackup() {
  const dir = await exportDir();
  if (!dir) { toast(t("mob.backup.need"), "bad"); return; }
  const path = `${dir}/easyrdp-dr-${Date.now()}.json`;
  logStep(`export_dr_package -> ${path}`);
  const r = await callOpt("export_dr_package", { path });
  if (!r.ok) { toast(r.error, "bad"); return; }
  // 返回 (连接数, 分组数, 模板数, 设置是否含入)
  const v = Array.isArray(r.value) ? r.value : [];
  toast(t("mob.transfer.exported", { n: v[0] ?? 0 }) + " · " + path, "ok");
}

async function doImportBackup() {
  // 灾备包 = 单 JSON（含连接/分组/模板/设置）；import_dr_package 恢复全部四段，
  // 命令缺失/失败时才降级为「仅连接」的 import_connections。
  let paths = [];
  const files = await pickFiles(".json,application/json", false);
  for (const f of files) {
    try {
      const p = await stageText(f.name, await readFileText(f));
      if (p) paths.push(p);
    } catch { /* 读失败 */ }
  }
  if (!paths.length) paths = await pickPathsViaDialog([{ name: "JSON", extensions: ["json"] }], false);
  if (!paths.length) { toast(t("mob.export.needDir"), "bad"); return; }
  const dr = await callOpt("import_dr_package", { path: paths[0] });
  if (dr.ok) {
    await refreshData();
    renderCurrent();
    // 返回 { connections, groups, templates, skipped }（不新增词条：复用已导入提示）
    const d = dr.value || {};
    logStep(`import_dr_package ok: conn=${d.connections ?? 0} grp=${d.groups ?? 0} tpl=${d.templates ?? 0} skip=${d.skipped ?? 0}`);
    toast(t("mob.backup.imported"), "ok");
    return;
  }
  if (!dr.missing) { toast(dr.error, "bad"); return; }
  // 降级：仅按连接 JSON 恢复（分组/模板/设置不随包恢复）
  const r = await callOpt("import_connections", { path: paths[0] });
  if (!r.ok) { toast(r.error, "bad"); return; }
  await refreshData();
  renderCurrent();
  const v = Array.isArray(r.value) ? r.value : [];
  toast(t("mob.backup.imported") + ` (+${v[0] ?? 0} / ${v[1] ?? 0})`, "ok");
}

/* =========================================================================
 * 工具页（M6 四入口 + M5 模板库入口，§5）
 * ========================================================================= */
function renderTools() {
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(h("span", "m-topbar-title", t("mob.tab.tools")));
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);

  const entries = [
    ["📦", "mob.transfer.rdp.title", "mob.transfer.rdp.desc", () => openImportWizard({ kind: "rdp" })],
    ["🧾", "mob.transfer.json.title", "mob.transfer.json.desc", () => openImportWizard({ kind: "json" })],
    ["📤", "mob.transfer.export.title", "mob.transfer.export.desc", () => openExportSheet()],
    ["🛡", "mob.transfer.backup.title", "mob.transfer.backup.desc", () => openBackupSheet()],
    ["🗂", "mob.tpl.title", "mob.tpl.empty", () => pushPage("templates")],
  ];
  for (const [ico, titleKey, descKey, action] of entries) {
    const card = h("div", "m-card");
    card.appendChild(h("span", "m-sheet-ico", ico));
    const main = h("div", "m-card-main");
    main.appendChild(h("div", "m-card-title", t(titleKey)));
    main.appendChild(h("div", "m-card-sub ell2", t(descKey)));
    card.appendChild(main);
    card.addEventListener("click", action);
    content.appendChild(card);
  }
  return page;
}

/* =========================================================================
 * M5 模板库（§5 M5：列表 / 套用（预填表单）/ 导出 .erdp-template / 删除 / 导入模板包）
 *   list_templates() ｜ save_template_from_connection{id,name,description,tags}
 *   template_export{ids,path} -> n ｜ delete_template{id}
 *   template_import_preview{path} -> {entries,failures} ｜ template_import_commit{path,ids}
 * ========================================================================= */
function renderTemplates() {
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(btn("m-back", "←", () => popPage()));
  top.appendChild(h("span", "m-topbar-title", t("mob.tpl.title")));
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);
  const listWrap = h("div", "");
  content.appendChild(listWrap);

  async function load() {
    listWrap.textContent = "";
    const r = await callOpt("list_templates", undefined);
    const templates = r.ok ? (r.value || []) : [];
    if (!templates.length) {
      const empty = h("div", "m-empty");
      empty.appendChild(h("div", "m-empty-ico", "🗂"));
      empty.appendChild(h("div", "", t("mob.tpl.empty")));
      listWrap.appendChild(empty);
      return;
    }
    for (const tp of templates) {
      const card = h("div", "m-card");
      const main = h("div", "m-card-main");
      main.appendChild(h("div", "m-card-title ell", tp.name || tp.id));
      main.appendChild(h("div", "m-card-sub ell",
        `${tp.host || ""}${tp.port ? ":" + tp.port : ""}${tp.description ? " · " + tp.description : ""}`));
      card.appendChild(main);
      const row = h("div", "m-btn-row");
      // 套用：预填表单（save_connection 新建，不动模板本身）
      // TemplateView 字段随 serde camelCase：resolutionKind/customW/customH/multiMonitor
      row.appendChild(btn("m-btn", t("mob.tpl.use"), () => pushPage("form", {
        conn: {
          name: tp.name,
          host: tp.host,
          port: tp.port,
          username: tp.username,
          resolution_kind: tp.resolutionKind || "fit_window",
          custom_w: tp.customW || 0,
          custom_h: tp.customH || 0,
          monitor: tp.monitor ?? null,
          multi_monitor: !!tp.multiMonitor,
          gateway: tp.gateway || null,
        },
        fromTemplate: tp,
      })));
      // 导出单模板 → .erdp-template（路径：缺口目录或原生保存对话框）
      row.appendChild(btn("m-btn", t("mob.tpl.export"), async () => {
        const dir = await exportDir();
        if (!dir) { toast(t("mob.export.needDir"), "bad"); return; }
        const safe = String(tp.name || tp.id).replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
        const path = `${dir}/${safe}.erdp-template`;
        const e = await callOpt("template_export", { ids: [tp.id], path });
        if (e.ok) toast(t("mob.transfer.exported", { n: e.value ?? 1 }) + " · " + path, "ok");
        else toast(e.error, "bad");
      }));
      row.appendChild(btn("m-btn danger", t("mob.tpl.delete"), () => {
        confirmDialog(t("mob.tpl.delete"), tp.name || tp.id, async () => {
          const d = await callOpt("delete_template", { id: tp.id });
          if (d.ok) { toast(t("mob.toast.deleted"), "ok"); load(); }
          else toast(d.error, "bad");
        });
      }));
      card.appendChild(row);
      listWrap.appendChild(card);
    }
  }

  // 导入模板包（.erdp-template/.erdp-templates）：预览 → 全选提交
  content.appendChild(btn("m-btn block", "＋ " + t("mob.tpl.import"), async () => {
    let paths = [];
    const files = await pickFiles(".erdp-template,.erdp-templates,.json", false);
    for (const f of files) {
      try {
        const p = await stageText(f.name, await readFileText(f));
        if (p) paths.push(p);
      } catch { /* 读失败 */ }
    }
    if (!paths.length) paths = await pickPathsViaDialog([{ name: "EasyRDP Template", extensions: ["erdp-template", "erdp-templates", "json"] }], false);
    if (!paths.length) { toast(t("mob.import.needStage"), "bad"); return; }
    const pv = await callOpt("template_import_preview", { path: paths[0] });
    if (!pv.ok) { toast(pv.error, "bad"); return; }
    const ids = (pv.value?.entries || []).map((e) => e.id);
    if (!ids.length) { toast(t("mob.import.empty"), "bad"); return; }
    const cm = await callOpt("template_import_commit", { path: paths[0], ids });
    if (!cm.ok) { toast(cm.error, "bad"); return; }
    toast(t("mob.tpl.imported"), "ok");
    load();
  }));

  load();
  return page;
}

/* =========================================================================
 * M7 设置（我的，§5 M7；P1 落地：外观/语言/会话/组合键管理/反馈/关于）
 * ========================================================================= */
function renderProfile() {
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(h("span", "m-topbar-title", t("mob.tab.profile")));
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);

  // ---- 外观：主题三选 + 强调色三色块（§5 M7）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.appearance")));
  const themeRow = h("div", "m-btn-row");
  themeRow.style.padding = "4px";
  for (const [v, key] of [["dark", "mob.settings.theme.dark"], ["light", "mob.settings.theme.light"], ["system", "mob.settings.theme.system"]]) {
    themeRow.appendChild(btn("m-btn" + (LS_STR("mob.theme", "dark") === v ? " primary" : ""), t(key), () => {
      LS_SET("mob.theme", v);
      applyMobTheme();
      renderCurrent();
    }));
  }
  content.appendChild(themeRow);

  content.appendChild(h("div", "m-set-head", t("mob.settings.accent")));
  const accRow = h("div", "m-btn-row");
  accRow.style.padding = "4px";
  const accColors = { a1: "#3b82f6", a2: "#10b981", a3: "#8b5cf6" };
  for (const [v, key] of [["a1", "mob.settings.accent.a1"], ["a2", "mob.settings.accent.a2"], ["a3", "mob.settings.accent.a3"]]) {
    const b = h("button", "m-acc-dot" + (LS_STR("mob.accent", "a1") === v ? " on" : ""));
    b.style.background = accColors[v];
    b.title = t(key);
    b.addEventListener("click", () => {
      LS_SET("mob.accent", v);
      applyMobTheme();
      renderCurrent();
    });
    accRow.appendChild(b);
    accRow.appendChild(h("span", "m-set-val", t(key)));
  }
  content.appendChild(accRow);

  // ---- 语言（四语，§4.6）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.lang")));
  const langRow = h("div", "m-btn-row");
  langRow.style.flexWrap = "wrap";
  langRow.style.padding = "4px";
  for (const l of SUPPORTED_LANGS) {
    const labelKey = { "zh-CN": "mob.settings.lang.zhCN", "zh-TW": "mob.settings.lang.zhTW", en: "mob.settings.lang.en", ko: "mob.settings.lang.ko" }[l.code] || l.label;
    langRow.appendChild(btn("m-btn" + (getLang() === l.code ? " primary" : ""), t(labelKey), async () => {
      LS_SET("mob.lang", l.code);
      await setLang(l.code);
      renderCurrent();
    }));
  }
  content.appendChild(langRow);

  // ---- 会话 ----
  content.appendChild(h("div", "m-set-head", t("mob.settings.session")));
  const fpsRow = h("div", "m-set-row");
  fpsRow.appendChild(h("span", "auto-shrink", t("mob.settings.session.fps.badge")));
  const fpsSw = h("button", "m-switch" + (LS_GET("mob.fps.badge", true) ? " on" : ""));
  fpsSw.addEventListener("click", () => {
    const v = !LS_GET("mob.fps.badge", true);
    LS_SET("mob.fps.badge", v);
    fpsSw.classList.toggle("on", v);
  });
  fpsRow.appendChild(fpsSw);
  content.appendChild(fpsRow);

  // 默认触控模式
  const touchRow = h("div", "m-set-row");
  touchRow.appendChild(h("span", "auto-shrink", t("mob.dock.touch")));
  const touchSel = h("div", "m-btn-row");
  for (const m of ["direct", "trackpad"]) {
    touchSel.appendChild(btn("m-btn" + (LS_STR("mob.touch.mode", "direct") === m ? " primary" : ""), t(`mob.touch.${m}`), () => {
      LS_SET("mob.touch.mode", m);
      renderCurrent();
    }));
  }
  touchRow.appendChild(touchSel);
  content.appendChild(touchRow);

  // 默认分辨率（§5 M7：新连接默认值，写入 mob.session.res，M2 表单读取）
  const resRow = h("div", "m-set-row");
  resRow.appendChild(h("span", "auto-shrink", t("mob.settings.session.res")));
  const resSetSel = h("select", "m-input m-select");
  resSetSel.style.maxWidth = "52%";
  for (const [v, k] of [
    ["fit_window", "mob.form.res.followScreen"],
    ["720p", "mob.form.res.720p"],
    ["1080p", "mob.form.res.1080p"],
  ]) {
    const o = h("option", "", t(k));
    o.value = v;
    resSetSel.appendChild(o);
  }
  resSetSel.value = LS_STR("mob.session.res", "fit_window");
  resSetSel.addEventListener("change", () => { LS_SET("mob.session.res", resSetSel.value); toast(t("mob.toast.saved"), "ok"); });
  resRow.appendChild(resSetSel);
  content.appendChild(resRow);

  // 剪贴板自动同步（§5 M7）
  const clipRow = h("div", "m-set-row");
  clipRow.appendChild(h("span", "auto-shrink", t("mob.settings.session.clip.auto")));
  const clipSw = h("button", "m-switch" + (LS_GET("mob.clip.auto", true) ? " on" : ""));
  clipSw.addEventListener("click", () => {
    const v = !LS_GET("mob.clip.auto", true);
    LS_SET("mob.clip.auto", v);
    clipSw.classList.toggle("on", v);
  });
  clipRow.appendChild(clipSw);
  content.appendChild(clipRow);

  // ---- 组合键管理（§5 M7：customCombos 同源格式，LS mob.combos）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.combo.mgmt")));
  content.appendChild(btn("m-set-row", "", () => pushPage("combos")));
  content.lastChild.appendChild(h("span", "auto-shrink", t("mob.settings.combo.mgmt")));
  content.lastChild.appendChild(h("span", "m-set-val", "›"));

  // ---- 反馈（M8）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.feedback")));
  const fbRow = btn("m-set-row", "", () => pushPage("feedback"));
  fbRow.appendChild(h("span", "auto-shrink", t("mob.feedback.title")));
  fbRow.appendChild(h("span", "m-set-val", "›"));
  content.appendChild(fbRow);

  // ---- 更新：Android 隐藏（OTA 走应用商店；桌面 updater::check_update /
  //      download_and_install 命令在移动端不适用）TODO(Android): 应用内
  //      跳转应用商店页（Play/国内市场）后补入口。----

  // ---- 安全（§5 M7：生物锁两档 —— 启动闸门 / 查看凭据校验）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.security")));
  const bioRows = [
    ["mob.settings.bio.gate", "mob.bio.gate"],
    ["mob.settings.bio.creds", "mob.bio.creds"],
  ];
  for (const [labelKey, lsKey] of bioRows) {
    const row = h("div", "m-set-row");
    row.appendChild(h("span", "auto-shrink", t(labelKey)));
    const sw = h("button", "m-switch" + (LS_GET(lsKey, false) ? " on" : ""));
    sw.addEventListener("click", async () => {
      const next = !LS_GET(lsKey, false);
      // 开启前校验一次设备能力（命令缺失则明确提示并保持关闭）
      if (next) {
        const g = await callOpt("biometric_confirm", { reason: t("mob.bio.hint") });
        if (!g.ok) {
          toast(g.missing ? t("mob.bio.unavailable") : g.error, "bad");
          return;
        }
        const ok = typeof g.value === "boolean" ? g.value : g.value?.ok !== false;
        if (!ok) { toast(t("mob.bio.fail"), "bad"); return; }
      }
      LS_SET(lsKey, next);
      sw.classList.toggle("on", next);
    });
    row.appendChild(sw);
    content.appendChild(row);
  }

  // ---- 蜂窝网络提醒（§5 M7）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.cellular")));
  const cellRow = h("div", "m-set-row");
  cellRow.appendChild(h("span", "auto-shrink", t("mob.settings.cellular")));
  const cellSw = h("button", "m-switch" + (LS_GET("mob.cell.warn", true) ? " on" : ""));
  cellSw.addEventListener("click", () => {
    const v = !LS_GET("mob.cell.warn", true);
    LS_SET("mob.cell.warn", v);
    if (v) LS_SET("mob.cell.suppress", false); // 重新开启时恢复提醒
    cellSw.classList.toggle("on", v);
  });
  cellRow.appendChild(cellSw);
  content.appendChild(cellRow);

  // ---- 高级：Git 同步（§5 M7：git_sync_status / push / pull，折叠）----
  content.appendChild(h("div", "m-set-head", t("mob.settings.advanced")));
  {
    const head = h("button", "m-group-head");
    const caret = h("span", "m-group-caret", "▸");
    head.appendChild(caret);
    head.appendChild(h("span", "auto-shrink", t("mob.settings.git.sync")));
    const gitVal = h("span", "m-set-val", LS_GET("mob.git.fold", true) ? "›" : "▾");
    head.appendChild(gitVal);
    content.appendChild(head);
    const body = h("div", LS_GET("mob.git.fold", true) ? "m-hidden" : "");
    content.appendChild(body);
    body.appendChild(h("div", "m-section-hint", t("mob.settings.git.syncDesc")));
    const statusEl = h("div", "");
    body.appendChild(statusEl);

    async function loadGitStatus() {
      statusEl.textContent = "";
      const r = await callOpt("git_sync_status", undefined);
      if (!r.ok) { statusEl.appendChild(h("div", "m-field-err", r.missing ? t("mob.git.unavailable") : r.error)); return; }
      const v = r.value || {};
      const avail = v.gitAvailable ?? v.git_available;
      const ready = v.repoReady ?? v.repo_ready;
      const lines = [
        `${t("mob.git.status")}: ${!avail ? "git ✗" : ready ? (v.dirty ? "dirty" : "clean") : t("mob.git.notReady")}`,
        `remote: ${(v.remote || "—")}`,
        `branch: ${(v.branch || "—")}`,
      ];
      if (v.lastCommit || v.last_commit) lines.push(`last: ${v.lastCommit || v.last_commit}`);
      for (const line of lines) statusEl.appendChild(h("div", "m-set-val ell", line));
      if (!ready) statusEl.appendChild(h("div", "m-section-hint", t("mob.git.notReady")));
    }
    body.appendChild(btn("m-btn block", t("mob.git.push"), async () => {
      const r = await callOpt("git_sync_push", { summary: `mobile ${new Date().toISOString().slice(0, 16)}` });
      if (r.ok) { toast(t("mob.git.done"), "ok"); loadGitStatus(); }
      else toast(r.error, "bad");
    }));
    body.appendChild(btn("m-btn block", t("mob.git.pull"), async () => {
      const r = await callOpt("git_sync_pull", undefined);
      if (r.ok) {
        await refreshData();
        toast(t("mob.git.done"), "ok");
        loadGitStatus();
        renderCurrent();
      } else toast(r.error, "bad");
    }));
    head.addEventListener("click", () => {
      const folded = body.classList.toggle("m-hidden");
      caret.textContent = folded ? "▸" : "▾";
      gitVal.textContent = folded ? "›" : "▾";
      LS_SET("mob.git.fold", folded);
      if (!folded) loadGitStatus();
    });
    if (!LS_GET("mob.git.fold", true)) loadGitStatus();
  }

  // ---- 关于 ----
  content.appendChild(h("div", "m-set-head", t("mob.settings.about")));
  const verRow = h("div", "m-set-row");
  verRow.appendChild(h("span", "auto-shrink", t("mob.about.version")));
  const verVal = h("span", "m-set-val", "…");
  verRow.appendChild(verVal);
  appVersion().then((v) => { verVal.textContent = "v" + v; });
  content.appendChild(verRow);
  const licRow = h("div", "m-set-row");
  licRow.appendChild(h("span", "auto-shrink", t("mob.about.license")));
  licRow.appendChild(h("span", "m-set-val", "MIT"));
  content.appendChild(licRow);
  return page;
}

/** 组合键管理子页（与画布面板同源 LS mob.combos；桌面 customCombos 格式）。 */
function renderComboManager() {
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(btn("m-back", "←", () => popPage()));
  top.appendChild(h("span", "m-topbar-title", t("mob.settings.combo.mgmt")));
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);

  function renderList() {
    content.textContent = "";
    const mine = LS_GET("mob.combos", []);
    if (!mine.length) content.appendChild(h("div", "m-empty", t("mob.combo.mine") + " · 0"));
    for (const c of mine) {
      const row = h("div", "m-set-row");
      const main = h("div", "auto-shrink");
      main.appendChild(h("div", "", c.name));
      main.appendChild(h("div", "m-set-val", c.keys));
      row.appendChild(main);
      row.appendChild(btn("m-btn danger", t("mob.action.delete"), () => {
        LS_SET("mob.combos", mine.filter((x) => x !== c));
        renderList();
      }));
      content.appendChild(row);
    }
  }
  renderList();

  // 新建（虚拟按键点选，与画布捕获面板同逻辑）
  const picked = [];
  const capRow = h("div", "m-capture-row");
  const grid = h("div", "m-combo-grid");
  for (const k of ["Ctrl", "Alt", "Shift", "Win", "Del", "Tab", "Esc", "Enter", "A", "C", "V", "X", "L", "D", "E", "R", "F5"]) {
    grid.appendChild(btn("m-combo-btn", k, () => {
      if (picked.length >= 4) return;
      picked.push(k);
      capRow.textContent = "";
      for (const p of picked) capRow.appendChild(h("span", "m-capture-chip", p));
    }));
  }
  const nameInput = h("input", "m-input");
  nameInput.placeholder = t("mob.combo.mine");
  nameInput.style.marginTop = "8px";
  content.appendChild(capRow);
  content.appendChild(grid);
  content.appendChild(nameInput);
  content.appendChild(btn("m-btn primary block", "＋ " + t("mob.combo.new"), () => {
    if (!picked.length) return;
    const mine = LS_GET("mob.combos", []);
    mine.push({ name: nameInput.value.trim() || picked.join("+"), keys: picked.join("+") });
    LS_SET("mob.combos", mine);
    picked.length = 0;
    capRow.textContent = "";
    nameInput.value = "";
    renderList();
  }));
  return page;
}

/* =========================================================================
 * M8 反馈页（§5 M8；命令 submit（feedback.rs），桌面 main.js:1659 同款参数）
 * ========================================================================= */
function renderFeedback() {
  const page = h("div", "m-page");
  const top = h("div", "m-topbar");
  top.appendChild(btn("m-back", "←", () => popPage()));
  top.appendChild(h("span", "m-topbar-title", t("mob.feedback.title")));
  page.appendChild(top);
  const content = h("div", "m-content");
  page.appendChild(content);

  content.appendChild(h("label", "m-label", t("mob.feedback.category")));
  const typeSel = h("select", "m-input m-select");
  // P1-15：分类走词典 key（mob.feedback.cat.* 由词典代理补齐，缺 key 回退 key 本身）；
  // option 未显式设 value 属性时取 textContent，与桌面 index.html fb-type 语义一致
  for (const v of [t("mob.feedback.cat.suggest"), t("mob.feedback.cat.bug"), t("mob.feedback.cat.other")]) {
    const opt = h("option", "", v);
    opt.value = v;
    typeSel.appendChild(opt);
  }
  content.appendChild(typeSel);

  content.appendChild(h("label", "m-label", t("mob.feedback.contact")));
  const contact = h("input", "m-input");
  content.appendChild(contact);

  content.appendChild(h("label", "m-label", t("mob.feedback.title")));
  const body = h("textarea", "m-input");
  body.rows = 8;
  body.placeholder = t("mob.feedback.content.ph");
  content.appendChild(body);

  const msg = h("div", "m-field-err");
  content.appendChild(msg);
  content.appendChild(btn("m-btn primary block", t("mob.feedback.submit"), async () => {
    const text = body.value.trim();
    if (text.length < 5 || text.length > 2000) { msg.textContent = t("mob.feedback.content.ph"); return; }
    try {
      const res = await invoke("submit", { feedbackType: typeSel.value, contact: contact.value.trim(), content: text });
      toast(res.message || t("mob.feedback.ok"), res.ok ? "ok" : "bad");
      if (res.ok) { body.value = ""; contact.value = ""; popPage(); }
    } catch (e) {
      msg.textContent = String(e);
    }
  }));
  return page;
}
