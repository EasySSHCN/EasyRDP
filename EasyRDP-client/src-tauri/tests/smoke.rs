//! 最小集成测试目标（R-20261203-003）。
//!
//! 存在目的：让 easyrdp-app 包拥有 tests target，使 build.rs 的
//! `cargo:rustc-link-arg-tests`（/MANIFEST:EMBED + /MANIFESTINPUT）生效，
//! 为 cargo test 产出的测试 exe 提供 Common-Controls v6 声明，
//! 避免 loader 以 comctl32 5.82 解析 TaskDialogIndirect 静态导入时启动即崩
//! （0xC0000139 STATUS_ENTRYPOINT_NOT_FOUND）。
//!
//! 用例保持平凡且无副作用（不碰窗口/磁盘/网络）：
//! 能执行到断言 = 测试 exe 进程初始化（含 SxS manifest 解析）成功。

use easyrdp_app_lib::session::{bgra_to_bmp_base64, vk_from_code};

#[test]
fn smoke_lib_linkage_vk_from_code() {
    // 纯函数引用自 easyrdp_app_lib，验证集成测试可链接 lib 公共面。
    // W3C code 格式（KeyX/DigitX/FX），VK 值按 Windows 虚键线性映射。
    assert_eq!(vk_from_code("KeyA"), Some(0x41));
    assert_eq!(vk_from_code("Digit0"), Some(0x30));
    assert_eq!(vk_from_code("Escape"), Some(0x1B));
    assert_eq!(vk_from_code("NotAKey"), None);
}

#[test]
fn smoke_lib_linkage_frame_encode() {
    // 4x4 纯色 BGRA → BMP base64：走 lib 的帧编码管线，无任何副作用。
    let px = [0x12u8, 0x34, 0x56, 0xFF]; // BGRA
    let buf = px.repeat(16);
    let b64 = bgra_to_bmp_base64(4, 4, &buf).expect("encode ok");
    assert!(b64.len() > 8);
}

#[test]
fn smoke_trivial() {
    assert_eq!(2 + 2, 4);
}
