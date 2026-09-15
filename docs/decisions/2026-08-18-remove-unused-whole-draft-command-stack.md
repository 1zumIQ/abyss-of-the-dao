# ADR：删除无人调用的 whole-Draft authoring 命令栈

> 发布状态修订（2026-08-30）：Workshop 已发布。本文的未上线判断只说明当时删除范围；新的 persisted/cross-process contract 变更遵循 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Closed (not implemented)
>
> 日期：2026-08-18
>
> 关闭原因：本 ADR 不再实施；现有 whole-Draft command stack 和 current-draft source 的所有权边界维持不变。本 ADR 中的目标删除不应被当作当前架构事实。
>
> 修订注记（2026-08-25）：whole-Draft 命令栈已在
> `refactor(workshop): simplify authoring review publication flow` 中实际删除；上文
> “栈仍存在”的描述仅对 2026-08-18 至 2026-08-25 期间有效。
>
> 依据：[Workshop Authoring Editor](../architecture/workshop-authoring-editor.md)、[Schema 演进](../architecture/schema-evolution.md)、[Workshop 数据库 consolidation](2026-08-13-workshop-database-consolidation-rebaseline.md)

## Context

Workshop Authoring 的现行浏览器架构已经按编辑区域拆分读写：列表返回摘要，正文按区域惰性加载，写入通过 section command、全局 revision 和 CAS 串行化。[workshop-authoring-editor.md](../architecture/workshop-authoring-editor.md) 明确规定完整 Draft 读取/写入只供服务端内部校验、submission、diff 和 publication 使用，不能穿越 Route Handler、Server Component props 或其它浏览器边界。

代码中仍保留一套更早的、公开命令形态的完整 Draft 栈：

- domain contracts：`getAuthoringDraftCommandSchemaV1`、`listAuthoringPackagesCommandSchemaV1`、`saveAuthoringDraftCommandSchemaV1` 及 whole-Draft response types；
- `WorkshopAuthoringService` 的 `getDraft`、`listPackages`、`saveDraft`；
- `WorkshopAuthoringPersistence` 与 Drizzle 实现中的同名方法；
- `WorkshopAuthoringRequestService` 的同名 browser/request-facing methods；
- [authoring-http.ts](../../apps/workshop/src/app/workshop/api/_lib/authoring-http.ts) 中没有 route 使用的 `workshopLoadedAuthoringDraftHttpResponseSchemaV1` 与 `workshopAuthoringPackageListHttpResponseSchemaV1`；
- 围绕这些入口的 contract、service、request-service 和 persistence 测试分支。

聚焦排除测试和 Registry 的生产调用后：

- `listPackages` 没有 Authoring route/UI 消费者；Authoring dashboard 使用独立 bounded read model；
- `saveDraft` 没有 route/UI 消费者；编辑器使用 section mutations 和 `mutateDraft`；
- request-service 的公开 `getDraft` 没有 route/UI 消费者；
- 唯一仍依赖 service `getDraft` 的真实路径是 request-service 内部的 `loadDraftForAssetMutation()`，用于在 asset rename/delete 前读取完整 Draft、校验 revision 并重写 README/style 引用。

服务端已经存在更窄的 owning capability：[current-draft-source.ts](../../apps/workshop/src/modules/authoring/server/current-draft-source.ts) 与 [drizzle-current-draft-source.ts](../../apps/workshop/src/modules/authoring/server/drizzle-current-draft-source.ts) 读取并物化当前 Draft，执行 storage integrity 校验和 actor/package capability 判断。Draft diff 与 resolution preview 已消费这条边界。

因此，保留整个公开形状的 get/list/save stack 只为一个内部 asset mutation read，是 ownership 倒置：内部读取需求让一个被架构禁止暴露给浏览器的通用命令栈继续存在。

## Decision drivers

- browser authoring 继续只使用 bounded section projections 和 mutations；
- 服务端内部需要完整 Draft 不等于需要 browser/request-facing whole-Draft API；
- asset mutation 必须保留 revision、ownership、storage integrity 和 401 / `DRAFT_NOT_FOUND` 语义；
- 删除闲置 API 时复用现有 current-draft source，不再新建第二套 repository；
- 不因测试覆盖较多就把没有生产消费者的接口误认成契约。

## Decision

若接受本 ADR：

1. 删除 Authoring domain 中只服务于 whole-Draft get/list/save 的 command schemas，以及 `authoringPackageListItemSchemaV1` / `AuthoringPackageListItem` 等 browser-shaped response types；
2. 从 `WorkshopAuthoringService`、`WorkshopAuthoringPersistence`、Drizzle persistence 与 `WorkshopAuthoringRequestService` 删除 `getDraft`、`listPackages`、`saveDraft`；
3. 删除未使用的 `workshopLoadedAuthoringDraftHttpResponseSchemaV1`、`workshopAuthoringPackageListHttpResponseSchemaV1` 及对应 imports；保留仍由 section mutations 消费的 saved-Draft HTTP response；
4. 让 asset rename/delete 的预处理通过既有 `WorkshopAuthoringCurrentDraftSourcePersistence` 读取当前 Draft，并在 owning module 中执行相同 capability、integrity 和 revision 校验；
5. 保留 section mutation、`mutateDraft`、read model、current-draft source、diff、submission、review 和 publication 所需的完整 Draft 内部读取；
6. 删除只证明被移除入口的测试 case；把仍有价值的存储损坏、owner/capability、revision conflict、next-version 和 asset reference rewrite 行为迁移到其真实 owning boundary 验证一次，不删除 test file 或 `describe`。

不要以 deprecated wrapper、返回 404 的空 route 或 compatibility alias 保留这些接口。Workshop 尚未上线，且没有生产 route 绑定它们。

## Semantic preservation for asset mutations

迁移 asset mutation 不能简单把 `getDraft` 换成一次裸数据库查询。新路径必须保持：

- 未登录请求仍映射为 401；
- 已验证身份但无 owning Draft 时，lazy profile creation 回滚并返回 `DRAFT_NOT_FOUND`；
- 不可编辑 package 继续执行现有 capability/error mapping；
- persisted base/slices 必须经过当前 storage integrity 解码；
- `expectedRevision`、asset existence、path conflict 和 reference rewrite 在写入前校验；
- rename/delete 的事务、outbox 与 private image GC handoff 顺序不变。

最简单的实现应是给 request-service 注入现有 current-draft source capability，或在 authoring owning service 中增加一个仅供 asset mutation 使用的窄方法。若一个“通用 internal query framework”比现有三处直接消费者更复杂，应拒绝该抽象。

## Contract boundary

必须保持：

- 所有现行 `/workshop/drafts/**` 页面、section API、表单与 mutation 行为；
- Draft Envelope、base/slice canonical bytes、hash 和 database schema；
- authoring dashboard、diff、submission、moderation、publication 与 asset 生命周期；
- identity/session、quota、CAS、outbox 和错误映射；
- Registry 中另一个不同领域的 `listPackages`，它不在本提案范围内。

允许删除：

- 没有 route/UI 绑定的 Authoring whole-Draft commands；
- 仅由这些 methods 串起的通用 service/request/persistence 表面；
- 从未作为 HTTP response 发出的 whole-Draft schema。

## Implementation and verification

1. 先为 asset rename/delete 的现行可观察结果建立或确认窄测试：成功、未登录、无 Draft、revision conflict、引用重写失败和 cleanup handoff；
2. 将 asset read 切到 current-draft source，并确认数据库事务和 actor context 未改变；
3. 删除 whole-Draft methods、contracts、实现和只属于它们的测试；
4. 用排除测试的 `rg` 证明 Authoring 领域不再暴露 `getDraft`、`listPackages`、`saveDraft`；
5. 运行 authoring request-service、asset、current-draft-source、section mutations 与 Drizzle integration 的窄测试；
6. 运行 Workshop typecheck；若 public exports 或 route bundle 受影响，再运行 Workshop build。

## Consequences

正面影响：

- service、request-service、persistence 与 domain contract 重新与实际 section-based UI 对齐；
- 完整 Draft 只从明确的内部 capability 读取，不再存在误用为 browser API 的通道；
- 删除重复的 list/get/save 测试矩阵和 Drizzle 查询路径；
- asset mutation、diff 与 preview 可以围绕同一个 storage-integrity source 收敛。

让渡：

- 仓库内调用者不能通过一个通用 Authoring service 一次读取或替换整个 Draft；
- 未来新的服务端用例必须选择 current-draft source、read model 或专用 mutation，而不能复活 browser-shaped whole-Draft command。

## Rejected alternatives

### 只删除 request-service methods，保留 service/persistence 备用

拒绝。除 asset 内部读取外没有生产消费者；迁移该读路径后，保留备用层只会继续制造错误的可用性暗示。

### 让 asset mutation 拼接所有 section read models

拒绝。read model 为 bounded browser projection 所有，不是完整 Draft 的内部 integrity source；拼接会重复物化规则并制造不一致窗口。

### 删除所有完整 Draft 读取

拒绝。diff、submission、resolution preview、publication 和 asset reference rewrite 仍有真实的服务端完整数据需求。本提案删除的是通用公开形状，不是内部领域能力。
