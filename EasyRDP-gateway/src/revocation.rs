//! 0.6.4 token 吊销黑名单（内存版）。
//!
//! 设计边界：
//! - 黑名单为 **进程内存** 结构（tokio RwLock<HashMap<[u8;32], i64>>），
//!   key = sha256(原始 token 字符串)，value = 过期时间（Unix 秒）。
//!   网关重启即失效——官网侧应对高危用户配合签发短 TTL token 使用本能力。
//! - 仅拦截 **用户 JWT** 路径（auth_guard：/tunnel/*、/api/resources、/api/audit）；
//!   AgentToken（独立 issuer）路径完全不受黑名单影响。
//! - /admin/revoke 与 /admin/issue 同一 X-Admin-Key 鉴权（check_admin_key），
//!   仅供官网服务端本机回环调用；校验失败的 token 一律跳过（skipped）。

use axum::{
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::Arc;

use crate::AppState;

/// 吊销记录最长保留期（90 天）：expire_at = min(claims.exp, now + 90d)，
/// 保证即使拿长期 token 来吊销，黑名单条目也不会无限堆积。
pub const MAX_RETENTION_SECS: i64 = 90 * 24 * 3600;

/// 单次 revoke 请求允许携带的 token 数上限（官网侧单用户/批量场景足够）。
pub const MAX_REVOKE_TOKENS: usize = 1000;

/// 内存吊销黑名单：sha256(token) -> expire_at（Unix 秒）。
/// 所有访问入口先清理过期条目（prune-on-access），无后台任务。
pub struct RevokeBlacklist {
    inner: tokio::sync::RwLock<HashMap<[u8; 32], i64>>,
}

impl RevokeBlacklist {
    pub fn new() -> Self {
        Self {
            inner: tokio::sync::RwLock::new(HashMap::new()),
        }
    }

    /// 清理过期条目，返回清理数量（写锁内完成）。
    fn prune_locked(map: &mut HashMap<[u8; 32], i64>, now: i64) -> usize {
        let before = map.len();
        map.retain(|_, exp| *exp > now);
        before - map.len()
    }

    /// 插入一条吊销记录（写入前顺带 prune）。
    pub async fn insert(&self, hash: [u8; 32], expire_at: i64, now: i64) {
        let mut map = self.inner.write().await;
        Self::prune_locked(&mut map, now);
        map.insert(hash, expire_at.max(now + 1));
    }

    /// 是否在黑名单中（查询前顺带 prune）。
    pub async fn contains(&self, hash: &[u8; 32], now: i64) -> bool {
        let mut map = self.inner.write().await;
        Self::prune_locked(&mut map, now);
        map.contains_key(hash)
    }

    /// 当前黑名单条目数（查询前顺带 prune）。
    pub async fn total(&self, now: i64) -> usize {
        let mut map = self.inner.write().await;
        Self::prune_locked(&mut map, now);
        map.len()
    }

    /// 清空黑名单（/admin/revoke action=clear）。
    pub async fn clear(&self) {
        self.inner.write().await.clear();
    }
}

impl Default for RevokeBlacklist {
    fn default() -> Self {
        Self::new()
    }
}

/// sha256(原始 token 字符串) —— 黑名单 key。只存摘要，不落原文。
pub fn sha256_token(token: &str) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(token.as_bytes());
    h.finalize().into()
}

/// 当前 Unix 秒（i64；时钟回退场景回退 0，不影响黑名单语义）。
pub fn now_unix() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

/// 用户 token 是否已被吊销（auth_guard 调用；AgentToken 路径不经过此处）。
pub async fn check_revoked(state: &AppState, token: &str) -> bool {
    state
        .revocation
        .contains(&sha256_token(token), now_unix())
        .await
}

/// POST /admin/revoke 请求体：{ action: "revoke"|"status"|"clear", tokens?: [...] }。
#[derive(Debug, serde::Deserialize)]
pub struct RevokeRequest {
    /// revoke = 吊销 tokens；status = 查询黑名单条数；clear = 清空。
    pub action: String,
    /// 仅 action=revoke 使用：待吊销的用户 JWT 列表。
    #[serde(default)]
    pub tokens: Vec<String>,
}

/// POST /admin/revoke —— X-Admin-Key 鉴权的用户 token 吊销端点（0.6.4）。
/// 与 /admin/issue 同一鉴权与回环调用边界：admin_key 未配置 -> 503；
/// X-Admin-Key 缺失/无效 -> 401。
pub async fn admin_revoke(
    State(state): State<Arc<AppState>>,
    headers: axum::http::HeaderMap,
    axum::Json(req): axum::Json<RevokeRequest>,
) -> Response {
    if let Some(resp) = crate::audit::check_admin_key(&state, &headers) {
        return resp;
    }
    let action = req.action.trim();
    let src_ip = crate::console::client_ip_from_headers(&headers);
    match action {
        "revoke" => {
            if req.tokens.is_empty() || req.tokens.len() > MAX_REVOKE_TOKENS {
                return (
                    StatusCode::BAD_REQUEST,
                    "tokens 为空或超限（1-1000）",
                )
                    .into_response();
            }
            let now = now_unix();
            let mut revoked: usize = 0;
            let mut skipped: usize = 0;
            for token in &req.tokens {
                let token = token.trim();
                if token.is_empty() {
                    skipped += 1;
                    continue;
                }
                // 只吊销能通过用户校验器（签名/过期/issuer）的 token；
                // 无效/过期/AgentToken 一律 skipped，不进黑名单。
                let Ok(claims) = state.auth.validate_token(token) else {
                    skipped += 1;
                    continue;
                };
                let expire_at = (claims.exp as i64).min(now + MAX_RETENTION_SECS);
                state
                    .revocation
                    .insert(sha256_token(token), expire_at, now)
                    .await;
                revoked += 1;
            }
            let total = state.revocation.total(now).await;
            // 审计留痕：与 admin_issue 同模式（角色 admin、error=None）。
            let mut ev = crate::audit::AuditEvent::new(
                "-",
                Some("admin"),
                "admin_revoke",
                "-",
                src_ip,
            );
            ev.error = None;
            state.audit.record(ev);
            tracing::info!(revoked, skipped, total, "admin revoke tokens");
            axum::Json(serde_json::json!({
                "ok": true,
                "revoked": revoked,
                "skipped": skipped,
                "total": total
            }))
            .into_response()
        }
        "status" => {
            let total = state.revocation.total(now_unix()).await;
            axum::Json(serde_json::json!({ "ok": true, "total": total })).into_response()
        }
        "clear" => {
            state.revocation.clear().await;
            let mut ev = crate::audit::AuditEvent::new(
                "-",
                Some("admin"),
                "admin_revoke_clear",
                "-",
                src_ip,
            );
            ev.error = None;
            state.audit.record(ev);
            tracing::info!("admin revoke blacklist cleared");
            axum::Json(serde_json::json!({ "ok": true })).into_response()
        }
        _ => (StatusCode::BAD_REQUEST, "action 仅支持 revoke/status/clear").into_response(),
    }
}

// ---------------------------------------------------------------------
// 单元测试（0.6.4 吊销链路：签发 -> 吊销 -> 连接拒绝 -> 新 token 正常）
// ---------------------------------------------------------------------
#[cfg(test)]
mod tests {
    use super::*;
    use crate::resources::ResourceRegistry;
    use axum::http::{Request, StatusCode as HttpCode};
    use tower::ServiceExt; // oneshot

    fn revoke_state(admin_key: Option<&str>) -> Arc<AppState> {
        Arc::new(AppState {
            auth: crate::auth::AuthState::new("revoke-test-secret", 600),
            audit: crate::audit::AuditLog::new(64),
            resources: ResourceRegistry::from_configs(&[]),
            admin_key: admin_key.map(|k| Arc::new(k.to_string())),
            policy: crate::policy::PolicyHandle::default(),
            totp_secrets: Default::default(),
            oidc: None,
            agent_registry: crate::agent::AgentRegistry::new(),
            agent_cfg: Default::default(),
            agent_sessions: crate::agent::SessionIdAllocator::new(),
            revocation: RevokeBlacklist::new(),
        })
    }

    async fn call_admin_revoke(
        state: &Arc<AppState>,
        key: Option<&str>,
        body: serde_json::Value,
    ) -> (HttpCode, serde_json::Value) {
        let mut req = Request::builder()
            .method("POST")
            .uri("/admin/revoke")
            .header("content-type", "application/json")
            .body(axum::body::Body::from(body.to_string()))
            .expect("build request");
        if let Some(k) = key {
            req.headers_mut()
                .insert("X-Admin-Key", k.parse().expect("header value"));
        }
        let app = crate::audit::admin_router(Arc::clone(state)).with_state(Arc::clone(state));
        let resp = app.oneshot(req).await.expect("oneshot");
        let code = resp.status();
        let bytes = axum::body::to_bytes(resp.into_body(), 1 << 20).await.expect("body");
        let json = serde_json::from_slice(&bytes).unwrap_or(serde_json::json!(null));
        (code, json)
    }

    /// 走 tunnel::router（/api/resources 挂 auth_guard）验证 Bearer 行为。
    async fn call_resources(state: &Arc<AppState>, token: Option<&str>) -> HttpCode {
        let mut req = Request::builder()
            .method("GET")
            .uri("/api/resources")
            .body(axum::body::Body::empty())
            .expect("build request");
        if let Some(t) = token {
            req.headers_mut()
                .insert("Authorization", format!("Bearer {t}").parse().expect("header"));
        }
        let app = crate::tunnel::router(Arc::clone(state)).with_state(Arc::clone(state));
        let resp = app.oneshot(req).await.expect("oneshot");
        resp.status()
    }

    /// 通过 /admin/issue 签发一个 admin 角色用户 token（走真实签发端点）。
    /// ttl_seconds 决定 exp：同一秒内签发的同 sub/roles token 若 exp 相同则
    /// 字节完全一致（无 jti），故不同 token 需用不同 ttl 区分。
    async fn issue_admin_token(state: &Arc<AppState>, ttl_seconds: i32) -> String {
        let mut req = Request::builder()
            .method("POST")
            .uri("/admin/issue")
            .header("content-type", "application/json")
            .body(axum::body::Body::from(
                serde_json::json!({"sub": "u1", "roles": ["admin"], "ttl_seconds": ttl_seconds})
                    .to_string(),
            ))
            .expect("build request");
        req.headers_mut()
            .insert("X-Admin-Key", "k1".parse().expect("header value"));
        let app = crate::audit::admin_router(Arc::clone(state)).with_state(Arc::clone(state));
        let resp = app.oneshot(req).await.expect("oneshot");
        assert_eq!(resp.status(), HttpCode::OK, "issue must succeed");
        let bytes = axum::body::to_bytes(resp.into_body(), 1 << 20).await.expect("body");
        let json: serde_json::Value = serde_json::from_slice(&bytes).expect("json");
        json["token"].as_str().expect("token").to_string()
    }

    #[tokio::test]
    async fn admin_revoke_requires_admin_key() {
        let state = revoke_state(Some("k1"));
        let body = serde_json::json!({"action": "status"});
        let (code, _) = call_admin_revoke(&state, None, body.clone()).await;
        assert_eq!(code, HttpCode::UNAUTHORIZED, "缺 X-Admin-Key 必须 401");
        let (code, _) = call_admin_revoke(&state, Some("wrong"), body).await;
        assert_eq!(code, HttpCode::UNAUTHORIZED, "错密钥必须 401");
        let none = revoke_state(None);
        let (code, _) = call_admin_revoke(&none, Some("k"), serde_json::json!({"action": "status"})).await;
        assert_eq!(code, HttpCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn revoke_rejects_bad_action_and_empty_tokens() {
        let state = revoke_state(Some("k1"));
        let (code, _) =
            call_admin_revoke(&state, Some("k1"), serde_json::json!({"action": "nope"})).await;
        assert_eq!(code, HttpCode::BAD_REQUEST);
        let (code, _) =
            call_admin_revoke(&state, Some("k1"), serde_json::json!({"action": "revoke", "tokens": []})).await;
        assert_eq!(code, HttpCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn issue_revoke_connect_rejected_new_token_still_ok() {
        let state = revoke_state(Some("k1"));

        // 1) 签发 token A（admin 角色，policy 默认 admin 全通 -> /api/resources 200）
        let token_a = issue_admin_token(&state, 300).await;
        assert_eq!(call_resources(&state, Some(&token_a)).await, HttpCode::OK,
            "吊销前 token A 必须可用");

        // 2) 吊销 A（混入一个无效 token 验证 skipped 计数）
        let (code, json) = call_admin_revoke(
            &state,
            Some("k1"),
            serde_json::json!({"action": "revoke", "tokens": [token_a, "garbage-not-a-jwt"]}),
        )
        .await;
        assert_eq!(code, HttpCode::OK);
        assert_eq!(json["ok"], serde_json::json!(true));
        assert_eq!(json["revoked"], serde_json::json!(1), "有效 token 计入 revoked");
        assert_eq!(json["skipped"], serde_json::json!(1), "无效 token 计入 skipped");
        assert_eq!(json["total"], serde_json::json!(1));

        // 3) token A 被拒：401，错误形状与 token 无效一致
        assert_eq!(call_resources(&state, Some(&token_a)).await, HttpCode::UNAUTHORIZED,
            "吊销后 token A 必须 401");

        // 4) 新签发 token B（未吊销）不受影响（ttl 不同 => token 字节不同）
        let token_b = issue_admin_token(&state, 3600).await;
        assert_eq!(call_resources(&state, Some(&token_b)).await, HttpCode::OK,
            "未吊销的新 token 必须照常可用");

        // 5) status / clear
        let (code, json) = call_admin_revoke(&state, Some("k1"), serde_json::json!({"action": "status"})).await;
        assert_eq!(code, HttpCode::OK);
        assert_eq!(json["total"], serde_json::json!(1));
        let (code, json) = call_admin_revoke(&state, Some("k1"), serde_json::json!({"action": "clear"})).await;
        assert_eq!(code, HttpCode::OK);
        assert_eq!(json["ok"], serde_json::json!(true));
        let (_, json) = call_admin_revoke(&state, Some("k1"), serde_json::json!({"action": "status"})).await;
        assert_eq!(json["total"], serde_json::json!(0), "clear 后黑名单必须为空");
        // clear 后 token A 恢复可用（内存黑名单语义）
        assert_eq!(call_resources(&state, Some(&token_a)).await, HttpCode::OK);

        // 审计留痕：admin_revoke 与 token_revoked 事件均存在
        let events = state.audit.snapshot();
        assert!(events.iter().any(|e| e.event == "admin_revoke"), "缺少 admin_revoke 审计");
        assert!(events.iter().any(|e| e.event == "token_revoked" && e.user == "u1"),
            "缺少 token_revoked 审计（sub 归因）");
    }

    #[tokio::test]
    async fn revoked_token_rejection_shape_matches_invalid_token() {
        let state = revoke_state(Some("k1"));
        // 无 token：401 "缺少 Bearer token"；吊销 token：401 "token 无效或已过期"
        // （与 validate 失败路径同一响应文本，客户端无从区分）。
        assert_eq!(call_resources(&state, None).await, HttpCode::UNAUTHORIZED);
        let token = issue_admin_token(&state, 300).await;
        call_admin_revoke(
            &state,
            Some("k1"),
            serde_json::json!({"action": "revoke", "tokens": [token.clone()]}),
        )
        .await;
        let mut req = Request::builder()
            .method("GET")
            .uri("/api/resources")
            .header("Authorization", format!("Bearer {token}"))
            .body(axum::body::Body::empty())
            .expect("build request");
        let app = crate::tunnel::router(Arc::clone(&state)).with_state(Arc::clone(&state));
        let resp = app.oneshot(req).await.expect("oneshot");
        assert_eq!(resp.status(), HttpCode::UNAUTHORIZED);
        let bytes = axum::body::to_bytes(resp.into_body(), 1 << 20).await.expect("body");
        assert_eq!(String::from_utf8_lossy(&bytes), "token 无效或已过期");
    }
}
