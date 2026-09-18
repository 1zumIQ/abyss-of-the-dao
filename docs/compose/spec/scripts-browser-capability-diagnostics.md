---
feature: scripts-browser-capability-diagnostics
status: in-progress
updated: 2026-09-18
branch: compose/scripts-browser-capabilities
---

# Scripts Browser Capability Diagnostics

## Report

## [S1] Problem

三个脚本交付面（term widget、applause、workshop）对浏览器能力（engine 特性）的处理完全不对称：term widget 有 `abort-timeout.ts` 三级降级与 `preview-diagnostics` 的 `[运行时能力]` 探测输出、applause 只有两处复制的 `crypto.getRandomValues` 守卫、workshop 完全没有浏览器能力探测（只有宿主接口检查）。与此同时仓库没有任何引擎基线声明（无 browserslist、无 Next 目标、架构文档只记录 JS-Slash-Runner 版本基线），因此无法判定某项能力是"硬需求（出分类通知）"还是"降级项"，现场只能靠猜。

上一轮排查已确认：iframe 内的 Workshop/Wiki app 是 Next 构建，其官方支持面（`next/dist/docs/03-architecture/supported-browsers.md`）为 Chrome/Edge 111+、Firefox 111+、Safari 16.4+；`structuredClone`(Chrome 98/Safari 15.4)、`signal.reason`(98)、`AbortSignal.timeout`(103/16) 全部位于该支持面之内，而 `PointerEvent`(55/13) 更是远低于任何候选基线。

## [S2] Design

### [S2.1] 引擎基线与共享探测落点

- **引擎基线 = iframe 内 app 的官方支持面：Chrome/Edge 111+、Firefox 111+、Safari 16.4+**（低于此档不承诺支持）。基线之内 `structuredClone`/`signal.reason`/`AbortSignal.timeout` 全部可用，因此不为它们新增 gate、分类通知或降级；低于基线时的用户可见失败由诊断自证解释。
- 共享落点沿用已注册的公开叶 `apps/scripts/src/modules/catalog/embed/`（`tooling/verification/module-boundaries/config.ts:1050-1060`，`runtimeKind: browser-safe`，同交付单元内 4 个消费方），不新建 package、不触碰跨 app 边界。
- 新增 `capabilities.ts`：`readEmbedCapabilities(targetWindow: Window | undefined): EmbedCapabilities`，never-throw、纯布尔事实（term widget 现有 9 项 + `abortSignalReason`/`cryptoRandomValues`/`messageChannel`/`structuredClone`）。语义与 term widget 现有探测逐项一致（全部读 `targetWindow` 的全局与 `targetWindow.document`）；`signal.reason` 用 `'reason' in AbortSignal.prototype` 判定。
- `abort-timeout.ts` 从 term widget 移入该叶：`AbortTimeoutSignal`/`AbortTimeoutStrategy` 语义与三级策略不变，`createAbortTimeoutSignal` 内部使用共享探测；`inspectAbortTimeoutCapabilities` 由纯函数 `resolveAbortTimeoutStrategy(capabilities)` 取代（两个布尔已由探测提供，不重复探测）。
- **需求集与策略不进共享模块**：每个脚本缺能力时是分类通知、静默降级还是回退，由各脚本在自己的模块内决定。

### [S2.2] 三个脚本各自的消费与策略

- **term widget（保持 fail-closed + 诊断）**：`supportsWidgetRuntime()` 改为读探测的 `customElements`/`shadowRoot`/`attachShadow`/`mutationObserver`；`readPreviewDiagnosticsEnvironment` 消费同一份探测结果（含 `resolveAbortTimeoutStrategy`）并保持 features 字段与 `[运行时能力]` 文本逐字不变；`runtime.ts` 的超时信号继续走 `createAbortTimeoutSignal`。
- **applause（保持静默降级/回退）**：删除两处重复的 crypto 守卫，改读探测的 `cryptoRandomValues`，保留既有 `Math.random` 兜底；`customElements`/`HTMLElement` 缺失继续静默 return（元素本身就是 widget，且该交付面没有通知通道）；**不为 `PointerEvent` 增加 touch/mouse 回退**（Chrome 55/Safari 13，低于任何候选基线，属于超出基线的复杂度）。
- **workshop（基线内不做 gate，探测只进诊断）**：最终连接失败恢复卡新增两个字段——`运行时能力`（列出 workshop 依赖的浏览器能力中不可用者，全部可用时为「全部可用」）与 `浏览器`（`navigator.userAgent`），只在最终失败态显示，连接中/成功/重新加载态不物化也不预加载；loader 侧不新增 toast 分类（浏览器能力缺失不是宿主接口缺失）。`cloneHostValue` 区分"浏览器缺 `structuredClone`"（诚实消息）与"宿主值不可克隆"（保留原消息）；p-map 调用点注释注明其 signal 契约依赖 `signal.reason`（基线之内）。

## [S3] Out of Scope

- 不为基线之内的能力增加 fail-closed、分类通知或降级；不改 workshop 现有 `host-api-missing` 分类与提示文案。
- 不做 applause 的 PointerEvent/touch 回退，不改 applause 缺 customElements 的语义。
- 不统一 term widget 与 workshop 的诊断文本格式与文案，不新增共享诊断 UI/copy。
- 不改 app（iframe）侧运行时行为、`signal.reason` 合成错误降级与 p-map 用法；不动 V2 诊断枚举、协议、wire 与 CDN 资产结构；不新增依赖。

## Tasks

- [ ] T1: 共享能力探测与 abort 降级原语迁入 `catalog.embed` — acceptance: `readEmbedCapabilities` / `resolveAbortTimeoutStrategy` / `createAbortTimeoutSignal` 经 `@/modules/catalog/embed` 导出，term widget 全部改为消费它且 features 字段、诊断文本、fail-closed 结论、超时策略不变，既有 abort-timeout/runtime/preview-diagnostics 测试通过 (covers: S2.1)
- [ ] T2: applause 能力守卫去重 — acceptance: 两处 `createId` 的 crypto 判定收敛为共享探测事实并保留 `Math.random` 兜底，PointerEvent 与 customElements 语义不变，applause 测试通过 (covers: S2.2; depends: T1)
- [ ] T3: workshop 诊断自证与消息修正 — acceptance: 最终失败恢复卡显示 `运行时能力`（缺失清单或「全部可用」）与 `浏览器`（UA），其它状态不显示；`cloneHostValue` 缺 `structuredClone` 时给出诚实消息且不改变宿主值不可克隆语义；p-map 调用点注释注明 signal 契约 (covers: S2.2; depends: T1)
- [ ] T4: 记录引擎基线与探测约定 — acceptance: `docs/architecture/project-structure.md` 的 Scripts 章节记录引擎基线与"探测只用于诊断、需求集与策略各脚本自持"的约定，tavern 集成文档给出指针 (covers: S2.1)
- [ ] T5: 验证与独立审查 — acceptance: 聚焦 vitest、Scripts `test:unit`/typecheck/lint、`validate:module-boundaries`、`build:script`、浏览器验收（workshop-runtime acceptance 与失败恢复卡真实渲染）通过；独立审查含复杂度合理性审计且无 critical finding (covers: S2.1, S2.2, S3; depends: T1, T2, T3, T4)
