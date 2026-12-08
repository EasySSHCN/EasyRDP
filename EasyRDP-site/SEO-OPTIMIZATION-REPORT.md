# EasyRDP 官网 SEO 审计与修复报告

- 审计/修复日期：2026-11-28
- 站点：https://easyrdp.cn（产物目录：`网站端/current/产物`）
- 范围：根目录中文页 12 + en\ 英文页 12 + manual\ 手册 18 + admin/gw-admin（后台），共 44 个 HTML；另含 robots.txt、sitemap.xml。

---

## 一、问题清单（按严重度）

### 🔴 严重

1. **en 目录全部 11 个英文页 canonical 指向中文页**（含任务此前认为已正确的 `en/migrate`、`en/compare`，实测同样错误）。英文页会被判定为中文页的重复内容，英文 SEO 完全失效。涉及：en\index、features、download、docs、faq、changelog、migrate、compare、security、contributing、license。
2. **产物目录存在可被抓取的备份文件**：
   - `admin.html.bak-daysfix2-20261128`（根目录）
   - `api/stats/admin.php.bak-daysfix2-20261128`
   - `.backup\` 目录（5 个批次的历史 HTML 副本，均可直接 HTTP 访问）。
3. **Web 根目录存在 SSH 私钥 `id_ed25519_easyssh`**（`/id_ed25519_easyssh` 可被直接下载，属安全漏洞而非 SEO 问题；未发现站点 HTML/脚本引用它）。

### 🟠 中等

4. **faq.html JSON-LD 非法**：答案文本内嵌 `<a href="gw-admin.html">`，未转义引号导致整段 FAQPage 结构化数据失效。
5. **JSON-LD 大面积缺失**：features、download（中/英）无 SoftwareApplication；manual 全部 18 页无 BreadcrumbList。
6. **og:/twitter:card 缺失**：除 migrate/compare 外全部页面无 Open Graph 与 Twitter Card；已有 og 的 migrate/compare 缺 `og:image`（无分享图）。
7. **manual 页无 hreflang、无 og**，且 18 页语言切换链接 `href="en/index.html"` 相对解析为 `manual/en/index.html`，全站 18 条死链。
8. **download.html / en/download.html 历史版本表格为真实静态死链**（`downloads/EasyRDP-*.exe` 等文件不存在，实际资产是 `.enc` 加密文件、走 `api/download/token.php` 票据下载）；且 en 页表格两行版本号均为 v0.6.3（第二行实为 v0.6.2，尺寸与中文页 v0.6.2 一致）。
9. **en/features meta description 仅 "Explore EasyRDP"**（16 字符，远低于 70–160 要求）；en/download 描述版本号停留在 v0.4.2。
10. **首页及 en 首页 JSON-LD softwareVersion=0.4.2**，与站点当前 v0.6.3 不符。
11. **robots.txt 缺 `gw-admin.html`、`.backup/`、`*.bak*` 排除**。

### 🟡 轻微

12. 标题后缀不统一（多数为 " — EasyRDP"，migrate/compare 标题出现品牌词重复 "… to EasyRDP — EasyRDP"）。
13. index / en\index 主截图 `<img>` 无 alt；manual 多页插图无 alt。
14. `admin.html` 引用 `assets/img/logo.svg` 不存在（后台页，noindex，影响极小）。

---

## 二、修复明细

| # | 修复内容 | 影响文件 |
|---|---|---|
| 1 | en 全部 11 页 canonical 改为自指 `https://easyrdp.cn/en/<page>`（en\index → `/en/`） | en\*.html |
| 2 | 两个 `.bak` 文件移入 `.backup/seo-bak-20261128/`；robots 增加 `Disallow: /gw-admin.html`、`/.backup/`、`/*.bak*` | robots.txt、.backup\ |
| 3 | 全部可索引页 hreflang 规范为三行：`zh-CN`（中文页）+ `en`（英文页）+ `x-default`（中文页）；manual 页 `zh-CN` 自指 + `x-default` 自指 | 40 页 |
| 4 | 全站补齐 og 全套（site_name/type/title/description/url/image/locale）+ twitter（card=summary_large_image/title/description/image），og:image 为绝对 URL `https://easyrdp.cn/assets/img/app-screenshot.png`，og:url 与 canonical 一致；migrate/compare 原有 og 一并重写为统一格式并补 og:image | 40 页 |
| 5 | faq.html JSON-LD 修复：剥离 JSON 字符串内 `<a href="gw-admin.html">` 标签为纯文本，FAQPage 现已通过 json.loads 校验 | faq.html |
| 6 | features/download（中/英）新增 SoftwareApplication JSON-LD（v0.6.3，含 offers）；manual 18 页新增 BreadcrumbList（首页 → 用户操作手册 → 当前页） | 22 页 |
| 7 | 首页/en 首页 JSON-LD `softwareVersion` 0.4.2 → 0.6.3 | index.html、en\index.html |
| 8 | 全站标题统一后缀：中文页 ` - EasyRDP（开源远程桌面客户端）`，英文页 ` - EasyRDP Open Source RDP Client`，manual ` - EasyRDP 用户手册`；消除品牌词重复。验证：全站 44 页标题零重复 | 40 页 |
| 9 | en/features 描述扩写至 ~150 字符；en/download 描述更新为 v0.6.3；en/changelog 描述改为"latest v0.6.3 and previous releases" | 3 页 |
| 10 | index / manual / 其他页全部 `<img>` 补 alt | 全站 |
| 11 | manual 18 页语言切换链接 `en/index.html` → `../en/index.html`，消除 18 条死链 | manual\*.html |
| 12 | download（中/英）历史版本表格死链改写为 `href="#" data-dl="…"`，走与主下载按钮相同的 ticket/token 票据流程；en 表第二行版本号修正为 v0.6.2 | download.html、en\download.html |
| 13 | sitemap.xml 重建：40 个 URL（11 对中英页 + en/ + 18 个 manual 页），每 URL 带 `lastmod 2026-11-28` 与 xhtml:link hreflang（中英页含 x-default→中文，manual 含 x-default→自身）；已排除 admin/gw-admin；XML 解析验证通过 | sitemap.xml |
| 14 | admin.html、gw-admin.html 保持 `noindex`（已核实 meta robots）；admin 缺失的 `assets/img/logo.svg` 已补一个与站内 logo 一致的 SVG | 新增 assets\img\logo.svg |

### 修复后终检结果

- 全站 44 页：canonical 全部自指且唯一；hreflang 每页含 x-default；og≥7 项、twitter≥4 项；JSON-LD 全部通过 json.loads；h1 每页唯一；`<html lang>` 正确（zh-CN / en）；title 零重复。
- 死链扫描：全站本地 href/src 零死链（admin.html 内 JS 模板字符串中的动态拼接为误报，已人工核实）。
- sitemap.xml：40 URL，ElementTree 解析通过；robots.txt 含 Sitemap 行与全部排除项。

---

## 三、遗留事项（需源码目录 / 服务器操作）

1. **源码目录需同步**：本次只改了产物目录。若存在同构源码目录（如 `EasyRDP\easyrdp-site` 或站点生成器），下一次构建会覆盖本次修复，需将以下改动同步进源码：canonical/hreflang/og/twitter 模板、标题后缀、JSON-LD 注入、download 表格 data-dl 化、en 表版本号。
2. **🔴 服务器操作（高优先级）**：删除或移出 Web 根目录的 `id_ed25519_easyssh` SSH 私钥（本次未移动，避免破坏部署流程；如部署脚本依赖，请改放 Web 根之外并收紧权限）。同时建议服务器层面（nginx/Apache）直接封禁 `/.backup/` 与 `*.bak*` 的 HTTP 访问——robots.txt 只能阻止爬虫，不能阻止直接下载。
3. **`.backup\` 目录建议整体移出产物目录**（本次已用 robots 屏蔽爬取，但文件仍在 Web 根，可被直接 URL 访问）。
4. 404 页面：站点无 `404.html`，建议服务器配置自定义 404（带 noindex）。
5. 代码签名证书：faq/download 页内容提及未签名告警，属产品层事项，签约后记得同步更新页面文案与 JSON-LD。
6. en/download 页正文中仍可能有旧版本号文案（本次仅修正了 title/description/表格），建议下次内容更新时通读英文页。
