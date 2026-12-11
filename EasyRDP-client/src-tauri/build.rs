// EasyRDP 构建脚本。
//
// R-20261203-003：cargo test 产出的测试 exe（lib 单测 harness + tests/ 集成测试）
// 默认没有 Common-Controls v6 声明——tauri_build::build() 只给 bins 嵌 manifest，
// comctl32 5.82 缺 TaskDialogIndirect 导出，测试 exe 启动即 0xC0000139。
//
// 双机制补齐（实测结论见 .cargo/config.toml 注释）：
// ① 此处 rustc-link-arg-tests 给 tests/ 目标（如 tests/smoke.rs）构建期嵌 manifest；
//    按 target kind=Test 匹配，不覆盖 lib 内嵌单测（cargo#10937），且注意
//    cargo 1.99 的 CARGO_CFG_WINDOWS 为空串而非 "1"，须用 CARGO_CFG_TARGET_OS。
// ② lib 单测 harness 的 manifest 由 .cargo/test-runner.ps1 在运行期补外部
//    <exe>.manifest（[target.'cfg(windows)'] runner），不碰编译产物。
//    不用 config rustflags：其会波及所有第三方 crate build script 的链接
//    （cwd=各 crate 源码目录，相对路径 /MANIFESTINPUT 解析失败 LNK1327）。
fn main() {
    tauri_build::build();

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let manifest = std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR unset")
            + "\\windows\\tests.manifest";
        // 单条 link-arg 输出 = 单个 argv：路径含空格无需引号（cargo 按整行
        // value 原样传递，rustc/link.exe 以 argv 列表转发，不会拆词）。
        println!("cargo:rustc-link-arg-tests=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg-tests=/MANIFESTINPUT:{manifest}");
    }
}
