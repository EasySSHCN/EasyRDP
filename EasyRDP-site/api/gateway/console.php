<?php
/**
 * POST /api/gateway/console.php —— 网关代下管理台统一代理（EasyRDP · gw-admin-console.html 专用后端）
 * （GW-CONSOLE-20261203：把 easyrdp-gateway /admin/* 管理面经受站长会话开放给网关代下管理台单页。
 *   网关绑定 127.0.0.1、nginx 不转发 /admin/*；Admin Key 只存在于服务器 keys.php，绝不下发浏览器。）
 *
 * 鉴权：与 api/gateway/audit.php 同模式——POST JSON { user, token, action, ... }，
 *   经 api/feedback/common.php 的 fb_check_token() 校验站长会话；会话失效返回 401。
 *
 * 配置：__DIR__/keys.php（gateway_url / gateway_admin_key，与 audit.php 完全同源）。
 *
 * 动作（JSON body，全部需 user+token）：
 *   status                                   → { ok, revoke_total }
 *   audit {limit?, user?}                    → { ok, count, events:[...] }
 *   audit_delete_batch {items:[{timestamp,user,event}]}（1-500） → { ok, removed, message }
 *   audit_purge_user {user}                  → { ok, removed, message }
 *   audit_csv                                → text/csv 直通（网关 /admin/audit.csv，同过滤参数）
 *   issue {sub, roles?, ttl_seconds?, resource?} → { ok, token, expires_in, token_type }
 *   revoke {action:"revoke"|"status"|"clear", tokens?} → 网关原样 JSON
 *   res {action:"register"|"update"|"delete"|"status"|"kick", id?, mode?, label?, backend?, owner?}
 *                                            → 网关原样 JSON（动态资源网关直连操作）
 *
 * 说明：资源列表 / 授权态删除 / Agent 摘除（含 DB 同步）继续走 grants-admin.php
 *   （resources_list / resource_delete / resource_kick），本代理只补网关直连缺口。
 *
 * 错误结构：{ ok:false, message:"..." }；会话无效 401；配置缺失 500；网关不可达/拒绝 502。
 */

require __DIR__ . '/../feedback/common.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fb_fail('仅支持 POST', 405);
$in = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($in)) fb_fail('请求体必须是 JSON');
$action = (string)($in['action'] ?? '');
$user   = (string)($in['user'] ?? '');
$token  = (string)($in['token'] ?? '');
if (!fb_check_token($user, $token)) fb_fail('未登录或登录已过期，请重新登录', 401);

/* ---------- 网关配置（keys.php 人工放置；缺失 = 未部署） ---------- */
$keysFile = __DIR__ . '/keys.php';
if (!is_readable($keysFile)) fb_fail('网关配置缺失（api/gateway/keys.php 未放置），请联系管理员', 500);
$keys = json_decode((string)preg_replace('/^<\?php exit\(0\); \?>\s*/', '', (string)file_get_contents($keysFile)), true);
if (!is_array($keys) || empty($keys['gateway_url']) || empty($keys['gateway_admin_key'])) {
  fb_fail('网关配置不完整（gateway_url / gateway_admin_key 缺失）', 500);
}
$gwBase = rtrim((string)$keys['gateway_url'], '/');
$gwKey  = (string)$keys['gateway_admin_key'];

/* ---------- 统一网关调用（X-Admin-Key + 管理员来源 IP 转发） ---------- */
function gw_call($gwBase, $gwKey, $method, $path, $body = null) {
  $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
  $hdrs = "X-Admin-Key: " . $gwKey . "\r\nUser-Agent: easyrdp-site-console-proxy\r\n"
    . ($ip !== '' ? "X-Real-IP: " . $ip . "\r\n" : "");
  $opts = ['http' => ['method' => $method, 'timeout' => 8, 'header' => $hdrs, 'ignore_errors' => true]];
  if ($body !== null) {
    $opts['http']['header'] .= "Content-Type: application/json\r\n";
    $opts['http']['content'] = (string)json_encode($body, JSON_UNESCAPED_UNICODE);
  }
  $ctx = stream_context_create($opts);
  $resp = @file_get_contents($gwBase . $path, false, $ctx);
  $status = 0;
  foreach (($http_response_header ?? []) as $h) {
    if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) { $status = (int)$m[1]; break; }
  }
  return [$resp, $status];
}
function gw_json_or_fail($resp, $status, $fallbackMsg) {
  if ($resp === false) fb_fail('网关不可达（easyrdp-gateway 连接失败或超时），请稍后重试', 502);
  $j = json_decode((string)$resp, true);
  if (!is_array($j)) fb_fail('网关返回错误（HTTP ' . ($status ?: '?') . '）：' . mb_substr(trim((string)$resp), 0, 160), 502);
  if (($j['ok'] ?? false) !== true) {
    $msg = isset($j['message']) ? (string)$j['message'] : (isset($j['error']) ? (string)$j['error'] : $fallbackMsg);
    fb_fail('网关返回错误（HTTP ' . ($status ?: '?') . '）：' . $msg, 502);
  }
  return $j;
}
function gw_json_out($arr) {
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  echo json_encode($arr, JSON_UNESCAPED_UNICODE);
  exit;
}
function gw_str($v, $max = 254) {
  $s = trim((string)$v);
  return ($s === '' || mb_strlen($s) > $max) ? null : $s;
}

switch ($action) {

  /* ---------- 运行状态：撤销黑名单条数 ---------- */
  case 'status': {
    list($resp, $status) = gw_call($gwBase, $gwKey, 'POST', '/admin/revoke', ['action' => 'status']);
    $j = gw_json_or_fail($resp, $status, '状态查询失败');
    gw_json_out(['ok' => true, 'revoke_total' => (int)($j['total'] ?? 0)]);
  }

  /* ---------- 网关审计（limit 50/100/200 + 可选 user 精确过滤） ---------- */
  case 'audit': {
    $limit = (int)($in['limit'] ?? 100);
    if (!in_array($limit, [50, 100, 200], true)) $limit = 100;
    $q = ['limit' => $limit];
    $u = gw_str($in['user'] ?? '', 64);
    if ($u !== null) $q['user'] = $u;
    list($resp, $status) = gw_call($gwBase, $gwKey, 'GET', '/admin/audit?' . http_build_query($q));
    $j = gw_json_or_fail($resp, $status, '网关响应格式异常');
    if (!isset($j['events']) || !is_array($j['events'])) fb_fail('网关响应格式异常（events 缺失）', 502);
    gw_json_out(['ok' => true, 'count' => (int)($j['count'] ?? count($j['events'])),
      'events' => array_values($j['events'])]);
  }

  /* ---------- 批量删除审计事件（(timestamp,user,event) 三元组；1-500 条） ---------- */
  case 'audit_delete_batch': {
    $items = $in['items'] ?? [];
    if (!is_array($items) || !count($items) || count($items) > 500) fb_fail('items 为空或超限（1-500）');
    $clean = [];
    foreach ($items as $it) {
      if (!is_array($it)) fb_fail('items 格式不正确');
      $ts = $it['timestamp'] ?? null;
      $u  = gw_str($it['user'] ?? '', 64);
      $ev = gw_str($it['event'] ?? '', 64);
      if (!is_numeric($ts) || $u === null || $ev === null) fb_fail('存在不合法的审计条目');
      $clean[] = ['timestamp' => (int)$ts, 'user' => $u, 'event' => $ev];
    }
    list($resp, $status) = gw_call($gwBase, $gwKey, 'POST', '/admin/audit/delete_batch', ['items' => $clean]);
    $j = gw_json_or_fail($resp, $status, '网关删除失败');
    gw_json_out(['ok' => true, 'removed' => (int)($j['removed'] ?? 0),
      'message' => (string)($j['message'] ?? ('已删除 ' . (int)($j['removed'] ?? 0) . ' 条审计记录'))]);
  }

  /* ---------- 按用户清除全部审计（账号删除场景；网关留 user_deleted 标记） ---------- */
  case 'audit_purge_user': {
    $u = gw_str($in['user'] ?? '', 64);
    if ($u === null) fb_fail('user 为空或超长');
    list($resp, $status) = gw_call($gwBase, $gwKey, 'POST', '/admin/audit/purge_user', ['user' => $u]);
    $j = gw_json_or_fail($resp, $status, '网关清除失败');
    gw_json_out(['ok' => true, 'removed' => (int)($j['removed'] ?? 0),
      'message' => (string)($j['message'] ?? ('已清除用户 ' . $u . ' 的审计记录'))]);
  }

  /* ---------- 审计 CSV 导出（直通；同过滤参数） ---------- */
  case 'audit_csv': {
    $q = [];
    $u = gw_str($in['user'] ?? '', 64);
    if ($u !== null) $q['user'] = $u;
    list($resp, $status) = gw_call($gwBase, $gwKey, 'GET', '/admin/audit.csv' . ($q ? '?' . http_build_query($q) : ''));
    if ($resp === false) fb_fail('网关不可达（easyrdp-gateway 连接失败或超时），请稍后重试', 502);
    header('Content-Type: text/csv; charset=utf-8');
    header('Cache-Control: no-store');
    header('Content-Disposition: attachment; filename="easyrdp-gateway-audit.csv"');
    echo (string)$resp;
    exit;
  }

  /* ---------- token 签发（管理员内部端点代理；resource 为可选审计标注） ---------- */
  case 'issue': {
    $sub = gw_str($in['sub'] ?? '', 64);
    if ($sub === null) fb_fail('sub 为空或超长（1-64 字符）');
    $rolesIn = $in['roles'] ?? [];
    if (is_string($rolesIn)) $rolesIn = explode(',', $rolesIn);
    if (!is_array($rolesIn)) fb_fail('roles 格式不正确');
    $roles = [];
    foreach ($rolesIn as $r) { $r = trim((string)$r); if ($r !== '' && mb_strlen($r) <= 32) $roles[] = $r; }
    if (count($roles) > 8) fb_fail('roles 数量超限（≤8）');
    $ttl = max(0, (int)($in['ttl_seconds'] ?? 0));
    $body = ['sub' => $sub, 'roles' => $roles, 'ttl_seconds' => $ttl];
    $res = gw_str($in['resource'] ?? '', 128);
    if ($res !== null && preg_match('/^[A-Za-z0-9._-]{1,128}$/', $res)) $body['resource'] = $res;
    list($resp, $status) = gw_call($gwBase, $gwKey, 'POST', '/admin/issue', $body);
    $j = gw_json_or_fail($resp, $status, '签发失败');
    gw_json_out(['ok' => true, 'token' => (string)($j['token'] ?? ''),
      'expires_in' => (int)($j['expires_in'] ?? 0), 'token_type' => (string)($j['token_type'] ?? 'Bearer')]);
  }

  /* ---------- token 吊销 / 黑名单（revoke|status|clear） ---------- */
  case 'revoke': {
    $ra = trim((string)($in['action'] ?? ''));
    if (!in_array($ra, ['revoke', 'status', 'clear'], true)) fb_fail('action 非法（revoke/status/clear）');
    $body = ['action' => $ra];
    if ($ra === 'revoke') {
      $tokens = $in['tokens'] ?? [];
      if (!is_array($tokens) || !count($tokens) || count($tokens) > 1000) fb_fail('tokens 为空或超限（1-1000）');
      $clean = [];
      foreach ($tokens as $t) { $t = trim((string)$t); if ($t !== '') $clean[] = $t; }
      if (!count($clean)) fb_fail('tokens 为空');
      $body['tokens'] = $clean;
    }
    list($resp, $status) = gw_call($gwBase, $gwKey, 'POST', '/admin/revoke', $body);
    $j = gw_json_or_fail($resp, $status, '吊销操作失败');
    gw_json_out($j);
  }

  /* ---------- 动态资源网关直连操作（register/update/delete/status/kick） ---------- */
  case 'res': {
    $ra = strtolower(trim((string)($in['op'] ?? '')));
    if (!in_array($ra, ['register', 'update', 'delete', 'status', 'kick'], true)) {
      fb_fail('op 非法（register/update/delete/status/kick）');
    }
    $body = ['action' => $ra];
    if ($ra !== 'register') {
      $id = gw_str($in['id'] ?? '', 128);
      if ($id === null) fb_fail('id 为空或超长');
      $body['id'] = $id;
    }
    if ($ra === 'register' || $ra === 'update') {
      $mode = strtolower(trim((string)($in['mode'] ?? '')));
      if ($mode !== '' && in_array($mode, ['direct', 'agent'], true)) $body['mode'] = $mode;
      if ($ra === 'register') {
        $owner = gw_str($in['owner'] ?? '', 64);
        if ($owner === null || !strpos($owner, '@') || preg_match('/\s/', $owner)) fb_fail('owner 邮箱非法');
        $body['owner'] = strtolower($owner);
        $backend = gw_str($in['backend'] ?? '', 253);
        if ($backend === null) fb_fail('backend 为空或超长（host:port）');
        $body['backend'] = $backend;
      }
      $label = gw_str($in['label'] ?? '', 64);
      if ($label !== null) $body['label'] = $label;
    }
    list($resp, $status) = gw_call($gwBase, $gwKey, 'POST', '/admin/resource', $body);
    $j = gw_json_or_fail($resp, $status, '资源操作失败');
    gw_json_out($j);
  }

  default:
    fb_fail('action 非法', 400);
}
