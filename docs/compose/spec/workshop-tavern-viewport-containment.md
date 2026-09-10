---
feature: workshop-tavern-viewport-containment
status: in-progress
updated: 2026-09-10
branch: codex/workshop-tavern-safe-area
---

# Workshop Tavern 视口与安全区归属

## Report

## [S1] Problem

Workshop 在真实 SillyTavern 中曾因 transformed html 与 fixed body 使外层固定窗口高度
塌缩，iframe 高度为零。iOS TauriTavern 中还出现顶部大段留白、底栏偏高与内容空间浪费。
已有测试只模拟安全矩形并断言“不越界”，遗漏真实宿主的根布局与 iframe 内系统安全区，
不足以证明空间利用正确。此前的桌面 WebKit 结果不是 iOS WKWebView 验收。

## [S2] Design

- Scripts 继续拥有外层窗口、iframe 和恢复卡，Workshop/shared MobileShell 拥有页面导航
  和内容避让。使用已有宿主布局契约统一安全区归属，每一层只处理尚未被外层消费的空间；
  显式声明现有 Tauri `fullscreen-window` surface ABI；普通 Tavern 通过同一外层 CSS
  消费系统安全区。宿主创建 iframe 时添加初始 URL 提示 `tavernSafeArea=host`，内层只有在
  iframe 中且该提示精确匹配时不再重复消费系统 inset。该选择固定于 document 生命周期，
  内部导航不能重置。共享 MobileShell、主内容和抽屉使用同一组有效 inset CSS 变量。
  不新增通用 viewport runtime、UA 分支、轮询或动态跨窗口尺寸协议。
- URL 布局提示只影响展示，不授予权限；顶层页面忽略它。缺失/未知提示继续使用系统 inset，
  保持独立页面和旧宿主行为；旧页面忽略新查询参数。Scripts 与 Workshop 独立发布，只有
  新宿主+新页面配对时启用单次消费；不修改已发布 JSON、消息、存储或认证协议。
- 普通 SillyTavern 保留真实 transformed html、fixed body、实际根尺寸与固定定位条件。
  手机 iframe 使用完整的可用区域；桌面保留既有上限、居中和圆角。不能用 min-height 或
  大块 padding 掩盖根尺寸问题。
- 在 iOS WKWebView 中测量宿主安全区、iframe 位置与其系统安全区、顶栏操作区域、底栏和
  首尾内容。安全区只避让一次；顶部内容不叠加额外一整份安全区，底栏不无故再上移一整份
  底部安全区；内容和底部抽屉保持在导航之外可见、可操作。
- 关闭、重开、横竖屏及可用高度变化后保持上述结果；恢复卡的关闭/重载入口在受限区域中
  可滚动到达。继续保留现有导航、握手、认证、焦点与持久化行为。
- 改进现有 viewport suite 和其 fixture，复用真实 bootstrap/controller、bridge、共享
  MobileShell 与应用内容避让样式。仅简化聊天与业务数据；宿主几何条件以有来源、可核对的
  边界夹具保留，不能把新实现复制成 mock 或 expected。对 Tauri 的额外来源证据记录精确
  checkout 版本，不把 gitignored 源码静默变成 CI 必需依赖。
- 断言围绕可见窗口占据可用区域、单次安全区避让、导航与首尾内容可达、交互可用。采用
  几何关系与容差，不断言实现类名、内部状态或复制生产 CSS 算式。新增缺陷先建立失败回归。
- 证据分开记录：Chromium/桌面 WebKit 是自动化布局与交互回归；非零 CSS 安全区输入是
  明确标记的受控模型；原生 iOS Simulator 上真正 WKWebView 的运行时数值和截图才支持
  iOS 验收。记录 OS/device/app/artifact/source identity、方向及检查场景。无法取得原生
  证据时不得宣称该验收完成。

## [S3] Out of Scope

不修改 TauriTavern 用户数据或第三方实现，不重做导航设计，不改变认证、业务数据、迁移或
Tavern 安装状态。不增加与既有布局能力重复的框架、依赖、兼容层或后台监听器。
本轮以本地分支实现和验证为交付；推送、合并及追加远端发布不属于 compose finish 的自动动作。
不把 Simulator 证据称为物理 iPhone 验收，不把 iOS 证据推广为 Android 原生键盘验收。

## Tasks

- [x] T1: 建立真实宿主与原生基线 — acceptance: 保存可重现的根布局塌缩/重复安全区失败，记录 iOS WKWebView 宿主和 iframe 原始几何证据，明确桌面模型与原生证据的边界 (covers: S2)
- [x] T2: 统一窗口与安全区归属 — acceptance: 普通 Tavern 和 Tauri 下窗口不塌缩，安全区只消费一次；原有导航和恢复入口保持可操作，没有冗余运行时机制 (covers: S2; depends: T1)
- [ ] T3: 完善并执行验证 — acceptance: 桌面/手机、旋转、受限高度、首尾内容/导航和恢复行为通过回归；iOS WKWebView 实测单次安全区与空间占用，相关静态检查通过 (covers: S2; depends: T2)
- [ ] T4: 独立审查并交付 — acceptance: 分别审查规格、正确性、一致性及复杂度；修复 critical 后重验、复审，文档准确记录证据和未测范围 (covers: S2; depends: T3)
