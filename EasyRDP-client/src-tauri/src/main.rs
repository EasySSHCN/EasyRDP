// EasyRDP Tauri 2 桌面入口（薄壳）。
//
// Android 适配迁移：应用逻辑主体（命令、store、setup）已迁入 lib.rs
// （easyrdp_app_lib::run）；桌面 main 与 Android 共用同一入口函数。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    easyrdp_app_lib::run()
}
