# Workshop 客户端数据面与 SWR 迁移规格

> 状态：Implemented（2026-07-24 随 SWR 客户端数据面迁移落地）
>
> 日期：2026-07-24
>
> 架构决策：[`2026-07-24-workshop-client-data-plane-swr.md`](../decisions/2026-07-24-workshop-client-data-plane-swr.md)
>
> 上位认证规格：[`discord-auth-spec.md`](./discord-auth-spec.md)、[`auth-dpop-v2.md`](./auth-dpop-v2.md)
>
> Workshop 平台事实源：[`workshop-content-platform.md`](./workshop-content-platform.md)

本文定义 Workshop 私有交互页面从整页动态 RSC 刷新迁移到 SWR 客户端读取模型的
目标边界。本文只拥有资源标识、读取缓存、重新验证和 mutation 后同步语义；
Cookie、embed Cookie、DPoP、auth policy、Workshop profile/RBAC、审核与发布
领域规则仍由各自现有事实源拥有。SWR 数据层不得依赖认证实现；认证实现只能在
其下游请求适配层和服务端边界变化。

## 1. 目标

1. 一次协调迁移 Dashboard、审核、发布和 Administration 页面，不长期保留
   两套页面读取模型。
2. 把局部状态刷新从 `router.refresh()` 收敛为精确资源重新验证，避免重复执行
   无关 Server Component、会话读取和 React Flight 投影。
3. 保留每次 HTTP 请求的服务端 Cookie 验证、Workshop profile/RBAC、CAS、
   mutation ID、审计和领域门禁；SWR cache 永远不是权限事实源。
4. 复用现有 Zod HTTP codec 和 Route Handler，不增加未验证 JSON、跨 app
   source import、第二套认证协调器或通用 Bearer client。
5. 让客户端缓存按组合层注入的不透明 data scope 隔离；SWR 不读取 session、
   credential 或 auth policy。退出、账户切换和权威访问上下文变化仍不得短暂
   展示前一账户的私有数据。
6. 后续认证机制或 policy 变化时，只替换认证 facade、请求适配器或 Route
   Handler；SWR key、hook、cache 和失效关系保持不变。

“一次协调迁移”表示在一个已验收的目标架构中切换全部已登记页面，而不是把
Workshop 的每个请求都改成 `useSWR`。公开 Registry、浏览器本地预览、
artifact bytes、上传流和草稿编辑器的本地 mutation coordinator 不是普通
SWR 读取资源。

## 2. 当前问题

Workshop 当前大量私有页面使用动态 Server Component。Dashboard 在存在
`validating`、`awaiting_review`、`approved` 或派生 `publishing` 状态时每 5 秒调用一次
`router.refresh()`；审核决定、发布重试和多项管理 mutation 成功后
也依赖整页刷新。

这些刷新会重新执行页面拥有的全部读取和 RSC 投影，即使实际变化只属于一个
Dashboard read model、一条 review submission 或一个 publication status。当前已经
存在以下可复用边界：

- `/workshop/api/authoring/dashboard`；
- `/workshop/api/review/submissions` 及 submission detail/section GET；
- `/workshop/api/review/publications/:releasePublicationId`；
- 对应 browser-safe Zod schema、Envelope decoder 和 same-origin HTTP
  handler；
- mutation 返回的权威状态、CAS token、mutation ID 与不确定结果分类。

因此迁移的主要工作是统一客户端读取所有权和失效关系，不是重新设计数据库或
领域 service。

## 3. 迁移范围

### 3.1 已登记目标

| Surface | SWR 资源 | 刷新触发 |
| --- | --- | --- |
| 创作 Dashboard | 当前账户 Dashboard read model | 初次接管、focus/reconnect、存在瞬态 stage 时定时刷新、相关 mutation 成功 |
| 审核队列 | 规范化 query/cursor 对应的 queue page | 导航、focus、审核 mutation 成功 |
| Submission 审核详情 | detail 与当前 section 的独立读取模型 | 导航、focus、decision 成功 |
| 发布状态页 | publication status/attempt projection | focus、retry 成功、状态非终态时定时刷新 |
| Submission 内嵌发布状态 | 与独立发布页共享同一 publication key | 与发布状态页相同 |
| Admin 发布者列表/详情 | 规范化 query/cursor 与独立 history page | 导航、focus、账号状态或角色 mutation 成功 |
| Admin 内容/版本治理 | package/release governance read model | 导航、focus、下架或恢复 mutation 成功 |
| Admin Card Manifest | 指定 Core version 的只读 catalog projection | 导航与显式重新验证 |

审核队列继续以 URL query/cursor 作为可分享、可返回的导航事实源。SWR key
必须由已通过现有 schema 规范化的 query 构造，不能接受任意对象、重复 query
key 或非 canonical cursor。

### 3.2 默认不迁移

- Public Registry 和其 trust-verified pinned generation；
- Local Preview、Worker、Tavern bridge 与浏览器内存中的临时方案；
- private artifact 的 Blob 第二跳和二进制内容；
- Draft Editor 的 dirty state、autosave、revision conflict、navigation guard
  与 `DraftMutationCoordinator`；
- Workflow、maintenance、publication dispatcher 等机器内部接口。

Draft Editor 中纯只读、可独立失效的 validation、diff、resolution 与查询
projection 可以进入 SWR；不得让后台 revalidation 覆盖未保存的本地编辑状态。

### 3.3 Administration 迁移前置条件

Administration 当前有 publisher list/detail、package/release governance 与
Card Manifest catalog 五个动态页面。前四类已有 browser-safe GET API；Card
Manifest 仍需补齐等价 typed read endpoint。五个页面全部纳入同一协调迁移，
但切换前必须：

- 在服务端 access-policy adapter 中精确保留当前认证、授权与资源隐藏语义；
- 让 GET 与 mutation Route Handler 使用同一 policy boundary，不能依赖 RSC
  page loader 提供额外门禁；
- 补齐 Card Manifest browser-safe response codec 与 GET endpoint；
- 保持 SWR/resource key 对具体 auth policy 完全无感。

当前 page loader 与 API request service 的 session gate 并不完全同形；在完成
上述等价性验证前，Admin 页面不得切换为纯客户端读取。

### 3.4 Draft Editor 核心例外

Draft Editor 核心明确不迁移到 SWR：

- Editor shell 与当前 section 继续由动态 RSC bootstrap；
- `DraftMutationCoordinator` 独占全局 revision、section value、dirty/saving/
  reconciling/conflict state 和 FIFO mutation；
- SWR cache 不保存 editor shell、basic、entries、readme、relations、assets 或
  styles 的可编辑 snapshot；
- focus/reconnect revalidation 不得把服务端 snapshot 直接写入编辑表单；
- editor 的 mutation reconciliation 继续调用 coordinator 所持有的 typed
  section adapter。

这是一处有意保留的动态 RSC 岛，不属于迁移遗漏。只读派生 projection 可以由
SWR 独立缓存和刷新。

## 4. 外部认证与授权兼容约束

本节描述 Workshop HTTP 边界当前必须保持的可观察行为，不是 SWR 数据层的依赖
或职责。SWR 不选择认证方式、不执行 credential fallback，也不判断 consumer
policy。

### 4.1 Cookie 读取

普通 Workshop 私有读取使用现有固定顺序：

```text
valid primary Cookie
  → otherwise valid embed Cookie
  → otherwise unauthenticated
```

同一请求有两个不同账户的合法 Cookie 时 primary 固定胜出。每次 Route Handler
请求都重新验证 session，再从 Workshop PostgreSQL 读取当前 profile/RBAC；
浏览器 cache 中的旧成功响应不能跳过这一步，也不能延长 Cookie 或角色有效期。

所有私有读取响应保持 `private, no-store`，不得进入 CDN、Runtime Cache、
Service Worker、Cache Storage、`localStorage` 或 IndexedDB。SWR 的默认
内存 cache 只在当前认证 scope 内复用。

明确公开的 Registry 下载量与 targets 查询复用现有解码及错误处理，但显式使用
`cache: 'default'`、`credentials: 'omit'`，让响应头决定浏览器/CDN 复用；通用 helper 默认仍为
私有 `no-store` + same-origin 凭据。公开选项不改变作者保存、审核、管理和其他私有读取的策略。

### 4.2 DPoP 边界

Workshop 固定使用两条互不混合的认证链路：

```text
authoring / review / publication
  = primary Cookie → embed Cookie fallback

workshop.artifact-download.v1
  = primary Cookie → embed Cookie fallback → DPoP consumer fallback
```

普通私有读取即使 Cookie 不可用也不得继续尝试 DPoP，必须按现有 Auth
presentation 显示失败或要求打开精确顶层 Workshop。当前已登记的 Workshop
DPoP consumer 只有 `workshop.artifact-download.v1`；它只允许调用 canonical
artifact capability endpoint，不能转换为 `WorkshopActor`，也不能读取或修改
authoring、submission、review、publication、governance 或 administration
资源。

迁移不得引入一个“Cookie 失败就对任意 URL 自动附加 DPoP”的通用 fetcher。
允许 DPoP 的资源必须由认证层显式携带编译期 `ConsumerPolicyId`，并通过
`BrowserAuthFacade.fetchConsumer()` 的 method/path allowlist；SWR key、hook
和 cache 不得包含或解释这个 policy。

领域 hook 直接复用现有 typed API client；client 下方的请求适配器负责调用
当前 transport。未来 Cookie、facade 或 policy 改变时，替换该适配器而不改变
SWR key 或 hook。不得为了本迁移给每个资源再发明 interface/port 类层级。
artifact 下载继续由现有 Auth facade 和一次性 capability client 拥有，不进入
SWR cache。SWR provider 不代理全局 `fetch`，也不拦截 facade 的 token
exchange、proof 或 resource retry。

## 5. SWR 读取模型

### 5.1 Provider 与 cache scope

Workshop 只建立一个 app-local SWR provider。它不得进入 `@daoyuan/auth`、
`@daoyuan/ui` 或其它 app，也不得持久化 cache。SWR 数据模块不得导入
`@daoyuan/auth`、读取 session、订阅认证事件，或把 credential/policy 放入
key。

Workshop Auth Provider 与 SWR Provider 之间只增加一个 app-local 的薄
`DataScopeBridge`。bridge 是唯一理解当前 auth 生命周期的组合层；它目前把
`snapshot.sessionRevision` 映射为通用、不含秘密的 `scopeKey`，未来 auth
变化时只替换这层转换。

依赖方向固定为：

```text
Workshop Auth Provider
  → DataScopeBridge
    → SWRConfig（按 scopeKey remount，新建 Map）
      → 领域 hooks
        → 现有 typed API client
          → request adapter
            → Route Handler / 服务端鉴权
```

`scopeKey` 变化时以 React `key` remount `SWRConfig`，并由 `provider` 创建
全新的 `Map`。旧私有 cache 与属于旧 provider 的迟到结果整体失去可见性；
禁止逐 key 清理，也禁止把 scope 放进每个资源 key。同账户 session refresh
造成一次冷缓存是当前接受的安全优先取舍；没有真实性能数据前不设计 principal
fingerprint。

`scopeKey` 只是组合层传入 Provider 的值，不得发展成新服务、事件总线或认证
抽象。DPoP consumer authorization 不创建额外 SWR scope；其状态继续只由
Auth facade 和 artifact client 处理。

### 5.2 Typed API client 与 fetcher

每个领域 hook 直接调用现有 typed API client，并返回其已经 Zod 解码的
projection。允许按 tuple key 写很薄的 fetcher adapter，但不再为每个资源增加
新的 interface、port 或 class 层级。hook/fetcher 不得导入 auth facade、选择
credential、携带 `ConsumerPolicyId` 或读取 session generation。

typed API client 下方的普通 Workshop HTTP adapter 当前固定：

- same-origin URL；
- `credentials: "same-origin"`；
- `cache: "no-store"`；
- `Accept: application/json`；
- 从 `unknown` 读取并通过所属领域的 Zod codec 解码；
- 保留 `401`、`403`、`404`、`409`、`429`、`503` 与网络/解码错误的稳定分类。

`credentials: "same-origin"` 是当前 request adapter 的 transport 细节，不是
SWR contract；未来认证变化只能替换 adapter。DPoP consumer transport 不由 SWR
自行生成 proof、交换 token 或恢复登录。当前 artifact 能力是单次操作数据，
不进入 SWR；credential、proof、grant、token exchange response、签名 URL
和 artifact bytes 都不能写入 SWR cache。

### 5.3 初始数据

已登记私有 read model 采用“静态/轻量 RSC shell 后纯客户端 SWR 读取”：

- RSC 只保留 zone gate、metadata、路由形状校验和静态布局；
- page/layout 不直接读取私有 projection，也不向 Flight 注入私有
  `fallbackData`；
- 硬导航先呈现现有 skeleton，hydrate 后由 client boundary 发起首次 GET；
- API 仍在每个请求中执行服务端认证、profile/RBAC 和领域校验；
- 客户端导航可复用当前 data scope 内的 SWR cache；
- hydrate 后的读取错误不能把旧授权数据永久保留为成功；
- `401/403` 必须撤下受保护 projection，并交由现有 auth/access UI 呈现。

### 5.4 Editor 只读派生 projection

所有 side-effect-free、browser-safe 且不承载本地编辑值的 typed GET projection
均可由 SWR 缓存和刷新。SWR 只能读取 coordinator 暴露的 revision/generation
作为 key 输入或启用条件，不能向 coordinator 的 section value 反向写入。

- validation run status 使用以 `validationRunId` 为身份的 key；queued/running
  时按现有 1.5 秒起步、1.5 倍退避、6 秒封顶和连续 3 次错误停止规则刷新；
- validation findings 使用 `useSWRInfinite`，key 至少包含 `draftId`、
  `validationRunId` 与 page offset。每页 response 的 `validationRunId` 必须与
  key 完全相同；新 run 使用全新 key，不把旧页拼入新报告；
- draft diff 使用包含 `draftId` 与 coordinator revision 的 key。只在
  coordinator 没有 dirty、saving、reconciling 或 conflict section 时启用；
  revision 改变立即撤下旧 diff；
- resolution preview 同样使用 `draftId + coordinator revision` key。relations
  尚未保存时 key 为 `null`；保存成功后启用新 revision，response revision
  不匹配时丢弃结果并交给 coordinator 的冲突语义；
- Registry target 等只读搜索可使用规范化、debounced query key，但不能把
  输入框交互状态放入 SWR。

二进制 asset preview、上传流、editable section snapshot 和 mutation outcome
不因“GET/只读”标签自动进入 SWR，仍服从各自既有所有权。

### 5.5 重新验证

全局默认只启用 `revalidateOnFocus` 与 `revalidateOnReconnect`，全局
`refreshInterval` 为 `0`，`refreshWhenHidden` 与 `refreshWhenOffline` 为
`false`。资源按领域显式覆盖：

| 资源 | Focus/Reconnect | Interval |
| --- | --- | --- |
| Dashboard | 开启 | 含 `validating`、`awaiting_review`、`approved` 或派生 `publishing` 时 5 秒，否则关闭 |
| Publication status | 开启 | `pending` 或 `running` 时 5 秒，`failed`/`succeeded` 关闭 |
| Validation run status | 开启 | queued/running 时保留 1.5 秒起步、1.5 倍退避、6 秒封顶 |
| Review queue/detail | 开启 | 关闭；decision 后精确 `mutate(key)` |
| Administration | 开启 | 关闭；管理 mutation 后精确 `mutate(key)` |
| Revision/run-pinned Editor projection | 关闭 | 关闭；identity 变化生成新 key |

Review 与 Administration 是人工驱动资源，不为“看起来更实时”新增后台轮询。
并发变化由 focus/reconnect、明确 mutation 和服务端 snapshot/decision CAS 收敛。

错误重试固定：

- `400/401/403/404/409/422/429` 与 Zod decode error 不自动重试；
- 普通网络错误或 `503` 最多自动重试 2 次，存在 `Retry-After` 时服从该值；
- validation run 保留连续 3 次错误后停止并显示显式重试；
- 页面隐藏、离线、`scopeKey` 已变化、路由卸载或 mutation supersede 后不再
  安排重试，迟到结果不得提交到当前 provider。

## 6. Mutation 与一致性

SWR 不接管服务端 mutation 语义。现有 typed mutation client 继续拥有：

- same-origin/Origin 防护；
- Zod command 与 response codec；
- revision/CAS、submission mutation token 与 mutation ID；
- outcome unknown；
- 冲突、权限和业务错误分类；
- audit 与事务提交。

普通 mutation 成功后只对明确受影响的稳定 key 调用 `mutate(key)`，由 SWR
重新读取权威 projection；禁止全 cache predicate 清理。一个 mutation 影响
多个 read model 时，使用逐操作登记的精确 key 列表。结果不确定、冲突或权限
变化时不提交乐观成功，撤下或重新读取受影响 projection。

Draft Editor mutation 不走这套路径，继续完全由 `DraftMutationCoordinator`
管理 revision、reconcile 与本地输入。审核决定、发布重试、治理和角色变更
默认不使用 optimistic update，也不需要为本迁移设计通用 `populateCache`
协议。只有后续性能数据证明存在收益，且响应提供完整同版本 projection 时，
才单独立项评估 cache 直写。

## 7. 验收

### 7.1 行为

- primary、embed fallback、不同账户 primary 优先与每请求 RBAC 行为保持不变；
- 退出、账户切换、角色撤销和 banned 后不显示旧私有数据；
- Dashboard 瞬态状态、review decision 和 publication attempt 能在不
  整页刷新的情况下收敛；
- URL query/cursor、返回导航、loading/error/not-found/forbidden 语义不变；
- 硬导航不在 Flight 中携带私有 projection，先显示 skeleton 再由 SWR 收敛；
- mutation unknown、409、429、503 不被 SWR 误判为成功；
- Public Registry pinned generation、Local Preview 和 Draft Editor dirty
  state 不受迁移影响；
- `workshop.artifact-download.v1` 的 Cookie/DPoP 首跳与无凭据 Blob 第二跳
  保持现有边界。

### 7.2 性能

迁移前后至少记录：

- 同一页面操作产生的 document/RSC/JSON 请求数；
- Dashboard 和 publication 等待期间的响应字节、服务端 duration 与数据库
  读取次数；
- 首屏可用时间、hydrate 后重复请求和 mutation 后状态收敛时间；
- 聚焦、重连、隐藏标签页和多个组件共享 key 时的请求合并；
- 客户端 bundle 增量。

## 8. 决策记录

| ID | 决策 | 状态 | 结果/当前推荐 |
| --- | --- | --- | --- |
| D-001 | DPoP 是否扩张到审核/发布 read model | Accepted | 不扩张；普通私有读取为 primary → embed，只有 artifact consumer 再 fallback 到 DPoP |
| D-002 | 首屏保留 RSC fallback 还是改为纯客户端 | Accepted | 静态/轻量 RSC shell；已登记私有 projection 由客户端 SWR 首次读取 |
| D-003 | SWR 是否理解认证机制或 policy | Accepted | 完全解耦；领域 hook 复用 typed API client，auth 留在 request adapter 下方 |
| D-004 | Administration 是否纳入同一协调迁移 | Accepted | 纳入全部五个页面；先补齐服务端 policy parity 与 Card Manifest GET |
| D-005 | Draft Editor 核心是否让 SWR 拥有读取状态 | Accepted | 保留 RSC bootstrap，由 DraftMutationCoordinator 独占 revision/dirty state |
| D-006 | Editor 只读派生 projection 是否使用 SWR | Accepted | 所有合格只读结果可纳入；revision/run-pinned key，不写回编辑状态 |
| D-007 | 私有 cache 的通用 scope 实现 | Accepted | 薄 DataScopeBridge 映射 scopeKey，并 remount 新 Map provider |
| D-008 | interval/focus/retry 的领域矩阵 | Accepted | 只轮询机器瞬态；人工驱动资源仅 focus/reconnect 与精确 mutate |
| D-009 | mutation 后如何同步 read model | Accepted | 普通 mutation 精确 mutate(key)；Draft Editor 继续由 coordinator 管理 |
