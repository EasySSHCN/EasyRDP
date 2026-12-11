//! 端到端集成测试（F4 网关接入，v0.3.7）：
//! 本地起 gateway（axum + 真实 TCP echo 后端）→ 客户端桥接模块
//! （easyrdp-rdp::gateway_bridge，与 GUI 同一条代码路径）连它 →
//! 经桥写入 TCP 的字节应原样回读（WS Binary 帧透传 + 双向泵字节流一致）。
//!
//! 链路：TCP client → 127.0.0.1:bridge_port（客户端回环桥）
//!   → ws://127.0.0.1:gw_port/tunnel/echo（Bearer JWT，auth_guard 校验）
//!   → gateway pump_ws_to_tcp → echo 后端 TCP → pump_tcp_to_ws → 原路返回。

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    use crate::auth::AuthState;
    use crate::resources::ResourceRegistry;
    use crate::{tunnel, AppState};

    /// 启动 echo 后端（读到什么回什么），返回监听地址。
    async fn spawn_echo_backend() -> std::net::SocketAddr {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            loop {
                if let Ok((mut sock, _)) = listener.accept().await {
                    tokio::spawn(async move {
                        let mut buf = [0u8; 4096];
                        loop {
                            match sock.read(&mut buf).await {
                                Ok(0) | Err(_) => break,
                                Ok(n) => {
                                    if sock.write_all(&buf[..n]).await.is_err() {
                                        break;
                                    }
                                }
                            }
                        }
                    });
                }
            }
        });
        addr
    }

    /// e2e 专用宽松策略：`*` × `*` × connect/list 全 allow
    /// （默认矩阵 deny by default 会拒绝测试用户的 connect）。
    fn permissive_policy() -> crate::policy::PolicyHandle {
        let pc = crate::policy::PolicyConfig {
            rules: vec![
                crate::policy::PolicyRuleConfig {
                    resource: "*".into(),
                    role: "*".into(),
                    action: "connect".into(),
                    decision: "allow".into(),
                },
                crate::policy::PolicyRuleConfig {
                    resource: "*".into(),
                    role: "*".into(),
                    action: "list".into(),
                    decision: "allow".into(),
                },
            ],
        };
        crate::policy::PolicyHandle::from_matrix(
            crate::policy::PolicyMatrix::from_config(&pc).expect("compile permissive matrix"),
        )
    }

    /// 启动 axum gateway（auth + tunnel + agent 路由）在 127.0.0.1 临时端口，
    /// 返回 (监听地址, AppState)——state 供测试直接签发 JWT/AgentToken。
    /// agent_cfg 由调用方给定（agent 回环用例开启 enabled，其余默认关闭）。
    async fn spawn_gateway_cfg(
        registry: ResourceRegistry,
        agent_cfg: crate::config::AgentConfig,
    ) -> (std::net::SocketAddr, Arc<AppState>) {
        let state = Arc::new(AppState {
            auth: AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL),
            audit: crate::audit::AuditLog::new(64),
            resources: registry,
            admin_key: None,
            policy: permissive_policy(),
            totp_secrets: Default::default(),
            oidc: None,
            agent_registry: crate::agent::AgentRegistry::new(),
            agent_cfg,
            agent_sessions: crate::agent::SessionIdAllocator::new(),
            revocation: crate::revocation::RevokeBlacklist::new(),
        });
        let app = axum::Router::new()
            .merge(crate::auth::router(Arc::clone(&state)))
            .merge(tunnel::router(Arc::clone(&state)))
            .merge(crate::agent::router(Arc::clone(&state)))
            .with_state(Arc::clone(&state));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            axum::serve(
                listener,
                app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
            )
            .await
            .expect("gateway serve");
        });
        (addr, state)
    }

    /// 缺省 agent 配置（通道关闭）的既有入口。
    async fn spawn_gateway(registry: ResourceRegistry) -> (std::net::SocketAddr, Arc<AppState>) {
        spawn_gateway_cfg(registry, Default::default()).await
    }

    /// 端到端：桥接模块经 gateway 隧道转发 TCP echo，字节流必须一致。
    #[tokio::test]
    async fn tunnel_echo_end_to_end_via_client_bridge() {
        // 1) echo 后端（模拟内网 RDP 主机的字节层）
        let backend = spawn_echo_backend().await;

        // 2) gateway：注册资源 "echo" -> backend，启动 axum 服务
        let registry = ResourceRegistry::default();
        registry.register("echo", backend.to_string());
        let (gw_addr, state) = spawn_gateway(registry).await;

        // 3) 签发短期 JWT（网关占位登录的真实产物）
        let token = state.auth.issue_token("alice", &["user"]).expect("issue token");

        // 4) 客户端桥接模块（与 GUI connect 同一入口，async start_bridge）
        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: gw_addr.ip().to_string(),
            port: gw_addr.port(),
            use_tls: false, // 测试用明文 ws
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "echo".into(),
            token: Some(token),
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .expect("bridge spawn");

        // 5) TCP 客户端连回环桥 → 写入 → 回读校验字节流一致
        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .expect("connect bridge");
        // 覆盖多帧场景：16KiB（桥泵帧切分阈值）+ 二进制任意字节（含 0x00/0xFF）
        let pattern: Vec<u8> = (0..48 * 1024u32).map(|i| (i % 251) as u8).collect();
        sock.write_all(&pattern).await.expect("write pattern");

        let mut got = vec![0u8; pattern.len()];
        sock.read_exact(&mut got).await.expect("read echo");
        assert_eq!(got, pattern, "经网关 WS 隧道回读的字节流必须与写入一致");

        // 6) 半关闭：echo EOF 后泵收尾链不挂起
        sock.shutdown().await.expect("shutdown");

        drop(bridge); // 关停回环桥
    }

    /// 反向流：后端先推数据（服务端主动包）经隧道到达客户端。
    #[tokio::test]
    async fn tunnel_backend_push_reaches_client() {
        // 后端：accept 后主动推一段服务端横幅
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let backend_addr = listener.local_addr().unwrap();
        let banner = b"RDP-SERVER-BANNER-0x03\x00\xff".to_vec();
        let expected = banner.clone();
        tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            sock.write_all(&banner).await.unwrap();
            // 保持连接直到客户端关闭（读到 EOF）
            let mut sink = [0u8; 64];
            let _ =
                tokio::time::timeout(std::time::Duration::from_secs(5), sock.read(&mut sink)).await;
        });

        let registry = ResourceRegistry::default();
        registry.register("push", backend_addr.to_string());
        let (gw_addr, state) = spawn_gateway(registry).await;
        let token = state.auth.issue_token("bob", &["user"]).unwrap();

        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: gw_addr.ip().to_string(),
            port: gw_addr.port(),
            use_tls: false,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "push".into(),
            token: Some(token),
            ..Default::default()
        };
        let bridge =
            easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend_addr.port())
                .await
                .unwrap();

        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .unwrap();
        // 客户端读到横幅（read_exact 长度 = banner 长度）
        let mut buf = vec![0u8; expected.len()];
        tokio::time::timeout(std::time::Duration::from_secs(5), sock.read_exact(&mut buf))
            .await
            .expect("receive banner within 5s")
            .expect("read banner");
        assert_eq!(buf, expected, "后端主动推送必须原样到达客户端");
        drop(sock);
        drop(bridge);
    }

    /// 无效 token：网关 auth_guard 401 → WS 升级失败 → 桥连接报错（TCP 直接断开）。
    #[tokio::test]
    async fn tunnel_rejects_bad_token() {
        let backend = spawn_echo_backend().await;
        let registry = ResourceRegistry::default();
        registry.register("secure", backend.to_string());
        let (gw_addr, _state) = spawn_gateway(registry).await;

        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: gw_addr.ip().to_string(),
            port: gw_addr.port(),
            use_tls: false,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "secure".into(),
            token: Some("invalid-jwt".into()),
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .unwrap();
        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .unwrap();
        // 写入后等对端关闭（WS 401 → 桥放弃 → TCP FIN）；读到 0/错误即预期
        sock.write_all(b"probe").await.unwrap();
        let mut buf = [0u8; 16];
        let result =
            tokio::time::timeout(std::time::Duration::from_secs(5), sock.read(&mut buf)).await;
        match result {
            Ok(Ok(0)) | Ok(Err(_)) | Err(_) => {} // 连接被断开 = 预期
            Ok(Ok(n)) => panic!("无效 token 不应收到回显数据 (收到 {n} 字节)"),
        }
        drop(bridge);
    }

    // -----------------------------------------------------------------
    // F4-V1（R-20261118-012）：wss 回环集成测试
    // -----------------------------------------------------------------

    /// 运行时生成自签证书（SAN=localhost，rcgen，零外部依赖），
    /// 直接返回 (cert PEM, key PEM)。不落盘：早期用 `temp_dir()+纳秒时间戳`
    /// 写临时文件，Windows SystemTime 粒度粗（约毫秒级），两个 wss 测试并行
    /// 启动会得到相同目录名，后写的测试用另一对密钥覆盖同一目录，
    /// 先启动的加载方读到「A 的证书 + B 的私钥」→ InconsistentKeys(KeyMismatch)。
    /// axum-server 0.7 的 RustlsConfig::from_pem 支持内存 PEM，直接绕开文件竞态。
    fn self_signed_cert_pem() -> (String, String) {
        let ck = rcgen::generate_simple_self_signed(vec!["localhost".to_string()])
            .expect("generate self-signed cert");
        (ck.cert.pem(), ck.key_pair.serialize_pem())
    }

    /// 启动 HTTPS/WSS gateway（axum-server rustls，自签证书）。
    /// 端口策略：先 tokio 绑 :0 取端口再释放，然后 axum-server 绑同端口
    /// （本机回环 TOCTOU 窗口极小，测试可接受）。
    async fn spawn_gateway_tls(registry: ResourceRegistry, cert_pem: &str, key_pem: &str) -> std::net::SocketAddr {
        let state = Arc::new(AppState {
            auth: AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL),
            audit: crate::audit::AuditLog::new(64),
            resources: registry,
            admin_key: None,
            policy: permissive_policy(),
            totp_secrets: Default::default(),
            oidc: None,
            agent_registry: crate::agent::AgentRegistry::new(),
            agent_cfg: Default::default(),
            agent_sessions: crate::agent::SessionIdAllocator::new(),
            revocation: crate::revocation::RevokeBlacklist::new(),
        });
        let app = axum::Router::new()
            .merge(crate::auth::router(Arc::clone(&state)))
            .merge(tunnel::router(Arc::clone(&state)))
            .merge(crate::agent::router(Arc::clone(&state)))
            .with_state(Arc::clone(&state));
        let probe = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = probe.local_addr().unwrap();
        drop(probe);
        let tls_cfg =
            axum_server::tls_rustls::RustlsConfig::from_pem(
                cert_pem.as_bytes().to_vec(),
                key_pem.as_bytes().to_vec(),
            )
            .await
            .expect("load tls config");
        tokio::spawn(async move {
            axum_server::bind_rustls(addr, tls_cfg)
                .serve(app.into_make_service_with_connect_info::<std::net::SocketAddr>())
                .await
                .expect("gateway https serve");
        });
        addr
    }

    /// wss 回环：自签证书 HTTPS gateway + 客户端桥（use_tls + allow_self_signed），
    /// 全链路 TLS 隧道 echo 字节一致。
    #[tokio::test]
    async fn wss_tunnel_echo_end_to_end_with_self_signed_cert() {
        let backend = spawn_echo_backend().await;
        let registry = ResourceRegistry::default();
        registry.register("echo", backend.to_string());
        let (cert, key) = self_signed_cert_pem();
        let gw_addr = spawn_gateway_tls(registry, &cert, &key).await;

        // 客户端桥：wss://localhost:<port>/tunnel/echo，allow_self_signed=true
        // （自签证书需客户端 UI 明示勾选放行；默认 false 时 SChannel 会拒绝）
        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: "localhost".into(), // 证书 SAN=localhost
            port: gw_addr.port(),
            use_tls: true,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "echo".into(),
            token: Some(
                AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL)
                    .issue_token("alice", &["user"])
                    .unwrap(),
            ),
            allow_self_signed: true,
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .expect("wss bridge spawn");

        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .expect("connect bridge");
        let pattern: Vec<u8> = (0..48 * 1024u32).map(|i| (i % 251) as u8).collect();
        sock.write_all(&pattern).await.expect("write pattern");
        let mut got = vec![0u8; pattern.len()];
        tokio::time::timeout(std::time::Duration::from_secs(10), sock.read_exact(&mut got))
            .await
            .expect("wss echo within 10s")
            .expect("read echo");
        assert_eq!(got, pattern, "wss 隧道回读字节流必须与写入一致");
        drop(sock);
        drop(bridge);
    }

    /// allow_self_signed=false（默认）：自签证书应被客户端证书校验拒绝。
    /// 预检（本测试用登录端点不触发——Token 直用，TLS 握手发生在 WS 连接期，
    /// 故以桥回环连接失败/无回显断言）。
    #[tokio::test]
    async fn wss_rejects_self_signed_when_validation_enabled() {
        let backend = spawn_echo_backend().await;
        let registry = ResourceRegistry::default();
        registry.register("echo", backend.to_string());
        let (cert, key) = self_signed_cert_pem();
        let gw_addr = spawn_gateway_tls(registry, &cert, &key).await;

        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: "localhost".into(),
            port: gw_addr.port(),
            use_tls: true,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "echo".into(),
            token: Some(
                AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL)
                    .issue_token("alice", &["user"])
                    .unwrap(),
            ),
            allow_self_signed: false,
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .expect("bridge spawn succeeds (pre-flight token only)");
        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .unwrap();
        sock.write_all(b"probe").await.unwrap();
        let mut buf = [0u8; 16];
        let result =
            tokio::time::timeout(std::time::Duration::from_secs(10), sock.read(&mut buf)).await;
        match result {
            Ok(Ok(0)) | Ok(Err(_)) | Err(_) => {} // TLS 校验失败断开 = 预期
            Ok(Ok(n)) => panic!("自签证书在严格校验下不应回显数据 (收到 {n} 字节)"),
        }
        drop(sock);
        drop(bridge);
    }

    // -----------------------------------------------------------------
    // R-20261203-002 网关证书 TOFU 指纹固定：首采落盘 → 严格比对 →
    // 换证书拒绝（rustls 回环，自签 fixture 复用上方 wss 基建）
    // -----------------------------------------------------------------

    /// TOFU 闭环：① 首连（自签 + allow_self_signed，无指纹）成功 → 学习表
    /// 采集到 `SHA256:<base64 nopad>` 指纹（43 字符 nopad）；② 把采集指纹
    /// 作为已存记录 + allow_self_signed=false 再连 → 只做指纹比对、通过
    /// （已固定指纹下自签也放行——allow_self_signed 不再需要）。
    #[tokio::test]
    async fn tofu_first_connection_learns_then_pinned_connection_matches() {
        let backend = spawn_echo_backend().await;
        let registry = ResourceRegistry::default();
        registry.register("echo", backend.to_string());
        let (cert, key) = self_signed_cert_pem();
        let gw_addr = spawn_gateway_tls(registry, &cert, &key).await;
        let label = format!("localhost:{}", gw_addr.port());
        let token = AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL)
            .issue_token("alice", &["user"])
            .unwrap();

        // ① 首连采集（首采放行路径）
        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: "localhost".into(),
            port: gw_addr.port(),
            use_tls: true,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "echo".into(),
            token: Some(token.clone()),
            allow_self_signed: true,
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .expect("first bridge spawn");
        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .expect("connect first bridge");
        sock.write_all(b"tofu-learn").await.unwrap();
        let mut buf = [0u8; 10];
        tokio::time::timeout(std::time::Duration::from_secs(10), sock.read_exact(&mut buf))
            .await
            .expect("echo within 10s")
            .expect("read echo");
        assert_eq!(&buf, b"tofu-learn");
        drop(sock);
        drop(bridge);

        let fp = easyrdp_rdp::gateway_bridge::take_learned_fingerprint(&label)
            .expect("首连成功后必须采集到指纹");
        assert!(fp.starts_with("SHA256:"), "{fp}");
        assert_eq!(fp.len(), 7 + 43, "SHA-256 base64 nopad 展示格式: {fp}");

        // ② 已存指纹严格比对（allow_self_signed=false：指纹是唯一信任判据）
        let gw2 = easyrdp_core::profile::GatewayConfig {
            hostname: "localhost".into(),
            port: gw_addr.port(),
            use_tls: true,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "echo".into(),
            token: Some(token),
            allow_self_signed: false,
            stored_fingerprint: Some(fp),
            ..Default::default()
        };
        let bridge2 =
            easyrdp_rdp::gateway_bridge::start_bridge(&gw2, "127.0.0.1", backend.port())
                .await
                .expect("pinned bridge spawn");
        let mut sock2 = tokio::net::TcpStream::connect(("127.0.0.1", bridge2.local_port()))
            .await
            .expect("connect pinned bridge");
        let pattern: Vec<u8> = (0..32 * 1024u32).map(|i| (i % 253) as u8).collect();
        sock2.write_all(&pattern).await.expect("write pattern");
        let mut got = vec![0u8; pattern.len()];
        tokio::time::timeout(std::time::Duration::from_secs(10), sock2.read_exact(&mut got))
            .await
            .expect("pinned echo within 10s")
            .expect("read pinned echo");
        assert_eq!(got, pattern, "已固定指纹连接必须全链路可用");
        drop(sock2);
        drop(bridge2);
    }

    /// TOFU 拒连：已存指纹与证书不符（模拟中间人换证书）→ 隧道期 TLS 握手
    /// HOST_MISMATCH 拒绝 → 桥回环 TCP 无回显断开。
    #[tokio::test]
    async fn tofu_pin_mismatch_rejects_tunnel_connection() {
        let backend = spawn_echo_backend().await;
        let registry = ResourceRegistry::default();
        registry.register("echo", backend.to_string());
        let (cert, key) = self_signed_cert_pem();
        let gw_addr = spawn_gateway_tls(registry, &cert, &key).await;
        // 篡改一位的指纹（保持合法 base64 字符形态）
        let mut bad = format!("SHA256:{}", "A".repeat(43)).into_bytes();
        bad[7] = b'B';
        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: "localhost".into(),
            port: gw_addr.port(),
            use_tls: true,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "echo".into(),
            token: Some(
                AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL)
                    .issue_token("alice", &["user"])
                    .unwrap(),
            ),
            allow_self_signed: false,
            stored_fingerprint: Some(String::from_utf8(bad).unwrap()),
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .expect("bridge spawn succeeds (Token 直用无网络预检)");
        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .unwrap();
        sock.write_all(b"probe").await.unwrap();
        let mut buf = [0u8; 16];
        let result =
            tokio::time::timeout(std::time::Duration::from_secs(10), sock.read(&mut buf)).await;
        match result {
            Ok(Ok(0)) | Ok(Err(_)) | Err(_) => {} // HOST_MISMATCH 拒连断开 = 预期
            Ok(Ok(n)) => panic!("指纹不符（中间人换证书）不应回显数据 (收到 {n} 字节)"),
        }
        drop(sock);
        drop(bridge);
    }

    /// TOFU 快速失败：登录（https）阶段指纹即不符 → start_bridge 认证预检
    /// 直接返回 Err 且错误串含 HOST_MISMATCH（不经隧道阶段）。
    #[tokio::test]
    async fn tofu_login_https_pin_mismatch_fails_fast() {
        let registry = ResourceRegistry::default();
        let (cert, key) = self_signed_cert_pem();
        let gw_addr = spawn_gateway_tls(registry, &cert, &key).await;
        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: "localhost".into(),
            port: gw_addr.port(),
            use_tls: true,
            auth: easyrdp_core::profile::GatewayAuth::UserPassword,
            username: Some("alice".into()),
            password: Some("pw".into()),
            resource_id: "echo".into(),
            allow_self_signed: false,
            // 错误指纹：登录 TLS 握手期即拒绝
            stored_fingerprint: Some(format!("SHA256:{}", "Z".repeat(43))),
            ..Default::default()
        };
        let err = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", 3389)
            .await
            .expect_err("登录期指纹不符必须快速失败");
        assert!(err.contains("HOST_MISMATCH"), "错误串必须可识别: {err}");
    }

    /// OTP 二次认证（HTTP 层）：配置 totp_secret 的用户，缺 mfa_code 得
    /// 401 "otp_required"；带正确码 → 200 换到 JWT。
    #[tokio::test]
    async fn login_otp_required_then_success_with_code() {
        use axum::http::Request;
        use tower::ServiceExt; // oneshot

        let secret = "JBSWY3DPEHPK3PXP";
        let state = Arc::new(AppState {
            auth: AuthState::new("e2e-test-secret", crate::auth::DEFAULT_TOKEN_TTL),
            audit: crate::audit::AuditLog::new(64),
            resources: ResourceRegistry::default(),
            admin_key: None,
            policy: permissive_policy(),
            totp_secrets: {
                let mut m = std::collections::BTreeMap::new();
                m.insert("alice".to_string(), secret.to_string());
                m
            },
            oidc: None,
            agent_registry: crate::agent::AgentRegistry::new(),
            agent_cfg: Default::default(),
            agent_sessions: crate::agent::SessionIdAllocator::new(),
            revocation: crate::revocation::RevokeBlacklist::new(),
        });
        let app = axum::Router::new()
            .merge(crate::auth::router(Arc::clone(&state)))
            .with_state(Arc::clone(&state));

        // 1) 缺 OTP → 401 body 含 otp_required
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/auth/login")
                    .header("content-type", "application/json")
                    .body(r#"{"oidc_code":"alice"}"#.to_string())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), axum::http::StatusCode::UNAUTHORIZED);
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        assert!(String::from_utf8_lossy(&body).contains("otp_required"));

        // 2) 错误码 → 401 otp_required
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/auth/login")
                    .header("content-type", "application/json")
                    .body(r#"{"oidc_code":"alice","mfa_code":"000000"}"#.to_string())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), axum::http::StatusCode::UNAUTHORIZED);

        // 3) 正确 TOTP 码 → 200 + token
        let code = crate::auth::totp_code_at(secret, std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH).unwrap().as_secs()).unwrap();
        let resp = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/auth/login")
                    .header("content-type", "application/json")
                    .body(format!(r#"{{"oidc_code":"alice","mfa_code":"{code}"}}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), axum::http::StatusCode::OK);
    }

    // -----------------------------------------------------------------
    // P2（R-20261122-006）：agent 反向隧道全链路回环
    // -----------------------------------------------------------------

    /// 假 Agent：tokio-tungstenite 客户端连 GET /agent/connect（Bearer AgentToken），
    /// 循环解码 agent-wire/1 帧：DIAL→OPEN_OK、DATA→原样回显、PING→由网关处理
    /// （网关侧 dispatch 已回 PONG，假 Agent 不重复处理）、CLOSE→忽略。
    async fn spawn_fake_agent(
        gw_addr: std::net::SocketAddr,
        resource_id: &str,
        agent_token: &str,
    ) -> (tokio::task::JoinHandle<()>, tokio::sync::oneshot::Receiver<()>) {
        use futures_util::{SinkExt, StreamExt};
        use tokio_tungstenite::tungstenite::Message as WsMessage;

        let url = format!("ws://{gw_addr}/agent/connect?resource_id={resource_id}");
        let mut req: tokio_tungstenite::tungstenite::http::Request<()> =
            tokio_tungstenite::tungstenite::client::IntoClientRequest::into_client_request(url)
                .expect("into client request");
        let hv = axum::http::HeaderValue::from_str(&format!("Bearer {agent_token}")).unwrap();
        req.headers_mut().insert(axum::http::header::AUTHORIZATION, hv);
        let (ws, _resp) = tokio_tungstenite::connect_async(req).await.expect("fake agent ws connect");
        let (mut sink, mut stream) = ws.split();
        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
        let rid = resource_id.to_string();
        let task = tokio::spawn(async move {
            let mut opened: std::collections::HashSet<u64> = Default::default();
            let _ = ready_tx.send(());
            while let Some(Ok(msg)) = stream.next().await {
                let WsMessage::Binary(data) = msg else { continue };
                let mut buf: &[u8] = &data;
                loop {
                    let Ok(Some((frame, consumed))) = crate::agent::Frame::decode(buf) else {
                        break;
                    };
                    buf = &buf[consumed..];
                    match frame.kind {
                        crate::agent::FrameKind::Dial => {
                            opened.insert(frame.session_id);
                            let ok = crate::agent::Frame::new(
                                crate::agent::FrameKind::OpenOk,
                                frame.session_id,
                                Vec::new(),
                            );
                            sink.send(WsMessage::Binary(ok.encode())).await.ok();
                        }
                        crate::agent::FrameKind::Data if opened.contains(&frame.session_id) => {
                            let echo = crate::agent::Frame::new(
                                crate::agent::FrameKind::Data,
                                frame.session_id,
                                frame.payload,
                            );
                            sink.send(WsMessage::Binary(echo.encode())).await.ok();
                        }
                        crate::agent::FrameKind::Close => {
                            opened.remove(&frame.session_id);
                        }
                        _ => {}
                    }
                    if buf.is_empty() {
                        break;
                    }
                }
            }
            let _ = rid;
        });
        (task, ready_rx)
    }

    /// 全链路：客户端回环桥 → WS 隧道 → agent 分支 DIAL → 假 Agent（真 WS）
    /// → echo 回读，字节流必须一致。
    #[tokio::test]
    async fn tunnel_agent_mode_echo_end_to_end_bytes_identical() {
        use crate::resources::{ResourceConfig, ResourceRegistry};

        // 1) 目标机本地 echo 后端（Agent 在"目标机内"连它）
        let backend = spawn_echo_backend().await;

        // 2) agent 型资源注册（local_backend = 本地 echo 地址）
        let registry = ResourceRegistry::from_configs(&[ResourceConfig {
            id: "agent-echo".into(),
            name: "内网 Agent 回环".into(),
            backend: "-".into(),
            allowed_roles: None,
            mode: Some("agent".into()),
            agent_local_backend: Some(backend.to_string()),
        }]);
        // 启用 agent 通道（生产由 config [agent] enabled 控制）
        let (gw_addr, state) = spawn_gateway_cfg(
            registry,
            crate::config::AgentConfig {
                enabled: true,
                ..Default::default()
            },
        )
        .await;

        // 3) AgentToken 签发 + 假 Agent 接入 /agent/connect（真实 WS 链路）
        let agent_token = state
            .auth
            .issue_agent_token("agent-e2e", "agent-echo", 3600)
            .expect("issue agent token");
        let (agent_task, ready) = spawn_fake_agent(gw_addr, "agent-echo", &agent_token).await;
        let _ = tokio::time::timeout(std::time::Duration::from_secs(5), ready).await;
        // 等注册表登记（WS 升级是异步的）
        for _ in 0..50 {
            if state.agent_registry.online("agent-echo") {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
        assert!(state.agent_registry.online("agent-echo"), "假 Agent 必须在线");

        // 4) 客户端回环桥（与 GUI connect 同一入口）
        let token = state.auth.issue_token("alice", &["user"]).unwrap();
        let gw = easyrdp_core::profile::GatewayConfig {
            hostname: gw_addr.ip().to_string(),
            port: gw_addr.port(),
            use_tls: false,
            auth: easyrdp_core::profile::GatewayAuth::Token,
            resource_id: "agent-echo".into(),
            token: Some(token),
            ..Default::default()
        };
        let bridge = easyrdp_rdp::gateway_bridge::start_bridge(&gw, "127.0.0.1", backend.port())
            .await
            .expect("bridge spawn");

        let mut sock = tokio::net::TcpStream::connect(("127.0.0.1", bridge.local_port()))
            .await
            .expect("connect bridge");
        let pattern: Vec<u8> = (0..64 * 1024u32).map(|i| (i % 249) as u8).collect();
        sock.write_all(&pattern).await.expect("write pattern");

        let mut got = vec![0u8; pattern.len()];
        tokio::time::timeout(std::time::Duration::from_secs(10), sock.read_exact(&mut got))
            .await
            .expect("read echo within 10s")
            .expect("read echo");
        assert_eq!(
            got, pattern,
            "经 Agent 反向隧道的回环字节流必须与写入逐字节一致"
        );

        drop(sock);
        drop(bridge);
        agent_task.abort();
    }
}
