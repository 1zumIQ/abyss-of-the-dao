---
feature: term-widget-source-lifecycle-teardown
status: delivered
updated: 2026-08-08
branch: dev-cf
commits: 179e28dc7b2de19f507e24d277cafb42c1ee3610..989dc149a861b82909a804dfc88070d9194f14b8
---

# Term Widget Source Lifecycle Teardown

## Report

**What was built** — `daoyuan-term-widget` loader 现在把安装实例的生命周期归属到来源脚本窗口。loader 在 `autoInstall()` 前注册一次性 `pagehide` 监听；角色卡切换导致旧 JS-Slash-Runner iframe 结束时，统一调用实例既有的 `uninstall()`，由 runtime 断开 MutationObserver 与 Tavern 事件订阅、移除 popover/frame，并把术语标记还原为文本。没有引入 `CHAT_CHANGED` 误判，也没有扩大 Widget 公共 API。

安装竞态与失败路径也被收口：若来源窗口在异步安装完成前结束，迟到实例会在 loader 交付前立即卸载并返回 `undefined`；若安装失败或没有实例，来源监听会被移除。回归测试覆盖正常结束、安装中结束、失败清理，并保留当前窗口导入、父窗口注入、复用父 runtime 三条加载路径。

**Verification** — focused loader-core Vitest 1 file / 6 tests PASS；Scripts Vitest 44 files / 385 tests PASS；Scripts typecheck PASS；Scripts lint PASS；`validate:module-boundaries` 3276 production sources PASS；`build:script` PASS；独立 reviewer 在 listener identity 证据收紧后复审通过，Spec compliance、Correctness、Codebase consistency 均无 critical。

**Journey log** — 1) `CHAT_CHANGED` 同时覆盖同角色聊天切换和消息重载，不是角色卡脚本的精确所有权边界；JS-Slash-Runner 明确以 iframe `pagehide` 执行脚本清理。2) 生命周期监听必须早于 `autoInstall()`，否则索引加载期间切卡会产生迟到的父窗口实例。3) `autoInstall()` 返回 `undefined` 或抛错时也要主动释放监听，避免空 owner 闭包。4) 失败清理测试必须断言 add/remove 使用同一 callback 引用；分别使用 `expect.any(Function)` 无法证明真实监听已移除。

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

- [x] T1: 新增可复用的来源窗口生命周期绑定，并在 loader 安装前建立、成功后绑定实例、失败时释放 — acceptance: `pagehide` 在安装后发生时实例恰好卸载一次；`pagehide` 在异步安装完成前发生时迟到实例在交付前立即卸载；安装失败时监听被移除 (covers: S2)
- [x] T2: 补充 loader 级回归测试并验证既有加载路径 — acceptance: 当前窗口导入、父窗口注入和复用父 runtime 的既有契约保持通过；新增三种生命周期结果可由外部可见的实例卸载和监听状态证明 (covers: S1; depends: T1)
- [x] T3: 运行 Scripts workspace 的测试、类型检查与 lint — acceptance: 三项命令均通过 (covers: S1)
