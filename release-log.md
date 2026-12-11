# EasyRDP 开发留痕日志（release-log）

> 发版口径的版本记录见 README「版本更新历史记录」与 docs/产品开发手册.md 修订记录表；
> 本文件只记录「开发完成、未随版发布」口径的条目，供巡检与交接核对。

## 2026-12-04 R-20261203-003 easyrdp-app 测试 exe 缺 Common-Controls v6 manifest（开发完成，待随版发布）

**缺陷**：`cargo test -p easyrdp-app` 裸跑即崩（0xC0000139 STATUS_ENTRYPOINT_NOT_FOUND）——tauri_build::build() 只给 bins 嵌 manifest，cargo test 产出的测试 exe（lib 单测 harness）无 Common-Controls v6 声明，loader 以 comctl32 5.82 解析 TaskDialogIndirect 静态导入失败。

**机制（双轨互补，均经实证）**：
1. **tests/ 目标（构建期）**：build.rs 对 Windows target 输出 `cargo:rustc-link-arg-tests=/MANIFEST:EMBED` + `/MANIFESTINPUT:<仓内 windows/tests.manifest>`；新增 `src-tauri/tests/smoke.rs` 使包存在 tests target。实证该指令只覆盖 tests/ 目标（smoke exe 自嵌 CC=True），不覆盖 lib 内嵌单测（cargo#10937 官方确认，产物字符串检索 CC=False）。
2. **lib 单测 harness（运行期）**：`.cargo/config.toml` `[target.'cfg(windows)'] runner = ".cargo/test-runner.cmd"` → 同目录 test-runner.ps1：exe 无嵌入 manifest（ASCII 检索 `<assembly`）时，在 `<exe>.manifest` 写入仓内 manifest 后启动（Windows loader 对无嵌入 manifest 的 exe 自动读取同级外部 manifest）；已嵌 manifest 的 bins / cargo run 直通。幂等策略：`Copy-Item -Force` 每次以仓内源刷新，残留不会 shadow 更新。
3. **弃用方案（踩坑记录）**：config rustflags 全局 `/MANIFESTINPUT` 会波及所有第三方 crate build script 的链接（其链接 cwd=各 crate 源码目录，相对路径解析失败 → LNK1327，icu_* 即炸）；runner 首选 pwsh 7 在本机 PATH 缺失（9009），改用系统必带的 Windows PowerShell 5.1。

**改动文件**：
- 新增 `easyrdp-client/src-tauri/windows/tests.manifest`（assembly XML：Common-Controls v6 publicKeyToken 6595b64144ccf1df + UTF-8 声明 + asInvoker）
- 新增 `easyrdp-client/src-tauri/tests/smoke.rs`（3 平凡用例：vk_from_code / 帧编码 / trivial）
- 修改 `easyrdp-client/src-tauri/build.rs`（tauri_build 原样保留 + Windows 下 rustc-link-arg-tests 注入；注意 cargo 1.99 的 CARGO_CFG_WINDOWS 为空串，用 CARGO_CFG_TARGET_OS 判断）
- 修改 `easyrdp-client/.cargo/config.toml`（追加 [target.'cfg(windows)'] runner 段，原 Android 页对齐段不动）
- 新增 `easyrdp-client/.cargo/test-runner.cmd`（%~dp0 自定位 wrapper，powershell.exe 5.1）
- 新增 `easyrdp-client/.cargo/test-runner.ps1`（嵌入检测 + 外部 manifest 注入 + 退出码/stdio 直通）

**验证（全部裸跑，零 RUSTFLAGS/环境注入）**：
- `cargo test -p easyrdp-app`（cwd=easyrdp-client root）：lib 74 passed/0 failed/1 ignored（存量口径）+ main 0 + smoke 3 passed = 全绿
- 同命令从 `src-tauri/` cwd 复跑（模拟 CI 相对 config 的路径解析）：FULL_EXIT=0 全绿
- `cargo build -p easyrdp-app`：EXIT=0；`target/debug/easyrdp-app.exe`（bins）嵌入标记校验 CC-token=True、`<assembly`=True、且不含仓内 tests.manifest 特征文本 → tauri manifest 完好无污染
- 回归：`cargo test -p easyrdp-core` 130 passed；`cargo test -p easyrdp-rdp` 37 passed；EasyRDP-gateway 独立 workspace `cargo test` 122 passed（config 不跨 workspace 生效）
- doctest 无存量（Doc-tests 0），runner 未覆盖 doctest 执行路径的影响不存在
- 已知限制：rust-analyzer/IDE 直点单测不走 cargo runner，仍会触发原崩溃；测试 exe 旁的 `<exe>.manifest` 为 target/deps 构建缓存副产物

**CI 行为说明**：runner 第一词含路径分隔符，cargo 按 ConfigRelativePath 相对 config 值定义目录解析（与调用 cwd 无关）；Linux/macOS/Android target 不命中 `cfg(windows)` 段零影响；powershell.exe（5.1）为 Windows OS 自带，GitHub Actions windows 必有；若极端环境无 cmd/powershell，cargo 报 "could not execute process ... program not found"，测试显式失败（非静默错误结果）。

reqpool/ 零改动；无 git commit/push；未跑发布脚本。
