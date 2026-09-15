# ADR：Workshop 采用单向内部模块与显式运行时装配边界

> 状态：Superseded（机制已落地并随 `pnpm check` 强制运行；现行条目与 entry family 政策以
> [`2026-08-24-module-boundaries-entry-family-policy.md`](./2026-08-24-module-boundaries-entry-family-policy.md)
> 与 [`../architecture/workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md) 为准）
>
> 日期：2026-07-27
>
> 详细规格：
> [`../architecture/workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
>
> 上位 ADR：
> [`2026-07-15-modular-monolith.md`](./2026-07-15-modular-monolith.md)

## Context

Workshop 当前没有跨 app 源码导入、workspace deep import 或文件级循环，现有
module-boundary validation 也通过。但按业务模块聚合后，shell、content-diff、
publication、validation、resolution、identity、review、authoring、assets、
dymod、registry 与 local-preview 形成闭合依赖。

同时存在四类边界扩张：

1. 根 `'use client'` barrels 把静态展示和完整 editor/preview 图推入所有页面；
2. server barrels 同时充当无副作用公共 API 与构造数据库、Workflow、Blob
   singleton 的 composition root；
3. App Router `_lib` 目录承担 publication/review application orchestration；
4. HTTP codec、权限策略、last-admin 和 Markdown 安全策略存在多个生产事实源。

这些问题已经体现为约 1.02 MiB gzip 的公开首载、20 MiB 以上的多数 function
trace、未来 schema fail-open 风险和难以局部验证的巨型单元。只拆文件或增加
barrel 不能改变依赖方向。

## Decision drivers

- 保持现有模块化单体，不引入微服务或通用 DI framework；
- 让 bundle、function trace 和测试依赖与实际 runtime ownership 对齐；
- persisted/cross-process contract 只有一个严格 codec；
- app delivery、application service、domain policy、adapter 与 runtime
  composition 的责任可被静态检查；
- 允许小步迁移并保留现有 facade、URL、API 和行为；
- app-local 复用不因“看起来通用”而提前进入 `packages/*`。

## Considered options

### 1. 只拆巨型文件，保留现有根 barrels

拒绝。它改善行数但不改变 client/server boundary、side effect 或依赖方向，
也不能降低 bundle 与 function trace。

### 2. 引入容器式 DI 与全局 service registry

拒绝。Workshop 已有清晰 ports 与 runtime adapters；全局容器会扩大间接依赖，
增加测试装配和运行时错误，不符合小范围重构要求。

### 3. 保留模块化单体，使用显式入口与少量 composition roots

提议接受。按现有 bounded context 重新归属 identity、status、codec、policy 与
application service；通过 focused exports 和静态 gate 维护方向。

## Decision

1. `app/**` 只拥有 delivery adapter：解析 request/params、调用严格 codec、
   执行 route 级 auth/cache policy、调用 application service，并构造
   `Response`。跨事务、Workflow dispatch、重试、状态 projection 与业务策略
   属于 owning module。
2. Publication 拥有 publication identity、attempt 与 release status；review
   单向消费 publication contract。兼容期间可以从旧位置窄 re-export，但不能
   继续维护第二份 schema。
3. Persisted、HTTP、Worker 与其它跨进程 contract 的 strict codec 跟随 owning
   domain/transport。writer 与 reader 复用同一 codec；未知未来
   `schemaVersion` 必须 fail closed。
4. 每个 UI 模块按需提供：
   - server-safe/static leaf；
   - 窄 client entry；
   - 不含 `'use client'` 的类型或纯展示入口。
   根 barrel 不得用一个 directive 把所有导出变成 client boundary。
5. Server 模块区分：
   - 无副作用的 domain/application/port API；
   - focused adapter；
   - 显式 `server/runtime` composition。
   低层 adapter 不得从 composition root 反向导入单个 helper。
6. Runtime singleton 只在 route、workflow、worker 或 owning module 的显式
   composition entry 构造。普通 import 不应隐式打开数据库、读取环境配置或
   拉入无关 provider。
7. Module boundary gate 同时检查 file graph 与 source-area/module graph。
   不允许未经登记的 module-level SCC；兼容 re-export 必须有删除条件。
8. 正确性关键 policy 在 owning bounded context 内只有一个生产实现。调用者
   复用 policy/query，不复制 SQL predicate 或正则。
9. 巨型单元保留现有 public facade，优先抽取：
   - pure reducer/projection；
   - I/O coordinator；
   - lifecycle/lease/cancellation。
   不在同一切片重写协议、UI 和持久化。
10. 新 runtime 代码只有在至少两个 delivery units 已真实消费时才进入
    `packages/*`。Workshop 内部 HTTP helper、presentation helper 与 module
    policy 保持 app-local。
11. Consumer runtime 分成两个窄生命周期：
    - 长驻 `RegistrySession` 只拥有已验签且固定 generation 的公开
      Registry handle、公开 projection query 与按需 ReleaseDocument 读取；
    - `PreviewSession` 在首次加入、锁定、导入、打开依赖预览或进入本地配置时
      才加载 Solver Worker、WASM、Tavern 与本地闭包，并从同一个
      `RegistrySession` 取得固定 snapshot bytes。
    这两个生命周期不是通用 session framework；它们是 registry 与
    local-preview 各自的 focused composition。当前不增加第二个 Registry
    Worker；若可重复测量证明主线程公开查询超出预算，再以不改变契约的独立切片
    迁移执行位置。

## Consequences

### Positive

- client/server boundary 与 route ownership 可从 import graph 直接理解；
- 公开 bundle 和轻量 function 不再被无关 editor、Sharp 或 Workflow 污染；
- contract 与正确性 policy 漂移由结构上消除；
- application service 和 adapters 可以独立测试；
- 巨型单元能在保持外部 facade 的情况下渐进拆分。

### Costs

- 迁移期需要 focused entry 与少量兼容 re-export；
- module SCC gate 建立前必须先登记当前依赖并定义删除顺序；
- route、test 与 runtime imports 会产生机械调整；
- bundle/function trace 预算需要新的可重复测量脚本。

### Guardrails

- 不创建根级 “utils/services/components” 万能 barrel；
- 不以 DI interface 包装每个纯函数或稳定依赖；
- 不为了行数指标拆出无所有权的薄文件；
- 不把 app-local helper 提前发布为共享 package；
- 不通过类型断言或动态 import 掩盖真实 server/client poisoning；
- 不在兼容 re-export 中复制 schema 或业务实现；
- 不因结构重构改变 URL、HTTP、Auth、RBAC、Registry 或 DOM/CSS 行为。

## Decision log

| ID | 问题 | 状态 | 结果/推荐 |
| --- | --- | --- | --- |
| D-001 | `app/**` 是否允许拥有跨事务业务编排 | Proposed | 否；只保留 delivery adapter |
| D-002 | publication/review identity 与 status 归属 | Proposed | publication 拥有，review 单向消费 |
| D-003 | transport codec 是否允许 UI/route 各自定义子集 | Proposed | 否；writer/reader 共用 owning codec |
| D-004 | static/client/server/runtime 是否使用显式入口 | Proposed | 是；禁止混合根 barrel |
| D-005 | 是否引入通用 DI container | Rejected | 保留显式 composition function/runtime entry |
| D-006 | boundary gate 是否增加 module-level SCC | Proposed | 是；与 file-cycle gate 并行 |
| D-007 | Workshop helper 是否默认下沉共享 package | Rejected | 至少两个 delivery units 真实消费后再下沉 |
| D-008 | consumer Registry 与 Preview 是否共用 eager Worker | Accepted | 否；eager 轻量 RegistrySession + lazy PreviewSession，共用同一固定 generation，不预建第二个 Registry Worker |
