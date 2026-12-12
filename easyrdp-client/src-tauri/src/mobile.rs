//! Android 原生能力桥（Rust 侧）：生物识别/设备凭据确认、分享文件投递、会话前台服务。
//!
//! ## 架构
//! Kotlin 侧实现见 `gen/android/app/src/main/java/cn/easyrdp/client/EasyRdpBridge.kt`
//! 与 `EasyRdpFgService.kt`。两端不直接做 JNI 调用，而是通过**应用私有目录文件
//! 通道**握手（原因：离线构建机不可新增依赖，且 `#[cfg(target_os="android")]`
//! 的 JNI 代码在 Windows 上无法 `cargo check`，一旦写错只能在真机构建时才暴露）：
//!
//! ```text
//! <文件通道目录>/req-<id>.json   Rust 写请求  { id, op, ...参数 }
//! <文件通道目录>/res-<id>.json   Kotlin 写回执 { ok, reason? }
//! <文件通道目录>/share_pending.json  Kotlin 写分享内容，Rust 取走即删
//! <文件通道目录>/kotlin_ready.json   Kotlin 写就绪标记（含 filesDir，供目录校准）
//! ```
//!
//! 目录校准：Tauri 的 `app_data_dir()` 在 Android 上应等于 `Context.getFilesDir()`，
//! 为避免两者口径差异导致通道失效，Rust 读 `kotlin_ready.json` 的 `filesDir`
//! 字段决定实际目录（见 [`bridge_dir`]）。
//!
//! ## 契约（与前端 invoke / Kotlin 对齐）
//! - `biometric_confirm { reason }` → `{ ok: bool, reason?: string }`
//! - `mobile_share_take {}` → `{ kind, name?, text? } | null`
//! - `mobile_fg_start { title, text }` / `mobile_fg_stop {}` → `{ ok, reason? }`
//!
//! 非 Android 平台一律返回 `{ ok: false, reason: "not_wired" }`（或 `null`），
//! 不伪造成功。

use std::path::PathBuf;
#[cfg(target_os = "android")]
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// 文件通道目录名（Kotlin `EasyRdpBridge.BRIDGE_DIR` 必须一致）。
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const DIR_NAME: &str = "mobile_bridge";
/// Kotlin 侧就绪标记（含真实 filesDir）。
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const READY_FILE: &str = "kotlin_ready.json";
/// 待取走的分享内容（Kotlin 写，Rust 取走即删）。
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
const SHARE_FILE: &str = "share_pending.json";

/// 通用桥回执（契约 `{ ok, reason? }`）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeAck {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

impl BridgeAck {
    // 非 Android 只用到 fail()（ok() 仅 Android 实现与单测使用）
    #[cfg_attr(not(target_os = "android"), allow(dead_code))]
    pub fn ok() -> Self {
        Self { ok: true, reason: None }
    }

    pub fn fail(reason: impl Into<String>) -> Self {
        Self { ok: false, reason: Some(reason.into()) }
    }
}

/// 分享文件投递载荷（Kotlin `share_pending.json` 同结构）。
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SharePayload {
    /// rdp | json | template | backup | unknown
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// 文件通道目录：优先用 Kotlin 就绪标记里的 `filesDir` 校准，其次退回
/// `app_data_dir()/mobile_bridge`（含 `data_dir/files` 两种布局探测）。
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
fn bridge_dir(app: &AppHandle) -> Option<PathBuf> {
    let base = app.path().app_data_dir().ok()?;
    let candidates = [
        base.join(DIR_NAME),
        base.parent().map(|p| p.join("files").join(DIR_NAME)).unwrap_or_default(),
    ];
    for dir in candidates.iter().filter(|d| !d.as_os_str().is_empty()) {
        let marker = dir.join(READY_FILE);
        let Ok(raw) = std::fs::read(&marker) else { continue };
        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&raw) {
            if let Some(files_dir) = v.get("filesDir").and_then(|x| x.as_str()) {
                let calibrated = PathBuf::from(files_dir).join(DIR_NAME);
                if std::fs::create_dir_all(&calibrated).is_ok() {
                    return Some(calibrated);
                }
            }
        }
        if std::fs::create_dir_all(dir).is_ok() {
            return Some(dir.clone());
        }
    }
    let fallback = base.join(DIR_NAME);
    std::fs::create_dir_all(&fallback).ok()?;
    Some(fallback)
}

/// 单调递增的请求 id（进程 id + 纳秒时间戳；同一进程内足够唯一）。
#[cfg(target_os = "android")]
fn new_request_id() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    format!("{}-{}", std::process::id(), nanos)
}

/// 同步往返：写请求 → 轮询等回执（≤`timeout`）→ 返回回执并清理两端文件。
#[cfg(target_os = "android")]
fn request_sync(
    app: &AppHandle,
    op: &str,
    args: serde_json::Value,
    timeout: Duration,
) -> BridgeAck {
    let Some(dir) = bridge_dir(app) else {
        return BridgeAck::fail("bridge_dir_unavailable");
    };
    let id = new_request_id();
    let mut body = serde_json::Map::new();
    body.insert("id".to_string(), serde_json::Value::String(id.clone()));
    body.insert("op".to_string(), serde_json::Value::String(op.to_string()));
    if let serde_json::Value::Object(extra) = args {
        for (k, v) in extra {
            body.insert(k, v);
        }
    }
    let req_path = dir.join(format!("req-{id}.json"));
    if let Err(e) = std::fs::write(&req_path, serde_json::Value::Object(body).to_string()) {
        return BridgeAck::fail(format!("bridge_write_failed: {e}"));
    }
    let res_path = dir.join(format!("res-{id}.json"));
    let deadline = Instant::now() + timeout;
    loop {
        if let Ok(raw) = std::fs::read(&res_path) {
            let _ = std::fs::remove_file(&res_path);
            let _ = std::fs::remove_file(&req_path);
            return match serde_json::from_slice::<BridgeAck>(&raw) {
                Ok(ack) => ack,
                Err(e) => BridgeAck::fail(format!("bridge_bad_response: {e}")),
            };
        }
        if Instant::now() >= deadline {
            // 清掉未被消费的请求，避免 Kotlin 迟到的轮询把它当成新请求执行
            let _ = std::fs::remove_file(&req_path);
            easyrdp_rdp::debug_log(&format!("[mobile-bridge] {op} 回执超时（{timeout:?}）"));
            return BridgeAck::fail("bridge_timeout");
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

// ---------------------------------------------------------------------------
// 命令：Android 实现
// ---------------------------------------------------------------------------

/// 身份确认（指纹/面容/设备凭据）。契约：`{ ok, reason? }`。
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn biometric_confirm(app: AppHandle, reason: Option<String>) -> Result<BridgeAck, String> {
    let text = reason
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty())
        .unwrap_or_else(|| "请验证身份以继续".to_string());
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        request_sync(
            &handle,
            "biometric",
            serde_json::json!({ "reason": text }),
            Duration::from_secs(30),
        )
    })
    .await
    .map_err(|e| format!("bridge_task_failed: {e}"))
}

/// 取走冷启动/热启动收到的分享文件内容（一次性消费）。
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn mobile_share_take(app: AppHandle) -> Result<Option<SharePayload>, String> {
    let Some(dir) = bridge_dir(&app) else {
        return Ok(None);
    };
    let path = dir.join(SHARE_FILE);
    if !path.exists() {
        return Ok(None);
    }
    let raw = std::fs::read(&path).map_err(|e| format!("share_read_failed: {e}"))?;
    // 先删再解析：无论解析成功与否，都只交付一次
    let _ = std::fs::remove_file(&path);
    match serde_json::from_slice::<SharePayload>(&raw) {
        Ok(p) => Ok(Some(p)),
        Err(e) => {
            easyrdp_rdp::debug_log(&format!("[mobile-bridge] 分享内容解析失败: {e}"));
            Ok(None)
        }
    }
}

/// 会话在前台时保持前台服务通知。
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn mobile_fg_start(
    app: AppHandle,
    title: Option<String>,
    text: Option<String>,
) -> Result<BridgeAck, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        request_sync(
            &handle,
            "fg_start",
            serde_json::json!({
                "title": title.unwrap_or_default(),
                "text": text.unwrap_or_default(),
            }),
            Duration::from_secs(5),
        )
    })
    .await
    .map_err(|e| format!("bridge_task_failed: {e}"))
}

/// 停止前台服务通知。
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn mobile_fg_stop(app: AppHandle) -> Result<BridgeAck, String> {
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        request_sync(&handle, "fg_stop", serde_json::json!({}), Duration::from_secs(5))
    })
    .await
    .map_err(|e| format!("bridge_task_failed: {e}"))
}

/// 当前网络类型（原生权威判定，R-20261211-003 D5）。
///
/// 为什么不在 JS 里判：Android WebView 的 `navigator.connection.type` 在 EMUI 上
/// 会给出 "unknown"/"other"/甚至 "cellular"（Wi-Fi 在线时），黑名单/白名单都不可靠
/// ——真机实测 Wi-Fi 下仍弹「非 Wi-Fi 网络」提醒。改为 ConnectivityManager 权威判定。
///
/// 返回：`"wifi" | "cellular" | "ethernet" | "vpn" | "other" | "none" | "not_wired"`。
#[cfg(target_os = "android")]
#[tauri::command]
pub async fn mobile_net_type(app: AppHandle) -> Result<String, String> {
    let handle = app.clone();
    let ack = tauri::async_runtime::spawn_blocking(move || {
        request_sync(&handle, "net", serde_json::json!({}), Duration::from_secs(3))
    })
    .await
    .map_err(|e| format!("bridge_task_failed: {e}"))?;
    if ack.ok {
        Ok(ack.reason.unwrap_or_else(|| "other".to_string()))
    } else {
        Ok(ack.reason.unwrap_or_else(|| "not_wired".to_string()))
    }
}

// ---------------------------------------------------------------------------
// 命令：非 Android 降级实现（桌面端不接原生桥，显式回报未接线）
// ---------------------------------------------------------------------------

/// 桌面端降级：无原生身份确认桥。
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn biometric_confirm(_app: AppHandle, _reason: Option<String>) -> Result<BridgeAck, String> {
    Ok(BridgeAck::fail("not_wired"))
}

/// 桌面端降级：无系统分享入口，恒返回空。
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn mobile_share_take(_app: AppHandle) -> Result<Option<SharePayload>, String> {
    Ok(None)
}

/// 桌面端降级：桌面前台保持由窗口生命周期负责。
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn mobile_fg_start(
    _app: AppHandle,
    _title: Option<String>,
    _text: Option<String>,
) -> Result<BridgeAck, String> {
    Ok(BridgeAck::fail("not_wired"))
}

/// 桌面端降级。
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn mobile_fg_stop(_app: AppHandle) -> Result<BridgeAck, String> {
    Ok(BridgeAck::fail("not_wired"))
}

/// 桌面端降级：桌面前台保持由窗口生命周期负责；网络类型由系统策略决定，无需提醒。
#[cfg(not(target_os = "android"))]
#[tauri::command]
pub async fn mobile_net_type(_app: AppHandle) -> Result<String, String> {
    Ok("not_wired".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ack_ok_has_no_reason() {
        let json = serde_json::to_string(&BridgeAck::ok()).unwrap();
        assert_eq!(json, r#"{"ok":true}"#);
    }

    #[test]
    fn ack_fail_carries_reason() {
        let v = serde_json::to_value(BridgeAck::fail("engine_unsupported")).unwrap();
        assert_eq!(v["ok"], serde_json::json!(false));
        assert_eq!(v["reason"], serde_json::json!("engine_unsupported"));
    }

    #[test]
    fn share_payload_parses_kotlin_shape() {
        let p: SharePayload =
            serde_json::from_str(r#"{"kind":"rdp","name":"a.rdp","text":"full address:s:1.2.3.4"}"#)
                .unwrap();
        assert_eq!(p.kind, "rdp");
        assert_eq!(p.name.as_deref(), Some("a.rdp"));
        assert!(p.text.is_some());
    }

    #[test]
    fn share_payload_tolerates_missing_optional_fields() {
        let p: SharePayload = serde_json::from_str(r#"{"kind":"unknown"}"#).unwrap();
        assert_eq!(p.kind, "unknown");
        assert!(p.name.is_none() && p.text.is_none());
    }
}
