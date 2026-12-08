# pool-status-20261203.ps1 - R-20261203-002 状态推进：待开发 → 已开发未发布（网关证书 TOFU 指纹固定实现完成）
# 机制同 pool-update.ps1：脚本化 JSON 修改（禁手工内联），PS5.1 兼容（cmdlet only，含中文须带 BOM），
# 写后读回复核，日志入 reqpool\pool-add.log
$ScriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$PoolFile = Join-Path (Split-Path -Parent $ScriptRoot) 'reqpool\requirements-pool.json'
$LOG      = Join-Path (Split-Path -Parent $ScriptRoot) 'reqpool\pool-add.log'

$Id = 'R-20261203-002'
$pool = Get-Content $PoolFile -Raw -Encoding UTF8 | ConvertFrom-Json
$item = $pool.items | Where-Object { $_.id -eq $Id } | Select-Object -First 1
if (-not $item) { Write-Output "ERR 未找到条目 $Id"; exit 1 }
if ($item.status -ne '待开发') { Write-Output "WARN 条目当前状态为 $($item.status)（预期 待开发），仍执行推进" }

$item.status = '已开发未发布'
$now = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss')
$note = '网关证书 TOFU 指纹固定实现完成并验证：①EasyRDP-core profile.rs GatewayConfig/GatewayEndpoint 增 fingerprint（手动固定，随 profile 持久化）与 stored_fingerprint（serde skip 运行时注入），endpoint_chain 全链携带，schema 12→13 字段同步，template.rs from_session 剥离主网关手动/运行时+fallbacks 节点指纹（导出包零指纹泄露，单测断言）；②EasyRDP-rdp gateway_bridge.rs 核心：TofuVerifier——有 pin 只做 SHA256 指纹比对（不符 rustls General(HOST_MISMATCH) 拒绝，剥 SHA256: 前缀 normalize），无 pin 走 webpki 标准校验、失败且 allow_self_signed=true 才首采放行（豁免仅首采生效，不再持续豁免），tls_config_tofu wss 隧道与 https 登录共用（登录期即拒连），LEARNED_FPS 进程级学习表取出即删，map_session_error 新增 HOST_MISMATCH 最高优先映射（区分 MITM 与证书正常更换），endpoint_cfg 指纹节点隔离；③src-tauri settings.rs gw.fp.<host:port> 键读写（settings.json 权威持久层），session.rs 连接前注入已存指纹、成功后 take_learned_fingerprint 落盘；④UI index.html/main.js 三态提示+手动固定输入框+HOST_MISMATCH 红色红警特判+编辑回显/复位/模板套用接线；⑤e2e 三条 rustls 回环（首采闭环/指纹篡改隧道期拒连/登录期 HOST_MISMATCH 快速失败）。验证（复跑 exit=0）：easyrdp-core 130/0、easyrdp-rdp 37/0（含 7 新 TOFU 单测）、easyrdp-gateway 122/0（含 3 新 e2e）、easyrdp-app --lib 74/0/1（需测试 exe manifest 注入 workaround，见备注）。'
$newHist = @($item.statusHistory) + @([pscustomobject]@{ status = '已开发未发布'; at = $now; note = $note })
$item.statusHistory = $newHist

ConvertTo-Json $pool -Depth 12 | Set-Content $PoolFile -Encoding UTF8
Add-Content -Path $LOG -Value ("{0} pool-status R-20261203-002 待开发->已开发未发布 (网关 TOFU 实现+四套件测试全绿)" -f $now) -Encoding UTF8

$chk = Get-Content $PoolFile -Raw -Encoding UTF8 | ConvertFrom-Json
$it2 = $chk.items | Where-Object { $_.id -eq $Id } | Select-Object -First 1
Write-Output ("{0} -> {1} | statusHistory: {2} 条" -f $it2.id, $it2.status, @($it2.statusHistory).Count)
