#!/usr/bin/env node
/* =========================================================================
 * lint-mobile-ui.mjs —— EasyRDP 移动端 UI 结构门禁（Node 18+，零依赖，ESM）
 *
 * 由来（真机 D4V-02，2026-12-12）：
 *   新建/编辑连接表单展开「高级 / 网关 / 敲门」后内容远超一屏，主操作「保存 / 保存并连接」
 *   原先跟在滚动区 .m-content 末尾 → 被顶出视野（实证 verification\mobile-ui-20261212\
 *   D4V-02-locate.png），UI 自动化只能像素扫描反复滚动才点得到。
 *   修法是把按钮搬进固定底栏 .form-actions。**修好不等于不会复发**——后来者把按钮
 *   挪回 content 末尾、或删掉结构不变量，都应在提交前被这条门禁拦住。
 *
 * 演进（IT13 → IT14，两次真机窗口）：
 *   b1212f 走的是"补数值"路线（flex:0 0 auto + min-height:56px + box-sizing + 滚动区 min-height:0）。
 *   IT14 实测底栏 top=719 CSS、按钮被裁到 72 phys —— 底栏其实**被排到视口外**（竖列 655 > 可用 632），
 *   数值全部生效却没修好。于是 b12130 改**结构方案**，门禁随之改口径：不再要求 sticky，
 *   改为要求"定高页面列 + 专属滚动区 + 底栏是页面直接子节点"。
 *
 * 规则（任一违规 → 打印可执行修法并 exit 1；全过 → "lint-mobile-ui: PASS" → exit 0）：
 *   R1  src/ui/mobile/mobile.css 必须有 .form-actions 容器规则，且该规则**不得**声明
 *       position: sticky / fixed（b12130 起底栏只是 flex 列末节点；sticky 在
 *       #mob-root{overflow:hidden} 下语义随实现漂移，且会掩盖真正的越界）。
 *   R2  src/ui/mobile/app.js 的 renderForm() 必须使用 form-actions 类名
 *       （底栏真的挂到页面上，而不只是 CSS 里写着）。
 *   R3  src/ui/mobile/canvas.js 的 renderDiagOverlay() 输出必须含 scale= 且 toFixed(3)
 *       （诊断浮层要能在真机截图里直读缩放/偏移，是判视图问题的唯一取证手段）。
 *   R4  结构：renderForm() 里底栏必须是 **.m-page 的直接子节点**（page.appendChild(actions)），
 *       且**不是**滚动区（.m-content / .m-scroll）的后代；同时 .form-actions 规则必须声明
 *       `flex: 0 0 auto`（或 flex-shrink:0 + flex-basis:auto）、`min-height` ≥ 56px、
 *       `box-sizing: border-box` —— 底栏被父级 flex 压扁/挤出视口（EasySSH F-34 同型）。
 *   R5  滚动区：.m-scroll 规则必须声明 `min-height: 0` 与 `overflow-y: auto`（唯一可伸缩项 +
 *       溢出闸门；折叠区只能在它内部滚动），.m-content 仍须声明 `min-height: 0`。
 *   R6  页面定高：.m-page 规则必须声明 `display: flex` + `flex-direction: column` +
 *       `height: 100%` + `box-sizing: border-box` —— IT14 的病根是"页面高度不 definite"
 *       （absolute+inset+padding-top 且未声明 box-sizing → 高度退化成内容撑高）。
 *
 * 用法：
 *   node scripts/lint-mobile-ui.mjs         # 仓库根 = 本文件上一级
 *   退出码：0 通过 / 1 违规（Windows 门禁见同目录 lint-mobile-ui.ps1）
 *
 * ── b12132（IT16 之后）：R7 降级为 WARN，新增 R9 ────────────────────────────────
 *   R7  **降级为 WARN，不再 fail**：`.form-actions` 的 `position: fixed` 仍是推荐写法
 *       （包含块是视口，与父级高度 / flex 分配 / overflow 裁切无关），但三版几何
 *       （b1212f 调数值 → b12130 定高舞台 → b12131 fixed）在真机上的 dump **逐字节相同**，
 *       说明"底栏几何"这条线另有未定因素（IT16 怀疑 dump bounds 与真实命中区不一致）。
 *       继续把"必须 fixed"当硬门禁，等于逼后来者去验证一个已被证伪的假设，故改为提示。
 *       输出固定形如 `[R7][WARN] …`（可 grep），不影响 exit code。
 *   R9  【fail 级】表单页必须存在**顶部兜底主操作条** `.m-form-topact`：
 *       CSS 侧需 `display:flex; gap:8px; flex-wrap:wrap; height:48px; box-sizing:border-box;`；
 *       JS 侧 renderForm() 需 `h("div", "m-form-topact")` + `page.appendChild(topAct)`，
 *       且按钮绑定 `doSave(true)`（与底栏同文案 mob.action.saveConnect、同处理函数）。
 *       理由：底栏几何未修复前必须有一条**文档流内**（不用 fixed/sticky）的主操作，
 *       否则"新建/编辑连接 → 进画布"整条流程仍然点不动（IT16 实测点击落到密码框上）。
 * ========================================================================= */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FILES = {
  css: "src/ui/mobile/mobile.css",
  app: "src/ui/mobile/app.js",
  canvas: "src/ui/mobile/canvas.js",
};

const problems = [];
/** b12132：WARN 级提示（不参与 exit code）。目前只有 R7（底栏 fixed）。 */
const warns = [];

/** 读源文件（缺失即违规，不抛栈）。 */
function read(rel) {
  const abs = resolve(REPO, rel);
  try {
    return readFileSync(abs, "utf8");
  } catch (e) {
    problems.push({
      rule: "R0",
      what: `读不到 ${rel}（${e.code || e.message}），路径按仓库根解析：${abs}`,
      fix: "确认当前仓库是 EasyRDP/easyrdp-client，且 src/ui/mobile/ 三件套齐全；"
        + "若在别的目录跑，请 cd 到 easyrdp-client 再执行 node scripts/lint-mobile-ui.mjs。",
    });
    return null;
  }
}

/**
 * 把 JS 里的注释（和可选地把字符串内容）换成空格，长度与换行保持不变。
 * blankStrings=true  → 用于括号配平（"//}"、`${` 之类不会误伤）；
 * blankStrings=false → 用于"代码里到底有没有这段字面量"的判断（保留字符串内容，
 *                      只去注释，避免注释写了关键字而代码没写时误判为通过）。
 * 限制：不识别正则字面量（`/…{…}/`）——本仓被检函数内无此类写法。
 */
function maskJs(src, blankStrings = true) {
  // 必须按 UTF-16 码元切（split("")）而不是按码点（Array.from）：换行/花括号的下标
  // 要与原串严格对齐，否则下面 src.slice(braceAt+1, end) 会切错位置。
  const out = src.split("");
  const blank = (i) => { if (blankStrings && src[i] !== "\n") out[i] = " "; };
  let state = "code";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (state === "code") {
      if (c === "/" && n === "/") { state = "line"; out[i] = " "; continue; }
      if (c === "/" && n === "*") { state = "block"; out[i] = " "; continue; }
      if (c === "'") { state = "sq"; blank(i); continue; }
      if (c === '"') { state = "dq"; blank(i); continue; }
      if (c === "`") { state = "tpl"; blank(i); continue; }
      continue;
    }
    if (state === "line") {
      if (c === "\n") { state = "code"; continue; }
      out[i] = " ";
      continue;
    }
    if (state === "block") {
      if (c === "*" && n === "/") { out[i] = " "; out[i + 1] = " "; i++; state = "code"; continue; }
      if (c !== "\n") out[i] = " ";
      continue;
    }
    if (state === "sq" || state === "dq") {
      if (c === "\\" && i + 1 < src.length) { blank(i); blank(i + 1); i++; continue; }
      if ((state === "sq" && c === "'") || (state === "dq" && c === '"')) { blank(i); state = "code"; continue; }
      blank(i);
      continue;
    }
    // state === "tpl"：模板字面量整段当字符串（含 ${…} 内的花括号），避免污染配平
    if (c === "\\" && i + 1 < src.length) { blank(i); blank(i + 1); i++; continue; }
    if (c === "`") { blank(i); state = "code"; continue; }
    blank(i);
  }
  return out.join("");
}

/** 取第 openIdx 个 "{" 起配平的块内文本（已屏蔽字符串/注释）。 */
function sliceBlock(masked, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < masked.length; i++) {
    const c = masked[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return { body: masked.slice(openIdx + 1, i), end: i };
    }
  }
  return null;
}

/** 按正则定位函数/方法，返回其函数体（用原始源码切片，保留真实文字）。 */
function functionBody(src, pattern, label) {
  const m = pattern.exec(src);
  if (!m) {
    problems.push({
      rule: "R0",
      what: `在源码里找不到 ${label}（模式 ${pattern}）`,
      fix: `确认 ${label} 未被改名/删除；门禁按名字定位，改名请同步 scripts/lint-mobile-ui.mjs。`,
    });
    return null;
  }
  const masked = maskJs(src);
  const braceAt = masked.indexOf("{", m.index + m[0].length - 1);
  if (braceAt < 0) {
    problems.push({
      rule: "R0",
      what: `${label} 后面找不到函数体 "{"`,
      fix: `把 ${label} 写回普通函数/方法声明形式（body 用花括号）。`,
    });
    return null;
  }
  const blk = sliceBlock(masked, braceAt);
  if (!blk) {
    problems.push({
      rule: "R0",
      what: `${label} 的花括号不配平（解析到文件尾仍未闭合）`,
      fix: "先修语法（node --check），再跑本门禁。",
    });
    return null;
  }
  return {
    body: src.slice(braceAt + 1, blk.end),                // 原始源码（含注释）
    code: maskJs(src.slice(braceAt + 1, blk.end), false), // 只去注释、保留字符串内容（判定用）
  };
}

/* --------------------------- CSS 规则检索工具 --------------------------- */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 取所有选择器含 cls 的规则（返 {sel, body}）。 */
function rulesFor(bare, cls) {
  const re = new RegExp(`([^{}]*${esc(cls)}[^{}]*)\\{([^{}]*)\\}`, "g");
  const out = [];
  for (let m = re.exec(bare); m; m = re.exec(bare)) out.push({ sel: m[1].trim(), body: m[2] });
  return out;
}
/** 只保留"作用在该元素自己身上"的规则（排除 `.x > .y` 这类子孙/子元素规则）。 */
const selfRules = (hits, cls) => hits.filter((r) => new RegExp(`${esc(cls)}\\s*$`).test(r.sel));
const bodiesOf = (hs) => hs.map((r) => r.body).join(" ; ");
const pxOf = (body, prop) => {
  const m = new RegExp(`${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`).exec(body);
  return m ? parseFloat(m[1]) : null;
};

/* ================================================================== CSS 侧 */
const css = read(FILES.css);
let barSelf = [];
let bare = "";
if (css) {
  // 去注释后再找规则，避免被注释里的 "position: sticky" 骗过
  bare = css.replace(/\/\*[\s\S]*?\*\//g, " ");

  /* --------------------------------------------------------------- R1 */
  const barHits = rulesFor(bare, ".form-actions");
  barSelf = selfRules(barHits, ".form-actions");
  if (!barHits.length) {
    problems.push({
      rule: "R1",
      what: `${FILES.css} 里没有 .form-actions 规则（表单主操作底栏不存在）`,
      fix: "在 mobile.css 增加（结构方案，无需 sticky）：\n"
        + "         #mob-root .form-actions {\n"
        + "           flex: 0 0 auto; min-height: 56px; box-sizing: border-box;\n"
        + "           display: flex; gap: 10px; align-items: stretch;\n"
        + "           padding: 8px var(--m-pad) calc(var(--m-safe-b) + 8px);\n"
        + "           background: var(--m-panel); border-top: 1px solid var(--m-line);\n"
        + "         }",
    });
  } else {
    const stickyRule = barSelf.find((r) => /position\s*:\s*sticky\b/.test(r.body));
    if (stickyRule) {
      problems.push({
        rule: "R1",
        what: `${FILES.css} 的 .form-actions 仍声明 position: sticky`
          + `（命中规则：${stickyRule.sel.replace(/\s+/g, " ")}）`
          + " —— b12131 起底栏改用 position:fixed（R7）；sticky 在 #mob-root{overflow:hidden} 下"
          + "语义随 WebView 实现漂移，且会把「底栏被排出视口」掩盖成「底栏被压扁」"
          + "（IT13/IT14/IT15 三窗误判即由此而来）。",
        fix: "删掉 `position: sticky; bottom: 0;`，保留 `position: fixed; left:0; right:0; bottom:0;"
          + " z-index:60;`（fixed 的包含块是视口，不依赖父容器高度）。",
      });
    }
  }

  /* --------------------------------------------------------------- R7 */
  // b12131：底栏必须以**视口**为定位基准（前两版靠页面 flex 列落位，IT14→IT15 两窗 dump
  // 逐字节相同 = 设备端未收缩滚动区、底栏恒定排在 719 CSS 被裁）。fixed 是唯一不依赖父级高度的定位。
  if (barSelf.length) {
    const b = bodiesOf(barSelf);
    const miss = [];
    if (!/position\s*:\s*fixed\b/.test(b)) miss.push("position: fixed（包含块=视口）");
    if (!/left\s*:\s*0\b/.test(b)) miss.push("left: 0");
    if (!/right\s*:\s*0\b/.test(b)) miss.push("right: 0");
    if (!/bottom\s*:\s*0\b/.test(b)) miss.push("bottom: 0（贴视口底）");
    if (!/z-index\s*:\s*\d+/.test(b)) miss.push("z-index（压在滚动内容之上）");
    if (miss.length) {
      warns.push({
        rule: "R7",
        what: `.form-actions 缺少 fixed 定位声明：${miss.join("、")}`
          + `（命中规则：${barSelf.map((r) => r.sel.replace(/\s+/g, " ")).join(" / ")}）`,
        fix: "改成：\n"
          + "         #mob-root .form-actions {\n"
          + "           position: fixed; left: 0; right: 0; bottom: 0; z-index: 60;\n"
          + "           min-height: 56px; box-sizing: border-box;\n"
          + "           padding: 8px var(--m-pad) calc(var(--m-safe-b) + 8px);\n"
          + "         }\n"
          + "       理由：IT14(719 CSS)/IT15(719 CSS，dump sha256 相同) 证明'靠父容器高度落位'"
          + "在设备端不可靠；fixed 与父级高度、flex 分配、overflow 裁切全部解耦。",
      });
    }
    // 祖先链守卫（fixed 的包含块会被祖先的 transform/filter/perspective/contain/will-change 改写）
    const ancestorSelf = /^(?:#mob-root|#mob-root\s+\.m-page(?:-host)?)$/;
    const ancestorParts = (sel) => sel.split(",").map((s) => s.trim().replace(/\s+/g, " "));
    const declRules = [];
    {
      const re = /([^{}]+)\{([^{}]*)\}/g;
      for (let m = re.exec(bare); m; m = re.exec(bare)) declRules.push({ sel: m[1].trim().replace(/\s+/g, " "), body: m[2] });
    }
    const breaking = declRules
      .filter((r) => ancestorParts(r.sel).some((p) => ancestorSelf.test(p)))
      .filter((r) => ["transform", "filter", "perspective", "contain", "will-change", "backdrop-filter"]
        .some((p) => new RegExp(`(?:^|[;\\s])${p}\\s*:\\s*(?!\\s*(?:none|auto|normal)\\b)`).test(r.body)));
    if (breaking.length) {
      warns.push({
        rule: "R7",
        what: `.form-actions 的祖先被声明了会破坏 fixed 定位的属性：`
          + breaking.map((r) => `${r.sel}{${r.body.trim().slice(0, 60)}…}`).join(" ; "),
        fix: "把这些声明删掉，或在祖先上显式写回初始值：\n"
          + "         #mob-root, #mob-root .m-page-host, #mob-root .m-page {\n"
          + "           transform: none; filter: none; perspective: none; contain: none; will-change: auto;\n"
          + "         }\n"
          + "       （祖先一旦有 transform/filter/contain/will-change，fixed 就不再相对视口定位，"
          + "底栏会静默回到被父容器裁切的老路。）",
      });
    }
    const guarded = declRules.some((r) => /#mob-root/.test(r.sel) && /(?:^|[;\s])transform\s*:\s*none\b/.test(r.body)
      && /will-change\s*:\s*auto\b/.test(r.body));
    if (!guarded) {
      warns.push({
        rule: "R7",
        what: `${FILES.css} 缺少「fixed 祖先链守卫」规则（祖先未显式钉成 transform:none / will-change:auto）`,
        fix: "增加：`#mob-root, #mob-root .m-page-host, #mob-root .m-page { transform: none; filter: none;"
          + " perspective: none; contain: none; will-change: auto; }`",
      });
    }
  }

  /* --------------------------------------------------------------- R8 */
  // b12131：fixed 底栏脱离文档流后不再占位 → 滚动区必须自己让位 ≥56px（否则末行/折叠区被压住）。
  {
    const formScroll = rulesFor(bare, ".m-form")
      .filter((r) => /\.m-(?:scroll|content)\s*$/.test(r.sel.trim()));
    const body = bodiesOf(formScroll);
    const raw = (body.match(/padding-bottom\s*:\s*([^;}]+)/) || [])[1] || "";
    const px = Math.max(0, ...((raw.match(/(\d+(?:\.\d+)?)px/g) || []).map((s) => parseFloat(s))));
    const miss = [];
    if (!formScroll.length) miss.push("缺少「表单页滚动区」让位规则（选择器需含 .m-form 且以 .m-scroll/.m-content 结尾）");
    if (px < 56) miss.push(`padding-bottom ≥56px（现为 ${raw ? raw.trim() : "未声明"}）`);
    if (!/var\(--m-safe-b\)/.test(raw)) miss.push("padding-bottom 含 var(--m-safe-b)（安全区）");
    if (!formScroll.some((r) => /\.m-page\.m-form\.m-no-tab\s+\.m-(?:scroll|content)\s*$/.test(r.sel.trim()))) {
      miss.push("缺少 .m-page.m-form.m-no-tab 变体（文件底部 D3a 同权规则会把它顶回去）");
    }
    if (miss.length) {
      problems.push({
        rule: "R8",
        what: `表单页滚动区未为 fixed 底栏让位：${miss.join("、")}`,
        fix: "改成：\n"
          + "         #mob-root .m-page.m-form .m-content,\n"
          + "         #mob-root .m-page.m-form .m-scroll,\n"
          + "         #mob-root .m-page.m-form.m-no-tab .m-content,\n"
          + "         #mob-root .m-page.m-form.m-no-tab .m-scroll {\n"
          + "           padding-bottom: calc(56px + 16px + var(--m-safe-b));\n"
          + "         }\n"
          + "       写足 4 类是因为底部 D3a 的 `#mob-root .m-page.m-no-tab .m-content` 与"
          + "`.m-page.m-form .m-content` 同权且写在后面。",
      });
    }
  }

  /* --------------------------------------------------------------- R9 */
  // b12132（fail 级）：顶部兜底主操作条 .m-form-topact —— 底栏几何未修复前，必须有一条
  // **文档流内**（不用 fixed/sticky）的主操作，否则"新建/编辑连接 → 进画布"仍然点不动
  // （IT16 实测：点底栏按钮中心，dump 里唯一变化是密码框多了一个字符）。
  {
    const topactAll = rulesFor(bare, ".m-form-topact");
    const topactSelf = selfRules(topactAll, ".m-form-topact");
    const body = bodiesOf(topactSelf);
    const miss = [];
    if (!topactSelf.length) miss.push("缺少 .m-form-topact 规则（顶部兜底主操作条不存在）");
    if (!/display\s*:\s*flex\b/.test(body)) miss.push("display: flex");
    if (!/gap\s*:\s*\d+px/.test(body)) miss.push("gap: 8px");
    if (!/flex-wrap\s*:\s*wrap\b/.test(body)) miss.push("flex-wrap: wrap（窄屏/长文案不挤爆）");
    if (!/height\s*:\s*48px\b/.test(body)) miss.push("height: 48px");
    if (!/box-sizing\s*:\s*border-box\b/.test(body)) miss.push("box-sizing: border-box");
    if (!/margin\s*:[^;]*var\(--m-pad\)/.test(body)) miss.push("margin: 8px var(--m-pad)");
    if (!/flex\s*:\s*0\s+0\s+auto\b/.test(body)) miss.push("flex: 0 0 auto（随页面列自然落位）");
    if (miss.length) {
      problems.push({
        rule: "R9",
        what: `表单页顶部兜底主操作条不合契约：${miss.join("、")}`
          + `（命中规则：${topactSelf.map((r) => r.sel.replace(/\s+/g, " ")).join(" / ") || "无"}）`,
        fix: "在 mobile.css 增加：\n"
          + "         #mob-root .m-form-topact {\n"
          + "           display: flex; gap: 8px; flex-wrap: wrap;\n"
          + "           flex: 0 0 auto; height: 48px; box-sizing: border-box;\n"
          + "           margin: 8px var(--m-pad);\n"
          + "         }\n"
          + "       并在 renderForm() 里 `const topAct = h(\"div\", \"m-form-topact\")` +"
          + " `page.appendChild(topAct)`。\n"
          + "       这是**三版底栏几何未修复前的 UX 安全网**，不得删除（底栏真机取证通过后再议）。",
      });
    }
  }

  /* --------------------------------------------------------------- R5 */
  // 滚动区：专属结构类 .m-scroll 必须显式"可伸缩 + 让位 + 溢出闸门"。
  const scrollHits = rulesFor(bare, ".m-scroll");
  const scrollSelf = selfRules(scrollHits, ".m-scroll");
  if (!scrollSelf.length) {
    problems.push({
      rule: "R5",
      what: `${FILES.css} 没有 .m-scroll 规则（表单页滚动区缺少专属结构类）`,
      fix: "增加：\n"
        + "         #mob-root .m-scroll {\n"
        + "           flex: 1 1 auto; min-height: 0; overflow-y: auto;\n"
        + "         }\n"
        + "       并让 renderForm() 的滚动区同时带 m-content m-scroll 两个类名。",
    });
  } else {
    const scrollBody = bodiesOf(scrollSelf);
    const hasFlex = /flex\s*:\s*\d+\s+\d+\s+(?:\d+|auto)\b/.test(scrollBody);
    const hasMinZero = /min-height\s*:\s*0\b/.test(scrollBody);
    const hasOverflow = /overflow-y\s*:\s*auto\b/.test(scrollBody);
    const missing = [];
    if (!hasFlex) missing.push("flex: 1 1 auto（唯一可伸缩项）");
    if (!hasMinZero) missing.push("min-height: 0（显式让位）");
    if (!hasOverflow) missing.push("overflow-y: auto（溢出闸门）");
    if (missing.length) {
      problems.push({
        rule: "R5",
        what: `.m-scroll 缺少：${missing.join("、")}`
          + `（命中规则：${scrollSelf.map((r) => r.sel.replace(/\s+/g, " ")).join(" / ")}）`,
        fix: "改成：`#mob-root .m-scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; … }`\n"
          + "       折叠区（网关/敲门/高级）的 head/body 必须在它内部滚动，"
          + "否则会像 IT14 那样以兄弟行身份压到底栏上（dump 里那 3 phys 的「▸ 网关 未配置」）。",
      });
    }
  }
  // 通用内容容器仍须让位（其他 Tab 页仍在用 .m-content）
  const contentSelf = selfRules(rulesFor(bare, ".m-content"), ".m-content");
  if (contentSelf.length && !contentSelf.some((r) => /min-height\s*:\s*0\b/.test(r.body))) {
    problems.push({
      rule: "R5",
      what: `${FILES.css} 的 .m-content 未声明 min-height: 0`
        + "（flex 列里滚动区的 min-height:auto 会撑高自身，把底栏推出视口）",
      fix: "改成：`#mob-root .m-content { flex: 1 1 0; min-height: 0; overflow-y: auto; … }`",
    });
  }

  /* --------------------------------------------------------------- R6 */
  const pageSelf = selfRules(rulesFor(bare, ".m-page"), ".m-page");
  if (!pageSelf.length) {
    problems.push({
      rule: "R6",
      what: `${FILES.css} 里没有 .m-page 规则（页面骨架不存在）`,
      fix: "恢复 `#mob-root .m-page { position:absolute; inset:0; display:flex; flex-direction:column;"
        + " height:100%; box-sizing:border-box; min-height:0; }`。",
    });
  } else {
    const pageBody = bodiesOf(pageSelf);
    const missing = [];
    if (!/display\s*:\s*flex\b/.test(pageBody)) missing.push("display: flex");
    if (!/flex-direction\s*:\s*column\b/.test(pageBody)) missing.push("flex-direction: column");
    if (!/height\s*:\s*100%\s*[;}]/.test(pageBody + "}")) missing.push("height: 100%（页面定高）");
    if (!/box-sizing\s*:\s*border-box\b/.test(pageBody)) missing.push("box-sizing: border-box（padding 算进高度）");
    if (missing.length) {
      problems.push({
        rule: "R6",
        what: `.m-page 缺少：${missing.join("、")}`,
        fix: "IT14 病根是「页面高度不 definite」：`position:absolute;inset:0` 解算高度、"
          + "`padding-top:var(--m-safe-t)` 又在 content-box 下外扩，真机上页面被内容撑成 655 CSS"
          + "（视口只给 632）→ 底栏排到视口外。补 `height:100%; box-sizing:border-box;` 后，"
          + "页面 border box 恒等于视口高，底栏不可能越界。",
      });
    }
  }
}

/* ================================================================== JS 侧 */
const app = read(FILES.app);
let formFn = null;
if (app) {
  formFn = functionBody(app, /function\s+renderForm\s*\([^)]*\)/, "renderForm()");

  /* --------------------------------------------------------------- R2 */
  // 类名写在字符串字面量里（h("div", "… form-actions")）：在"去注释但保留字符串"的
  // 版本上找，且要求它出现在引号内 —— 光在注释里写 .form-actions 不算数。
  const hit = formFn && formFn.code.match(/(["'`])[^"'`]*\bform-actions\b[^"'`]*\1/);
  if (formFn && !hit) {
    problems.push({
      rule: "R2",
      what: `${FILES.app} 的 renderForm() 没有使用 form-actions 类名（底栏未挂到页面）`,
      fix: "把主操作按钮从滚动区挪到底栏再挂到 page：\n"
        + "         const actions = h(\"div\", \"m-btn-row form-actions\");\n"
        + "         actions.appendChild(btn(\"m-btn\", t(\"mob.action.save\"), () => doSave(false)));\n"
        + "         actions.appendChild(btn(\"m-btn primary\", t(\"mob.action.saveConnect\"), () => doSave(true)));\n"
        + "         page.appendChild(actions);   // ← page，不是 content",
    });
  }

  /* --------------------------------------------------------------- R4 */
  if (formFn) {
    const code = formFn.code;
    // 结构：底栏必须是 .m-page 的直接子节点，且不是滚动区的后代。
    const onPage = /page\.appendChild\(\s*actions\s*\)/.test(code);
    const intoScroll = /(?:content|scroll|mScroll|m_scroll)\s*\.\s*appendChild\(\s*actions\s*\)/.test(code);
    // 滚动区必须带专属结构类（结构方案的核心：语义分离）
    const scrollClassed = /["'`][^"'`]*\bm-scroll\b[^"'`]*["'`]/.test(code);
    const structural = [];
    if (!onPage) structural.push("缺少 page.appendChild(actions)（底栏不是 .m-page 的直接子节点）");
    if (intoScroll) structural.push("把底栏塞进了滚动区（content/scroll.appendChild(actions)）");
    if (!scrollClassed) structural.push("滚动区没有 m-scroll 类名（应有 h(\"div\", \"m-content m-scroll\")）");
    if (structural.length) {
      problems.push({
        rule: "R4",
        what: `${FILES.app} renderForm() 的 DOM 结构不合契约：${structural.join("；")}`,
        fix: "目标结构（页面级 flex 列，操作栏是最后一个兄弟）：\n"
          + "         <div class=\"m-page m-form\">\n"
          + "           <div class=\"m-topbar\">…</div>\n"
          + "           <div class=\"m-content m-scroll\">…表单字段/折叠区…</div>\n"
          + "           <div class=\"m-btn-row form-actions\">…保存 / 保存并连接…</div>\n"
          + "         </div>",
      });
    }
  }

  /* --------------------------------------------------------------- R9（JS 侧） */
  // 顶部兜底主操作条必须真的挂到表单页，按钮还必须绑 doSave(true)
  // （与底部栏同文案 mob.action.saveConnect、同处理函数 —— 否则"安全网"点下去什么都不发生）。
  if (formFn) {
    const code = formFn.code;
    const miss = [];
    if (!/(["'`])[^"'`]*\bm-form-topact\b[^"'`]*\1/.test(code)) miss.push("renderForm() 里没有 m-form-topact 类名");
    if (!/page\.appendChild\(\s*topAct\s*\)/.test(code)) miss.push("没有 page.appendChild(topAct)（兜底条未挂到 .m-page）");
    if (!/doSave\(\s*true\s*\)/.test(code)) miss.push("兜底按钮未绑定 doSave(true)（保存后进画布）");
    if (miss.length) {
      problems.push({
        rule: "R9",
        what: `${FILES.app} renderForm() 的顶部兜底主操作条不合契约：${miss.join("；")}`,
        fix: "在 renderForm() 里（顶栏之后、滚动区之前）增加：\n"
          + "         const topAct = h(\"div\", \"m-form-topact\");\n"
          + "         const topActBtn = btn(\"m-btn primary\", t(\"mob.action.saveConnect\"), () => doSave(true));\n"
          + "         topAct.appendChild(topActBtn);\n"
          + "         page.appendChild(topAct);\n"
          + "       理由：IT16 底栏按钮点不动（点击落到密码框），必须有一条文档流内的主操作。",
      });
    }
  }
}

if (css && barSelf.length) {
  // R4 的样式半边：不可收缩 + 高度下限 + 盒模型
  const bodies = bodiesOf(barSelf);
  const noShrink = /flex\s*:\s*0\s+0\s+auto\b/.test(bodies)
    || (/flex-shrink\s*:\s*0\b/.test(bodies) && /flex-basis\s*:\s*auto\b/.test(bodies));
  const minHeights = (bodies.match(/min-height\s*:\s*(\d+(?:\.\d+)?)px/g) || [])
    .map((s) => parseFloat(/(\d+(?:\.\d+)?)px/.exec(s)[1]));
  const tallEnough = minHeights.some((v) => v >= 56);
  const borderBox = /box-sizing\s*:\s*border-box\b/.test(bodies);
  const missing = [];
  if (!noShrink) missing.push("flex: 0 0 auto（或 flex-shrink:0 + flex-basis:auto）");
  if (!tallEnough) missing.push(`min-height ≥ 56px（现为 ${minHeights.length ? minHeights.join("/") + "px" : "未声明"}）`);
  if (!borderBox) missing.push("box-sizing: border-box");
  if (missing.length) {
    problems.push({
      rule: "R4",
      what: `.form-actions 缺少防压扁/防挤出声明：${missing.join("、")}`
        + `（命中规则：${barSelf.map((r) => r.sel.replace(/\s+/g, " ")).join(" / ")}）`,
      fix: "在 .form-actions 规则里补齐：\n"
        + "         flex: 0 0 auto; min-height: 56px; box-sizing: border-box;\n"
        + "         align-items: stretch;\n"
        + "       并给 `#mob-root .form-actions > .m-btn` 补 min-height:56px + box-sizing:border-box。\n"
        + "       真机判据：dump 里主按钮 bounds 高度 ≥140px（设备像素）且点击后 ≤20s 进画布。",
    });
  }
}

/* ------------------------------------------------------------------ R3 */
const canvas = read(FILES.canvas);
if (canvas) {
  // 定义形如 `  renderDiagOverlay() {`；行首锚定可避开 attachDiagOverlay 里的
  // `this.renderDiagOverlay();` 调用点（否则会切到上层 rAF 回调的花括号）。
  const fn = functionBody(canvas, /\n[ \t]*renderDiagOverlay\s*\(\s*\)\s*\{/, "renderDiagOverlay()");
  // 除 "scale=" 外还要求 toFixed(3)：只留 `scale=n/a` 兜底分支等于永远读不到真值，
  // 那和没加这条取证一样（3 位小数是判据约定）。
  const hasScale = fn && /scale=/.test(fn.code);
  const hasFixed3 = fn && /toFixed\(\s*3\s*\)/.test(fn.code);
  if (fn && (!hasScale || !hasFixed3)) {
    problems.push({
      rule: "R3",
      what: `${FILES.canvas} 的 renderDiagOverlay() 缺少视图参数输出`
        + `（scale= ${hasScale ? "有" : "无"} / toFixed(3) ${hasFixed3 ? "有" : "无"}）`,
      fix: "在首行 head 里补 view 参数，例：\n"
        + "         const info = this.comp.info();\n"
        + "         const viewStr = info.width > 0\n"
        + "           ? ` scale=${this.view.scale.toFixed(3)} ox=${Math.round(this.view.ox)} oy=${Math.round(this.view.oy)}`\n"
        + "           : \" scale=n/a\";\n"
        + "         const head = `${fill} fps=${this.fps || 0} size=${w}x${hgt}${viewStr} pull#${pullSeq}`;",
    });
  }
}

/* ------------------------------------------------------------------ 结果 */
// WARN 级（b12132 起只有 R7）：**始终打印**，但不影响 exit code。
// 固定格式 `[R7][WARN] …` 便于 grep；负向自测里有一条专门验证"抽掉 fixed 只 WARN 不 FAIL"。
if (warns.length) {
  console.error(`lint-mobile-ui: WARN（${warns.length} 处，不阻塞）`);
  for (const w of warns) {
    console.error(`  [${w.rule}][WARN] ${w.what}`);
    console.error(`        建议：${w.fix}`);
  }
}
if (problems.length) {
  console.error(`lint-mobile-ui: FAIL（${problems.length} 处）`);
  for (const p of problems) {
    console.error(`  [${p.rule}] ${p.what}`);
    console.error(`        修法：${p.fix}`);
  }
  console.error("复查：node scripts/lint-mobile-ui.mjs");
  process.exit(1);
}
console.log("lint-mobile-ui: PASS");
process.exit(0);
