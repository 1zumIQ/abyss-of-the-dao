# 历史文档取证索引

只在当前 post 需要对应主题时读取相关文档，不要把整个历史规格复制到正文。

## 移动端 Modal / TauriTavern WebView

- [`docs/compose/spec/mobile-modal-webview-portrait-resize-performance.md`](../../../docs/compose/spec/mobile-modal-webview-portrait-resize-performance.md)
  - 画像比例切换的 WebView 性能问题、可继承高度属性带来的样式重算线索、Chromium mobile 的前后性能基线。
  - 说明全屏大图 `transform: scale()` 不是已确认的唯一根因，也说明真实 TauriTavern / Android WebView 仍需独立验收。
- [`docs/compose/spec/mobile-modal-portrait-height-stability.md`](../../../docs/compose/spec/mobile-modal-portrait-height-stability.md)
  - 画像切换的历史合成稳定性边界、真机与模拟器结论分层、TauriTavern WebView 的性能数据和建议 presented-frame 验收指标。
  - 该文档同时包含已修复的显示问题；写新 Bug 时只能提取仍相关的 WebView 图片切换性能内容，不能把已修复现象重新写入 post。

## Gallery / Modal 路由背景

- [`docs/decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md`](../../../docs/decisions/2026-08-06-gallery-canonical-intercepted-modal-routes.md)
  - 仅在反馈涉及 Gallery 背景、Modal 打开/关闭、路由或滚动上下文时阅读。
  - 不要因为读取了该 ADR 就把路由实现细节堆进普通产品反馈。

## 取证规则

1. 先确认文档状态和更新时间，避免引用已经被后续修订取代的结论。
2. 记录参数时保留单位、测试环境和它代表的含义；例如“历史基线”不写成“当前所有设备的保证”。
3. 没有用户提供的附件时，不写“录屏显示”“第 N 帧”“视频中可见”等附件依赖表述。
4. 如果当前源码或最新文档已经明确问题修复，post 应改写为残留问题、回归风险或验证缺口，而不是重复报告旧问题。

