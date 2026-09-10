---
feature: workshop-tavern-viewport-containment
status: in-progress
updated: 2026-09-10
branch: codex/workshop-tavern-viewport
---

# Workshop Tavern 视口与容器尺寸约束

## Report

## [S1] Problem

TauriTavern 的移动端弹层接管会把 Workshop 外层弹窗缩进安全区，但内层 dialog
仍以 `100dvh` 布局。iframe 因而超出宿主可见范围，其固定底栏被截断；横屏存在同类
宽度风险。现有普通酒馆 fixture 不包含宿主安全区接管，未覆盖此问题。

## [S2] Design

- Scripts host 继续拥有遮罩、dialog、iframe 和恢复卡。外层的实际内容空间是内层
  尺寸上限；Grid 轨道允许收缩，dialog 和 iframe 不以其内容最小尺寸撑破外层。
- 移动端填满可用容器，桌面保留现有居中、圆角、阴影和首选尺寸，但受可用空间约束。
  安全区由宿主已有布局处理，本次不增加 UA 分支、尺寸监听器或跨窗口协议。
- 恢复卡在受限高度下可滚动，关闭/重载可达。成功态仍由 Workshop 页面自身的
  shell 提供导航；不复制导航，不改变握手、焦点和会话关闭的实现。
- 提交的浏览器回归使用真实 Scripts bootstrap/controller，宿主边界以小型 fixture 提供
  安全区矩形，页面边界复用现有桥接和共享 shell 能力。另用本地 TauriTavern 的真实
  移动端接管代码做补充复现；提交的测试不依赖 gitignored 第三方 checkout。断言
  可见范围、导航可点击和恢复操作可达，不断言 BEM 名称或精确 CSS 数值。
- WebKit 与 Chromium 验证非零安全区、横屏、可用高度动态缩小和恢复；普通酒馆手机
  与桌面也保持内容可见。测试中的安全区/高度输入是受控条件，不冒充模拟器现场测量。

## [S3] Out of Scope

不修改 TauriTavern 第三方源码、Workshop 页面视觉设计、认证、持久化或跨进程协议。
不推送、部署或发布 CDN。原生 iOS WebView 的现场安全区数值与键盘策略不由桌面
Playwright 模拟结果替代；独立页面和 iframe 的额外安全区留白不作未经证实的改动。

## Tasks

- [x] T1: 增加宿主布局回归 — acceptance: 修复前浏览器测试因 iframe/导航越界失败，覆盖安全区与受限容器 (covers: S2)
- [x] T2: 统一容器尺寸约束 — acceptance: 移动端与桌面 dialog/iframe 不超出可用空间，恢复操作可达，保留既有外观和会话行为 (covers: S2; depends: T1)
- [ ] T3: 验证并独立审查 — acceptance: 两种浏览器通过布局/交互回归，相关静态与单元检查通过；审查分别判断规格、正确性、一致性与复杂度 (covers: S2; depends: T2)
