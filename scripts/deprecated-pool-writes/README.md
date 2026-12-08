# deprecated-pool-writes(已停用归档)

本目录脚本为 2026-11-16 ~ 2026-12-04 期间发布会话"现写现跑"的一次性需求池直改脚本
(publish-writeback-* / pool-close-* / pool-status-* / pool-note-* / writeback-017 等)。

**2026-12-08 全部停用归档**(双池不一致根因之一:绕过统一入口直改 requirements-pool.json,
从不同步人工池)。仅供历史审计查阅,禁止再执行。

今后一律使用:
- 登记:scripts\pool-add.ps1
- 状态流转/备注:scripts\pool-update.ps1 -Id <编号> -Status <受控词表状态> [-ReleaseVersion <版本>]
- 人工池台账自动由 scripts\sync-pool-md.ps1 同步(上述脚本写池成功后自动调用;
  release-check.ps1 巡检自愈兜底)
