---
feature: scripts-browser-capability-diagnostics
status: delivered
updated: 2026-09-18
branch: compose/scripts-browser-capabilities
commits: 795fe53f8..6af906a18
---

# Scripts Browser Capability Diagnostics

## Report

**What was built** — 三个 Scripts 交付面的浏览器能力处理收敛到同一条基线与同一个事实来源。引擎基线记录为
**Chrome/Edge 111+、Firefox 111+、Safari 16.4+**（即 iframe 内 Next 构建 app 的官方支持面，
`project-structure.md` Scripts 章节 + tavern 集成文档指针），因此 `structuredClone`、
`signal.reason`、`AbortSignal.timeout`、`PointerEvent`、Custom Elements/Shadow DOM/MutationObserver
都在基线之内，不为它们新增 gate 或降级。共享落点是既有公开叶 `apps/scripts/src/modules/catalog/embed`：
新增 `capabilities.ts`（`readEmbedCapabilities`，13 项布尔事实，只回答“引擎有什么”）、`random-id.ts`
（`createEmbedRandomId`，crypto → 时间/随机兜底），并把 `abort-timeout.ts` 从 Term Widget 移入，
`inspectAbortTimeoutCapabilities` 由纯函数 `resolveAbortTimeoutStrategy(capabilities)` 取代以消除重复探测。

各脚本保持自己的需求集与策略：Term Widget 的 fail-closed gate、`[运行时能力]` 文本与三级超时策略
逐字不变，只改为消费共享探测；Applause 的两处重复 `createId` 收敛为共享降级原语（`Math.random`
兜底保留），缺 `customElements` 仍静默 return，PointerEvent 不加回退（Chrome 55/Safari 13，低于任何
候选基线）；Workshop 只做诊断自证——最终失败恢复卡新增 `运行时能力`（缺失清单或「全部可用」）与
`浏览器`（UA）两个字段，连接中/成功/重新加载态不显示，`cloneHostValue` 区分“浏览器缺
`structuredClone`”与“宿主值不可克隆”，p-map 调用点注明其 signal 契约依赖 `signal.reason`。

**本次 amendment（2026-09-18）** — 交付后审查指出共享探测比它替换掉的 inline 检查更重：`createEmbedRandomId`
每个 widget 实例调用一次，却会物化整份 13 项快照（含一次 `document.createElement('script')`）。现在
`capabilities.ts` 另导出单项事实 `embedHasRandomValues`，`readEmbedCapabilities` 的
`cryptoRandomValues` 由它给出（事实仍只有一处定义），`createEmbedRandomId` 只读这一项；新增用例以「读取 `document` 即抛错」的窗口 double 钉住这条契约（旧实现会失败）。同时明确**不做**
整份快照的每 window 缓存：探测必须如实反映调用时刻的 window，而既有诊断测试正是靠改写同一个 jsdom
window 的 `AbortSignal.timeout` 覆盖回退分支，缓存会让该覆盖失真——省下的属性读取不值得这个语义代价。
本次 reviewed amendment 为 `795fe53f8..6af906a18`；独立审查一轮 + 跟进复核一轮，均 FINAL: APPROVE。

**Verification** — 聚焦 `vitest run`（catalog/embed、catalog/terms、catalog/applause、workshop/tavern）全绿；
`pnpm --filter @daoyuan/scripts test:unit` 70 文件 966 测试通过；Scripts `typecheck`/`lint`、Workshop
`typecheck` 通过；`pnpm validate:module-boundaries` 4062 个 production source 通过；
`pnpm --filter @daoyuan/scripts build:script` 通过且 prod controller 产物含新字段与能力名；浏览器验收
`playwright test -c workshop-runtime.playwright.config.ts`（chromium/webkit）40/40 通过；失败恢复卡在
真实 Chromium 440×900 下渲染出全部五个字段、UA 正常换行、卡片无横向溢出（临时 spec 用后删除）。
红绿证据：卡片字段测试在旧 `host.ts` 上失败、`cloneHostValue` 测试在旧消息上失败后才转绿。
独立审查（含复杂度合理性审计）对规格符合性、正确性、代码库一致性均无 critical/major，复杂度判定
reasonable；其 4 条 minor 已处理（探测对窗口形状对象 never-throw、卡片断言取值格式、文档“唯一来源”
措辞限定、移除 mock 编排式断言与局部变量遮蔽），处理后重跑聚焦与全量脚本测试、typecheck、lint 与边界校验。
amendment（2026-09-18）：`pnpm check:affected` 33/33 tasks PASS（scripts 70 文件 / 967 测试，含新增用例）；
聚焦 `catalog/embed` 4 文件 / 20 测试；never-throw 矩阵（`undefined`、`{}`、`{document:{}}`、`{crypto:null}`）
与快照/单项事实一致性经复核；红绿实测 —— 把 `random-id` 换回整份快照读取时新用例失败。独立审查一轮 +
跟进复核一轮，均 FINAL: APPROVE。

**Journey log**

1. 基线证据来自 iframe 内 app 的实际依赖：Next 16.3.3 的官方支持面文档（Chrome 111+/Safari 16.4+），
   而不是脚本 esbuild `target: es2022`——后者只是语法下限，把它当兼容基线会要求为
   `structuredClone`/`signal.reason` 造无人验证的降级。
2. 用户表中“applause PointerEvent 无回退”一项经核对不是缺口：PointerEvent 是 Chrome 55/Safari 13，
   低于所有候选基线，为它写 touch/mouse 手势回退属于超出基线的复杂度，本次明确不做。
3. 共享与本地按“事实 vs 策略”切分：探测与降级原语进叶子，需求集与缺失行为留在各脚本；Workshop 的
   `randomToken` 因此**没有**改用带 `Math.random` 兜底的 ID 原语，安全相关令牌继续 fail-closed。
4. 验收发现控制器产物入口是 `installWorkshopTavernController`（不是 host installer），临时视觉 fixture
   据此改成调用入口函数，才渲染出真实恢复卡。
5. 审查指出 `readEmbedCapabilities` 对 `{document: {}}` 这类窗口形状对象仍会抛错；改为
   `typeof document?.createElement === 'function'` 守卫，让 JSDoc 的 never-throw 契约诚实成立。
6. amendment（2026-09-18）曾按“热路径提升探测结果”的思路给快照加每 window 缓存，随即发现它与诊断
   测试的语义冲突（用同一个 jsdom window 改写全局再断言回退分支），且省下的只是十几次属性读取；
   改为在事实模块导出单项读取 `embedHasRandomValues`，热路径按需取一项——共享事实不变，缓存不做。

## [S1] Problem

三个脚本交付面（term widget、applause、workshop）对浏览器能力（engine 特性）的处理完全不对称：term widget 有 `abort-timeout.ts` 三级降级与 `preview-diagnostics` 的 `[运行时能力]` 探测输出、applause 只有两处复制的 `crypto.getRandomValues` 守卫、workshop 完全没有浏览器能力探测（只有宿主接口检查）。与此同时仓库没有任何引擎基线声明（无 browserslist、无 Next 目标、架构文档只记录 JS-Slash-Runner 版本基线），因此无法判定某项能力是"硬需求（出分类通知）"还是"降级项"，现场只能靠猜。

上一轮排查已确认：iframe 内的 Workshop/Wiki app 是 Next 构建，其官方支持面（`next/dist/docs/03-architecture/supported-browsers.md`）为 Chrome/Edge 111+、Firefox 111+、Safari 16.4+；`structuredClone`(Chrome 98/Safari 15.4)、`signal.reason`(98)、`AbortSignal.timeout`(103/16) 全部位于该支持面之内，而 `PointerEvent`(55/13) 更是远低于任何候选基线。

## [S2] Design

### [S2.1] 引擎基线与共享探测落点

- **引擎基线 = iframe 内 app 的官方支持面：Chrome/Edge 111+、Firefox 111+、Safari 16.4+**（低于此档不承诺支持）。基线之内 `structuredClone`/`signal.reason`/`AbortSignal.timeout` 全部可用，因此不为它们新增 gate、分类通知或降级；低于基线时的用户可见失败由诊断自证解释。
- 共享落点沿用已注册的公开叶 `apps/scripts/src/modules/catalog/embed/`（`tooling/verification/module-boundaries/config.ts:1050-1060`，`runtimeKind: browser-safe`，同交付单元内 4 个消费方），不新建 package、不触碰跨 app 边界。
- 新增 `capabilities.ts`：`readEmbedCapabilities(targetWindow: Window | undefined): EmbedCapabilities`，never-throw、纯布尔事实（term widget 现有 9 项 + `abortSignalReason`/`cryptoRandomValues`/`messageChannel`/`structuredClone`）。语义与 term widget 现有探测逐项一致（全部读 `targetWindow` 的全局与 `targetWindow.document`）；`signal.reason` 用 `'reason' in AbortSignal.prototype` 判定。
- **事实的两种读法**（T6）：整份快照 `readEmbedCapabilities` 供诊断与策略判定；单项事实 `embedHasRandomValues` 供热路径（每个 widget 实例取随机 ID）——它不含 `document.createElement` 之类的探测副作用，快照的 `cryptoRandomValues` 也由它给出，因此事实仍只有一处定义。不为整份快照引入每 window 缓存：探测要如实反映调用时刻的 window，缓存与既有"改写全局再断言诊断"的测试语义冲突，收益不抵。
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

- [x] T1: 共享能力探测与 abort 降级原语迁入 `catalog.embed` — acceptance: `readEmbedCapabilities` / `resolveAbortTimeoutStrategy` / `createAbortTimeoutSignal` 经 `@/modules/catalog/embed` 导出，term widget 全部改为消费它且 features 字段、诊断文本、fail-closed 结论、超时策略不变，既有 abort-timeout/runtime/preview-diagnostics 测试通过 (covers: S2.1)
- [x] T2: applause 能力守卫去重 — acceptance: 两处 `createId` 的 crypto 判定收敛为共享探测事实并保留 `Math.random` 兜底，PointerEvent 与 customElements 语义不变，applause 测试通过 (covers: S2.2; depends: T1)
- [x] T3: workshop 诊断自证与消息修正 — acceptance: 最终失败恢复卡显示 `运行时能力`（缺失清单或「全部可用」）与 `浏览器`（UA），其它状态不显示；`cloneHostValue` 缺 `structuredClone` 时给出诚实消息且不改变宿主值不可克隆语义；p-map 调用点注释注明 signal 契约 (covers: S2.2; depends: T1)
- [x] T4: 记录引擎基线与探测约定 — acceptance: `docs/architecture/project-structure.md` 的 Scripts 章节记录引擎基线与"探测只用于诊断、需求集与策略各脚本自持"的约定，tavern 集成文档给出指针 (covers: S2.1)
- [x] T5: 验证与独立审查 — acceptance: 聚焦 vitest、Scripts `test:unit`/typecheck/lint、`validate:module-boundaries`、`build:script`、浏览器验收（workshop-runtime acceptance 与失败恢复卡真实渲染）通过；独立审查含复杂度合理性审计且无 critical finding (covers: S2.1, S2.2, S3; depends: T1, T2, T3, T4)
- [x] T6: 随机 ID 只读单项事实 — acceptance: `createEmbedRandomId` 不再物化整份快照（无 `document.createElement` 探测副作用），`cryptoRandomValues` 与随机 ID 判定共用 `embedHasRandomValues` 这一处定义，并以「读取 `document` 即抛错」的窗口 double 钉住热路径不触碰 document；`catalog/embed` 与 applause 测试全过 (covers: S2.1; depends: T1)
