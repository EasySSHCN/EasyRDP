// EasyRDP Tauri 2 应用壳（lib 主体）。
//
// Android 适配迁移：本文件为 easyrdp_app_lib 主体；桌面入口见 main.rs（薄壳）。
//
// EasyRDP Tauri 2 应用壳。
//
// 连接中心：保存/删除/列出连接（持久化到应用数据目录 connections.json）。
// RDP 远程画面（FreeRDP FFI）将在 crates/easyrdp-rdp 实现后接入「连接」按钮。

use easyrdp_core::groups::{validate_groups, GroupNode};
use easyrdp_core::profile::{GatewayAuth, GatewayConfig, GatewayEndpoint, Resolution, SessionProfile};
use easyrdp_core::rdp_import;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

pub mod session;
// F1-V2 R-20261118-013 会话快照预览（捕获线程 + get_snapshot 命令 + 配额清理）
pub mod snapshot;
mod feedback;
pub mod git_sync;
mod settings;
mod shortcuts;
mod taskbar_pin;
mod telemetry;
mod device_info;
mod updater;
// Android 原生桥（生物识别确认 / 分享文件投递 / 会话前台服务）。
// Kotlin 侧：gen/android/.../EasyRdpBridge.kt + EasyRdpFgService.kt，
// 两端经应用私有目录文件通道握手（见 mobile.rs 模块头注释）。
mod mobile;
// 手机版后端命令（导入暂存 / 导出载荷 / 导出目录 / 灾备包恢复 / 凭据读取）；
// 平台无关实现，桌面与 Android 同一份代码，前端降级路径保留为兜底。
mod mobile_export;
#[cfg(windows)]
mod input_hook;
#[cfg(windows)]
#[path = "rdp_view_final.rs"]
pub mod native_view;
// F3-V1 R-20261118-010 多显示器优化：显示器枚举 + 全屏窗口定位几何
#[cfg(windows)]
pub mod monitors;


/// 一条已保存的连接（含密码；仅持久化在本地应用数据目录）。
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SavedConnection {
    id: String,
    profile: SessionProfile,
    #[serde(default)]
    password: String,
    /// 分组名（EasySSH 风格侧栏分节；空 = 未分组）。旧版本 JSON 缺省兼容。
    /// （遗留字段：新版以 group_id 指向分组树节点；无 group_id 的旧数据
    /// 前端按此字符串渲染为顶层虚拟分组。）
    #[serde(default)]
    group: String,
    /// F1-V1：收藏标记。旧版本 JSON 缺省兼容（false）。
    #[serde(default)]
    favorite: bool,
    /// F1-V1：收藏栏内排序（小在前）。
    #[serde(default)]
    fav_order: i64,
    /// F1-V1：分组树节点 id（空 = 未入树，回退到 group 字符串）。
    #[serde(default)]
    group_id: String,
    /// 连接后命令（手机版高级区 postConnectCommand）。旧 JSON 缺省兼容（空 =
    /// 不执行）。当前 native 引擎（easyrdp-rdp/ffi.rs）无 post-connect 钩子 →
    /// 仅落库随连接/灾备包持久化，未下传引擎（与 preConnectCommand 不同）。
    #[serde(default)]
    post_connect_command: String,
}

/// 返回给前端的视图：绝不含密码。
#[derive(Debug, Serialize)]
struct ConnectionView {
    id: String,
    name: String,
    host: String,
    port: u16,
    username: String,
    resolution_kind: String,
    /// 自定义分辨率宽/高（仅 resolution_kind == "custom" 时非 0；
    /// 2026-11 UI 修复：编辑自定义分辨率连接时回填宽高输入框）。
    custom_w: u32,
    custom_h: u32,
    /// easyrdp-rdp native 引擎（FreeRDP FFI）就绪后为 true；
    /// 当前 stub 实现恒为 false。
    rdp_ready: bool,
    /// 分组名（空 = 未分组）。
    group: String,
    /// F4 网关接入：网关视图（None = 直连）。token/密码不回传明文。
    gateway: Option<GatewayView>,
    /// F1-V1：收藏 / 收藏排序 / 树节点 id / 列表排序偏好。
    favorite: bool,
    fav_order: i64,
    group_id: String,
    order: i64,
    /// F3-V1：全屏目标显示器序号（None = 主显示器；回显编辑表单）。
    monitor: Option<u32>,
    /// F3-V1：全屏跨所有显示器。
    multi_monitor: bool,
    /// 分组色（由 group_id 解析自分组树；None = 无色/未入树）。
    group_color: Option<String>,
    /// 端口敲门（P0）：连接前执行的本地命令（回显编辑表单）。
    pre_connect_command: String,
    /// 高级区回显：色深（32/24/16；对应引擎 FreeRDP_ColorDepth）。
    color_depth: u32,
    /// 高级区回显：剪贴板重定向（对应引擎 FreeRDP_RedirectClipboard）。
    redirect_clipboard: bool,
    /// 高级区回显：连接后命令（仅落库，引擎无 post-connect 钩子）。
    post_connect_command: String,
    /// 端口敲门配置（P1/P2；None = 未启用）。key/hmacKey 不回传明文。
    knock: Option<KnockView>,
}

/// 端口敲门回显视图（绝不含 SPA 密钥明文，只报「已保存」标记）。
/// 密钥语义（R-20261122-SPA）：SPA 走 libfko（fwknop 原生）后，key/hmacKey
/// 为 fwknop 裸密钥语义（与 fwknop --key-gen / access.conf KEY/HMAC_KEY
/// 兼容）；旧自研格式密钥不互通，需按新语义重新生成（详见
/// docs/SPA密钥语义变更说明-20261122.md）。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KnockView {
    enabled: bool,
    /// sequence | spa
    knock_type: String,
    sequence: Vec<u16>,
    /// udp | tcp
    protocol: String,
    seq_timeout: u64,
    delay_ms: u64,
    spa_port: u16,
    has_key: bool,
    has_hmac_key: bool,
    open_ports: String,
    fw_timeout: u64,
}

impl KnockView {
    fn from_cfg(cfg: &easyrdp_core::knock::KnockConfig) -> Self {
        let mut tmp = cfg.clone();
        let _ = tmp.unprotect_secrets();
        Self {
            enabled: tmp.enabled,
            knock_type: match tmp.knock_type {
                easyrdp_core::knock::KnockType::Spa => "spa".to_string(),
                easyrdp_core::knock::KnockType::Sequence => "sequence".to_string(),
            },
            sequence: tmp.sequence.clone(),
            protocol: match tmp.protocol {
                easyrdp_core::knock::KnockProtocol::Tcp => "tcp".to_string(),
                easyrdp_core::knock::KnockProtocol::Udp => "udp".to_string(),
            },
            seq_timeout: tmp.seq_timeout,
            delay_ms: tmp.delay_ms,
            spa_port: tmp.spa_port,
            has_key: !tmp.key.trim().is_empty(),
            has_hmac_key: !tmp.hmac_key.trim().is_empty(),
            open_ports: tmp.open_ports.clone(),
            fw_timeout: tmp.fw_timeout,
        }
    }
}

/// 网关配置回显视图（绝不含 token/密码明文，只报「已保存」标记）。
#[derive(Debug, Clone, Serialize, Deserialize)]
struct GatewayView {
    host: String,
    port: u16,
    use_tls: bool,
    /// token | user_password | otp_cookie | inherit
    auth: String,
    has_token: bool,
    username: String,
    has_password: bool,
    resource_id: String,
    /// F4-V1：自签证书放行（wss 场景，UI 明示勾选；默认 false）
    allow_self_signed: bool,
    /// F4-V2：备用网关节点（host:port/use_tls/自签豁免；凭据共享不回显）。
    fallbacks: Vec<GatewayFallbackView>,
    /// R-20261203-002 TOFU：手动固定指纹（回显编辑表单；空 = 未固定）。
    #[serde(default)]
    fingerprint: Option<String>,
    /// R-20261203-002 TOFU：已存指纹（settings.json gw.fp.<host:port>，
    /// 连接中心「已存指纹」提示回显；None = 尚未保存/未采集）。
    #[serde(default)]
    stored_fingerprint: Option<String>,
}

/// F4-V2：备用网关节点回显视图（与 GatewayView 同为 snake_case 字段）。
#[derive(Debug, Clone, Serialize, Deserialize)]
struct GatewayFallbackView {
    host: String,
    port: u16,
    use_tls: bool,
    allow_self_signed: bool,
}

impl GatewayView {
    fn from_cfg(gw: &easyrdp_core::profile::GatewayConfig) -> Self {
        let auth = match gw.auth {
            easyrdp_core::profile::GatewayAuth::Token => "token",
            easyrdp_core::profile::GatewayAuth::UserPassword => "user_password",
            easyrdp_core::profile::GatewayAuth::OtpCookie => "otp_cookie",
            easyrdp_core::profile::GatewayAuth::Inherit => "inherit",
        };
        Self {
            host: gw.hostname.clone(),
            port: gw.port,
            use_tls: gw.use_tls,
            auth: auth.to_string(),
            has_token: gw.token.as_deref().map(str::trim).map_or(false, |s| !s.is_empty()),
            username: gw.username.clone().unwrap_or_default(),
            has_password: gw.password.as_deref().map(str::trim).map_or(false, |s| !s.is_empty()),
            resource_id: gw.resource_id.clone(),
            allow_self_signed: gw.allow_self_signed,
            fingerprint: gw.fingerprint.clone(),
            // 已存指纹不在 from_cfg 填（需读 settings.json 的 AppHandle，
            // 由 attach_stored_fingerprint 按视图统一补齐）
            stored_fingerprint: None,
            fallbacks: gw
                .fallbacks
                .iter()
                .map(|fb| GatewayFallbackView {
                    host: fb.hostname.clone(),
                    port: fb.port,
                    use_tls: fb.use_tls,
                    allow_self_signed: fb.allow_self_signed,
                })
                .collect(),
        }
    }
}

/// R-20261203-002 TOFU：视图回显补齐——从 settings.json 读主网关已存
/// 指纹（gw.fp.<host:port>）。app 为 None（早期启动）时跳过（提示位空）。
fn attach_stored_fingerprint(view: &mut ConnectionView, app: Option<&tauri::AppHandle>) {
    let Some(app) = app else { return };
    let Some(gw) = view.gateway.as_mut() else { return };
    if !gw.use_tls {
        return;
    }
    let key = crate::settings::gateway_fp_key(&gw.host, gw.port);
    gw.stored_fingerprint = crate::settings::load_gateway_fingerprint(app, &key);
}

impl From<&SavedConnection> for ConnectionView {
    fn from(c: &SavedConnection) -> Self {
        Self::build(c, &[])
    }
}

impl ConnectionView {
    /// 构建视图；`groups` 用于把 group_id 解析成分组色（group_color）。
    pub fn build(c: &SavedConnection, groups: &[GroupNode]) -> Self {
        let (custom_w, custom_h) = match c.profile.resolution {
            Resolution::Custom { w, h } => (w, h),
            _ => (0, 0),
        };
        let group_color = if c.group_id.is_empty() {
            None
        } else {
            groups
                .iter()
                .find(|g| g.id == c.group_id)
                .and_then(|g| g.color.clone())
        };
        Self {
            id: c.id.clone(),
            name: c.profile.name.clone(),
            host: c.profile.host.clone(),
            port: c.profile.port,
            username: c.profile.username.clone(),
            resolution_kind: match c.profile.resolution {
                Resolution::FitWindow => "fit_window".into(),
                Resolution::Fullscreen => "fullscreen".into(),
                Resolution::Custom { .. } => "custom".into(),
            },
            custom_w,
            custom_h,
            rdp_ready: easyrdp_rdp::native_ready(),
            group: c.group.clone(),
            // 网关回显视图：username 解密后回传（标识符，沿用现有 UX）；
            // token/password 永不回传明文（只报 has_token/has_password 标记，
            // 前端留空 = 继承旧值，与主密码字段行为一致）。
            gateway: c.profile.gateway.as_ref().map(|gw| {
                let mut tmp = gw.clone();
                let _ = tmp.unprotect_credentials();
                GatewayView::from_cfg(&tmp)
            }),
            favorite: c.favorite,
            fav_order: c.fav_order,
            group_id: c.group_id.clone(),
            order: c.profile.order,
            monitor: c.profile.monitor,
            multi_monitor: c.profile.multi_monitor,
            group_color,
            // 端口敲门（P0-P2）：命令回显；SPA 密钥不回传明文（has_key 标记）
            pre_connect_command: c.profile.pre_connect_command.clone(),
            // 高级区回显（手机版 M2 表单回填；桌面端忽略额外键）
            color_depth: c.profile.color_depth,
            redirect_clipboard: c.profile.redirect.clipboard,
            post_connect_command: c.post_connect_command.clone(),
            knock: (c.profile.knock.enabled || !c.profile.knock.sequence.is_empty()
                || c.profile.knock.spa_port != 62201)
                .then(|| KnockView::from_cfg(&c.profile.knock)),
        }
    }
}

/// 连接存储：内存缓存 + JSON 文件持久化。
/// （pub：session.rs 的 pub command 签名引用 `State<ConnectionStore>`）
pub struct ConnectionStore {
    path: PathBuf,
    items: Mutex<Vec<SavedConnection>>,
    /// F1-V1：分组树（与 connections.json 同目录的 groups.json）。
    groups: Mutex<Vec<GroupNode>>,
    /// F6-V2 Git 同步：AppHandle 登记后 persist/replace_groups 触发自动同步。
    sync_app: std::sync::OnceLock<tauri::AppHandle>,
}

impl ConnectionStore {
    fn load(path: PathBuf) -> Self {
        let items = std::fs::read(&path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        // 分组树文件缺失/损坏 → 空树（前端按遗留 group 字符串渲染扁平分组）
        let groups = std::fs::read(path.with_file_name("groups.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<Vec<GroupNode>>(&b).ok())
            .unwrap_or_default();
        Self {
            path,
            items: Mutex::new(items),
            groups: Mutex::new(groups),
            sync_app: std::sync::OnceLock::new(),
        }
    }

    /// F6-V2：登记 AppHandle（setup 中 manage 之后调用一次）。
    pub fn set_sync_app(&self, app: tauri::AppHandle) {
        let _ = self.sync_app.set(app);
    }

    /// F6-V2：数据落盘后触发 Git 自动同步（后台线程，静默容错）。
    fn auto_git_sync(&self, summary: String) {
        if let Some(app) = self.sync_app.get() {
            git_sync::auto_sync_after_change(app, summary);
        }
    }

    /// F6-V2：pull 覆盖数据目录后，内存态重新从磁盘加载（连接 + 分组树）。
    pub fn reload_from_disk(&self) {
        if let Ok(items) = std::fs::read(&self.path)
            .map_err(|e| e.to_string())
            .and_then(|b| serde_json::from_slice::<Vec<SavedConnection>>(&b).map_err(|e| e.to_string()))
        {
            *self.items.lock().unwrap() = items;
        }
        if let Ok(groups) = std::fs::read(self.path.with_file_name("groups.json"))
            .map_err(|e| e.to_string())
            .and_then(|b| serde_json::from_slice::<Vec<GroupNode>>(&b).map_err(|e| e.to_string()))
        {
            *self.groups.lock().unwrap() = groups;
        }
    }

    fn persist(&self, items: &[SavedConnection]) -> Result<(), String> {
        // F6-V2：变更摘要 = 落盘前旧内容 vs 新内容（结构化对比，core 纯逻辑）
        let old_text = std::fs::read_to_string(&self.path).unwrap_or_default();
        let new_text = serde_json::to_string_pretty(items).map_err(|e| e.to_string())?;
        std::fs::write(&self.path, new_text.clone()).map_err(|e| e.to_string())?;
        let summary = easyrdp_core::git_sync::summarize_json_arrays(&old_text, &new_text, "连接")
            .unwrap_or_else(|| "连接数据变更".into());
        self.auto_git_sync(summary);
        Ok(())
    }

    /// 当前分组树快照（校验 + 持久化 + 替换，供 save_groups 命令）。
    /// 校验失败（父缺失/成环/超深/非法色）返回错误列表，不落盘。
    fn replace_groups(&self, groups: &[GroupNode]) -> Result<(), String> {
        let mut cleaned: Vec<GroupNode> = groups.to_vec();
        for g in cleaned.iter_mut() {
            g.id = g.id.trim().to_string();
            g.name = g.name.trim().to_string();
            g.normalize_color();
        }
        validate_groups(&cleaned).map_err(|errs| errs.join("; "))?;
        let data = serde_json::to_string_pretty(&cleaned).map_err(|e| e.to_string())?;
        let path = self.path.with_file_name("groups.json");
        // F6-V2：分组变更摘要（落盘前旧树 vs 新树）
        let old_text = std::fs::read_to_string(&path).unwrap_or_default();
        let new_text = data.clone();
        std::fs::write(path, data).map_err(|e| format!("写入 groups.json 失败: {e}"))?;
        *self.groups.lock().unwrap() = cleaned;
        let summary = easyrdp_core::git_sync::summarize_json_arrays(&old_text, &new_text, "分组")
            .unwrap_or_else(|| "分组数据变更".into());
        self.auto_git_sync(summary);
        Ok(())
    }

    fn groups_snapshot(&self) -> Vec<GroupNode> {
        self.groups.lock().unwrap().clone()
    }

    /// 更新一条连接的列表元数据（收藏/排序/分组归属），None = 保持原值。
    /// 返回更新后的视图（供前端回显）。
    fn update_meta(
        &self,
        id: &str,
        favorite: Option<bool>,
        fav_order: Option<i64>,
        order: Option<i64>,
        group_id: Option<String>,
    ) -> Result<ConnectionView, String> {
        let mut items = self.items.lock().unwrap();
        let idx = items
            .iter()
            .position(|x| x.id == id)
            .ok_or_else(|| format!("连接不存在: {id}"))?;
        let c = &mut items[idx];
        if let Some(v) = favorite {
            c.favorite = v;
        }
        if let Some(v) = fav_order {
            c.fav_order = v;
        }
        if let Some(v) = order {
            c.profile.order = v;
        }
        if let Some(v) = group_id {
            c.group_id = v.trim().to_string();
        }
        let groups = self.groups_snapshot();
        let mut view = ConnectionView::build(c, &groups);
        // R-20261203-002 TOFU：回显补齐已存指纹（与 list_connections 同口径）
        attach_stored_fingerprint(&mut view, self.sync_app.get());
        drop(items);
        self.persist(&self.items.lock().unwrap())?;
        Ok(view)
    }

    fn upsert(&self, mut c: SavedConnection) -> Result<ConnectionView, String> {
        let mut items = self.items.lock().unwrap();
        if c.id.is_empty() {
            let n = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            c.id = format!("conn-{n}");
            items.push(c);
            self.persist(&items)?;
            let idx = items.len() - 1;
            return Ok(ConnectionView::from(&items[idx]));
        }
        let idx = match items.iter().position(|x| x.id == c.id) {
            Some(i) => {
                // 密码留空 => 保留原密码；否则用新值覆盖
                Self::merge_password(&mut items[i], c.password.clone());
                c.password = items[i].password.clone();
                // F1-V1：表单编辑不带收藏/树归属等列表元数据（前端编辑路径
                // 这些字段恒为零值）→ 元数据全零值时继承原值，避免编辑表单
                // 意外清掉收藏/拖拽排序结果。
                if !c.favorite && c.fav_order == 0 && c.group_id.is_empty() && c.profile.order == 0 {
                    c.favorite = items[i].favorite;
                    c.fav_order = items[i].fav_order;
                    c.group_id = items[i].group_id.clone();
                    c.profile.order = items[i].profile.order;
                }
                items[i] = c;
                i
            }
            None => {
                items.push(c);
                items.len() - 1
            }
        };
        self.persist(&items)?;
        Ok(ConnectionView::from(&items[idx]))
    }

    /// 更新已有连接：密码留空则保留原密码，否则覆盖。
    fn merge_password(existing: &mut SavedConnection, new_password: String) {
        if !new_password.is_empty() {
            existing.password = new_password;
        }
        // 为空 => 保持原密码不动
    }

    fn delete(&self, id: &str) -> Result<(), String> {
        let mut items = self.items.lock().unwrap();
        items.retain(|x| x.id != id);
        self.persist(&items)
    }

    /// 导出全部连接为 JSON 文件（connections.json 的副本；密码保持本机加密格式）。
    /// 返回导出条数。
    fn export_to_file(&self, path: &str) -> Result<usize, String> {
        let items = self.items.lock().unwrap().clone();
        let data = connections_json(&items)?;
        std::fs::write(path, data).map_err(|e| format!("写入导出文件失败: {e}"))?;
        Ok(items.len())
    }

    /// 从 JSON 文件导入连接（id 冲突跳过；明文密码转本机加密格式）。
    ///
    /// R-20261118-009：导入前先做 JSON Profile Schema 校验
    /// （easyrdp_core::schema::validate_profile_json，宽松模式）：
    /// - 硬错误（缺 host / 类型错 / 端口越界 / 非法枚举）→ 跳过该条并在
    ///   返回错误中逐条列出（带 JSON Pointer 路径），不影响其余条目导入；
    /// - 未知字段仅警告（照常导入）；
    /// - Schema 校验通过后再走 serde 反序列化与模型级 `validate()`。
    /// 返回（新增条数, 跳过条数）。
    fn import_from_file(&self, path: &str) -> Result<(usize, usize), String> {
        let raw = std::fs::read(path).map_err(|e| format!("读取导入文件失败: {e}"))?;
        let incoming: Vec<serde_json::Value> =
            serde_json::from_slice(&raw).map_err(|e| format!("JSON 解析失败: {e}"))?;
        let mut items = self.items.lock().unwrap();
        let (added, skipped, rejected) = Self::merge_entries(&mut items, &incoming);
        drop(items);
        if !rejected.is_empty() {
            return Err(format!(
                "导入完成但有 {} 条被拒绝：\n{}",
                rejected.len(),
                rejected.join("\n")
            ));
        }
        self.persist(&self.items.lock().unwrap())?;
        Ok((added, skipped))
    }

    /// 逐条合并「连接 JSON 条目」（导入文件 / 灾备包恢复共用同一校验与
    /// 加密语义）：Schema 宽松校验 → serde → 模型 validate → id 冲突跳过 →
    /// 密码/网关凭据/SPA 密钥落盘前加密。
    /// 返回（新增, 跳过, 逐条拒绝说明）。调用方持锁传入 `items`。
    fn merge_entries(
        items: &mut Vec<SavedConnection>,
        incoming: &[serde_json::Value],
    ) -> (usize, usize, Vec<String>) {
        let mut added = 0usize;
        let mut skipped = 0usize;
        let mut rejected: Vec<String> = Vec::new();
        for (idx, entry) in incoming.iter().enumerate() {
            // 1) Schema 校验（宽松：硬错误才拒绝；未知字段警告放行）。
            //    校验对象是条目内嵌的 profile（兼容顶层即 profile 的裸文件）。
            let profile_value = entry.get("profile").unwrap_or(entry);
            if let Err(issues) = easyrdp_core::schema::validate_profile_json(
                profile_value,
                easyrdp_core::schema::ValidationMode::Lenient,
            ) {
                let label = profile_value
                    .get("name")
                    .and_then(|n| n.as_str())
                    .unwrap_or("<未命名>");
                rejected.push(format!(
                    "第 {} 条（{label}）:\n{}",
                    idx + 1,
                    issues
                        .iter()
                        .map(|i| format!("  - {i}"))
                        .collect::<Vec<_>>()
                        .join("\n")
                ));
                skipped += 1;
                continue;
            }
            // 2) serde 反序列化
            let c: SavedConnection = match serde_json::from_value(entry.clone()) {
                Ok(c) => c,
                Err(e) => {
                    rejected.push(format!("第 {} 条: 反序列化失败: {e}", idx + 1));
                    skipped += 1;
                    continue;
                }
            };
            // 3) 模型级校验（Schema 通过后才进入既有 validate）
            if let Err(errs) = c.profile.validate() {
                let label = if c.profile.name.is_empty() { "<未命名>" } else { c.profile.name.as_str() };
                rejected.push(format!(
                    "第 {} 条（{label}）:\n{}",
                    idx + 1,
                    errs.iter()
                        .map(|e| format!("  - {e}"))
                        .collect::<Vec<_>>()
                        .join("\n")
                ));
                skipped += 1;
                continue;
            }
            let mut c = c;
            if c.id.is_empty() || items.iter().any(|x| x.id == c.id) {
                skipped += 1;
                continue;
            }
            // 明文密码 -> 本机加密格式（已是加密格式则原样保留；失败则丢弃密码）
            if !c.password.is_empty() && !easyrdp_core::secret::is_protected_format(&c.password) {
                c.password = easyrdp_core::secret::protect(&c.password).unwrap_or_default();
            }
            // 发布门禁：导入连接的网关凭据同步加密（旧导出文件可能含明文凭据）
            if let Some(gw) = c.profile.gateway.as_mut() {
                let _ = gw.protect_credentials();
            }
            // 发布门禁：SPA 密钥同步加密（明文导入即迁移；不拼接不转义）
            let _ = c.profile.protect_knock_secrets();
            items.push(c);
            added += 1;
        }
        (added, skipped, rejected)
    }

    /// 灾备包恢复（连接段）：与 [`Self::import_from_file`] 同一逐条校验/加密
    /// 语义，但为「尽力恢复」——坏条目不阻塞其余条目，直接落盘。
    /// 返回（新增, 跳过, 逐条拒绝说明）。
    fn restore_from_json_entries(&self, incoming: &[serde_json::Value]) -> Result<(usize, usize, Vec<String>), String> {
        let (added, skipped, rejected) = {
            let mut items = self.items.lock().unwrap();
            Self::merge_entries(&mut items, incoming)
        };
        if added > 0 {
            self.persist(&self.items.lock().unwrap())?;
        }
        Ok((added, skipped, rejected))
    }

    /// 按 id 取连接副本（含落库态字段，如 postConnectCommand；不解密凭据）。
    pub(crate) fn find_saved(&self, id: &str) -> Option<SavedConnection> {
        if id.is_empty() {
            return None;
        }
        self.items.lock().unwrap().iter().find(|x| x.id == id).cloned()
    }

    /// 按 id 查找连接，返回（profile, 存储态口令）副本（session_start 用）。
    /// 网关凭据在返回前解密为明文（存储层恒为 DPAPI 密文）；
    /// 解密失败（跨用户密文/损坏）保留原值——连接尝试会因凭据无效失败，
    /// 不阻塞 profile 读取。
    pub fn find(&self, id: &str) -> Option<(SessionProfile, String)> {
        self.items
            .lock()
            .unwrap()
            .iter()
            .find(|x| x.id == id)
            .map(|c| {
                let mut profile = c.profile.clone();
                if let Some(gw) = profile.gateway.as_mut() {
                    let _ = gw.unprotect_credentials();
                }
                // 敲门 SPA 密钥解密为明文（session_start 发包用；失败保留原值）
                let _ = profile.unprotect_knock_secrets();
                (profile, c.password.clone())
            })
    }
}

/// 连接列表 → 导出 JSON 文本（`export_connections` 与手机版
/// `mobile_export_payload` 共用同一序列化/密码门禁语义）：结构与
/// connections.json 一致（pretty 数组，含 profile 全字段）。
/// 密码字段强制为**本机加密格式**——旧数据若还是明文（`plain:` 或无前缀），
/// 在此即时加密；加密不可用时清空，保证任何导出文本都不含明文口令。
pub(crate) fn connections_json(items: &[SavedConnection]) -> Result<String, String> {
    let mut safe: Vec<SavedConnection> = Vec::with_capacity(items.len());
    for c in items {
        let mut c = c.clone();
        c.password = export_safe_password(&c.password);
        safe.push(c);
    }
    serde_json::to_string_pretty(&safe).map_err(|e| e.to_string())
}

/// 导出用密码形态：空/已是本机密文则原样；明文 → 加密（失败则清空）。
fn export_safe_password(stored: &str) -> String {
    if stored.is_empty() || easyrdp_core::secret::is_protected_format(stored) {
        return stored.to_string();
    }
    easyrdp_core::secret::protect(stored).unwrap_or_default()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveArgs {
    #[serde(default)]
    id: String,
    name: String,
    host: String,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    /// 分组名（可选，空 = 未分组）
    #[serde(default)]
    group: String,
    /// fit_window | fullscreen | custom
    /// （字段名 camelCase：前端 invoke 传 resolutionKind/customW/customH；
    /// 2026-11 修复：此前缺 rename_all，serde 静默吞掉 camelCase 字段，
    /// resolution_kind 恒为 "" → 恒 FitWindow，用户设置分辨率从不生效。）
    #[serde(default)]
    resolution_kind: String,
    #[serde(default)]
    custom_w: u32,
    #[serde(default)]
    custom_h: u32,
    /// F4 网关接入（可选）：折叠区展开且填了网关地址时提交。
    #[serde(default)]
    gateway: Option<GatewayArgs>,
    /// F1-V1 列表元数据（前端编辑已有连接时回传；新建恒为零值）。
    #[serde(default)]
    favorite: bool,
    #[serde(default)]
    fav_order: i64,
    #[serde(default)]
    group_id: String,
    #[serde(default)]
    order: i64,
    /// F3-V1 R-20261118-010：全屏目标显示器序号（可选；None/缺省 = 主显示器）。
    #[serde(default)]
    monitor: Option<u32>,
    /// F3-V1：全屏跨所有显示器（true 时忽略 monitor）。
    #[serde(default)]
    multi_monitor: bool,
    /// 端口敲门（P0）：连接前执行的本地命令（空 = 不执行；按平台 shell
    /// 语义原样传给 spawn，导入路径不做字符串拼接）。
    #[serde(default)]
    pre_connect_command: String,
    /// 端口敲门配置（P1/P2；None = 沿用已保存值 / 默认关闭）。
    #[serde(default)]
    knock: Option<KnockArgs>,
    /// 手机版高级区（§5 M2）：色深 32/24/16 → `profile.color_depth`
    /// （引擎侧映射 FreeRDP_ColorDepth，见 crates/EasyRDP-rdp/src/ffi.rs
    /// apply_profile_settings）。None = 沿用已保存值（旧前端兼容）。
    #[serde(default)]
    color_depth: Option<u32>,
    /// 手机版高级区：剪贴板重定向开关 → `profile.redirect.clipboard`
    /// （引擎侧映射 FreeRDP_RedirectClipboard）。None = 沿用已保存值。
    #[serde(default)]
    redirect_clipboard: Option<bool>,
    /// 手机版高级区：连接后命令（仅落库，引擎无 post-connect 钩子 → 未下传）。
    /// None = 沿用已保存值（空串 = 清除）。
    #[serde(default)]
    post_connect_command: Option<String>,
}

/// 端口敲门输入（camelCase 前端提交；key/hmacKey 留空 = 保留已保存值）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KnockArgs {
    #[serde(default)]
    enabled: bool,
    /// sequence | spa
    #[serde(default)]
    knock_type: String,
    #[serde(default)]
    sequence: Vec<u16>,
    /// udp | tcp
    #[serde(default)]
    protocol: String,
    #[serde(default)]
    seq_timeout: u64,
    #[serde(default)]
    delay_ms: u64,
    #[serde(default)]
    spa_port: u16,
    #[serde(default)]
    key: String,
    #[serde(default)]
    hmac_key: String,
    #[serde(default)]
    open_ports: String,
    #[serde(default)]
    fw_timeout: u64,
}

impl KnockArgs {
    /// 组装 KnockConfig；key/hmacKey 留空 = 继承已保存值（对齐网关凭据语义）。
    fn into_config(
        self,
        existing: Option<&easyrdp_core::knock::KnockConfig>,
    ) -> easyrdp_core::knock::KnockConfig {
        use easyrdp_core::knock::{KnockProtocol, KnockType};
        let mut cfg = easyrdp_core::knock::KnockConfig {
            enabled: self.enabled,
            knock_type: match self.knock_type.as_str() {
                "spa" => KnockType::Spa,
                _ => KnockType::Sequence,
            },
            sequence: self.sequence.iter().copied().filter(|p| *p != 0).collect(),
            protocol: match self.protocol.as_str() {
                "tcp" => KnockProtocol::Tcp,
                _ => KnockProtocol::Udp,
            },
            seq_timeout: if self.seq_timeout == 0 { 10 } else { self.seq_timeout },
            delay_ms: self.delay_ms,
            spa_port: if self.spa_port == 0 { 62201 } else { self.spa_port },
            key: self.key.trim().to_string(),
            hmac_key: self.hmac_key.trim().to_string(),
            open_ports: if self.open_ports.trim().is_empty() {
                "tcp/3389".to_string()
            } else {
                self.open_ports.trim().to_string()
            },
            fw_timeout: if self.fw_timeout == 0 { 30 } else { self.fw_timeout },
        };
        if let Some(old) = existing {
            if cfg.key.is_empty() {
                cfg.key = old.key.clone();
            }
            if cfg.hmac_key.is_empty() {
                cfg.hmac_key = old.hmac_key.clone();
            }
        }
        cfg
    }
}

/// 网关输入（camelCase 由前端 invoke 提交；token/password 留空 = 保留原值）。
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GatewayArgs {
    host: String,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    use_tls: bool,
    /// token | user_password
    #[serde(default)]
    auth: String,
    #[serde(default)]
    token: String,
    #[serde(default)]
    username: String,
    #[serde(default)]
    password: String,
    #[serde(default)]
    resource_id: String,
    /// F4-V1：自签证书放行（wss；默认 false = 标准证书校验）
    #[serde(default)]
    allow_self_signed: bool,
    /// F4-V2：备用网关节点列表（前端整表回传；空 = 无备用）。
    #[serde(default)]
    fallbacks: Vec<GatewayFallbackArgs>,
    /// R-20261203-002 TOFU：手动固定指纹（SHA256:<base64 nopad>；
    /// 空 = 未固定，运行时用 settings.json 已存记录/首次采集）。
    #[serde(default)]
    fingerprint: String,
}

/// F4-V2：备用网关节点输入（camelCase；凭据与主网关共享，不重复提交）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GatewayFallbackArgs {
    host: String,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    use_tls: bool,
    #[serde(default)]
    allow_self_signed: bool,
}

/// F4-V2（R-20261118-016）：健康探测输入（camelCase 由前端提交）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GatewayProbeArgs {
    host: String,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    use_tls: bool,
    #[serde(default)]
    allow_self_signed: bool,
}

/// F4-V2：健康探测结果（前端网关区逐节点 绿/红 + 延迟 展示）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GatewayHealthView {
    host: String,
    port: u16,
    ok: bool,
    latency_ms: u64,
    error: Option<String>,
}

/// R-20261126-006 一键截图（webview 画布路径）：前端把画布导出为 PNG base64
/// 传入，落盘到 %USERPROFILE%\Pictures\EasyRDP\EasyRDP-<ts>.png。原生窗口
/// 路径截图在 native_view 标题栏按钮内实现（不经此命令）。
#[tauri::command]
fn save_canvas_screenshot(png_base64: String) -> Result<String, String> {
    use base64::Engine as _;
    let body = png_base64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(&png_base64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(body.trim())
        .map_err(|e| format!("PNG base64 解码失败: {e}"))?;
    let dir = std::env::var("USERPROFILE")
        .map(|u| std::path::PathBuf::from(u).join("Pictures").join("EasyRDP"))
        .unwrap_or_else(|_| std::env::temp_dir().join("EasyRDP"));
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建截图目录失败: {e}"))?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let path = dir.join(format!("EasyRDP-{ts}.png"));
    std::fs::write(&path, &bytes).map_err(|e| format!("写入截图失败: {e}"))?;
    Ok(path.display().to_string())
}

/// R-20261126-008 灾备包导出：把连接 + 分组 + 模板 + 设置打包为单个 JSON
/// 灾备文件（密码保持本机 DPAPI 加密格式，跨机不可解 = 与 Git 同步同安全
/// 口径；恢复入口为「导入JSON」逐文件导入或 Git 同步）。设置文件中的
/// gitSyncToken（DPAPI 密文）随包导出——密文本身绑定本机，泄漏不可解密。
#[tauri::command]
fn export_dr_package(
    path: String,
    app: tauri::AppHandle,
    store: State<ConnectionStore>,
) -> Result<(usize, usize, usize, bool), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("数据目录解析失败: {e}"))?;
    let groups_raw = std::fs::read_to_string(dir.join("groups.json")).unwrap_or_else(|_| "[]".into());
    let templates_raw =
        std::fs::read_to_string(dir.join("templates.json")).unwrap_or_else(|_| "[]".into());
    let settings_raw =
        std::fs::read_to_string(dir.join("settings.json")).unwrap_or_else(|_| "{}".into());
    let connections = serde_json::to_string_pretty(&*store.items.lock().unwrap())
        .map_err(|e| e.to_string())?;
    let n_conn: usize = serde_json::from_str::<serde_json::Value>(&connections)
        .ok()
        .and_then(|v| v.as_array().map(|a| a.len()))
        .unwrap_or(0);
    let n_groups = serde_json::from_str::<serde_json::Value>(&groups_raw)
        .ok()
        .and_then(|v| v.as_array().map(|a| a.len()))
        .unwrap_or(0);
    let n_tpl = serde_json::from_str::<serde_json::Value>(&templates_raw)
        .ok()
        .and_then(|v| v.as_array().map(|a| a.len()))
        .unwrap_or(0);
    let has_settings = !settings_raw.trim().is_empty()
        && serde_json::from_str::<serde_json::Value>(&settings_raw)
            .map(|v| v.as_object().map(|o| !o.is_empty()).unwrap_or(false))
            .unwrap_or(false);
    let bundle = serde_json::json!({
        "easyrdpDrPackage": 1,
        "createdAt": chrono_like_utc_now(),
        "connections": serde_json::from_str::<serde_json::Value>(&connections)
            .map_err(|e| format!("连接序列化异常: {e}"))?,
        "groups": serde_json::from_str::<serde_json::Value>(&groups_raw)
            .map_err(|e| format!("分组序列化异常: {e}"))?,
        "templates": serde_json::from_str::<serde_json::Value>(&templates_raw)
            .map_err(|e| format!("模板序列化异常: {e}"))?,
        "settings": serde_json::from_str::<serde_json::Value>(&settings_raw)
            .map_err(|e| format!("设置序列化异常: {e}"))?,
    });
    std::fs::write(&path, serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())?)
        .map_err(|e| format!("写入灾备包失败: {e}"))?;
    easyrdp_rdp::debug_log(&format!(
        "[dr] 灾备包导出：连接 {n_conn} 分组 {n_groups} 模板 {n_tpl} 含设置 {has_settings} → {path}"
    ));
    Ok((n_conn, n_groups, n_tpl, has_settings))
}

/// RFC3339 粗粒度 UTC 时间戳（避免为格式化引入 chrono 依赖）。
fn chrono_like_utc_now() -> String {
    let d = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|x| x.as_secs())
        .unwrap_or(0);
    let days = d / 86400;
    let secs = d % 86400;
    // civil-from-days（Howard Hinnant 算法）
    let z = days as i64 + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = doe.div_euclid(1461);
    let doy = doe.rem_euclid(1461);
    let y = yoe * 365 + yoe / 4 - yoe / 100 + doy / 365;
    let mp = (5 * doy + 2).div_euclid(153);
    let dd = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let mm = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let yy = (y + if mm <= 2 { 1 } else { 0 } + era * 400) as u32;
    format!(
        "{yy:04}-{mm:02}-{dd:02}T{:02}:{:02}:{:02}Z",
        secs / 3600,
        (secs % 3600) / 60,
        secs % 60
    )
}

/// F4-V2：对每个网关节点**并发**健康探测（TCP 连接 + TLS 握手，超时 5s/条；
/// 不含认证——凭据属运行时态，健康探测只回答「节点网络可达」）。
#[tauri::command]
async fn gateway_health_check(
    gateways: Vec<GatewayProbeArgs>,
) -> Result<Vec<GatewayHealthView>, String> {
    use easyrdp_rdp::gateway_bridge::probe_gateway_health;
    if gateways.is_empty() {
        return Err("未提供任何网关节点".to_string());
    }
    if gateways.len() > 16 {
        return Err("最多同时探测 16 个网关节点".to_string());
    }
    // 并发：tauri::async_runtime（tokio）逐节点 spawn，全部到齐后按输入
    // 顺序回传（前端按列表序渲染，不按完成序）。
    let mut handles = Vec::new();
    for g in &gateways {
        let host = g.host.trim().to_string();
        let port = if g.port == 0 { 443 } else { g.port };
        let use_tls = g.use_tls;
        let allow = g.allow_self_signed;
        handles.push(tauri::async_runtime::spawn(async move {
            probe_gateway_health(&host, port, use_tls, allow).await
        }));
    }
    let mut out = Vec::with_capacity(handles.len());
    for (g, h) in gateways.iter().zip(handles) {
        match h.await {
            Ok(r) => out.push(GatewayHealthView {
                host: r.host,
                port: r.port,
                ok: r.ok,
                latency_ms: r.latency_ms,
                error: r.error,
            }),
            Err(e) => out.push(GatewayHealthView {
                host: g.host.trim().to_string(),
                port: if g.port == 0 { 443 } else { g.port },
                ok: false,
                latency_ms: 0,
                error: Some(format!("探测任务失败: {e}")),
            }),
        }
    }
    Ok(out)
}

impl GatewayArgs {
    /// 组装 GatewayConfig；编辑场景下 token/password 留空 = 继承已保存值。
    fn into_config(self, existing: Option<&GatewayConfig>) -> GatewayConfig {
        let mut gw = GatewayConfig {
            hostname: self.host.trim().to_string(),
            port: if self.port == 0 { 443 } else { self.port },
            use_tls: self.use_tls,
            auth: match self.auth.as_str() {
                "user_password" => GatewayAuth::UserPassword,
                "otp_cookie" => GatewayAuth::OtpCookie,
                "inherit" => GatewayAuth::Inherit,
                _ => GatewayAuth::Token,
            },
            resource_id: self.resource_id.trim().to_string(),
            token: (!self.token.trim().is_empty()).then(|| self.token.trim().to_string()),
            username: (!self.username.trim().is_empty())
                .then(|| self.username.trim().to_string()),
            password: (!self.password.trim().is_empty())
                .then(|| self.password.trim().to_string()),
            allow_self_signed: self.allow_self_signed,
            otp_code: None,
            // F4-V2：备用网关整表替换（凭据共享语义由 GatewayEndpoint 模型保证）
            fallbacks: self
                .fallbacks
                .iter()
                .map(|fb| GatewayEndpoint {
                    hostname: fb.host.trim().to_string(),
                    port: if fb.port == 0 { 443 } else { fb.port },
                    use_tls: fb.use_tls,
                    allow_self_signed: fb.allow_self_signed,
                    stored_fingerprint: None,
                })
                .collect(),
            fail_on_auth_fail: false,
            // R-20261203-002 TOFU：手动固定指纹（优先于已存记录；留空清除）
            fingerprint: (!self.fingerprint.trim().is_empty())
                .then(|| self.fingerprint.trim().to_string()),
            stored_fingerprint: None, // 运行时注入（session_start 从 settings.json 读）
        };
        // 凭据留空继承旧值（对齐密码 merge_password 语义）
        if let Some(old) = existing {
            if gw.token.is_none() && old.auth == gw.auth {
                gw.token = old.token.clone();
            }
            if gw.username.is_none() {
                gw.username = old.username.clone();
            }
            if gw.password.is_none() && old.auth == gw.auth {
                gw.password = old.password.clone();
            }
        }
        gw
    }
}

/// 保存（新建或更新）一条连接。
#[tauri::command]
fn save_connection(
    args: SaveArgs,
    store: State<ConnectionStore>,
) -> Result<ConnectionView, String> {
    let mut profile = SessionProfile::default();
    profile.name = args.name.trim().to_string();
    profile.host = args.host.trim().to_string();
    profile.port = if args.port == 0 { 3389 } else { args.port };
    profile.username = args.username.trim().to_string();
    profile.resolution = match args.resolution_kind.as_str() {
        "fullscreen" => Resolution::Fullscreen,
        "custom" if args.custom_w > 0 && args.custom_h > 0 => Resolution::Custom {
            w: args.custom_w,
            h: args.custom_h,
        },
        _ => Resolution::FitWindow,
    };
    // F3-V1 多显示器优化：全屏目标显示器/跨屏写入 profile（仅 Fullscreen
    // 生效；非 fullscreen 时同样落盘以便用户切换分辨率模式后保留选择）。
    profile.monitor = args.monitor;
    profile.multi_monitor = args.multi_monitor;
    // 编辑场景需要「已保存态」做若干字段的继承（敲门/网关凭据/高级区/
    // 连接后命令）：只取一次快照，避免多把锁 + 多次 profile 克隆。
    let existing = store.find_saved(&args.id);
    // 端口敲门（P0）：preConnectCommand 原样存储（不做 shell 拼接/转义，
    // 执行语义见 session.rs run_pre_connect_command 注释）。
    profile.pre_connect_command = args.pre_connect_command.trim().to_string();
    // 端口敲门（P1/P2）：提交了 knock 参数 → 整表替换（密钥留空继承旧值）；
    // 未提交 → 沿用已保存的敲门配置。
    let existing_knock = existing.as_ref().map(|c| c.profile.knock.clone());
    profile.knock = match args.knock {
        Some(knock_args) => knock_args.into_config(existing_knock.as_ref()),
        None => existing_knock.unwrap_or_default(),
    };
    // 手机版高级区（§5 M2）：色深 / 剪贴板重定向 → SessionProfile（引擎在
    // connect 时读取：ColorDepth / RedirectClipboard，见 ffi.rs
    // apply_profile_settings）。未提交（桌面端 / 旧前端）或非法色深
    // （仅 16/24/32 合法）沿用已保存值。
    match args.color_depth.filter(|d| matches!(d, 16 | 24 | 32)) {
        Some(depth) => profile.color_depth = depth,
        None => {
            if let Some(old) = &existing {
                profile.color_depth = old.profile.color_depth;
            }
        }
    }
    match args.redirect_clipboard {
        Some(on) => profile.redirect.clipboard = on,
        None => {
            if let Some(old) = &existing {
                profile.redirect.clipboard = old.profile.redirect.clipboard;
            }
        }
    }
    // 连接后命令：仅落库（引擎无 post-connect 钩子）；未提交沿用已存值。
    let stored_post_connect = match &args.post_connect_command {
        Some(cmd) => cmd.trim().to_string(),
        None => existing
            .as_ref()
            .map(|c| c.post_connect_command.clone())
            .unwrap_or_default(),
    };
    if profile.name.is_empty() {
        profile.name = profile.host.clone();
    }
    // F4 网关接入：提交了网关参数 → 写入 profile（凭据留空继承旧值）；
    // 未提交 → 直连（gateway = None）。
    let existing_gw = existing.as_ref().and_then(|c| c.profile.gateway.clone());
    profile.gateway = match args.gateway {
        Some(gw_args) => Some(gw_args.into_config(existing_gw.as_ref())),
        None => None,
    };
    profile.validate().map_err(|errs| errs.join("; "))?;
    // 发布门禁：网关凭据（token/username/password）DPAPI 加密后落盘。
    // 已是密文格式幂等跳过；旧明文数据在此自动完成迁移加密。
    if let Some(gw) = profile.gateway.as_mut() {
        gw.protect_credentials()
            .map_err(|e| format!("网关凭据加密失败: {e}"))?;
    }
    // 发布门禁：SPA 密钥（key/hmacKey）DPAPI 加密后落盘（P2）。
    profile
        .protect_knock_secrets()
        .map_err(|e| format!("敲门密钥加密失败: {e}"))?;
    // 密码加密后存储：Windows 用 DPAPI（"dpapi:<base64>"），
    // 非 Windows 暂用 "plain:<明文>" 回退；空密码保持空串。
    let stored_password = if args.password.is_empty() || easyrdp_core::secret::is_protected_format(&args.password) {
        args.password
    } else {
        easyrdp_core::secret::protect(&args.password).map_err(|e| format!("密码加密失败: {e}"))?
    };
    store.upsert(SavedConnection {
        id: args.id,
        profile,
        password: stored_password,
        group: args.group.trim().to_string(),
        favorite: args.favorite,
        fav_order: args.fav_order,
        group_id: args.group_id.trim().to_string(),
        post_connect_command: stored_post_connect,
    })
}

/// 列出全部连接（不含密码）。
#[tauri::command]
fn list_connections(store: State<ConnectionStore>) -> Result<Vec<ConnectionView>, String> {
    let groups = store.groups_snapshot();
    let app = store.sync_app.get();
    Ok(store
        .items
        .lock()
        .unwrap()
        .iter()
        .map(|c| {
            let mut view = ConnectionView::build(c, &groups);
            attach_stored_fingerprint(&mut view, app);
            view
        })
        .collect())
}

/// 列出分组树（F1-V1）。空树 = 尚未使用分组树（前端回退遗留 group 字符串）。
#[tauri::command]
fn list_groups(store: State<ConnectionStore>) -> Result<Vec<GroupNode>, String> {
    Ok(store.groups_snapshot())
}

/// 保存分组树（全量替换；后端校验：父存在/不成环/深度≤3/色板合法）。
#[tauri::command]
fn save_groups(groups: Vec<GroupNode>, store: State<ConnectionStore>) -> Result<(), String> {
    store.replace_groups(&groups)
}

/// 更新一条连接的列表元数据（收藏 / 收藏排序 / 列表排序 / 分组归属）。
/// Option 字段 None = 保持原值。
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn update_connection_meta(
    id: String,
    favorite: Option<bool>,
    fav_order: Option<i64>,
    order: Option<i64>,
    group_id: Option<String>,
    store: State<ConnectionStore>,
) -> Result<ConnectionView, String> {
    store.update_meta(&id, favorite, fav_order, order, group_id)
}

/// 删除一条连接（联动删除该连接的会话快照文件——F1-V2 清理契约）。
#[tauri::command]
fn delete_connection(id: String, store: State<ConnectionStore>) -> Result<(), String> {
    crate::snapshot::delete_snapshot_file(&crate::snapshot::snapshots_dir(), &id);
    store.delete(&id)
}

/// 连通性测试：TCP 握手 host:port，返回耗时（毫秒）。
#[tauri::command]
fn test_connection(host: String, port: u16) -> Result<u128, String> {
    use std::net::ToSocketAddrs;
    let addr = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|e| format!("DNS 解析失败: {e}"))?
        .next()
        .ok_or("DNS 解析无结果")?;
    let start = SystemTime::now();
    std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_secs(3))
        .map(|_| {
            SystemTime::now()
                .duration_since(start)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        })
        .map_err(|e| format!("连接失败: {e}"))
}

/// 导出全部连接为 JSON 文件（connections.json 的副本；密码保持本机加密格式）。
/// 返回导出的连接条数。
#[tauri::command]
fn export_connections(path: String, store: State<ConnectionStore>) -> Result<usize, String> {
    store.export_to_file(&path)
}

/// 从 JSON 文件导入连接（格式同导出文件 / connections.json）：
/// id 冲突则跳过该条；明文密码在导入时转为本机加密格式。
/// 返回（新增条数, 跳过条数）。
#[tauri::command]
fn import_connections(path: String, store: State<ConnectionStore>) -> Result<(usize, usize), String> {
    store.import_from_file(&path)
}

/// 导出单条连接为 .rdp 文件（mstsc 兼容格式）。
///
/// 密码安全约束：.rdp 文件**不含密码字段**——`export_to_string` 只序列化
/// profile（host/port/分辨率/重定向等），存储态加密口令根本不参与导出。
#[tauri::command]
fn export_connection(id: String, path: String, store: State<ConnectionStore>) -> Result<(), String> {
    let (profile, _stored_password) = store
        .find(&id)
        .ok_or_else(|| format!("连接不存在: {id}"))?;
    // 注意：find 返回的第二个元素（加密口令）在此被有意丢弃，绝不写入 .rdp。
    easyrdp_core::export::export_to_file(&profile, std::path::Path::new(&path))
        .map_err(|e| format!("写入 .rdp 失败: {e}"))
}

/// 导入 mstsc 导出的 .rdp 文件并保存为新连接，返回连接视图。
#[tauri::command]
fn import_rdp(path: String, store: State<ConnectionStore>) -> Result<ConnectionView, String> {
    let profile = rdp_import::import(&PathBuf::from(&path)).map_err(|e| e.to_string())?;
    profile.validate().map_err(|errs| errs.join("; "))?;
    let mut saved = SavedConnection {
        id: String::new(),
        profile,
        password: String::new(),
        group: String::new(),
        favorite: false,
        fav_order: 0,
        group_id: String::new(),
        post_connect_command: String::new(),
    };
    if saved.profile.name.is_empty() {
        saved.profile.name = saved.profile.host.clone();
    }
    store.upsert(saved)
}

// ---------------- R-20261118-008 批量导入与去重 ----------------

/// 批量导入预览条目（回传前端向导表格；duplicate=true 高亮「已存在」）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewEntry {
    source: String,
    entry_index: usize,
    name: String,
    host: String,
    port: u16,
    username: String,
    duplicate: bool,
}

/// 批量导入预览结果：可导入候选 + 逐条失败明细。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportPreview {
    entries: Vec<PreviewEntry>,
    failures: Vec<easyrdp_core::batch_import::ImportFailure>,
}

/// 批量导入预览：解析待导入文件（.rdp 与 .json 混选），与现有连接
/// 按「主机+端口（大小写不敏感）」比对并标注重复项。
/// 失败条目不全量失败，逐条报告原因（缺 Computer、JSON 非法、类型错等）。
#[tauri::command]
fn import_preview(paths: Vec<String>, store: State<ConnectionStore>) -> Result<ImportPreview, String> {
    let pb: Vec<PathBuf> = paths.iter().map(PathBuf::from).collect();
    let parsed = easyrdp_core::batch_import::parse_paths(&pb);
    let existing = store.items.lock().unwrap();
    let existing_profiles: Vec<&SessionProfile> = existing.iter().map(|c| &c.profile).collect();
    // 已见键集合：现有连接 + 本次批次内前序候选（批次内互重也标注）
    let mut seen: std::collections::HashSet<String> = existing_profiles
        .iter()
        .map(|p| easyrdp_core::batch_import::dedup_key(&p.host, p.port))
        .collect();
    let mut entries = Vec::new();
    let mut failures = Vec::new();
    for e in parsed {
        match e {
            easyrdp_core::batch_import::ParsedEntry::Ok(c) => {
                let key = easyrdp_core::batch_import::dedup_key(&c.profile.host, c.profile.port);
                let duplicate = !seen.insert(key);
                let name = if c.profile.name.trim().is_empty() {
                    c.profile.host.clone()
                } else {
                    c.profile.name.clone()
                };
                entries.push(PreviewEntry {
                    source: c.source,
                    entry_index: c.entry_index,
                    name,
                    host: c.profile.host,
                    port: c.profile.port,
                    username: c.profile.username,
                    duplicate,
                });
            }
            easyrdp_core::batch_import::ParsedEntry::Fail(f) => failures.push(f),
        }
    }
    Ok(ImportPreview { entries, failures })
}

/// 批量导入提交参数（camelCase）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BatchImportArgs {
    /// 预览时的文件列表（提交时重新解析，防止序列化 profile 回传）。
    paths: Vec<String>,
    /// 去重策略：skip | overwrite | keep_both。
    strategy: String,
    /// 用户勾选的条目（source+entryIndex 定位；group 为该条目标分组）。
    items: Vec<BatchImportItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BatchImportItem {
    source: String,
    entry_index: usize,
    /// 目标分组树节点 id（F1 分组树；空 = 未分组）。
    #[serde(default)]
    group_id: String,
}

/// 批量导入提交结果摘要。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BatchImportReport {
    added: usize,
    skipped: usize,
    overwritten: usize,
    failed: usize,
    failures: Vec<String>,
}

impl ConnectionStore {
    /// 批量导入合并：按 plan_merge 计划落库。
    /// - 覆盖：只替换 profile（保留 id/分组/收藏/密码——密码仅在候选带
    ///   明文密码时经 DPAPI 加密后覆盖）；
    /// - 新增/两者保留：新 id 入库，group 采用用户在向导中指定的分组，
    ///   明文密码 DPAPI 加密存储。
    fn merge_batch(
        &self,
        candidates: Vec<(easyrdp_core::batch_import::ImportCandidate, String)>,
        strategy: easyrdp_core::batch_import::DedupStrategy,
    ) -> easyrdp_core::batch_import::MergeReport {
        let total = candidates.len();
        let mut report = easyrdp_core::batch_import::MergeReport::default();
        let mut items = self.items.lock().unwrap();
        // plan_merge 需要现有 profile 快照（含本批次新增，逐条累积）
        let mut current: Vec<SessionProfile> = items.iter().map(|c| c.profile.clone()).collect();
        for (cand, group_id) in candidates {
            let plan = easyrdp_core::batch_import::plan_merge(&current, std::slice::from_ref(&cand), strategy);
            let mut c = SavedConnection {
                id: String::new(),
                profile: cand.profile.clone(),
                password: String::new(),
                group: String::new(),
                favorite: false,
                fav_order: 0,
                group_id: group_id.trim().to_string(),
                post_connect_command: String::new(),
            };
            if c.profile.name.trim().is_empty() {
                c.profile.name = c.profile.host.clone();
            }
            // 明文密码 -> 本机加密格式（失败则丢弃密码，不阻塞导入）
            if let Some(pw) = &cand.plaintext_password {
                c.password = easyrdp_core::secret::protect(pw).unwrap_or_default();
            }
            // 网关凭据同步加密（旧导出文件可能含明文凭据）
            if let Some(gw) = c.profile.gateway.as_mut() {
                let _ = gw.protect_credentials();
            }
            match plan.into_iter().next().unwrap_or(easyrdp_core::batch_import::PlanAction::Add) {
                easyrdp_core::batch_import::PlanAction::Add => {
                    c.id = format!("conn-{}", SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
                    current.push(c.profile.clone());
                    items.push(c);
                    report.added += 1;
                }
                easyrdp_core::batch_import::PlanAction::Skip => report.skipped += 1,
                easyrdp_core::batch_import::PlanAction::Overwrite { existing } => {
                    let old = &mut items[existing];
                    // 保留 id/分组/收藏/收藏排序/树归属/列表排序；密码仅在新明文非空时覆盖
                    let kept_id = old.id.clone();
                    let kept_group = old.group.clone();
                    let kept_group_id = old.group_id.clone();
                    let kept_fav = old.favorite;
                    let kept_fav_order = old.fav_order;
                    let kept_order = old.profile.order;
                    let kept_name = old.profile.name.clone();
                    let kept_password = if c.password.is_empty() { old.password.clone() } else { c.password.clone() };
                    c.id = kept_id;
                    c.group = kept_group;
                    c.group_id = kept_group_id;
                    c.favorite = kept_fav;
                    c.fav_order = kept_fav_order;
                    c.profile.order = kept_order;
                    c.profile.name = kept_name;
                    c.password = kept_password;
                    current[existing] = c.profile.clone();
                    items[existing] = c;
                    report.overwritten += 1;
                }
                easyrdp_core::batch_import::PlanAction::KeepBoth { name } => {
                    c.profile.name = name;
                    c.id = format!("conn-{}", SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
                    current.push(c.profile.clone());
                    items.push(c);
                    report.added += 1;
                }
            }
        }
        if let Err(e) = self.persist(&items) {
            return easyrdp_core::batch_import::MergeReport {
                failures: vec![format!("持久化失败: {e}")],
                failed: total,
                ..Default::default()
            };
        }
        report
    }
}

/// 批量导入提交：重新解析文件 → 过滤用户勾选条目 → 按策略合并落库。
/// 返回导入结果摘要（成功/跳过/覆盖/失败 + 失败明细）。
#[tauri::command]
fn import_commit(args: BatchImportArgs, store: State<ConnectionStore>) -> Result<BatchImportReport, String> {
    let strategy = easyrdp_core::batch_import::DedupStrategy::from_str(&args.strategy);
    let pb: Vec<PathBuf> = args.paths.iter().map(PathBuf::from).collect();
    let parsed = easyrdp_core::batch_import::parse_paths(&pb);
    // 预览勾选集合：source + entry_index
    let selected: std::collections::HashSet<(String, usize)> = args
        .items
        .iter()
        .map(|i| (i.source.clone(), i.entry_index))
        .collect();
    let groups: std::collections::HashMap<(String, usize), String> = args
        .items
        .iter()
        .map(|i| ((i.source.clone(), i.entry_index), i.group_id.clone()))
        .collect();
    let mut candidates = Vec::new();
    let mut failures: Vec<String> = Vec::new();
    let mut failed = 0usize;
    for e in parsed {
        match e {
            easyrdp_core::batch_import::ParsedEntry::Ok(c) => {
                let key = (c.source.clone(), c.entry_index);
                if selected.contains(&key) {
                    let group_id = groups.get(&key).cloned().unwrap_or_default();
                    candidates.push((c, group_id));
                }
            }
            easyrdp_core::batch_import::ParsedEntry::Fail(f) => {
                // 提交时才解析失败的条目（预览后文件被改/删）：计入失败明细
                if selected.contains(&(f.source.clone(), f.entry_index)) {
                    failed += 1;
                    failures.push(format!("{}[{}]: {}", f.source, f.entry_index, f.reason));
                }
            }
        }
    }
    let mut report = store.merge_batch(candidates, strategy);
    report.failed += failed;
    report.failures.extend(failures);
    Ok(BatchImportReport {
        added: report.added,
        skipped: report.skipped,
        overwritten: report.overwritten,
        failed: report.failed,
        failures: report.failures,
    })
}

// ---------------- F2-V2 R-20261118-014 团队模板库 ----------------

/// 模板库存储：内存缓存 + JSON 文件持久化（%APPDATA%\EasyRDP\templates.json）。
/// 条目 = TemplateProfile（元数据 + 剥离凭据后的 SessionProfile）。
pub struct TemplateStore {
    path: PathBuf,
    items: Mutex<Vec<easyrdp_core::template::TemplateProfile>>,
}

impl TemplateStore {
    fn load(path: PathBuf) -> Self {
        let items = std::fs::read(&path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        Self {
            path,
            items: Mutex::new(items),
        }
    }

    fn persist(&self) -> Result<(), String> {
        let data = serde_json::to_string_pretty(&*self.items.lock().unwrap()).map_err(|e| e.to_string())?;
        std::fs::write(&self.path, data).map_err(|e| format!("写入 templates.json 失败: {e}"))
    }
}

/// 模板库条目视图（回传前端：列表展示 + 表单预填；绝不含凭据）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TemplateView {
    id: String,
    name: String,
    description: String,
    tags: Vec<String>,
    created_at: String,
    version: u32,
    host: String,
    port: u16,
    username: String,
    resolution_kind: String,
    custom_w: u32,
    custom_h: u32,
    monitor: Option<u32>,
    multi_monitor: bool,
    gateway: Option<GatewayView>,
    /// 基于该模板（同 host+port）已创建的连接数。
    usage: usize,
}

impl TemplateView {
    fn build(t: &easyrdp_core::template::TemplateProfile, usage: usize) -> Self {
        let (custom_w, custom_h) = match t.profile.resolution {
            Resolution::Custom { w, h } => (w, h),
            _ => (0, 0),
        };
        Self {
            id: t.meta.id.clone(),
            name: t.meta.name.clone(),
            description: t.meta.description.clone(),
            tags: t.meta.tags.clone(),
            created_at: t.meta.created_at.clone(),
            version: t.meta.version,
            host: t.profile.host.clone(),
            port: t.profile.port,
            username: t.profile.username.clone(),
            resolution_kind: match t.profile.resolution {
                Resolution::FitWindow => "fit_window".into(),
                Resolution::Fullscreen => "fullscreen".into(),
                Resolution::Custom { .. } => "custom".into(),
            },
            custom_w,
            custom_h,
            monitor: t.profile.monitor,
            multi_monitor: t.profile.multi_monitor,
            gateway: t.profile.gateway.as_ref().map(GatewayView::from_cfg),
            usage,
        }
    }
}

/// 模板包导入预览条目（duplicate = 库内已有同 id 模板）。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TemplatePreviewEntry {
    id: String,
    name: String,
    description: String,
    tags: Vec<String>,
    host: String,
    port: u16,
    duplicate: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TemplateImportPreview {
    entries: Vec<TemplatePreviewEntry>,
    failures: Vec<String>,
}

/// 列出模板库条目（附「基于模板创建的连接数」统计）。
#[tauri::command]
fn list_templates(
    templates: State<TemplateStore>,
    store: State<ConnectionStore>,
) -> Result<Vec<TemplateView>, String> {
    let tpl = templates.items.lock().unwrap();
    let conns = store.items.lock().unwrap();
    Ok(tpl
        .iter()
        .map(|t| {
            let usage = conns
                .iter()
                .filter(|c| {
                    c.profile.host.eq_ignore_ascii_case(t.profile.host.trim())
                        && c.profile.port == t.profile.port
                })
                .count();
            TemplateView::build(t, usage)
        })
        .collect())
}

/// 从一条已保存连接创建模板（剥离凭据后入库）。tags = 逗号分隔自由文本。
#[tauri::command]
fn save_template_from_connection(
    id: String,
    name: String,
    description: String,
    tags: String,
    store: State<ConnectionStore>,
    templates: State<TemplateStore>,
) -> Result<TemplateView, String> {
    let (profile, _pw) = store
        .find(&id)
        .ok_or_else(|| format!("连接不存在: {id}"))?;
    let tag_list: Vec<String> = tags
        .split(|c| c == ',' || c == '，' || c == ';')
        .map(str::to_string)
        .collect();
    let t = easyrdp_core::template::TemplateProfile::from_session(
        &profile,
        &name,
        &description,
        tag_list,
    );
    let view = TemplateView::build(&t, 0);
    templates.items.lock().unwrap().push(t);
    templates.persist()?;
    Ok(view)
}

/// 删除一条模板。
#[tauri::command]
fn delete_template(id: String, templates: State<TemplateStore>) -> Result<(), String> {
    {
        let mut items = templates.items.lock().unwrap();
        items.retain(|t| t.meta.id != id);
    }
    templates.persist()
}

/// 导出模板包：单模板 → `.erdp-template`；多模板 → `.erdp-templates`。
/// 导出前强校验：含任何凭据/密文 → 拒绝（防凭据泄漏门禁）。
#[tauri::command]
fn template_export(
    ids: Vec<String>,
    path: String,
    templates: State<TemplateStore>,
) -> Result<usize, String> {
    let items = templates.items.lock().unwrap();
    let mut selected = Vec::new();
    for id in &ids {
        let t = items
            .iter()
            .find(|t| &t.meta.id == id)
            .ok_or_else(|| format!("模板不存在: {id}"))?;
        selected.push(t.clone());
    }
    let text = if selected.len() == 1 {
        easyrdp_core::template::export_single(&selected[0])?
    } else {
        easyrdp_core::template::export_multi(&selected)?
    };
    std::fs::write(&path, text).map_err(|e| format!("写入模板包失败: {e}"))?;
    Ok(selected.len())
}

/// 导入模板包预览：验完整性/schema → 列出条目并按 meta.id 标注重复。
#[tauri::command]
fn template_import_preview(
    path: String,
    templates: State<TemplateStore>,
) -> Result<TemplateImportPreview, String> {
    let text = std::fs::read_to_string(&path).map_err(|e| format!("读取模板包失败: {e}"))?;
    let parsed = easyrdp_core::template::parse_package(&text)?;
    let existing = templates.items.lock().unwrap();
    let mut entries = Vec::new();
    for t in &parsed.templates {
        entries.push(TemplatePreviewEntry {
            id: t.meta.id.clone(),
            name: t.meta.name.clone(),
            description: t.meta.description.clone(),
            tags: t.meta.tags.clone(),
            host: t.profile.host.clone(),
            port: t.profile.port,
            duplicate: existing.iter().any(|e| e.meta.id == t.meta.id),
        });
    }
    Ok(TemplateImportPreview {
        entries,
        failures: parsed.rejected,
    })
}

/// 模板包导入提交：按勾选 id 过滤 → 按 meta.id 去重入库（重复跳过）。
/// 返回（新增条数, 跳过条数）。
#[tauri::command]
fn template_import_commit(
    path: String,
    ids: Vec<String>,
    templates: State<TemplateStore>,
) -> Result<(usize, usize), String> {
    let text = std::fs::read_to_string(&path).map_err(|e| format!("读取模板包失败: {e}"))?;
    let parsed = easyrdp_core::template::parse_package(&text)?;
    let selected: std::collections::HashSet<&String> = ids.iter().collect();
    let incoming: Vec<easyrdp_core::template::TemplateProfile> = parsed
        .templates
        .into_iter()
        .filter(|t| selected.contains(&t.meta.id))
        .collect();
    let mut items = templates.items.lock().unwrap();
    let (add, dup) =
        easyrdp_core::template::partition_duplicates(&items, &incoming);
    let added = add.len();
    items.extend(add);
    drop(items);
    templates.persist()?;
    Ok((added, dup.len()))
}

// ---------------- R-20261119-002 窗口几何记忆（v0.4.0） ----------------
//
// 应用：setup 阶段（窗口已按 tauri.conf.json 创建且 visible:false）读取
// settings.json 的 winGeom，通过下限与多显示器可视区域校验后应用；
// 保存：窗口 CloseRequested 事件采样关闭前几何（最大化时保留旧还原几何、
// 仅置 max 标记），下次启动按关闭时的大小/位置/最大化状态打开。

/// 启动应用上次窗口几何；非法（尺寸过小 / 完全在屏幕外）自动回退默认。
fn apply_window_geometry(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else { return };
    let Some(g) = settings::load_window_geometry(app) else { return };
    // 尺寸下限：低于可用最小值视为异常值回退默认
    if g.w < 600 || g.h < 400 {
        return;
    }
    // 位置校验：窗口须与至少一台显示器可视区域相交，否则跳过位置（尺寸保留）
    let mut position_ok = true;
    if let Ok(monitors) = win.available_monitors() {
        if !monitors.is_empty() {
            position_ok = monitors.iter().any(|m| {
                let p = m.position();
                let s = m.size();
                !(g.x + g.w as i32 <= p.x
                    || g.y + g.h as i32 <= p.y
                    || g.x >= p.x + s.width as i32
                    || g.y >= p.y + s.height as i32)
            });
        }
    }
    if position_ok {
        let _ = win.set_position(tauri::PhysicalPosition::new(g.x, g.y));
    }
    let _ = win.set_size(tauri::PhysicalSize::new(g.w, g.h));
    if g.max {
        // Android 适配：移动端 WebviewWindow 无 maximize API（几何记忆为桌面特性）
        #[cfg(desktop)]
        {
            let _ = win.maximize();
        }
    }
}

/// 关闭时采样几何：最大化时保留旧还原几何仅置 max=true；
/// 普通状态记录当前外框位置与尺寸（物理像素）。
fn save_window_geometry_on_close(window: &tauri::Window) {
    let app = window.app_handle();
    let maximized = window.is_maximized().unwrap_or(false);
    let old = settings::load_window_geometry(app);
    if maximized {
        if let Some(g) = old {
            settings::save_window_geometry(app, settings::WindowGeometry { max: true, ..g });
        }
        return;
    }
    if let (Ok(pos), Ok(size)) = (window.outer_position(), window.outer_size()) {
        settings::save_window_geometry(app, settings::WindowGeometry {
            x: pos.x,
            y: pos.y,
            w: size.width,
            h: size.height,
            max: false,
        });
    }
}

/// 断开会话恢复窗口用：返回上次关闭时几何（无记录返回 None，
/// 前端回退 1080×700）。修复断开后硬重置把用户手动调整的尺寸冲掉。
#[tauri::command]
fn get_window_geometry(app: tauri::AppHandle) -> Option<settings::WindowGeometry> {
    settings::load_window_geometry(&app)
}

/// R-20261119-003：用系统默认浏览器打开官网手册 URL（禁止内嵌 webview）。
/// 仅放行 https://easyrdp.cn/ 域（前端 MANUAL_LINKS 集中维护的白名单之外的
/// URL 一律拒绝），避免被诱导打开任意地址。
#[tauri::command]
fn open_manual_url(url: String) -> Result<(), String> {
    let allowed = url.starts_with("https://easyrdp.cn/")
        || url.starts_with("http://easyrdp.cn/")
        || url.starts_with("https://www.easyrdp.cn/");
    if !allowed {
        return Err(format!("URL 不在官网白名单内: {url}"));
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let verb: Vec<u16> = "open".encode_utf16().chain(std::iter::once(0)).collect();
        let target: Vec<u16> = url.encode_utf16().chain(std::iter::once(0)).collect();
        unsafe {
            let rc = ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL as i32,
            );
            if (rc as isize) <= 32 {
                return Err(format!("打开浏览器失败（代码 {}）", rc as isize));
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = url;
    }
    Ok(())
}

/// Tauri 2 应用入口：桌面（main.rs 薄入口）与 Android（tauri::mobile_entry_point）共用。
/// Android 适配迁移：逻辑主体从 main.rs 迁入本 lib（easyrdp_app_lib）。
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // R-20261119-002：关闭窗口时采样几何（CloseRequested 阶段窗口状态仍可读）
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                save_window_geometry_on_close(window);
            }
        })
        .setup(|app| {
            // setup 失败会把错误写进 exe 同目录 startup-error.txt（GUI 模式下
            // panic 对话框可能被吞，落盘文件便于用户截图反馈）。
            let result = (|| -> Result<(), Box<dyn std::error::Error>> {
                let dir = app.path().app_data_dir()?;
                std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
                // Android 密码加密密钥文件目录注入（secret::keyfile Android 回退，
                // R-Android-HOME）：app_data_dir（/data/data/<pkg>/files）作为密钥
                // 文件 base；Android 无 HOME 环境变量，必须在保存连接前注入。
                // 仅 Android 编译——Windows/Linux/macOS 桌面路径逻辑零改动。
                #[cfg(target_os = "android")]
                easyrdp_core::secret::set_app_data_dir(dir.clone());
                // P2-ANDROID（2026-12-03）：FreeRDP_ConfigPath 数据目录注入。
                // ffi.rs settings_apply 里 APPDATA 缺失时读 EASYRDP_DATA_DIR
                // （ohos NAPI 层 rdp_set_log_dir 同款注入点）；Android 无 NAPI 层，
                // 在 Tauri setup 注入 app_data_dir——否则 ConfigPath 落到编译期
                // CARGO_MANIFEST_DIR/target（设备上不存在/不可写），FreeRDP
                // 证书库（known_hosts）初始化失败 → 安全协商直接
                // ERRCONNECT_SECURITY_NEGO_CONNECT_FAILED 0x2000C。
                #[cfg(target_os = "android")]
                {
                    std::env::set_var("EASYRDP_DATA_DIR", &dir);
                    // P2-ANDROID 根因修复（2026-12-04 真机插桩实证）：
                    // freerdp_settings_new -> GetKnownPath(KNOWN_PATH_HOME)
                    // -> getenv("HOME")——Android app 进程无 HOME（adb shell
                    // 有，所以独立探针成功、app 失败），HomePath=NULL →
                    // settings_new NULL → freerdp_context_new 必失败
                    // （"freerdp_context_new 失败"）。注入 HOME=app 数据根。
                    std::env::set_var("HOME", &dir);
                    // R-20261211 文件剪贴下行：安卓无 USERPROFILE，落盘根改由
                    // EASYRDP_CLIP_DL_DIR 指定（ffi::clip_dl_root 优先读它）。
                    // 用 app_cache_dir（应用私有、无需存储权限），子目录 clipboard；
                    // 远端文件到达后由 session_clipboard_files_poll 回报名称/大小/目录。
                    if let Ok(cache) = app.path().app_cache_dir() {
                        let clip = cache.join("clipboard");
                        let _ = std::fs::create_dir_all(&clip);
                        std::env::set_var("EASYRDP_CLIP_DL_DIR", &clip);
                    }
                    easyrdp_rdp::debug_log(&format!(
                        "[android-init] EASYRDP_DATA_DIR={} HOME={}",
                        dir.display(),
                        dir.display()
                    ));
                }
                // 禁用现代指针输入（2026-11 输入无效排查）：Win10/11 触摸/
                // 精密触摸板场景下系统发 WM_POINTER* 而非旧版鼠标消息——
                // 原生远端窗口 WndProc 只处理旧版消息。进程级一次性调用。
                #[cfg(windows)]
                unsafe {
                    let rc = windows_sys::Win32::UI::Input::Pointer::EnableMouseInPointer(0);
                    let _ = rc;
                }
                let store = ConnectionStore::load(dir.join("connections.json"));
                app.manage(store);
                // F6-V2 Git 同步：登记 AppHandle 供落盘后自动同步触发
                app.state::<ConnectionStore>().set_sync_app(app.handle().clone());
                // F2-V2 R-20261118-014 团队模板库（templates.json 与连接存储同目录）
                app.manage(TemplateStore::load(dir.join("templates.json")));
                app.manage(session::ActiveSessions::default());
                // 在线更新（R-20261116-005）：启动自愈——清理旧版 .bak /
                // 完成上次被占用的延迟替换（updater.rs 替换策略兜底）。
                // 升级自动接力：self_heal 若完成延迟顶替（返回新版路径），本进程
                // 只是旧版拉起的接力实例 —— 分离启动新版后立即退出，不创建窗口、
                // 不闪旧界面，实现被占用场景零人工介入升级；spawn 失败则照常
                // 启动旧版（新版文件已就位，回滚保留）。
                if let Some(new_exe) = updater::self_heal() {
                    match updater::spawn_detached(&new_exe) {
                        Ok(()) => std::process::exit(0),
                        Err(_) => { /* 新版已落位但拉起失败：照常启动，等待用户操作 */ }
                    }
                }
                // R-20261116-014：延迟替换的新版在本进程启动时完成安装 →
                // 启动时后台静默刷新过期快捷方式（autoRefreshShortcuts 关则跳过）
                shortcuts::refresh_shortcuts_after_update(app.handle());
                // R-20261119-005 任务栏固定引导：登记显式 AUMID + 静默确保开始菜单快捷方式
                taskbar_pin::boot(app.handle());
                // R-20261119-002 窗口几何记忆：按上次关闭时的大小/位置/最大化状态打开
                apply_window_geometry(app.handle());
                // R-20261118-001 匿名启动遥测：后台线程异步上报一次（失败静默，
                // 不阻塞启动；携带官网下载票据 ticket.id 以建立归因关联）
                telemetry::boot(app.handle().clone());
                Ok(())
            })();
            if let Err(e) = result {
                let exe_dir = std::env::current_exe()
                    .ok()
                    .and_then(|p| p.parent().map(|p| p.to_path_buf()))
                    .unwrap_or_else(|| std::path::PathBuf::from("."));
                let _ = std::fs::write(exe_dir.join("startup-error.txt"), format!("setup failed: {e}"));
                return Err(e.into());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_connection,
            list_connections,
            list_groups,
            save_groups,
            update_connection_meta,
            delete_connection,
            import_rdp,
            export_connection,
            export_connections,
            import_connections,
            import_preview,
            import_commit,
            // ---- F2-V2 R-20261118-014 团队模板库 ----
            list_templates,
            save_template_from_connection,
            delete_template,
            template_export,
            template_import_preview,
            template_import_commit,
            export_dr_package,
            test_connection,
            session::session_start,
            feedback::submit,
            session::session_input,
            session::session_clipboard_set,
            // ---- 文件剪贴板（FILECLIP-20261117；poll 当前降级 engine_unsupported）----
            session::session_clipboard_files_send,
            session::session_clipboard_files_poll,
            session::session_stop,
            session::send_win_key,
            session::sync_keyboard_leds,
            session::session_pull_frame,
            session::session_pull_cursor,
            session::frontend_log,
            session::session_active_ids,
            session::set_gateway_otp,
            // ---- F4-V2 R-20261118-016 网关高可用：逐节点健康探测 ----
            gateway_health_check,
            // ---- F1-V2 R-20261118-013 会话快照预览 ----
            snapshot::get_snapshot,
            // ---- R-20261126-006 一键截图（webview 画布路径）----
            save_canvas_screenshot,
            settings::load_settings,
            settings::save_settings,
            get_window_geometry,
            // ---- R-20261119-003 tooltip 外链 + R-20261119-005 任务栏固定引导 ----
            open_manual_url,
            taskbar_pin::taskbar_pin_status,
            taskbar_pin::taskbar_pin_now,
            taskbar_pin::taskbar_pin_dismiss,
            // ---- F3-V1 R-20261118-010 多显示器优化 ----
            #[cfg(windows)]
            monitors::list_monitors,
            // ---- R-20261116-011 主题 / R-20261116-013 快捷方式（dev-ui-items）----
            settings::set_native_theme,
            shortcuts::create_shortcut,
            shortcuts::check_shortcut,
            // ---- R-20261116-014 手动刷新快捷方式 ----
            shortcuts::refresh_shortcuts,
            updater::check_update,
            updater::download_and_install,
            // ---- F6-V2 R-20261118-015 Git 同步 ----
            git_sync::git_sync_status,
            git_sync::git_sync_push,
            git_sync::git_sync_pull,
            // ---- Android 原生桥（biometric_confirm / mobile_share_take /
            //      mobile_fg_start / mobile_fg_stop；桌面端降级 not_wired）----
            mobile::biometric_confirm,
            mobile::mobile_share_take,
            mobile::mobile_fg_start,
            mobile::mobile_fg_stop,
            // ---- 网络类型原生权威判定（R-20261211-003 D5：WebView connection.type 不可靠）----
            mobile::mobile_net_type,
            // ---- 手机版后端命令（mobile_export.rs）----
            // 导入暂存 / 导出载荷 / 导出目录 / 桌面灾备包恢复 / 凭据读取
            mobile_export::mobile_import_stage,
            mobile_export::mobile_export_payload,
            mobile_export::mobile_export_dir,
            mobile_export::import_dr_package,
            mobile_export::mobile_credential_read
        ])
        .plugin(tauri_plugin_dialog::init())
        .run(tauri::generate_context!())
        .expect("EasyRDP 启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn conn(id: &str, pw: &str) -> SavedConnection {
        let mut profile = SessionProfile::default();
        // Schema 校验（R-20261118-009）要求 host 非空，夹具补齐
        profile.host = "10.0.0.1".into();
        profile.name = format!("conn-{id}");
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

    #[test]
    fn empty_password_keeps_original() {
        let mut existing = conn("c1", "old-secret");
        ConnectionStore::merge_password(&mut existing, String::new());
        assert_eq!(existing.password, "old-secret");
    }

    #[test]
    fn nonempty_password_overwrites() {
        let mut existing = conn("c1", "old-secret");
        ConnectionStore::merge_password(&mut existing, "new-pass".into());
        assert_eq!(existing.password, "new-pass");
    }

    /// 手机版高级区 SaveArgs 兼容：旧前端（不带三个新字段）→ 全 None（沿用已存值）；
    /// 新前端按契约 camelCase 提交 → 正确解析。
    #[test]
    fn save_args_advanced_fields_are_optional_camel_case() {
        let old: SaveArgs = serde_json::from_str(r#"{"name":"n","host":"h"}"#).unwrap();
        assert!(old.color_depth.is_none(), "旧前端不带 colorDepth");
        assert!(old.redirect_clipboard.is_none(), "旧前端不带 redirectClipboard");
        assert!(old.post_connect_command.is_none(), "旧前端不带 postConnectCommand");

        let new: SaveArgs = serde_json::from_str(
            r#"{"name":"n","host":"h","colorDepth":16,"redirectClipboard":false,
                "postConnectCommand":"  vim ~/notes.txt  "}"#,
        )
        .unwrap();
        assert_eq!(new.color_depth, Some(16));
        assert_eq!(new.redirect_clipboard, Some(false));
        assert_eq!(new.post_connect_command.as_deref(), Some("  vim ~/notes.txt  "));
    }

    /// SavedConnection 扩展字段（post_connect_command）向后兼容：旧 JSON 无该键
    /// 反序列化为空串；带该键 roundtrip 无损（灾备包/Git 同步跨版本可读）。
    #[test]
    fn saved_connection_post_connect_command_backward_compatible() {
        let old = r#"[{"id":"c1","profile":{"name":"n","host":"10.0.0.1"},"password":""}]"#;
        let back: Vec<SavedConnection> = serde_json::from_str(old).unwrap();
        assert_eq!(back[0].post_connect_command, "", "旧 JSON 缺键 = 空串");

        let mut c = conn("c2", "");
        c.post_connect_command = "start /b script.cmd".into();
        let json = serde_json::to_string(&c).unwrap();
        let again: SavedConnection = serde_json::from_str(&json).unwrap();
        assert_eq!(again.post_connect_command, "start /b script.cmd");
    }

    #[test]
    fn connection_view_never_has_password_and_reports_not_ready() {
        let c = conn("c1", "secret");
        let v = ConnectionView::from(&c);
        // ConnectionView 根本没有 password 字段；序列化后也不得出现
        let json = serde_json::to_string(&v).unwrap();
        assert!(!json.contains("secret"));
        assert!(!json.contains("password"));
        // native 引擎未编译 => false（native 构建下为 true，跳过该断言）
        if !easyrdp_rdp::native_ready() {
            assert!(!v.rdp_ready);
        }
    }

    /// 持久化文件中的密码必须是加密格式（Windows: dpapi:base64），且不含明文。
    /// 临时文件放在 CARGO_MANIFEST_DIR 内（沙箱限制子进程写 %TEMP%）。
    #[test]
    #[cfg(windows)]
    fn persisted_password_is_dpapi_encrypted() {
        use base64::Engine;
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("conn-store-{}.json", std::process::id()));
        let store = ConnectionStore::load(path.clone());

        let mut profile = SessionProfile::default();
        profile.host = "127.0.0.1".into();
        profile.name = "加密存储测试".into();
        let stored = easyrdp_core::secret::protect("s3cret-机密").unwrap();
        let view = store.upsert(SavedConnection {
            id: String::new(),
            profile,
            password: stored.clone(),
            group: String::new(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        });
        assert!(view.is_ok());

        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(raw.contains("dpapi:"), "持久化文件应含 dpapi: 前缀");
        assert!(!raw.contains("s3cret-机密"), "持久化文件不得含明文密码");

        // 从文件读回再解密，应得到原明文
        let back: Vec<SavedConnection> = serde_json::from_str(&raw).unwrap();
        assert_eq!(back.len(), 1);
        let plain = easyrdp_core::secret::unprotect(&back[0].password).unwrap();
        assert_eq!(plain, "s3cret-机密");

        // base64 编码合法（STANDARD 引擎可解码）
        let b64 = stored.strip_prefix("dpapi:").unwrap();
        base64::engine::general_purpose::STANDARD
            .decode(b64)
            .unwrap();

        let _ = std::fs::remove_file(&path);
    }

    /// 导入合并：id 冲突跳过、明文密码转加密格式；旧版 JSON（无 group 字段）兼容。
    /// 临时文件放在 CARGO_MANIFEST_DIR 内（沙箱限制子进程写 %TEMP%）。
    #[test]
    #[cfg(windows)]
    fn import_connections_merges_skips_conflicts_and_protects_passwords() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let in_path = dir.join(format!("import-in-{}.json", std::process::id()));
        let store_path = dir.join(format!("import-store-{}.json", std::process::id()));

        let mut existing = conn("conn-1", "keep-me");
        existing.group = "公司".into();
        let incoming = vec![
            existing,
            conn("conn-2", "plain-new"), // 新 id + 明文密码 -> 导入并加密
            SavedConnection {            // 旧版导出兼容：无 group 字段也能反序列化
                id: "conn-3".into(),
                profile: {
                    let mut p = SessionProfile::default();
                    p.host = "10.0.0.3".into();
                    p
                },
                password: String::new(),
                group: String::new(),
                favorite: false,
                fav_order: 0,
                group_id: String::new(),
                post_connect_command: String::new(),
            },
            conn("conn-1", "dup"), // id 冲突 -> 跳过
        ];
        // 用 serde 序列化时先去掉一条的 group 字段以模拟旧版格式
        let mut v = serde_json::to_value(&incoming).unwrap();
        v[2].as_object_mut().unwrap().remove("group");
        std::fs::write(&in_path, serde_json::to_vec(&v).unwrap()).unwrap();

        let store = ConnectionStore::load(store_path.clone());
        // 预置一条 conn-1 制造冲突
        let _ = store.upsert(SavedConnection {
            id: "conn-1".into(),
            profile: SessionProfile::default(),
            password: easyrdp_core::secret::protect("original").unwrap(),
            group: String::new(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        });

        let (added, skipped) = store.import_from_file(in_path.to_string_lossy().as_ref()).unwrap();
        // 两条 conn-1（首条与末条）都与预置连接冲突 -> 跳过 2；conn-2/conn-3 新增
        assert_eq!((added, skipped), (2, 2));

        let items = store.items.lock().unwrap();
        assert_eq!(items.len(), 3);
        // 冲突条目保持原密码，未被覆盖
        let c1 = items.iter().find(|x| x.id == "conn-1").unwrap();
        assert_eq!(easyrdp_core::secret::unprotect(&c1.password).unwrap(), "original");
        // 明文密码已转加密格式且可解回
        let c2 = items.iter().find(|x| x.id == "conn-2").unwrap();
        assert!(easyrdp_core::secret::is_protected_format(&c2.password));
        assert_eq!(easyrdp_core::secret::unprotect(&c2.password).unwrap(), "plain-new");
        let _ = std::fs::remove_file(&in_path);
        let _ = std::fs::remove_file(&store_path);
    }

    /// R-20261118-009：导入含坏条目的 JSON——硬错误条目被拒绝（逐条可读错误
    /// 带 JSON Pointer），其余条目正常导入（不全量失败）；未知字段仅警告放行。
    #[test]
    #[cfg(windows)]
    fn import_rejects_bad_entries_but_imports_good_ones() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let in_path = dir.join(format!("import-schema-{}.json", std::process::id()));
        let store_path = dir.join(format!("import-schema-store-{}.json", std::process::id()));

        let good = json!({
            "id": "good-1",
            "profile": { "name": "ok", "host": "10.0.0.9", "port": 3389 },
            "password": ""
        });
        let bad_missing_host = json!({
            "id": "bad-1",
            "profile": { "name": "no-host", "port": 3389 },
            "password": ""
        });
        let bad_port_string = json!({
            "id": "bad-2",
            "profile": { "name": "port-str", "host": "10.0.0.9", "port": "3389" },
            "password": ""
        });
        let warn_unknown = json!({
            "id": "warn-1",
            "profile": { "name": "warn", "host": "10.0.0.9", "legacyExtra": true },
            "password": ""
        });
        std::fs::write(
            &in_path,
            serde_json::to_vec(&json!([good, bad_missing_host, bad_port_string, warn_unknown])).unwrap(),
        )
        .unwrap();

        let store = ConnectionStore::load(store_path.clone());
        let result = store.import_from_file(in_path.to_string_lossy().as_ref());
        // 坏条目被拒：返回 Err 且错误逐条带 JSON Pointer
        let err = result.unwrap_err();
        assert!(err.contains("#/host") || err.contains("缺少必填字段: host"), "{err}");
        assert!(err.contains("#/port") && err.contains("类型错误"), "{err}");
        assert!(err.contains("bad-1") || err.contains("no-host"));
        assert!(err.contains("第 2 条") && err.contains("第 3 条"), "{err}");

        // 好条目（含未知字段警告条目）已入库
        let items = store.items.lock().unwrap();
        assert!(items.iter().any(|x| x.id == "good-1"));
        assert!(items.iter().any(|x| x.id == "warn-1"), "未知字段警告不应阻塞导入");
        assert!(!items.iter().any(|x| x.id == "bad-1" || x.id == "bad-2"));
        drop(items);
        let _ = std::fs::remove_file(&in_path);
        let _ = std::fs::remove_file(&store_path);
    }

    /// 导出文件是完整 connections.json 副本（条数一致、不含明文密码）。
    #[test]
    #[cfg(windows)]
    fn export_connections_writes_full_store_copy() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let out_path = dir.join(format!("export-out-{}.json", std::process::id()));
        let store = ConnectionStore::load(dir.join(format!("export-src-{}.json", std::process::id())));
        let mut p = SessionProfile::default();
        p.host = "10.1.1.1".into();
        p.name = "导出测试".into();
        let _ = store.upsert(SavedConnection {
            id: "conn-x".into(),
            profile: p,
            password: easyrdp_core::secret::protect("pw-导出").unwrap(),
            group: "客户A".into(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        });
        let n = store.export_to_file(out_path.to_string_lossy().as_ref()).unwrap();
        assert_eq!(n, 1);
        let raw = std::fs::read_to_string(&out_path).unwrap();
        let back: Vec<SavedConnection> = serde_json::from_str(&raw).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].group, "客户A");
        assert!(!raw.contains("pw-导出"));
        let _ = std::fs::remove_file(&out_path);
    }

    // -----------------------------------------------------------------
    // 发布门禁：网关凭据 DPAPI 加密存储
    // -----------------------------------------------------------------

    /// 存储层全链路：upsert（密文落盘）→ connections.json 无明文 →
    /// find() 解密回明文（session_start 运行时路径）。
    #[test]
    #[cfg(windows)]
    fn gateway_credentials_persist_encrypted_and_find_decrypts() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("gw-store-{}.json", std::process::id()));
        let store = ConnectionStore::load(path.clone());

        let mut profile = SessionProfile::default();
        profile.host = "10.0.0.5".into();
        profile.gateway = Some(GatewayConfig {
            hostname: "gw.example.com".into(),
            auth: GatewayAuth::Token,
            resource_id: "rdp-win01".into(),
            token: Some("plain-jwt-secret".into()),
            username: Some("zhangsan".into()),
            password: Some("plain-gw-pw".into()),
            ..GatewayConfig::default()
        });
        // 模拟 save_connection 落盘前保护（与命令内同一调用点）
        profile.gateway.as_mut().unwrap().protect_credentials().unwrap();
        store
            .upsert(SavedConnection { id: "gw-1".into(), profile, password: String::new(), group: String::new(), favorite: false, fav_order: 0, group_id: String::new(), post_connect_command: String::new() })
            .unwrap();

        // 1) 持久化文件不得含明文凭据
        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("plain-jwt-secret"), "落盘 JSON 不得含明文 token");
        assert!(!raw.contains("plain-gw-pw"), "落盘 JSON 不得含明文密码");
        assert!(raw.contains("dpapi:"), "网关凭据应为 dpapi: 密文形态");

        // 2) find()（session_start 路径）解密回明文
        let (p, _) = store.find("gw-1").unwrap();
        let gw = p.gateway.unwrap();
        assert_eq!(gw.token.as_deref(), Some("plain-jwt-secret"));
        assert_eq!(gw.username.as_deref(), Some("zhangsan"));
        assert_eq!(gw.password.as_deref(), Some("plain-gw-pw"));

        // 3) items 内部（存储态）保持密文
        let items = store.items.lock().unwrap();
        let stored = items.iter().find(|x| x.id == "gw-1").unwrap();
        let st = stored.profile.gateway.as_ref().unwrap();
        assert_ne!(st.token.as_deref(), Some("plain-jwt-secret"));
        assert_eq!(easyrdp_core::secret::unprotect(st.token.as_deref().unwrap()).unwrap(), "plain-jwt-secret");

        // 4) 回显视图（list 路径）不回传 token/password 明文
        let view = ConnectionView::from(stored);
        let vjson = serde_json::to_string(&view).unwrap();
        assert!(!vjson.contains("plain-jwt-secret"));
        assert!(!vjson.contains("plain-gw-pw"));
        let gwv = view.gateway.unwrap();
        assert!(gwv.has_token);
        assert_eq!(gwv.username, "zhangsan"); // username 解密回显（沿用 UX）

        let _ = std::fs::remove_file(&path);
    }

    /// 旧数据迁移：明文凭据的旧 connections.json 读取成功，重新保存后自动加密。
    #[test]
    #[cfg(windows)]
    fn gateway_legacy_plaintext_store_migrates_on_resave() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("gw-legacy-{}.json", std::process::id()));
        // 直接写入一份明文凭据的旧版存储
        let mut profile = SessionProfile::default();
        profile.host = "10.0.0.5".into();
        profile.gateway = Some(GatewayConfig {
            hostname: "gw.example.com".into(),
            auth: GatewayAuth::Token,
            token: Some("legacy-plain-jwt".into()),
            ..GatewayConfig::default()
        });
        let legacy = vec![SavedConnection { id: "gw-old".into(), profile, password: String::new(), group: String::new(), favorite: false, fav_order: 0, group_id: String::new(), post_connect_command: String::new() }];
        std::fs::write(&path, serde_json::to_string_pretty(&legacy).unwrap()).unwrap();

        // 旧文件加载（不迁移磁盘）→ find 可读
        let store = ConnectionStore::load(path.clone());
        let (p, _) = store.find("gw-old").unwrap();
        assert_eq!(p.gateway.as_ref().unwrap().token.as_deref(), Some("legacy-plain-jwt"));

        // 重新保存（protect → upsert）→ 磁盘变为密文
        let (mut p, _) = store.find("gw-old").unwrap();
        p.gateway.as_mut().unwrap().protect_credentials().unwrap();
        store.upsert(SavedConnection { id: "gw-old".into(), profile: p, password: String::new(), group: String::new(), favorite: false, fav_order: 0, group_id: String::new(), post_connect_command: String::new() }).unwrap();
        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("legacy-plain-jwt"), "重存后明文必须消失（迁移完成）");
        assert!(raw.contains("dpapi:"));

        let _ = std::fs::remove_file(&path);
    }

    // -----------------------------------------------------------------
    // F1-V1 收藏与分组增强（R-20261118-007）：元数据持久化 + 分组树校验
    // -----------------------------------------------------------------

    /// update_meta：收藏/排序/分组归属部分更新，None 字段保持原值并落盘。
    #[test]
    fn update_meta_sets_favorite_order_and_group() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("meta-store-{}.json", std::process::id()));
        let store = ConnectionStore::load(path.clone());
        let c = conn("m-1", "");
        store.upsert(c).unwrap();

        let v = store
            .update_meta("m-1", Some(true), Some(3), Some(5), Some("grp-a".into()))
            .unwrap();
        assert!(v.favorite && v.fav_order == 3 && v.order == 5 && v.group_id == "grp-a");

        // None = 保持原值
        let v2 = store.update_meta("m-1", None, Some(1), None, None).unwrap();
        assert!(v2.favorite, "favorite 保持");
        assert_eq!(v2.fav_order, 1);
        assert_eq!(v2.order, 5);
        assert_eq!(v2.group_id, "grp-a");

        // 落盘后重读仍在（serde default 之外的显式字段）
        let raw = std::fs::read_to_string(&path).unwrap();
        let back: Vec<SavedConnection> = serde_json::from_str(&raw).unwrap();
        assert!(back[0].favorite && back[0].fav_order == 1 && back[0].group_id == "grp-a");
        assert_eq!(back[0].profile.order, 5);
        let _ = std::fs::remove_file(&path);
    }

    /// replace_groups：合法树落盘 groups.json；成环树拒绝且不改变内存态。
    #[test]
    fn replace_groups_validates_and_persists() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("groups-store-{}.json", std::process::id()));
        let store = ConnectionStore::load(path.clone());

        let ok = vec![
            GroupNode { id: "a".into(), name: "公司".into(), color: Some("#EF4444".into()), ..GroupNode::default() },
            GroupNode { id: "b".into(), name: "研发".into(), parent: Some("a".into()), order: 1, ..GroupNode::default() },
        ];
        store.replace_groups(&ok).unwrap();
        assert_eq!(store.groups_snapshot().len(), 2);
        let raw = std::fs::read_to_string(path.with_file_name("groups.json")).unwrap();
        assert!(raw.contains("研发"));

        // 成环树 → 拒绝，内存态保持旧树
        let cycle = vec![
            GroupNode { id: "x".into(), name: "X".into(), parent: Some("y".into()), ..GroupNode::default() },
            GroupNode { id: "y".into(), name: "Y".into(), parent: Some("x".into()), ..GroupNode::default() },
        ];
        assert!(store.replace_groups(&cycle).is_err());
        assert_eq!(store.groups_snapshot().len(), 2);
        let _ = std::fs::remove_file(path.with_file_name("groups.json"));
        let _ = std::fs::remove_file(&path);
    }

    /// 旧 connections.json 兼容：无 favorite/fav_order/group_id 字段读取成功，
    /// 编辑保存（元数据全零值）继承原收藏标记不被清掉。
    #[test]
    fn old_json_compat_and_upsert_inherits_meta() {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(format!("compat-store-{}.json", std::process::id()));
        let legacy = r#"[{
            "id": "old-1",
            "profile": { "name": "旧连接", "host": "10.0.0.1", "order": 2 },
            "password": "",
            "group": "客户A",
            "favorite": true,
            "fav_order": 4
        }]"#;
        std::fs::write(&path, legacy).unwrap();
        let store = ConnectionStore::load(path.clone());
        let items = store.items.lock().unwrap();
        assert!(items[0].favorite && items[0].fav_order == 4);
        assert_eq!(items[0].profile.order, 2);
        assert!(items[0].group_id.is_empty());
        drop(items);

        // 编辑保存：不带任何元数据（全零值）→ 继承 favorite/fav_order/order
        let mut p = SessionProfile::default();
        p.host = "10.0.0.1".into();
        p.name = "旧连接".into();
        let _ = store.upsert(SavedConnection {
            id: "old-1".into(),
            profile: p,
            password: String::new(),
            group: "客户A".into(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        }).unwrap();
        let items = store.items.lock().unwrap();
        assert!(items[0].favorite, "编辑保存后收藏标记应继承");
        assert_eq!(items[0].fav_order, 4);
        assert_eq!(items[0].profile.order, 2);
        drop(items);
        let _ = std::fs::remove_file(&path);
    }

    /// ConnectionView 回显：group_id 解析出 group_color；未入树为 None。
    #[test]
    fn connection_view_resolves_group_color() {
        let groups = vec![
            GroupNode { id: "a".into(), name: "公司".into(), color: Some("#22c55e".into()), ..GroupNode::default() },
        ];
        let mut c = conn("v-1", "");
        c.group_id = "a".into();
        let v = ConnectionView::build(&c, &groups);
        assert_eq!(v.group_color.as_deref(), Some("#22c55e"));
        let mut c2 = conn("v-2", "");
        c2.group_id = "ghost".into();
        let v2 = ConnectionView::build(&c2, &groups);
        assert_eq!(v2.group_color, None);
    }

    // -----------------------------------------------------------------
    // R-20261118-008 批量导入与去重
    // -----------------------------------------------------------------

    use easyrdp_core::batch_import::{DedupStrategy, ImportCandidate, PlanAction};

    fn cand(host: &str, port: u16, name: &str, pw: Option<&str>) -> ImportCandidate {
        ImportCandidate {
            source: "f.rdp".into(),
            entry_index: 0,
            profile: SessionProfile {
                name: name.into(),
                host: host.into(),
                port,
                ..SessionProfile::default()
            },
            plaintext_password: pw.map(String::from),
        }
    }

    fn batch_store(tag: &str) -> ConnectionStore {
        let dir = PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/target/test-data"));
        std::fs::create_dir_all(&dir).unwrap();
        ConnectionStore::load(dir.join(format!("batch-{tag}-{}.json", std::process::id())))
    }

    /// 策略① 跳过重复：同键（大小写不敏感）候选被跳过，不新增。
    #[test]
    fn batch_merge_skip_strategy() {
        let store = batch_store("skip");
        let mut p = SessionProfile::default();
        p.host = "RDP.Corp.COM".into();
        p.port = 3389;
        p.name = "旧".into();
        store.upsert(SavedConnection {
            id: "old-1".into(),
            profile: p,
            password: String::new(),
            group: "公司".into(),
            favorite: true,
            fav_order: 1,
            group_id: String::new(),
            post_connect_command: String::new(),
        }).unwrap();
        let r = store.merge_batch(
            vec![(cand("rdp.corp.com", 3389, "新", None), String::new())],
            DedupStrategy::Skip,
        );
        assert_eq!((r.added, r.skipped, r.overwritten), (0, 1, 0));
        let items = store.items.lock().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].group, "公司", "跳过不触碰现有连接");
        drop(items);
        let _ = std::fs::remove_file(store.path.clone());
    }

    /// 策略② 覆盖重复：新 profile 替换旧数据，保留分组/收藏/id；
    /// 候选带明文密码时经 DPAPI 加密存储。
    #[test]
    #[cfg(windows)]
    fn batch_merge_overwrite_strategy_preserves_meta_and_encrypts_password() {
        let store = batch_store("overwrite");
        let mut p = SessionProfile::default();
        p.host = "10.0.0.9".into();
        p.name = "旧".into();
        store.upsert(SavedConnection {
            id: "old-1".into(),
            profile: p,
            password: String::new(),
            group: "公司".into(),
            favorite: true,
            fav_order: 7,
            group_id: "grp-a".into(),
            post_connect_command: String::new(),
        }).unwrap();
        let r = store.merge_batch(
            vec![(cand("10.0.0.9", 3389, "新名", Some("plain-import-pw")), "ignored".into())],
            DedupStrategy::Overwrite,
        );
        assert_eq!((r.added, r.skipped, r.overwritten), (0, 0, 1));
        let items = store.items.lock().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "old-1", "覆盖保留 id");
        assert_eq!(items[0].profile.name, "旧", "覆盖保留原显示名");
        assert_eq!(items[0].group, "公司", "覆盖保留分组");
        assert!(items[0].favorite && items[0].fav_order == 7, "覆盖保留收藏");
        assert_eq!(items[0].group_id, "grp-a");
        assert!(easyrdp_core::secret::is_protected_format(&items[0].password), "导入明文密码须 DPAPI 加密");
        assert_eq!(easyrdp_core::secret::unprotect(&items[0].password).unwrap(), "plain-import-pw");
        drop(items);
        let _ = std::fs::remove_file(store.path.clone());
    }

    /// 策略③ 两者保留：重名自动加 "(2)" 后缀，新连接使用向导指定分组。
    #[test]
    fn batch_merge_keep_both_strategy() {
        let store = batch_store("keepboth");
        let mut p = SessionProfile::default();
        p.host = "h1".into();
        p.name = "同名".into();
        store.upsert(SavedConnection {
            id: "old-1".into(),
            profile: p,
            password: String::new(),
            group: String::new(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        }).unwrap();
        let r = store.merge_batch(
            vec![(cand("H1", 3389, "同名", None), "grp-imp".into())],
            DedupStrategy::KeepBoth,
        );
        assert_eq!(r.added, 1);
        let items = store.items.lock().unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[1].profile.name, "同名 (2)", "重名自动加后缀");
        assert_eq!(items[1].group_id, "grp-imp", "新连接采用向导指定分组树节点");
        drop(items);
        let _ = std::fs::remove_file(store.path.clone());
    }

    /// 计划动作透传：非重复键恒 Add（三分支一致）。
    #[test]
    fn batch_plan_non_duplicate_is_add() {
        let existing = vec![SessionProfile { host: "a".into(), ..Default::default() }];
        let inc = cand("b", 3390, "x", None);
        for s in [DedupStrategy::Skip, DedupStrategy::Overwrite, DedupStrategy::KeepBoth] {
            assert_eq!(
                easyrdp_core::batch_import::plan_merge(&existing, std::slice::from_ref(&inc), s),
                vec![PlanAction::Add],
                "{s:?}"
            );
        }
    }

    // -------------------------------------------------------------
    // F2-V2 R-20261118-014 团队模板库
    // -------------------------------------------------------------

    fn tpl_store(tag: &str) -> TemplateStore {
        let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("test-tmp");
        std::fs::create_dir_all(&dir).unwrap();
        TemplateStore::load(dir.join(format!("tpl-{tag}-{}.json", std::process::id())))
    }

    fn clean_tpl(host: &str, name: &str) -> easyrdp_core::template::TemplateProfile {
        let p = SessionProfile {
            name: name.into(),
            host: host.into(),
            ..SessionProfile::default()
        };
        easyrdp_core::template::TemplateProfile::from_session(&p, name, "描述", vec!["ops".into()])
    }

    /// 模板持久化：save 后重开文件条目保留（templates.json 落盘回读）。
    #[test]
    fn template_store_persists_and_reloads() {
        let path;
        {
            let s = tpl_store("persist");
            path = s.path.clone();
            s.items.lock().unwrap().push(clean_tpl("10.0.0.5", "办公机"));
            s.persist().unwrap();
        }
        let s2 = TemplateStore::load(path.clone());
        let items = s2.items.lock().unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].meta.name, "办公机");
        assert_eq!(items[0].profile.host, "10.0.0.5");
        assert!(items[0].is_credential_free(), "模板库条目必须无凭据");
        drop(items);
        let _ = std::fs::remove_file(path);
    }

    /// 模板包导出→导入回环：从连接存模板（凭据剥离）→ 导出 → 导入按 id 去重。
    #[test]
    fn template_export_import_roundtrip_and_dedup() {
        let store = batch_store("tpl-src");
        let mut p = SessionProfile::default();
        p.host = "rdp.corp.com".into();
        p.name = "源连接".into();
        p.username = "alice".into();
        store.upsert(SavedConnection {
            id: "c-src".into(),
            profile: p.clone(),
            password: String::new(),
            group: String::new(),
            favorite: false,
            fav_order: 0,
            group_id: String::new(),
            post_connect_command: String::new(),
        })
        .unwrap();

        // 模拟 save_template_from_connection 核心：凭据剥离入库
        let templates = tpl_store("roundtrip");
        let t = easyrdp_core::template::TemplateProfile::from_session(
            &p, "", "来自源连接", vec!["团队A".into()],
        );
        templates.items.lock().unwrap().push(t.clone());
        templates.persist().unwrap();

        // 导出（单模板 .erdp-template）
        let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("test-tmp");
        let pkg = dir.join(format!("tpl-pkg-{}.json", std::process::id()));
        let text = easyrdp_core::template::export_single(
            &templates.items.lock().unwrap()[0],
        )
        .unwrap();
        std::fs::write(&pkg, &text).unwrap();

        // 导入预览：重复标注（同 id 已在库）
        let preview_text = std::fs::read_to_string(&pkg).unwrap();
        let parsed = easyrdp_core::template::parse_package(&preview_text).unwrap();
        assert_eq!(parsed.templates.len(), 1);
        assert!(parsed.rejected.is_empty());
        let dup = parsed
            .templates
            .iter()
            .any(|t| templates.items.lock().unwrap().iter().any(|e| e.meta.id == t.meta.id));
        assert!(dup, "同 id 模板应标注为重复");

        // 提交导入（全选）：去重 → 全部跳过，0 新增
        let items = templates.items.lock().unwrap();
        let (add, dupn) = easyrdp_core::template::partition_duplicates(
            &items,
            &parsed.templates,
        );
        drop(items);
        assert_eq!((add.len(), dupn.len()), (0, 1), "重复模板按 id 跳过");

        // 换 id 后可再次导入为新增
        let mut t2 = parsed.templates[0].clone();
        t2.meta.id = format!("{}-b", t2.meta.id);
        let items = templates.items.lock().unwrap();
        let (add, _) = easyrdp_core::template::partition_duplicates(&items, &[t2]);
        drop(items);
        assert_eq!(add.len(), 1);

        // 模板视图不含凭据字段，含使用统计
        let view = TemplateView::build(&templates.items.lock().unwrap()[0], 1);
        let vjson = serde_json::to_string(&view).unwrap();
        assert!(!vjson.contains("password"));
        assert_eq!(view.usage, 1);
        assert!(view.gateway.is_none(), "模板视图网关为 None（干净直连模板）");

        let _ = std::fs::remove_file(store.path.clone());
        let _ = std::fs::remove_file(templates.path.clone());
        let _ = std::fs::remove_file(pkg);
    }

    /// 导入门禁：含凭据的模板包被拒（sha256/schema/凭据三层校验在 core 已覆盖，
    /// 此处验证存储层入库前的 credential-free 自检语义）。
    #[test]
    fn template_store_rejects_credential_templates_on_import() {
        let mut p = SessionProfile::default();
        p.host = "10.0.0.9".into();
        p.name = "脏模板".into();
        p.gateway = Some(easyrdp_core::profile::GatewayConfig {
            hostname: "gw".into(),
            auth: easyrdp_core::profile::GatewayAuth::Token,
            token: Some("jwt".into()),
            ..easyrdp_core::profile::GatewayConfig::default()
        });
        let t = easyrdp_core::template::TemplateProfile {
            meta: easyrdp_core::template::TemplateMeta {
                id: "tpl-dirty".into(),
                name: "脏模板".into(),
                ..easyrdp_core::template::TemplateMeta::default()
            },
            profile: p,
        };
        let err = easyrdp_core::template::export_single(&t).unwrap_err();
        assert!(err.contains("拒绝导出"), "{err}");
        assert!(!t.is_credential_free());
    }
}