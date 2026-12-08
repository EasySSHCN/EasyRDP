#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
bump-site-version.py — EasyRDP 官网版本号与更新记录一键 bump 工具。

规范：凡官网 html / api 变更，必须先运行本脚本更新官网更新记录与版本号，
再进入 release.sh 的 8/8 官网同步步骤（scripts/release.sh 已加 echo 卡点提醒）。

用法：
  python tools/bump-site-version.py --ver 0.6.5 --date 2026-11-28 \
      --summary "官网侧：xxx" \
      --item "标题一：明细一" \
      --item "标题二：明细二"

参数：
  --ver      新版本号（不带 v 前缀，如 0.6.4）
  --date     更新日期 YYYY-MM-DD
  --summary  条目一句话摘要
  --item     变更条目，可重复多条；格式「标题：明细」（首个「：」或冒号后为明细；
             无冒号则整串作为标题、明细为空）

自动完成：
  1) EasyRDP-site/assets/data/site-updates.json：current 更新 + versions 头部插入新条目（total +1）
  2) EasyRDP-site/assets/js/main.js：SITE_VERSION 定义处更新（仅定义行，其余版本串不动）
  3) docs/官网更新历史记录.md：文件头部最新条目位置追加「## <date> 官网 v<ver>」小节
     （含「双服务器 198+SV 同步」部署说明行）

注意：changelog.html / en/changelog.html 的 release 块仍需人工插入（结构复杂，
含 rl- 折叠 head 与 badge 迁移），本脚本不自动改 html。
"""

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent  # EasyRDP/
SITE = ROOT / "EasyRDP-site"
JSON_PATH = SITE / "assets" / "data" / "site-updates.json"
MAIN_JS = SITE / "assets" / "js" / "main.js"
DOC_MD = ROOT / "docs" / "官网更新历史记录.md"


def parse_item(raw: str):
    """「标题：明细」→ (标题, 明细)；全角/半角冒号均识别。"""
    for sep in ("：", ":"):
        idx = raw.find(sep)
        if idx > 0:
            return raw[:idx].strip(), raw[idx + 1:].strip()
    return raw.strip(), ""


def bump_json(ver: str, date: str, summary: str, items):
    data = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    old = data.get("current", "")
    data["current"] = ver
    data["updatedAt"] = date
    data["total"] = len(data.get("versions", [])) + 1
    entry = {
        "ver": ver,
        "date": date,
        "summary": summary,
        "items": [{"title": t, "detail": d} for t, d in items],
    }
    data["versions"].insert(0, entry)
    JSON_PATH.write_text(
        json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"[json] current {old} -> {ver}；versions 头部插入 1 条（共 {data['total']} 条）")


def bump_main_js(ver: str):
    text = MAIN_JS.read_text(encoding="utf-8")
    pattern = re.compile(r'var SITE_VERSION = "v[^"]*";')
    m = pattern.search(text)
    if not m:
        sys.exit("[main.js] 未找到 SITE_VERSION 定义行")
    old = m.group(0)
    text = pattern.sub(f'var SITE_VERSION = "v{ver}";', text, count=1)
    MAIN_JS.write_text(text, encoding="utf-8")
    print(f"[main.js] {old} -> var SITE_VERSION = \"v{ver}\";")


def bump_doc(ver: str, date: str, summary: str, items):
    lines = [f"## {date} 官网 v{ver}", ""]
    if summary:
        lines += [f"> {summary}", ""]
    for t, d in items:
        lines.append(f"- **{t}**：{d}" if d else f"- **{t}**")
    lines += ["", "**部署说明**：双服务器 198+SV 同步上线。", ""]
    section = "\n".join(lines)

    text = DOC_MD.read_text(encoding="utf-8")
    # 插入点：头部说明之后的第一个条目小节之前（## 开头第一行）
    m = re.search(r"^## ", text, flags=re.M)
    if not m:
        sys.exit("[docs] 未找到任何条目小节（## 行）")
    text = text[:m.start()] + section + "\n" + text[m.start():]
    DOC_MD.write_text(text, encoding="utf-8")
    print(f"[docs] 已追加「## {date} 官网 v{ver}」小节")


def main():
    ap = argparse.ArgumentParser(description="EasyRDP 官网版本 bump（json current + versions / main.js SITE_VERSION / docs 更新记录）")
    ap.add_argument("--ver", required=True, help="新版本号，如 0.6.4")
    ap.add_argument("--date", required=True, help="更新日期 YYYY-MM-DD")
    ap.add_argument("--summary", required=True, help="条目摘要")
    ap.add_argument("--item", action="append", default=[], help="变更条目「标题：明细」，可多条")
    args = ap.parse_args()

    if not args.item:
        sys.exit("至少需要一条 --item")
    items = [parse_item(x) for x in args.item]

    bump_json(args.ver, args.date, args.summary, items)
    bump_main_js(args.ver)
    bump_doc(args.ver, args.date, args.summary, items)
    print("完成。请人工检查并补充 changelog.html / en/changelog.html 的 release 块。")


if __name__ == "__main__":
    main()
