---
feature: workshop-tavern-bootstrap-failure-classification
status: in-progress
updated: 2026-09-18
branch: compose/tavern-bootstrap-classification
---

# Workshop Tavern Bootstrap Failure Classification

## Report

## [S1] Problem

现场用户在 Tavern 打开创意工坊时只收到兜底提示「创意工坊启动异常」。两类真实原因会被吞进该兜底分支，导致移动端（拿不到控制台）完全不可诊断：

1. **打开前能力校验抛裸 `TypeError`**：`requireOwnerRuntimeCapabilities` 与 `createWorkshopTavernOwnerBridge` 在 bootstrap 阶段（`bootstrap.ts:181/243`）要求整套宿主接口。酒馆助手版本过旧（`getCurrentCharacterId` 为 4.8.12 新增，兼容基线 4.8.14）或宿主为分叉版本（先例：Go-Enhanced 缺 `json_data`）时必然触发，提示不包含缺失接口名。
2. **`instanceof` 跨 realm 判定失效**：loader 与 controller 是两个独立 bundle，各自打包一份 `WorkshopRuntimeAdmissionError`/`WorkshopBootstrapError`。controller 注入宿主页面 realm（`bootstrap.ts:183-187`）后抛出的准入错误，在 loader 侧 `instanceof` 恒为 false，本该显示「已停止运行/正在关闭/版本冲突」等具体提示的场景全部降级为「启动异常」。

## [S2] Design

### [S2.1] 跨 realm 失败原因品牌

- `runtime/contracts.ts` 新增注册表符号 `Symbol.for('@daoyuan/workshop/tavern/failure-reason')`（沿用 `CONTROLLER_LOAD_KEY` 等既有 cross-realm 符号习惯）与两个复用 `ownData` 的 never-throw helper：`brandWorkshopTavernFailure(target, reason)` 写入不可枚举 own 属性；`readWorkshopTavernFailureReason(failure)` 读取该 own 数据属性，hostile/非对象输入返回 `undefined`。两个错误类构造器各自调用 brand；`reason` 字段、`name`、`message` 与 `instanceof` 语义全部不变。
- `bootstrap-notice` 的识别改为：读 brand → 校验是否为本 loader 已知 reason（`notices` 自有键集合）→ 命中显示对应条目；未品牌化错误与本 loader 不认识的新 release reason 一律落 `unknown` 兜底。
- 线上兼容：brand 只新增识别能力，不做迁移。旧 loader 仍用 `instanceof`，行为不变；新 loader + 旧 release controller 与今天一致（不识别）；新 loader + 同 release controller（正常双 realm 组合）恢复具体提示。错误类是本地诊断（不持久化、不跨 bridge），无持久化契约。

### [S2.2] 能力缺失稳定分类

- `WorkshopBootstrapFailureReason` 新增 `'host-api-missing'`：与既有 `'helper-api-missing'` 同族命名（宿主环境缺少接口）；避开 V2 诊断枚举已占用的 `'host-capability-unavailable'`，避免两个分类体系出现近似名。`WorkshopBootstrapError` 构造器新增可选 `readonly capability?: string`。
- owner-bridge 打开路径共 9 个抛错点改为 `new WorkshopBootstrapError('host-api-missing', <原 message 逐字不变>, <接口名>)`：`requireOwnerRuntimeCapabilities` 的 `fetch`、`document.querySelector`、`requiredOwnerContextFunctions` 循环、`getOneCharacter`；`createWorkshopTavernOwnerBridge` 的 `requiredOwnerFunctions` 循环、`eventOn`、`eventRemoveListener`、`createOrReplaceWorldbook`、`builtin.saveSettings`。`getSillyTavernContext` 与 `cloneHostValue` 等 lazy 抛错点不变（bootstrap 流程在这之前已经过 `resolveWorkshopTavernCharacterRefresh` 的已分类 context 检查）。
- 提示文案：title「酒馆接口不完整」；message 以 `{capability}` 占位插入接口标识符（标识符不是隐私，可安全展示），引导更新酒馆助手并在无效时检查酒馆版本兼容，保存内容并刷新整个酒馆页面重试；escalation 行（控制台 `[DaoYuan Workshop]`）与 Toastr 选项不变。capability 字段异常缺失（程序 bug）时以「未知」占位，不产生未定义行为。

## [S3] Out of Scope

- 不改变「打开必须满足全量能力」的 fail-closed 行为；把写侧能力校验推迟到 apply 前是行为变更，需要单独决策。
- 不分类 `getContext()` 自身抛错、`initializeGlobal` 转发的宿主错误、`cloneHostValue` 与 lazy bridge 路径的裸错误；兜底提示继续保持不展示任意 payload（现有测试约束不变）。
- 不改运行时准入行为、console 诊断、公开 `DaoyuanWorkshopAPI`、协议或 CDN 资产结构；不新增依赖。

## Tasks

- [ ] T1: 跨 realm reason 品牌 — acceptance: contracts 提供 brand/read helper 且复用 `ownData`；两个错误类构造器打品牌；bootstrap-notice 以 brand + 已知 reason 集合识别，未品牌化与未知 reason 落 unknown；既有错误类与提示行为测试全部保持通过 (covers: S2.1)
- [ ] T2: 能力缺失分类与文案 — acceptance: 9 个打开路径抛错点改为可分类错误并携带 capability；提示显示缺失接口名与更新酒馆助手指引；console message 与既有未分类路径不变 (covers: S2.2; depends: T1)
- [ ] T3: 验证与独立审查 — acceptance: 聚焦 vitest、Scripts test:unit/typecheck/lint、module-boundaries 通过；独立审查含复杂度合理性审计且无 critical finding (covers: S2.1, S2.2, S3; depends: T1, T2)
