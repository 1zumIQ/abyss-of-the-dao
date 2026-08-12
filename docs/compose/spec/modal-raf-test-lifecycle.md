---
feature: modal-raf-test-lifecycle
status: in-progress
updated: 2026-08-12
branch: dev-cf
commits:
---

# Modal RAF 测试生命周期

## Report

## [S1] Problem

`useModalRouteSession` 的部分测试把 `requestAnimationFrame` 替换为同步立即执行的回调。真实 RAF 会把回调排到后续帧，而 modal page scroll lock 会在每帧继续预约下一帧；同步 mock 因而可能把正常帧循环压缩成同一调用栈上的无限递归。该问题在完整 Wiki 测试并行运行时表现为测试断言全部通过后出现 `Maximum call stack size exceeded` 未处理错误。

## [S2] Design

- 删除违反浏览器时序语义的 immediate RAF mock，不修改生产 scroll-lock 行为，也不增加测试环境分支。
- 使用 Testing Library 的异步断言等待 `scheduleModalDisplayPath` 在真实 jsdom RAF 上完成；需要断言未发生路径恢复的用例等待至少一个调度周期后再判断。
- 保留三个 route-adapter 测试原有行为覆盖，并以完整目标文件和 Wiki 全量测试证明测试清理不再遗留递归 RAF。

## [S3] Out of Scope

- 不改变 modal page scroll lock、双 paint settle 或路由展示路径的生产语义。
- 不引入全局 fake timer、通用 RAF 模拟器或测试专用生产 API。
- 不处理与本缺陷无关的测试性能或并行度问题。

## Tasks

- [ ] T1: 移除同步 RAF mock 并改用真实调度的异步断言 — acceptance: 三个 route-adapter 测试保持原行为覆盖且不替换全局 RAF (covers: S2)
- [ ] T2: 运行目标文件与 Wiki 全量测试验证生命周期清理 — acceptance: 目标文件通过，完整 Wiki suite 无 RAF 栈溢出未处理错误 (covers: S2; depends: T1)
