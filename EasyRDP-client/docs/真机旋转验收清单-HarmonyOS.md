# EasyRDP 鸿蒙 · 真机旋转人工验收清单（W-H1，占位页阶段）

**日期**：2026-12-03　**bundle**：cn.easyrdp.client 0.6.3（60300）
**对应改动**：module.json5 `orientation: auto_rotation`；rawfile/index.html 占位页内容列 max-width 560px 限宽居中（横屏/宽窗防超宽拉伸）。P1 帧画布方向适配由 easyrdp-napi-p0（W-R1）承接。

> ⚠️ 模拟器（x86_64 API 19, hdc 127.0.0.1:5555）无旋转注入 API、uitest 无法 resize 模拟器窗口——断点重算验证方式为 DevEco 浮动模拟器窗口手动拖拽边缘。**真机旋转必须人工验收**，本清单逐项打勾归档。

## 1. 竖屏 ↔ 横屏往返：不闪退 / 不重载 / 不丢状态
- [ ] 占位页旋转 → 不闪退、ArkWeb 不重载（占位页无状态可丢，观察加载横幅不重放即可）
- [ ] （P1 追加）RDP 会话旋转不断连：帧通道在 NAPI 会话层，旋转只影响画布尺寸

## 2. 两断点布局正确渲染，无溢出 / 遮挡
- [ ] 竖屏：内容列全宽居中（<560px 不受限）
- [ ] 横屏：内容列 ≤560px 居中、logo/标题/meta 不拉伸
- [ ] （P1 追加）帧画布：横屏铺满 / 竖屏 letterbox 居中

## 3. 软键盘弹出时输入行可见
- [ ] 占位页无输入框——不适用（N/A）；（P1 追加）连接对话框输入聚焦 → 键盘不遮挡输入行

## 4. 安全区四边不遮挡交互元素
- [ ] 竖屏：状态栏不遮挡 logo 区（黑底全屏，视觉验证）
- [ ] 横屏：左右挖孔不遮挡 meta 文本（默认安全区避让；若遮挡截图后补处理）

## 5. 横竖屏截屏归档
- [ ] 竖屏占位页截图：`docs/harmony-rotate-portrait-placeholder.jpeg`
- [ ] 横屏占位页（限宽居中）截图：`docs/harmony-rotate-landscape-placeholder.jpeg`

## 模拟器验证记录（自动化部分）
- [x] 构建装机：hvigorw assembleHap SUCCESSFUL + hdc app install + aa start 启动截屏（见会话报告）
- [ ] 真机旋转：人工按上述 5 项验收（无注入 API，如实手工执行）
