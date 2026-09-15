# ADR：Workshop 私有读取采用 SWR 客户端数据面

> 状态：Implemented（2026-07-24 随 `feat(workshop): migrate private data to SWR` 落地）
>
> 日期：2026-07-24
>
> 详细规格：[`../architecture/workshop-client-data-plane.md`](../architecture/workshop-client-data-plane.md)
>
> 认证上位 ADR：[`2026-07-23-capability-driven-auth-flow.md`](./2026-07-23-capability-driven-auth-flow.md)

## Context

Workshop 的 Dashboard、审核和发布页面当前由动态 Server Component 读取私有
projection。局部状态变化普遍通过 `router.refresh()` 同步；Dashboard 在发布
流水线处于瞬态时还会每 5 秒刷新整棵 RSC。现有 Route Handler、领域 service、
Zod HTTP codec 和 mutation 结果已经足以提供精确资源读取，但客户端没有统一的
读取 cache 与失效边界。

继续增加审核、发布和管理能力会放大整页刷新成本，并让各组件分别实现 interval、
focus、dedupe、loading 和 mutation 后同步。项目需要一个 app-local 客户端读取
层，同时不能把 Cookie/DPoP、Workshop profile/RBAC、CAS 或领域状态机下放给
浏览器 cache。

## Decision drivers

- 一次完成已登记私有交互页面的读取所有权迁移；
- 保留 App Router、现有 URL、Route Handler 与 Server Component shell；
- 精确刷新 Dashboard、审核和发布 projection；
- 复用成熟的 cache、请求合并、重新验证和 mutation 协调能力；
- 不建立自研通用 query framework；
- 不扩大 DPoP 权限或把缓存误作授权；
- SWR 不依赖 auth、credential 或 auth policy，认证变化不得传播到资源 key、
  hook 与失效关系；
- 账户切换、embed fallback 和角色变化必须 fail closed；
- Public Registry、Local Preview 与 Draft Editor 复杂本地状态保持原所有权。

## Considered options

### 1. 继续使用动态 RSC 与 `router.refresh()`

拒绝作为目标态。它保持实现简单，但局部轮询和 mutation 会重复执行无关读取与
Flight 投影，也不能为多个组件提供精确的共享 key 和失效关系。

### 2. 为每个页面手写 `useEffect + fetch + setInterval`

拒绝。它会重复 loading/error、请求合并、stale result、防隐藏轮询和 mutation
竞态处理，正是本决策希望收敛的基础能力。

### 3. 使用 SWR 管理 Workshop 私有 read model

接受。SWR 只管理 browser-safe projection、in-flight 请求和重新验证；
领域 hook 直接复用现有 typed API client，transport/auth 留在其下方的 request
adapter；Route Handler 仍在每次请求中验证当前认证、profile 和 RBAC，
mutation client 仍拥有命令与一致性语义。

### 4. 把全部 Workshop 数据与领域状态改成纯客户端 query

拒绝。已登记私有 read model 使用静态/轻量 RSC shell 加客户端 SWR，但公开
Registry 的可信 generation、Local Preview、二进制传输、草稿
autosave/conflict 和服务端 shell 不属于同一种读取问题；把这些也统一到 SWR
会破坏既有所有权并增加客户端复杂度。

## Decision

1. 在 `apps/workshop` 直接依赖稳定 SWR v2；provider、fetcher、key 与 error
   mapping 保持 app-local，并且不得依赖 `@daoyuan/auth`、session、credential
   或 auth policy。
2. 一个协调迁移覆盖 authoring Dashboard、review queue、submission
   detail/section、publication status，以及全部 Administration read model。
3. 已登记页面采用静态/轻量 RSC shell 加纯客户端 SWR 私有读取。RSC 保留 zone
   gate、metadata、路由形状和静态布局，不读取私有 projection 或生成私有
   `fallbackData`。
4. 领域 hook 直接复用现有 typed API client，不为每个资源增加 interface/port
   类层级。SWR key 只描述资源身份；transport 与 auth 由 client 下方的 request
   adapter/facade 拥有，后续认证或 policy 变化不得要求修改 SWR key、hook、
   cache 或失效矩阵。
5. Authoring、review 与 publication 私有读取当前固定使用
   `primary Cookie → embed Cookie fallback`；每次 Route Handler 都重新验证
   Workshop actor 和权限，Cookie 不可用时不得尝试 DPoP。
6. `workshop.artifact-download.v1` 独立使用
   `primary Cookie → embed Cookie fallback → DPoP consumer fallback`。DPoP
   只通过现有显式 consumer policy/facade port 使用；artifact capability 和
   Blob bytes 不进入 SWR cache。不得建立可以为任意 Workshop SWR key 自动
   降级 DPoP 的 fetcher 或全局 `fetch` interceptor。
7. Workshop Auth Provider 与 SWR Provider 之间只有一个薄
   `DataScopeBridge`。bridge 当前把 `snapshot.sessionRevision` 映射成通用
   `scopeKey`；`scopeKey` 变化时 remount `SWRConfig` 并创建新的内存 `Map`。
   不逐 key 清理、不把 scope 放入资源 key，也不把 bridge 发展成服务或事件
   总线。同账户 refresh 的冷缓存暂时接受，不设计 principal fingerprint。
8. mutation 保留现有 command client、CAS、mutation ID、审计和 unknown
   outcome。普通 mutation 成功后精确 `mutate(key)`；Draft Editor mutation
   继续由 `DraftMutationCoordinator` 管理。不建立通用 optimistic/
   `populateCache` 协议。
9. Public Registry、Local Preview 与 artifact bytes 不迁移。Draft Editor
   保留动态 RSC bootstrap，核心 revision-bearing state 由
   `DraftMutationCoordinator` 独占，不进入 SWR。
10. Draft Editor 的 side-effect-free typed GET projection 可以进入 SWR，
    包括 validation status/findings、draft diff、resolution preview 与只读
    query。key 必须绑定对应 revision/run identity，且不得把 revalidation
    结果写回可编辑 section。
11. 全局只启用 focus/reconnect revalidation；只为 Dashboard、publication 和
    validation run 的机器驱动瞬态状态启用有界 interval。Review 与
    Administration 不轮询，hidden/offline 不刷新；确定性 4xx 与 decode error
    不重试，普通网络错误和 `503` 最多自动重试 2 次。

Administration 的切换前置条件是补齐 Card Manifest typed GET，并把当前 page
loader 与 API request service 的访问差异收敛到统一的服务端 access-policy
adapter。Route Handler 和认证事实源继续拥有认证与资源隐藏 policy；本 ADR
既不固定也不改变该 policy。

全部决策已接受。该状态只代表目标架构收敛；SWR 依赖、provider/bridge、页面
迁移、Admin policy parity、Card Manifest GET、测试与浏览器验收仍待实现，
不能作为 Preview 或 Production 已迁移的证据。

## Consequences

### Positive

- 局部状态不再要求整页 RSC 刷新；
- Dashboard、审核和发布共享一致的 cache、dedupe 和刷新策略；
- mutation 的失效范围变得可枚举、可测试；
- embed 页面可以保留 document 与内存状态；
- 后续页面不需要继续复制手写轮询。

### Costs

- Workshop 增加一个客户端依赖和少量 bundle；
- 必须建立稳定 key、薄 scope bridge、错误矩阵和 mutation 失效矩阵；
- 硬导航需要等待 hydration 和首次 GET，并保持 skeleton/access UI 完整；
- Draft Editor 核心仍承担一次动态 RSC bootstrap；
- 同账户的权威 session refresh 会清空一次私有内存 cache；
- 角色变化和跨账户切换需要浏览器级回归；
- 一次协调迁移的验证面大于单页面试点。

### Guardrails

- 不得因为 SWR cache 命中跳过服务端 session/profile/RBAC；
- SWR 数据模块不得导入 auth facade、读取 session、选择 credential，或解释
  `ConsumerPolicyId`；
- 不得把 `DataScopeBridge` 扩展成新服务、事件总线或第二套认证状态机；
- 不得持久化私有 projection；
- 不得把 `sessionKey`、credential、auth policy、DPoP grant/token/proof 或
  presigned URL 放入 cache key、日志或遥测；
- 不得用一个通用 auth fetcher 向未登记 route 附加 DPoP；
- 不得让 revalidation 覆盖 Draft Editor 未保存状态；
- 不得用乐观 UI 绕过 CAS、claim generation、mutation ID 或 unknown outcome；
- 不得改变 Public Registry pinned generation 或 Local Preview 的浏览器内存
  边界；
- 不得把“一个合并批次”解释成省略窄测试、浏览器验收或独立部署授权。

## Decision log

| ID | 问题 | 状态 | 结果/推荐 |
| --- | --- | --- | --- |
| D-001 | DPoP 是否只保持 artifact consumer，还是扩张到 review/publication | Accepted | 普通私有读取 primary → embed；artifact consumer 再 fallback 到 DPoP |
| D-002 | 首屏采用 RSC fallback 还是纯客户端读取 | Accepted | 静态/轻量 RSC shell；已登记私有 projection 由客户端 SWR 首次读取 |
| D-003 | SWR 是否理解认证机制或 policy | Accepted | 完全解耦；领域 hook 复用 typed API client，auth 留在 request adapter 下方 |
| D-004 | Administration 是否纳入同一协调迁移 | Accepted | 纳入全部五个页面；先补齐服务端 policy parity 与 Card Manifest GET |
| D-005 | Draft Editor 核心是否让 SWR 拥有读取状态 | Accepted | 保留 RSC bootstrap，由 DraftMutationCoordinator 独占 revision/dirty state |
| D-006 | Editor 只读派生 projection 是否使用 SWR | Accepted | 所有合格只读结果可纳入；revision/run-pinned key，不写回编辑状态 |
| D-007 | cache 以 key scope 还是 provider remount 隔离 | Accepted | 薄 DataScopeBridge 映射 scopeKey，并 remount 新 Map provider |
| D-008 | interval/focus/retry 的领域矩阵 | Accepted | 只轮询机器瞬态；Review/Admin 不增加持续后台流量 |
| D-009 | mutation 如何更新各 read model | Accepted | 普通 mutation 精确 mutate(key)；Draft Editor 继续由 coordinator 管理 |
