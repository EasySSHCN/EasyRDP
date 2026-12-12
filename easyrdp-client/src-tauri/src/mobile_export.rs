//! 手机版（Android / Tauri 2）后端命令：导入暂存、导出载荷、可写导出目录、
//! 桌面灾备包恢复、凭据读取。
//!
//! ## 契约（与 `src/ui/mobile/app.js` 严格对齐；返回体 serde camelCase）
//!
//! | 命令 | 入参 | 出参 |
//! |---|---|---|
//! | `mobile_import_stage` | `{ name, text }` | 绝对路径字符串 |
//! | `mobile_export_payload` | `{ kind, ids }` | `{ filename, text }` |
//! | `mobile_export_dir` | `{}` | 可写目录绝对路径字符串 |
//! | `import_dr_package` | `{ path }` | `{ connections, groups, templates, skipped }` |
//! | `mobile_credential_read` | `{ id }` | `{ username, password }` |
//!
//! ## 设计取舍
//! - **平台无关实现**：命令全部只用 `app_cache_dir()` + 文件 IO + 既有存储层，
//!   桌面（Windows）与 Android 走同一份代码，便于 `cargo check` 双端验证；
//!   未使用任何 `#[cfg(target_os = "android")]` 专有逻辑。
//! - **复用既有语义、不另造轮子**：
//!   - JSON 导出复用 [`crate::connections_json`]（与 `export_connections` 同一
//!     序列化与密码门禁：密码字段恒为本机加密格式，绝不外带明文）；
//!   - `.rdp` 导出复用 `easyrdp_core::export::export_to_string`（与
//!     `export_connection` 同源生成逻辑，`.rdp` 文件本身不含密码字段）；
//!   - 灾备包恢复复用 [`crate::ConnectionStore::restore_from_json_entries`]
//!     （与 `import_connections` 同一逐条 schema/模型校验 + 加密迁移语义）。
//! - **降级保留在前端**：命令返回 `Err(String)` 表达失败，前端 `callOpt` 捕获后
//!   走既有兜底路径（tauri-plugin-dialog / 整库导出 / 仅连接导入 / 复制 user@host）。

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::{ConnectionStore, SavedConnection, TemplateStore};

/// 导入暂存子目录（`app_cache_dir()/imports`）。
const IMPORTS_DIR: &str = "imports";
/// 导出子目录（`app_cache_dir()/exports`）。
const EXPORTS_DIR: &str = "exports";
/// 暂存文件名主体最大长度（字节；sanitize 后全是 ASCII）。
const MAX_STEM_LEN: usize = 96;

// ---------------------------------------------------------------------------
// 导出载荷回显结构
// ---------------------------------------------------------------------------

/// 导出载荷（前端据此走 Blob 下载 / 剪贴板两路）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileExportPayload {
    /// 建议文件名（含扩展名）；前端作为 `a[download]` 的 filename。
    pub filename: String,
    /// 导出文本内容（UTF-8；JSON 或 .rdp 文本）。
    pub text: String,
}

/// 灾备包恢复结果（`skipped` = 重复 id / 校验失败而未能恢复的条目数）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DrImportResult {
    pub connections: u32,
    pub groups: u32,
    pub templates: u32,
    pub skipped: u32,
}

/// 凭据回显（仅由 `mobile_credential_read` 在生物识别闸门后返回）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialView {
    pub username: String,
    pub password: String,
}

// ---------------------------------------------------------------------------
// 文件名清洗 / 路径构造（纯函数，单测覆盖）
// ---------------------------------------------------------------------------

/// 文件名清洗：**只保留** ASCII 字母数字与 `.` `_` `-`，其余（含路径分隔符、
/// 中文、控制字符）一律丢弃；再去掉首尾点（杜绝 `.` / `..` 与隐藏文件名），
/// 截断到 [`MAX_STEM_LEN`]，空则回退 `import`。
///
/// 例：`"../../etc/passwd"` → `"etcpasswd"`；`"连接 a.rdp"` → `"a.rdp"`；
/// `".."` → `"import"`。
pub(crate) fn sanitize_file_name(name: &str) -> String {
    let kept: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();
    let mut out = kept.trim_matches('.').to_string();
    if out.len() > MAX_STEM_LEN {
        out.truncate(MAX_STEM_LEN);
        out = out.trim_end_matches('.').to_string();
    }
    if out.is_empty() {
        return "import".to_string();
    }
    out
}

/// 暂存文件路径 `<base>/<unix_ms>-<sanitized(name)>`。
/// `base` 由调用方保证是应用私有目录；清洗后的文件名不含分隔符与 `..`，
/// 因此结果恒为 `base` 的**直接子项**（无目录穿越）。
pub(crate) fn stage_path(base: &Path, name: &str, unix_ms: u128) -> PathBuf {
    base.join(format!("{unix_ms}-{}", sanitize_file_name(name)))
}

/// 同一毫秒内同名多次暂存（批量导入同一批文件）时顺延毫秒，避免互相覆盖。
fn unique_stage_path(base: &Path, name: &str, mut unix_ms: u128) -> PathBuf {
    let mut path = stage_path(base, name, unix_ms);
    let mut guard = 0;
    while path.exists() && guard < 1000 {
        unix_ms += 1;
        path = stage_path(base, name, unix_ms);
        guard += 1;
    }
    path
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// 缓存子目录（不存在则创建）。
fn cache_subdir(app: &AppHandle, sub: &str) -> Result<PathBuf, String> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("缓存目录解析失败: {e}"))?;
    let dir = cache.join(sub);
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建缓存子目录失败（{}）: {e}", dir.display()))?;
    Ok(dir)
}

// ---------------------------------------------------------------------------
// 命令 1：文本落盘（导入命令是路径式的，Android WebView 拿不到真实路径）
// ---------------------------------------------------------------------------

/// 把前端读到的文本落到 `<app_cache_dir>/imports/<unix_ms>-<sanitized(name)>`，
/// 返回绝对路径（供 `import_preview` / `import_commit` / `import_dr_package` 消费）。
#[tauri::command]
pub fn mobile_import_stage(app: AppHandle, name: String, text: String) -> Result<String, String> {
    let dir = cache_subdir(&app, IMPORTS_DIR)?;
    let path = unique_stage_path(&dir, &name, now_ms());
    std::fs::write(&path, text.as_bytes())
        .map_err(|e| format!("写入导入暂存文件失败（{}）: {e}", path.display()))?;
    easyrdp_rdp::debug_log(&format!(
        "[mobile-export] stage {} bytes -> {}",
        text.len(),
        path.display()
    ));
    Ok(path.display().to_string())
}

// ---------------------------------------------------------------------------
// 命令 2：导出载荷（选中连接 → 文本，前端两路落盘：Blob 下载 + 剪贴板）
// ---------------------------------------------------------------------------

/// 导出所选连接为文本载荷。
///
/// - `kind = "json"`：所选连接的 connections.json 同构数组文本（密码字段恒为
///   本机加密格式，见 [`crate::connections_json`]）。
/// - `kind = "rdp"`：逐条复用 `easyrdp_core::export::export_to_string`；
///   **多条时拼成一个文本**，每段前插入 `# ---- <name> ----` 分隔行
///   （`.rdp` 语法里 `#` 开头即注释，mstsc 忽略；单条时为纯 `.rdp` 文本）。
#[tauri::command]
pub fn mobile_export_payload(
    kind: String,
    ids: Vec<String>,
    store: State<ConnectionStore>,
) -> Result<MobileExportPayload, String> {
    let items = pick_connections(&store, &ids);
    if items.is_empty() {
        return Err("未找到所选连接（可能已被删除），请刷新后重试".to_string());
    }
    let ms = now_ms();
    match kind.trim().to_ascii_lowercase().as_str() {
        "json" => json_payload(&items, ms),
        "rdp" => Ok(rdp_payload(&items, ms)),
        other => Err(format!("未知导出类型: {other}（仅支持 json / rdp）")),
    }
}

/// 按 `ids` 顺序取所选连接副本（找不到的 id 跳过；未知 id 不影响其余导出）。
fn pick_connections(store: &ConnectionStore, ids: &[String]) -> Vec<SavedConnection> {
    let all = store.items.lock().unwrap();
    let mut out = Vec::new();
    for id in ids {
        if let Some(c) = all.iter().find(|x| &x.id == id) {
            out.push(c.clone());
        }
    }
    out
}

fn json_payload(items: &[SavedConnection], ms: u128) -> Result<MobileExportPayload, String> {
    Ok(MobileExportPayload {
        filename: format!("easyrdp-connections-{ms}.json"),
        text: crate::connections_json(items)?,
    })
}

fn rdp_payload(items: &[SavedConnection], ms: u128) -> MobileExportPayload {
    let multi = items.len() > 1;
    let mut text = String::new();
    for (i, c) in items.iter().enumerate() {
        if multi {
            text.push_str(&format!("# ---- {} ----\r\n", display_name(c)));
        }
        text.push_str(&easyrdp_core::export::export_to_string(&c.profile));
        if multi && i + 1 < items.len() {
            text.push_str("\r\n");
        }
    }
    let filename = if multi {
        format!("easyrdp-connections-{ms}.rdp")
    } else {
        format!("{}.rdp", sanitize_file_name(&display_name(&items[0])))
    };
    MobileExportPayload { filename, text }
}

/// 连接展示名（空名回退主机）。
fn display_name(c: &SavedConnection) -> String {
    let name = c.profile.name.trim();
    if name.is_empty() {
        c.profile.host.clone()
    } else {
        name.to_string()
    }
}

// ---------------------------------------------------------------------------
// 命令 3：可写导出目录
// ---------------------------------------------------------------------------

/// 返回可写导出目录 `<app_cache_dir>/exports`（不存在则创建）。
/// 前端把它与「原生保存对话框」并列作为导出落点（应用私有缓存，无需存储权限）。
#[tauri::command]
pub fn mobile_export_dir(app: AppHandle) -> Result<String, String> {
    let dir = cache_subdir(&app, EXPORTS_DIR)?;
    Ok(dir.display().to_string())
}

// ---------------------------------------------------------------------------
// 命令 4：桌面灾备包恢复（连接 + 分组 + 模板 + 设置）
// ---------------------------------------------------------------------------

/// 恢复桌面灾备包（`export_dr_package` 产物）。
///
/// 包结构（lib.rs `export_dr_package`）：
/// `{ "easyrdpDrPackage": 1, "createdAt": "...", "connections": [...],
///    "groups": [...], "templates": [...], "settings": {...} }`
///
/// 恢复策略（保守、尽力）：
/// - **连接**：与 `import_connections` 同一逐条校验/加密语义；id 冲突跳过；
/// - **分组**：包内同 id 覆盖、包内新 id 追加，本机独有分组**保留**（不删数据）；
///   合并结果过 `validate_groups`（父存在/不成环/深度≤3/色板），校验失败整段放弃；
/// - **模板**：id 冲突跳过；入库前按 `TemplateProfile::from_session` 再做一次
///   凭据剥离（兼容旧包带凭据的情形）；
/// - **设置**：只覆盖白名单内的「本机无关」已知键，机器相关键
///   （`winGeom` / `taskbarPinPrompt` / `gw.fp.*` / `gitSyncToken`）与未知键
///   一律保留本机值（见 `settings::restore_known_settings`）。
///
/// 返回各段恢复条数；`skipped` = 重复 id / 校验失败而未能恢复的条目数。
#[tauri::command]
pub fn import_dr_package(
    path: String,
    app: AppHandle,
    store: State<ConnectionStore>,
    templates: State<TemplateStore>,
) -> Result<DrImportResult, String> {
    let raw = std::fs::read(&path).map_err(|e| format!("读取灾备包失败: {e}"))?;
    let bundle: serde_json::Value =
        serde_json::from_slice(&raw).map_err(|e| format!("灾备包不是合法 JSON: {e}"))?;
    if !is_dr_package(&bundle) {
        return Err("不是 EasyRDP 灾备包（缺少 easyrdpDrPackage 标记与各段字段）".to_string());
    }

    let mut skipped = 0u32;

    // ---- 连接 ----
    let conn_entries = section_array(&bundle, "connections");
    let (added_conn, skipped_conn, rejected) = store.restore_from_json_entries(&conn_entries)?;
    skipped += skipped_conn as u32;
    if !rejected.is_empty() {
        easyrdp_rdp::debug_log(&format!(
            "[dr] 灾备包恢复：{} 条连接被拒绝：{}",
            rejected.len(),
            rejected.join(" | ")
        ));
    }

    // ---- 分组 ----
    let (restored_groups, skipped_groups) =
        restore_groups(&store, &section_array(&bundle, "groups"));
    skipped += skipped_groups;

    // ---- 模板 ----
    let (restored_tpl, skipped_tpl) =
        restore_templates(&templates, &section_array(&bundle, "templates"));
    skipped += skipped_tpl;

    // ---- 设置（保守覆盖已知键）----
    match bundle.get("settings").and_then(|v| v.as_object()) {
        Some(obj) if !obj.is_empty() => {
            match crate::settings::restore_known_settings(&app, obj) {
                Ok(n) => easyrdp_rdp::debug_log(&format!("[dr] 灾备包恢复：设置覆盖 {n} 个已知键")),
                Err(e) => easyrdp_rdp::debug_log(&format!("[dr] 灾备包设置恢复失败: {e}")),
            }
        }
        _ => easyrdp_rdp::debug_log("[dr] 灾备包不含设置段（跳过）"),
    }

    easyrdp_rdp::debug_log(&format!(
        "[dr] 灾备包恢复完成：连接 +{added_conn} 分组 +{restored_groups} 模板 +{restored_tpl} 跳过 {skipped} ← {path}"
    ));
    Ok(DrImportResult {
        connections: added_conn as u32,
        groups: restored_groups,
        templates: restored_tpl,
        skipped,
    })
}

/// 灾备包识别：`easyrdpDrPackage` 标记优先；兼容缺标记但含已知段字段的包。
fn is_dr_package(bundle: &serde_json::Value) -> bool {
    if bundle.get("easyrdpDrPackage").is_some() {
        return true;
    }
    ["connections", "groups", "templates", "settings"]
        .iter()
        .any(|k| bundle.get(*k).is_some())
}

fn section_array(bundle: &serde_json::Value, key: &str) -> Vec<serde_json::Value> {
    bundle
        .get(key)
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default()
}

/// 分组段恢复：包内同 id 覆盖 / 新 id 追加，本机独有分组保留；整树校验后落盘。
/// 返回（恢复条数, 跳过条数）。
fn restore_groups(store: &ConnectionStore, incoming: &[serde_json::Value]) -> (u32, u32) {
    use easyrdp_core::groups::GroupNode;
    let mut skipped = 0u32;
    let mut parsed: Vec<GroupNode> = Vec::new();
    for v in incoming {
        match serde_json::from_value::<GroupNode>(v.clone()) {
            Ok(mut g) => {
                g.id = g.id.trim().to_string();
                g.name = g.name.trim().to_string();
                g.normalize_color();
                if g.id.is_empty() || g.name.is_empty() {
                    skipped += 1;
                    continue;
                }
                parsed.push(g);
            }
            Err(_) => skipped += 1,
        }
    }
    if parsed.is_empty() {
        return (0, skipped);
    }
    let mut merged = store.groups_snapshot();
    let mut restored = 0u32;
    for g in parsed {
        match merged.iter_mut().find(|x| x.id == g.id) {
            Some(slot) => *slot = g,
            None => merged.push(g),
        }
        restored += 1;
    }
    // 校验失败（父缺失/成环/超深/非法色）→ 整段放弃，不动本机分组树
    match store.replace_groups(&merged) {
        Ok(()) => (restored, skipped),
        Err(e) => {
            easyrdp_rdp::debug_log(&format!("[dr] 分组合并校验失败，整段跳过: {e}"));
            (0, skipped + restored)
        }
    }
}

/// 模板段恢复：id 冲突跳过；入库前按核心的凭据剥离语义再清洗一次。
/// 返回（恢复条数, 跳过条数）。
fn restore_templates(templates: &TemplateStore, incoming: &[serde_json::Value]) -> (u32, u32) {
    use easyrdp_core::template::TemplateProfile;
    let mut restored = 0u32;
    let mut skipped = 0u32;
    {
        let mut items = templates.items.lock().unwrap();
        for v in incoming {
            let mut t: TemplateProfile = match serde_json::from_value(v.clone()) {
                Ok(t) => t,
                Err(_) => {
                    skipped += 1;
                    continue;
                }
            };
            if t.meta.id.trim().is_empty() {
                t.meta.id = easyrdp_core::template::new_template_id();
            }
            if items.iter().any(|x| x.meta.id == t.meta.id) {
                skipped += 1;
                continue;
            }
            // 发布门禁复检：旧包可能仍带网关凭据/证书指纹 → 走核心剥离语义，
            // 之后把元数据（id/名称/创建时间/版本）还原为包内原值（不重编号）。
            let meta = t.meta.clone();
            let mut cleaned = TemplateProfile::from_session(
                &t.profile,
                &meta.name,
                &meta.description,
                meta.tags.clone(),
            );
            cleaned.meta = meta;
            items.push(cleaned);
            restored += 1;
        }
    }
    if restored > 0 {
        if let Err(e) = templates.persist() {
            easyrdp_rdp::debug_log(&format!("[dr] 模板落盘失败: {e}"));
        }
    }
    (restored, skipped)
}

// ---------------------------------------------------------------------------
// 命令 5：凭据读取（生物识别闸门后由前端调用，走既有解密路径）
// ---------------------------------------------------------------------------

/// 读取一条连接的账号与明文口令。
///
/// 口令走存储层同一解密路径：`SavedConnection.password` 为
/// `secret::protect` 落盘的密文（Windows DPAPI / 非 Windows AES-256-GCM），
/// 此处 `secret::unprotect` 还原明文——与 `session_start` 用已存口令连接时
/// 完全同源（`ConnectionStore::find` + `secret::unprotect`）。
/// 连接不存在 / 密文损坏（跨用户或其他机器加密）→ `Err`。
#[tauri::command]
pub fn mobile_credential_read(
    id: String,
    store: State<ConnectionStore>,
) -> Result<CredentialView, String> {
    let (profile, stored_password) = store
        .find(&id)
        .ok_or_else(|| format!("连接不存在: {id}"))?;
    let password = if stored_password.is_empty() {
        String::new()
    } else {
        easyrdp_core::secret::unprotect(&stored_password)
            .map_err(|e| format!("口令解密失败: {e}"))?
    };
    Ok(CredentialView {
        username: profile.username.clone(),
        password,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use easyrdp_core::profile::SessionProfile;

    fn conn(id: &str, name: &str, host: &str, pw: &str) -> SavedConnection {
        let mut profile = SessionProfile::default();
        profile.name = name.to_string();
        profile.host = host.to_string();
        profile.username = "alice".into();
        SavedConnection {
            id: id.into(),
            profile,
            password: pw.into(),
            group: String::new(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        }
    }

    /// 文件名清洗：只保留 `[A-Za-z0-9._-]`；分隔符/中文/控制字符被丢弃。
    #[test]
    fn sanitize_keeps_only_safe_chars() {
        assert_eq!(sanitize_file_name("a-b_c.1.rdp"), "a-b_c.1.rdp");
        assert_eq!(sanitize_file_name("连接 a.rdp"), "a.rdp");
        assert_eq!(sanitize_file_name("x\x00y\nz"), "xyz");
        assert_eq!(sanitize_file_name("a/b\\c:d"), "abcd");
    }

    /// 落盘路径清洗（单测 1）：目录穿越符号被清除，结果恒为 base 的直接子项，
    /// 文件名格式 `<unix_ms>-<sanitized(name)>`，空名回退 `import`。
    #[test]
    fn stage_path_sanitizes_and_blocks_traversal() {
        let base = Path::new("/data/data/cn.easyrdp.client/cache/imports");
        // 典型穿越载荷：清洗后不含分隔符、不含任何 `..` 组件
        let p = stage_path(base, "../../etc/passwd", 1_700_000_000_000);
        assert_eq!(p.parent(), Some(base), "必须落在暂存目录内: {}", p.display());
        assert_eq!(
            p.file_name().and_then(|n| n.to_str()),
            Some("1700000000000-etcpasswd")
        );
        for comp in p.components() {
            let s = comp.as_os_str().to_string_lossy().to_string();
            assert!(s != ".." && s != ".", "结果路径不得含相对目录组件: {s}");
        }
        // 纯点文件名 / 空名 → 回退 import（不产生 "." / ".." / 隐藏文件）
        let dotdot = stage_path(base, "..", 7);
        assert_eq!(dotdot.file_name().and_then(|n| n.to_str()), Some("7-import"));
        let empty = stage_path(base, "", 8);
        assert_eq!(empty.file_name().and_then(|n| n.to_str()), Some("8-import"));
        // 全中文名清洗后为空 → import
        let cn = stage_path(base, "我的连接", 9);
        assert_eq!(cn.file_name().and_then(|n| n.to_str()), Some("9-import"));
    }

    /// 实际落盘：文本内容原样写入暂存目录（同一毫秒同名不互相覆盖）。
    #[test]
    fn import_stage_writes_text_into_cache_dir() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let base = dir.join(format!("imports-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(&base).unwrap();

        let p1 = unique_stage_path(&base, "a.rdp", 1_000);
        std::fs::write(&p1, b"full address:s:10.0.0.1").unwrap();
        let p2 = unique_stage_path(&base, "a.rdp", 1_000); // 同名同毫秒 → 顺延
        assert_ne!(p1, p2, "同名同毫秒必须换名，避免覆盖");
        assert_eq!(std::fs::read_to_string(&p1).unwrap(), "full address:s:10.0.0.1");
        assert_eq!(p1.parent(), Some(base.as_path()));

        let _ = std::fs::remove_dir_all(&base);
    }

    /// 导出载荷清洗（单测 2）：JSON 导出不泄漏明文口令（旧明文数据在导出时
    /// 加密；加密不可用时清空），连接其余字段完整保留。
    #[test]
    fn export_payload_never_leaks_plaintext_password() {
        let items = vec![
            conn("c1", "生产机", "10.0.0.1", "s3cret-明文"),
            conn("c2", "测试机", "10.0.0.2", ""),
        ];
        let payload = json_payload(&items, 42).unwrap();
        assert_eq!(payload.filename, "easyrdp-connections-42.json");
        assert!(!payload.text.contains("s3cret-明文"), "导出文本不得含明文口令");
        assert!(!payload.text.contains("s3cret"), "导出文本不得含明文口令片段");
        // 结构完整：两条连接 + host 字段仍在（不是空数组）
        let back: Vec<SavedConnection> = serde_json::from_str(&payload.text).unwrap();
        assert_eq!(back.len(), 2);
        assert_eq!(back[0].profile.host, "10.0.0.1");
        assert_eq!(back[0].profile.username, "alice");
        // 密码字段要么为空、要么是本机加密格式（可解密回明文）
        let pw = &back[0].password;
        assert!(
            pw.is_empty() || easyrdp_core::secret::is_protected_format(pw),
            "密码字段必须为空或本机密文: {pw}"
        );
        if !pw.is_empty() {
            assert_eq!(easyrdp_core::secret::unprotect(pw).unwrap(), "s3cret-明文");
        }
    }

    /// .rdp 导出：单条为纯 .rdp 文本（无分隔行、无密码）；多条以
    /// `# ---- <name> ----` 分隔拼接，每条都含自己的 full address。
    #[test]
    fn rdp_payload_joins_multiple_connections_with_separator() {
        let single = rdp_payload(&[conn("c1", "生产机", "10.0.0.1", "pw")], 7);
        // 纯中文连接名清洗后为空 → 文件名回退 import.rdp
        assert_eq!(single.filename, "import.rdp");
        assert!(!single.text.contains("# ----"), "单条不应加分隔行");
        assert!(single.text.contains("full address:s:10.0.0.1"));
        assert!(!single.text.to_ascii_lowercase().contains("password"));

        // ASCII 连接名直接作为文件名
        let ascii = rdp_payload(&[conn("c3", "office-pc", "10.0.0.3", "")], 9);
        assert_eq!(ascii.filename, "office-pc.rdp");

        let multi = rdp_payload(
            &[
                conn("c1", "生产机", "10.0.0.1", "pw"),
                conn("c2", "测试机", "10.0.0.2", ""),
            ],
            8,
        );
        assert_eq!(multi.filename, "easyrdp-connections-8.rdp");
        assert!(multi.text.contains("# ---- 生产机 ----"));
        assert!(multi.text.contains("# ---- 测试机 ----"));
        assert!(multi.text.contains("full address:s:10.0.0.1"));
        assert!(multi.text.contains("full address:s:10.0.0.2"));
    }

    /// 灾备包识别：带标记 / 带已知段字段即认；裸数组或无关 JSON 拒绝。
    #[test]
    fn dr_package_detection() {
        assert!(is_dr_package(&serde_json::json!({ "easyrdpDrPackage": 1 })));
        assert!(is_dr_package(&serde_json::json!({ "connections": [] })));
        assert!(!is_dr_package(&serde_json::json!([1, 2, 3])));
        assert!(!is_dr_package(&serde_json::json!({ "foo": "bar" })));
    }
}
