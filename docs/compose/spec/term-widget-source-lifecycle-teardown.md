---
feature: term-widget-source-lifecycle-teardown
status: in-progress
updated: 2026-08-08
branch: dev-cf
commits: 3a86e64db5ee0ea8851a73c2d7ded3284a051e95..HEAD
---

# Term Widget Source Lifecycle Teardown

## Report

## [S1] Problem

角色卡脚本中的 `daoyuan-term-widget` loader 会把 runtime 注入可访问的 SillyTavern 父窗口，并在父窗口安装默认 Widget 实例。切换角色卡时，JS-Slash-Runner 会销毁旧角色脚本 iframe，但父窗口不随之导航；当前 loader 没有把来源 iframe 的结束与已安装实例关联，导致旧实例、术语 DOM、popover/frame 和宿主事件订阅继续留在父窗口。

## [S2] Design

loader 为每次加载建立一个来源窗口生命周期绑定，并以标准 `pagehide` 事件作为脚本结束信号；这与 JS-Slash-Runner 的 iframe 清理契约一致，且不会把同角色聊天切换或消息重载误判为角色卡卸载。

- 在调用 `autoInstall()` 之前注册一次性 `pagehide` 监听，确保安装异步等待期间来源窗口已结束时不会留下迟到实例。
- 安装成功后把实例交给生命周期绑定；若 `pagehide` 已发生，立即调用该实例的幂等 `uninstall()`，否则由后续 `pagehide` 触发卸载。
- 安装抛错时释放 `pagehide` 监听，不保留无实例的闭包。
- 生命周期绑定属于 loader，不扩大 `DaoYuanTermWidget` 公共 API；runtime 的卸载契约继续统一负责断开 MutationObserver、Tavern 事件订阅，移除瞬态表面，并把 `dao-term` 还原为文本。
- 当前窗口动态导入与父窗口注入复用同一绑定逻辑；前者在页面离开时清理自身实例，后者解决跨窗口残留。

## [S3] Out of Scope

- 不在 `CHAT_CHANGED` 上卸载；该事件也覆盖同角色聊天切换与整段消息重载。
- 不修改 JS-Slash-Runner 或 SillyTavern 第三方代码。
- 不增加多 loader 的引用计数或持久 owner 协议；角色卡脚本 iframe 的卸载/挂载顺序已经提供明确所有权边界。
- 不改变 Widget 公共 API、CDN 路径、扫描规则、主题或高亮行为。

## Tasks

- [ ] T1: 新增可复用的来源窗口生命周期绑定，并在 loader 安装前建立、成功后绑定实例、失败时释放 — acceptance: `pagehide` 在安装后发生时实例恰好卸载一次；`pagehide` 在异步安装完成前发生时迟到实例在交付前立即卸载；安装失败时监听被移除 (covers: S2)
- [ ] T2: 补充 loader 级回归测试并验证既有加载路径 — acceptance: 当前窗口导入、父窗口注入和复用父 runtime 的既有契约保持通过；新增三种生命周期结果可由外部可见的实例卸载和监听状态证明 (covers: S1; depends: T1)
- [ ] T3: 运行 Scripts workspace 的测试、类型检查与 lint — acceptance: 三项命令均通过 (covers: S1)
