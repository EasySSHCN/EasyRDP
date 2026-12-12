# EasyRDP Android 真机旋转验收清单（W-A1 · 横竖屏自适应）

> 日期：2026-12-03　执行者：android-tauri-rotate
> 对应改动：`src-tauri/gen/android/app/src/main/AndroidManifest.xml` 主 Activity `configChanges` 15 项全集 + `src/` WebUI 双断点响应式（600/900 + orientation，viewport 补 `viewport-fit=cover`）。
>
> ⚠️ **本清单需真机执行**：当前模拟器为 x86_64 API 19（hdc 127.0.0.1:5555），无法安装 aarch64 APK，且无旋转注入 API；旋转行为仅能真机验证。断点布局已用桌面浏览器 DevTools 设备模拟（375x812 竖屏 / 844x390 横屏 / 1280 宽）截图验收（`%TEMP%\rotate-verify\`）。

## 前置

- 真机（aarch64，Android 8+），安装 `EasyRDP\easyrdp-client\src-tauri\gen\android\app\build\outputs\apk\debug\app-debug.apk`
- 一台可达的 RDP 主机（连接中心配好并保存）

## 验收 5 条

### 1. 竖屏↔横屏往返：不闪退、不重载、不丢状态
- [ ] 连接中心进入一次 RDP 会话（远程画面可见），再返回连接中心编辑表单填一半
- [ ] 竖屏 → 横屏 → 竖屏往返 3 次
- [ ] 预期：Activity 不重建（无白屏重启）、表单输入保持、RDP 会话不断（帧通道在 NAPI 会话层）、画布尺寸随旋转重适配
- [ ] Manifest 依据：`configChanges` 含 `orientation|screenSize|screenLayout|smallestScreenSize|density`，旋转走 `onConfigurationChanged`

### 2. 断点布局正确渲染
- [ ] 竖屏（约 360-430dp 宽）：连接中心单列——侧栏折叠为顶部抽屉（连接横向 chips 化，分组标题独占一行）、表单单列全宽、「保存连接/连接」按钮全宽
- [ ] 横屏（600-900dp）：双栏——连接列表窄栏（约 220px）+ 表单宽栏，字号紧凑
- [ ] 平板横屏（>900dp）：桌面布局与改动前一致（无规则追加）
- [ ] 远程画面视图：横屏工具条单行、画布铺满可视区；竖屏工具条可换行不溢出

### 3. 软键盘不遮挡输入行
- [ ] 连接中心「计算机/用户名/密码」聚焦，软键盘弹出
- [ ] 预期：WebView 随键盘 resize（adjustResize），聚焦输入框滚动至可视区
- [ ] 键盘收起后表单区恢复满高
- [ ] RDP 画布内键盘输入（点画布捕获键盘后）软键盘弹出时不遮挡画布顶栏

### 4. 安全区四边不遮挡交互元素
- [ ] 挖孔屏/全面屏真机：竖屏下顶部状态栏不遮标题栏（EasyRDP/设置按钮）
- [ ] 横屏下左右刘海/挖孔不遮连接 chips 与表单（viewport `viewport-fit=cover` 生效）
- [ ] 手势条区域不遮「保存连接」按钮与连接状态提示（conn-hint）

### 5. 深浅色跟随
- [ ] 系统切深色：旋转前后连接中心/远程画面主题一致（`uiMode` 在 configChanges 内）
- [ ] 系统切浅色（html[data-theme=light]）：旋转过程中无白闪
- [ ] 远程画面区底色（--rdp-stage 黑）在两主题下均保持

## 记录

| 条目 | 结果 | 备注 |
|---|---|---|
| 1 往返不丢状态 | ☐ | |
| 2 断点布局 | ☐ | |
| 3 键盘避让 | ☐ | |
| 4 安全区 | ☐ | |
| 5 深浅色 | ☐ | |
