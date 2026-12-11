#!/usr/bin/env node
/**
 * gen-mobile-tokens.mjs —— design-tokens.json → 移动端 CSS 变量（单源生成）
 *
 * 方案依据：docs/方案-手机版UI设计.md §8.3「design-tokens.json（§4 token）→ 生成
 * ArkTS 常量与 CSS 变量，保证双端视觉一致」。
 *
 * 背景：此前安卓侧 `src/ui/mobile/mobile.css` 手写 token，与 design-tokens.json
 * 只是人工对齐（存在漂移风险）；本脚本把 JSON 作为唯一事实源，生成
 * `src/ui/mobile/tokens.generated.css`，由 boot.js 在 mobile.css 之前加载。
 *
 * 输出选择器与既有层级一致（#mob-root 命名空间 + data-theme / data-theme-accent），
 * 变量名保持 `--m-*` 既有前缀，避免大面积改样式引用。
 *
 * 用法：node scripts/gen-mobile-tokens.mjs [--check]
 *   --check 仅校验生成物是否为最新（CI/收尾用），不写文件。
 */
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

const here = path.dirname(url.fileURLToPath(import.meta.url));
const clientRoot = path.resolve(here, "..");
const tokensPath = path.join(clientRoot, "src", "ui", "design-tokens.json");
const outPath = path.join(clientRoot, "src", "ui", "mobile", "tokens.generated.css");

const t = JSON.parse(fs.readFileSync(tokensPath, "utf8"));
const C = t.color;
const S = t.size;

const px = (n) => `${n}px`;

function block(selector, vars) {
  const body = vars
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n");
  return `${selector} {\n${body}\n}\n`;
}

const darkBase = [
  ["--m-bg", C.neutral.dark.bg],
  ["--m-panel", C.neutral.dark.panel],
  ["--m-panel2", C.neutral.dark.panel2],
  ["--m-line", C.neutral.dark.line],
  ["--m-txt", C.neutral.dark.txt],
  ["--m-sub", C.neutral.dark.sub],
  ["--m-rdp-stage", C.rdpStage.value],
  ["--m-acc", C.accent.a1.dark.acc],
  ["--m-acc-soft", C.accent.a1.dark.accSoft],
  ["--m-ok", C.semantic.ok],
  ["--m-bad", C.semantic.bad],
  ["--m-warn", C.semantic.warn],
  // §4.4 尺寸 token
  ["--m-r-card", px(S.radius.card)],
  ["--m-r-btn", px(S.radius.button)],
  ["--m-r-chip", px(S.radius.chip)],
  ["--m-pad", px(S.grid.pageMargin)],
  ["--m-card-pad-v", px(S.grid.cardPadding.vertical)],
  ["--m-card-pad-h", px(S.grid.cardPadding.horizontal)],
  ["--m-touch", px(S.touch.minTarget)],
  ["--m-gap", px(S.touch.minGap)],
  ["--m-tab-h", px(S.tabBar.height)],
  ["--m-tab-icon", px(S.tabBar.icon)],
  ["--m-fs-title", px(S.type.pageTitle.size)],
  ["--m-fs-card", px(S.type.cardTitle.size)],
  ["--m-fs-body", px(S.type.body.size)],
  ["--m-fs-caption", px(S.type.caption.size)],
  ["--m-fs-badge", px(S.type.badge.size)],
];

const lightBase = [
  ["--m-bg", C.neutral.light.bg],
  ["--m-panel", C.neutral.light.panel],
  ["--m-panel2", C.neutral.light.panel2],
  ["--m-line", C.neutral.light.line],
  ["--m-txt", C.neutral.light.txt],
  ["--m-sub", C.neutral.light.sub],
  ["--m-acc", C.accent.a1.light.acc],
  ["--m-acc-soft", C.accent.a1.light.accSoft],
];

const header = `/* =========================================================================
 * AUTO-GENERATED —— 请勿手改。
 * 生成器：scripts/gen-mobile-tokens.mjs  源：src/ui/design-tokens.json
 * 方案：docs/方案-手机版UI设计.md §4 / §8.3（token 单源，双端零漂移）
 * 加载：boot.js 在 mobile.css 之前注入（tokens.generated.css → mobile.css）
 * ========================================================================= */
`;

const css = [
  header,
  `/* ---- §4.1/4.3/4.5 默认皮肤（暗色）+ a1 强调色 + §4.4 尺寸 ---- */`,
  block("#mob-root", darkBase),
  `/* ---- 浅色皮肤（a1 深一档；§4.2）---- */`,
  block('html[data-theme="light"] #mob-root', lightBase),
  `/* ---- 强调色板 a2/a3（暗色亮档）---- */`,
  block('html[data-theme-accent="a2"] #mob-root', [
    ["--m-acc", C.accent.a2.dark.acc],
    ["--m-acc-soft", C.accent.a2.dark.accSoft],
  ]),
  block('html[data-theme-accent="a3"] #mob-root', [
    ["--m-acc", C.accent.a3.dark.acc],
    ["--m-acc-soft", C.accent.a3.dark.accSoft],
  ]),
  `/* ---- 强调色板 × 浅色（深一档；复合选择器特异性更高，顺序无关）---- */`,
  block('html[data-theme="light"][data-theme-accent="a2"] #mob-root', [
    ["--m-acc", C.accent.a2.light.acc],
    ["--m-acc-soft", C.accent.a2.light.accSoft],
  ]),
  block('html[data-theme="light"][data-theme-accent="a3"] #mob-root', [
    ["--m-acc", C.accent.a3.light.acc],
    ["--m-acc-soft", C.accent.a3.light.accSoft],
  ]),
].join("\n");

const check = process.argv.includes("--check");
if (check) {
  const cur = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : null;
  if (cur !== css) {
    console.error("[gen-mobile-tokens] 生成物过期：请运行 node scripts/gen-mobile-tokens.mjs");
    process.exit(1);
  }
  console.log("[gen-mobile-tokens] 生成物与 design-tokens.json 一致 ✓");
  process.exit(0);
}

fs.writeFileSync(outPath, css, "utf8");
const varCount = (css.match(/^\s+--m-/gm) || []).length;
console.log(`[gen-mobile-tokens] 已生成 ${path.relative(clientRoot, outPath)}（${varCount} 个变量）`);
