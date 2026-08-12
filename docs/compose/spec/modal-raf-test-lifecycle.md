---
feature: modal-raf-test-lifecycle
status: delivered
updated: 2026-08-12
branch: dev-cf
commits: 1482a381a497fbabb5b0f90584a9f656ca826a7d..7b3039ffd8190569ff85651bafa1ef1c88d9e9c4
---

# Modal RAF 测试生命周期

## Report

**What was built** — 删除 `useModalRouteSession` 测试中会同步调用回调的全局 RAF mock。路径恢复用例现在等待异步可见结果，两个不应恢复路径的用例共用一个轻量的真实帧等待器，在浏览器一致的调度语义下完成断言。生产 scroll lock、modal 尺寸、动画与路由逻辑均未修改。

**Verification** — 目标 Vitest 文件 1 file / 29 tests PASS；`pnpm check:affected` 42/42 tasks PASS，其中 Wiki 228 passed / 5 skipped files、1544 passed / 34 skipped tests，未再出现 RAF 递归或未处理错误；module boundaries 3308 production sources PASS。独立 reviewer 对 Spec compliance、Correctness、Codebase consistency 的审查均通过，无 critical 或 non-critical finding。

**Journey log** — 1) 栈溢出来自测试时序失真：生产 scroll pin 会在每帧预约下一帧，而 immediate mock 把它转换成同步递归。2) 完整门禁基线并非每次失败，符合跨用例清理竞态特征；因此没有修改正确的生产帧循环。3) 三个依赖 RAF 的 route-adapter 用例改为等待真实调度，并用完整并行测试验证全局 mock 不再污染其他 modal 生命周期。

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

- [x] T1: 移除同步 RAF mock 并改用真实调度的异步断言 — acceptance: 三个 route-adapter 测试保持原行为覆盖且不替换全局 RAF (covers: S2)
- [x] T2: 运行目标文件与 Wiki 全量测试验证生命周期清理 — acceptance: 目标文件通过，完整 Wiki suite 无 RAF 栈溢出未处理错误 (covers: S2; depends: T1)
