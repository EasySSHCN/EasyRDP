# EasyRDP 路径结构（2026-11-28 重组）

统一规范：`项目\端名\版本号\产物`

- 软件端\v<版本>\产物\   ← EasyRDP-<ver>-portable.exe / .zip / SHA256SUMS.txt（原 dist）
- 网关端\v<版本>\产物\   ← EasyRDP-Gateway-<ver>-win-x64.zip（原 dist-gateway）
- 网站端\current\产物\   ← 官网全站（原 EasyRDP-site；旧路径 EasyRDP\EasyRDP-site 为 junction 保持兼容）

- dist\ 只保留工作文件（fix 快照、exports、签名材料），内置 _MOVED-TO.md 指引
- dist-gateway\ 已清空，同上留指引
- 源码仓库（easyrdp-client / EasyRDP-gateway / EasyRDP-agent）不动