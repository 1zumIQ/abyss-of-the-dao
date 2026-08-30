# ADR：Workshop 发布后的 Schema 与历史兼容策略

> 状态：Accepted
>
> 日期：2026-08-30
>
> 稳定规范：[`../architecture/schema-evolution.md`](../architecture/schema-evolution.md)
>
> 取代范围：所有以“Workshop 尚未发布”“pre-launch”“first-release closure”为依据、允许原地重基线或删除历史 reader 的现行授权。既有 ADR 与交付规格仍保留为当时实施记录，但不再授权新的发布后变更。

## Context

Workshop 已发布。Production 现在可能同时存在以下已发布状态：

- Neon 中的数据库行、约束与已经执行的 migration；
- R2、Registry Index、ReleaseDocument、CardManifest 与签名 `.dymod` 等可寻址或不可变 artifact；
- 浏览器、Tavern 与 Controller 的持久状态、Installation Ledger 和用户仍然打开的旧页面；
- 独立发布的 Workshop、Scripts CDN、Wiki 投影、iframe/controller 与缓存中的旧 bundle；
- 已经由公开 API、下载能力或历史 Registry reference 交给外部消费者的 bytes。

因此，“仓库中的 producer 与 consumer 可以同一提交修改”不再证明旧数据不可到达新 reader。兼容成本必须由实际 producer、storage、reference、consumer 与部署生命周期决定。

## Decision

### 1. 已发布形状成为兼容基线

Workshop 首个已发布基线固定到以下不可变身份，不使用“本 ADR 生效时的当前版本”或移动分支名
代替发布事实：

- 发布源码 revision：`b191b830fb2c3f14b6c660ff1a1ecbfc6e2bfab2`。它在发布时位于
  `origin/main-cf`；分支名只用于定位历史，完整 commit SHA 才是兼容基线。
- Production Scripts release：`20260829181215-e693288`；其
  [immutable manifest](https://cdn.daoyuan.mayuworld.com/scripts/prod/releases/20260829181215-e693288/manifest.json)
  登记相同 `gitSha`，并固定该 release 中的 Workshop bootstrap/controller 文件闭包。
- 该 revision 的数据库源码 journal 为 `apps/workshop/drizzle/meta/_journal.json`，SHA-256 是
  `bd896ce3cc1300ecc88a267c788fc3cc398007a54076c771f84fd1fe2a25ac0d`；完整 lineage 为：
  - `20260813170247_workshop_database_baseline`：
    `f25a102313f1d4d6cc8c8fbe4181a42c7952c490943a9024856c6c3f6158dca0`；
  - `20260813170249_workshop_database_integrity`：
    `4256a6d2582f9347ef6c320a0562b69ada9f63cbb8939daaf18e0c64122e6635`。
- 对应 raw catalog manifest 是
  `ddc62e0290408242da7add14933967c4dc68ba29b1fa39a93a035ffa3ddd37c9`，
  provider-neutral runtime manifest 是
  `b5e0622633201d70107bfb5f66c633e6ce1aeba37887a3bfc3181cbcbf3910e0`，
  Cloudflare Worker compatibility tag 是
  `workshop-db-ddc62e0290408242da7add14933967c4d`。

这些身份共同固定发布源码、独立 Scripts 资产与数据库源码契约。仓库当前没有把当时活动的
Workshop Worker version/deployment UUID、Production 数据库 journal readback、Registry
descriptor/generation 与对象 inventory 收敛到同一份不可变 completion evidence；后续应从发布控制面和
只读远端状态补齐，而不能猜测。证据缺失只表示可达性尚未证明，不构成删除 reader、改写 migration
或把某个 lineage 重新声明为 current-only 的依据。

上述 revision 已经进入 Production 的形状，是各自 lineage 的首个 shipped baseline。此前从未发布的
更早开发形状不会因为本 ADR 自动获得支持；但后续不能再用相同版本号改变 shipped baseline 的格式或
语义，也不能仅因仓库内调用方已更新就删除它。

新 writer 只产生当前版本。破坏性变更必须递增 schema version，并在新 writer 开始产生 bytes 之前，让所有可能接收这些 bytes 的 reader 具备明确的旧版验证、迁移/归一化和新版读取能力。

### 2. 兼容范围由可达性决定

只要旧 bytes 仍能通过以下任一路径合法到达受支持的新 reader，就必须保留对应历史 reader：

- 数据库、R2、Registry 历史、immutable URL、签名 artifact 或 mutable stable key；
- 浏览器、Tavern、Controller、IndexedDB、local/session storage 或仍存活的页面会话；
- CDN/cache、滚动部署、回滚，或 Workshop、Scripts、Wiki 之间的独立发布顺序；
- 外部消费者、公开 API、下载内容或仍被当前索引引用的历史 release。

签名或哈希绑定的历史 artifact 必须先按其原始 schema 完整验证身份与密码学不变量，再归一化为当前领域模型；不能先用当前 schema 剥离字段后验签。

### 3. 采用 expand → migrate → contract

破坏性演进按最小三阶段推进：

1. **Expand**：先部署能读取旧版和新版的 reader；需要数据库结构变化时先追加兼容列、表、索引或约束。
2. **Migrate**：切换当前 writer，并按真实规模选择惰性归一化、显式 backfill、artifact 重建或用户重新认证；过程必须可观测、可重试且不猜测损坏数据。
3. **Contract**：只有在读回、库存扫描、TTL/保留窗口、部署版本和 reference closure 共同证明旧 bytes 不再可达后，才删除旧 reader、旧列或兼容路径。

不要求为每次变更预建通用迁移框架、双写系统或永久兼容层。每个 lineage 使用其现有 owner 和最小足够的迁移机制；双写只有在具体 rollout 窗口确实需要时才允许，并必须有删除条件。

### 4. 数据库 migration 只追加

Workshop 发布后，所有已经应用到 Production 的 SQL、Drizzle journal、snapshot lineage 与 migration identity 都不可改写、删除、重排或 squash。Schema 变化使用现有 migration 系统追加 forward migration，并根据风险提供 backfill、约束验证和旧应用兼容窗口。

数据库或 R2 的 destructive rebaseline 只属于经明确授权的灾难恢复、确认可丢弃环境重建或退役流程，不是正常 schema evolution，也不能用来规避 Production 历史兼容。

### 5. 独立交付单元必须容忍部署偏斜

Workshop 页面、Scripts bootstrap/controller、共享 codec 与 Tavern durable state 并非同一原子发布。改变它们之间的协议时，必须明确支持的 old/new 组合、发布顺序、capability/failure 行为和回滚窗口，并以 fixture 或端到端测试证明。内容哈希文件名只能证明某个 asset 自身不可变，不能自动证明 host、iframe、controller、storage 与 CDN channel 不会混用版本。

### 6. current-only 仍可存在，但必须证明

以下 lineage 可以继续 current-only：

- 从同一 checkout 全量生成、完整 reference closure 原子切换、旧 tree 不会被新 reader 读取的可重建 build artifact；
- 不持久化、不跨 release 恢复、页面结束即销毁，并且 producer 与 reader 被同一不可分割 asset 身份绑定的纯临时消息；
- 损坏或陈旧时能够安全重新生成，且失败关闭不会破坏已发布用户数据的派生投影。

每个 current-only 登记都必须写明完整 byte set、reference closure、原子切换证明、再生成方式和混合版本为何不可能。仅写“Workshop owned”“session-scoped”“同仓库”或“同一 build”不构成证明。

### 7. 历史兼容可以结束，但要有证据

兼容窗口不默认永久。删除历史 reader 前，owning 文档必须记录：

- 最旧支持版本与最后 writer 的发布时间/版本；
- 所有存储与引用位置、TTL/保留期和不可变历史是否仍公开；
- backfill、重建、撤下、重新认证或用户升级路径；
- 库存/readback 证据以及旧 reader 删除后的明确失败行为；
- Workshop、Scripts、Wiki、CDN 与回滚版本已经越过兼容窗口的部署证据。

若这些事实尚未成立，保留最小的历史 decoder/normalizer；不要用 alias、静默默认值或宽松 schema 把未知旧值伪装成当前数据。

## Consequences

- 发布前为清理开发债务而完成的 rebaseline 仍是有效历史事实，但其方法不再适用于新的 Production 变更。
- 当前只存在 v1 reader 的边界不需要凭空实现从未发布的 v0 reader；它们需要把 v1 视为下一次演进必须考虑的 shipped baseline。
- 未来设计与审查必须同时报告当前 writer、支持的 reader 版本、旧 bytes 的可达路径、迁移/保留窗口和删除证据。
- 兼容代码应集中在真实 codec、repository 或部署边界，归一化后领域层只处理当前模型；不得散落 compatibility aliases、双重 DTO 或第二状态机。

## Rejected alternatives

### 继续沿用 Workshop 全局 pre-launch 例外

拒绝。Workshop、Scripts、Tavern 与公开 artifact 已具有独立生命周期，仓库内原子修改不能消除 Production 中的旧 bytes。

### 永久读取所有历史版本

拒绝。兼容范围由实际可达性和承诺决定；有清理、TTL、backfill 与部署证据后应删除无用历史 reader。

### 每次变更都双写或建设通用迁移平台

拒绝。优先使用 owner 内最小的 expand/migrate/contract；只有真实 rollout 需要时才引入限时双写或专用 backfill。
