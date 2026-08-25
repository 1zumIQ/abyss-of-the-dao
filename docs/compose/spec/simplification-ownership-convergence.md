---
feature: simplification-ownership-convergence
status: delivered
updated: 2026-08-24
branch: dev-cf
commits: b43244892734b97a10a0fc5f57c9a225e4e451c6..b5ae863ef06370a2d9bcf01e91e6be6a80281f1b
---

# origin/main-cf...dev-cf 简化与 owner 收敛

## Report

- T1–T7 已把 Preview package intent、Worker consumer view、Tavern apply phase、
  module-boundaries entry families、window virtualizer、Catalog SourceImage 和 Registry
  canonical wrapper 分别收敛到单一 owner。Workshop-only wire 分别重置为 Preview Envelope
  v12 与合并后的 Tavern Envelope v11；旧版本直接 fail closed，没有迁移、双写或兼容分支。
- T8–T11 删除零生产消费者的公共子路径、response codec、route/query convenience wrapper、
  cache 包装器、类型和手写 current-only identity migration；真实 route encoder、Lua ABI、
  security test、historical Registry reader、browser storage 与 durable Tavern lifecycle 保留。
- T12 量化确认 generated modal manifest 共 12,507 行 / 427,711 bytes，其中 global routes
  占 5,276 行 / 95,250 bytes；但没有同时满足 owning spec、等价性、初始化缓存和 bundle
  收益四项门槛，因此保持 O(1) route mirror。T13 证明 ownership scan 的 tolerant control read
  与 strict durable projection 并不同构，复用会阻断普通 Worldbook 或增加第三 DTO，因此保持
  `getWorldbook` seam。T14 只删除 moderation reader mirrors；进入 mutation/audit lineage 的
  command/audit source versions 保持。
- 未连接或修改 Preview/Production Neon、R2、Registry、Queue、Workers、DNS；未推送、部署、
  发布 Scripts、删除 public command 或引入 knip gate。
- 各实施单元的 focused test/typecheck/lint 均通过；完整 `pnpm check` 通过 47/47 tasks，
  `pnpm build:cloudflare` 与 `pnpm build:vercel` 均通过 5/5 tasks，后者完成 Wiki 9,072 个
  static pages。entry-family 改写前后对 254 个 area、64,516 个 pair 做过一次性穷举，除新增
  的共享 `ui.window-virtualizer` owner edge 外 allow/deny 关系不变；永久测试只保留 policy
  行为与 validator 契约，不固化配置 hash。
- 实现提交 `b5ae863ef06370a2d9bcf01e91e6be6a80281f1b` 的 pre-commit gate 再次通过
  50/50 tasks，其中 Workshop affected suite 覆盖 510 个 test files、3,985 个 tests，另含
  8 个 workflow tests、18 个 Cloudflare Worker tests 与 7 个 Rust resolver tests。
- 浏览器在本 worktree 临时 Wiki server 上验证 gallery、fortune、changelog 的虚拟滚动、
  响应式重排与 client navigation scroll reset；Workshop 页面因本地 Materialized Registry
  current pointer 不可用按设计 fail closed，因此第四个 consumer 由 source、unit test 与两条
  production build 证明，没有把环境失败伪装成 host 验收。
- `db:verify-rebaseline` 与 `db:verify-current-lineage` 通过，目标 baseline 与 reviewed
  consolidation target 等价且第二次 apply 为零。`db:verify:pg17` 已实际运行，但本机缺少
  `/Users/anq/.orbstack/run/docker.sock`，因此没有伪造 PostgreSQL 17 容器结果。
- 独立 reviewer 对 `b43244892734b97a10a0fc5f57c9a225e4e451c6..b5ae863ef06370a2d9bcf01e91e6be6a80281f1b`
  完成 spec compliance、correctness、data integrity 与 codebase consistency 审查，critical
  与 non-critical actionable finding 均为零；其独立补跑的 Catalog 26、Workshop 101、
  module-boundaries 33 个关键契约测试与 `git diff --check` 均通过。

## [S1] Problem

对 origin/main-cf...dev-cf 的三点比较覆盖 317 个提交、1,886 个文件与
108,168 additions / 92,722 deletions；merge-base 与 origin/main-cf 相同。本地 dev-cf
还比 origin/dev-cf 单向领先 63 个提交，因此本规格覆盖本地尚未进入 remote-tracking branch
的变化。

大范围变化已经完成 CardManifest Presentation 删除、Local Preview Worker current-only
重基线与 streaming comparator 退役，但仍留下四类维护面：

1. transient state 或协议字段拥有两个 owner，生命周期长于真实 session，或允许互相矛盾
   的状态；
2. 两个 delivery units 或两个 Registry consumer 重复同一实现；
3. current generated/build closure 先投影成旧模型，再回到当前模型；
4. 零生产消费者的 export、helper、schema 与测试便利入口仍占据公共或测试面。

2026-08-21 的五份 Proposed ADR 把纯死面、边界策略、自动化工具引入和需要远端 cutover 的
Registry reader 退役混在一起。其中部分统计已漂移，Registry v3 提案缺少当前 Production
字节闭包证据，且原测试方案会直接删除 describe/it。五份草案已按用户要求删除；本规格只
保留本次审计重新证明的候选，并把 durable 决策拆到单一 owner ADR。

## [S2] Design

### [S2.1] Implemented decisions 与实施授权边界

以下 ADR 已按本规格的独立验收边界实施并标记为 Implemented：

- [Workshop package intent session owner](../../decisions/2026-08-24-workshop-package-intent-session-owner.md)
- [Preview Worker consumer view state](../../decisions/2026-08-24-preview-worker-consumer-view-state.md)
- [Tavern apply phase dismissibility](../../decisions/2026-08-24-tavern-apply-phase-dismissibility.md)
- [module-boundaries entry-family policy](../../decisions/2026-08-24-module-boundaries-entry-family-policy.md)
- [shared window virtualizer owner](../../decisions/2026-08-24-shared-window-virtualizer-owner.md)
- [Catalog SourceImage single intermediate](../../decisions/2026-08-24-catalog-source-image-single-intermediate.md)
- [Registry lossless canonical schema owner](../../decisions/2026-08-24-registry-lossless-canonical-schema-owner.md)

各 ADR 按独立、可验证的实现单元验证。Preview package intent、Worker view wire 和
Tavern apply-state 拥有不同生命周期、协议闭包与验收边界，因此仍分别记录为三项
Implemented 决策；不能用一次大改掩盖跨 realm 回归。

### [S2.2] High-confidence owner convergence

#### Workshop Preview

- 把 package command pending/failed/retry/successToken 从 module-global Map 折回
  per-Boundary WorkshopPreviewReactStore；旧 Promise 不能在 session 结束后回写。
- 从 current-only Worker browser view 删除 transition、closure summary、
  card.coverage/managedEntries/diagnostics；保留 packageIntentDirection、card status/core
  version，以及 Worker 内部完整 closure/verdict/apply state。
- 从 Tavern apply-state 删除 dismissible，由 preflight/mutating/verifying phase 唯一推导；
  modal-state.dismissible、host mutation latch、Controller outcome 与 terminal replay 保留。

#### Boundary policy 与 shared packages

- module-boundaries 用显式、精确的 source-target family policy 替换 UI/schema 展开
  笛卡尔积；对完整 area universe 保留所有已观察与未观察 pair 的 allow/deny 语义，并拒绝
  重复 edge。
- Wiki/Workshop 两份同构 window virtualizer 进入显式 @daoyuan/ui client 子路径；只共享
  App Router/TanStack 生命周期，不共享业务网格。
- Registry authority 单点拥有 lossless canonical Zod wrapper；不把 Registry 业务语义下放
  @daoyuan/schema，也不改变 Index/ReleaseDocument 历史生命周期。

#### Catalog image build

- SourceImageMap 成为 legacy ingress 之后唯一图片中间事实；
- character cleaner 只拥有 image-agnostic identity；
- build-data 与 R2 tooling 删除 current images → legacy portraits → images 往返；
- v49-v52 legacy portraits → images adapter、offline build 与 R2 外部写边界保留。

### [S2.3] Targeted dead-surface sweep

这组清理不再单独建立“大扫除 ADR”。实施时必须刷新生产消费者搜索，并只删除以下已经有
明确 owner 的窄面；若 consumer 分类与本规格不同，停止该项而不是增加兼容 wrapper。

#### Cross-workspace / Scripts

- 删除零消费者的
  @daoyuan/catalog/embed/protocol/workshop-dymod/identifiers 子路径；schema 留在真实
  contracts owner。
- 删除 @daoyuan/catalog-data/build 公共 export；CLI 文件继续由 build:data 直接执行。
- 把 catalog-data 的 applause-registry、term-summary-contract、term-summary-prompt 等
  仅包内消费子路径收回为 relative internal imports，并同步 exports 与 boundary 登记。
- encodeScriptReleaseManifest 若仍只有测试直接消费，则内联进真实 serialize 入口，测试迁到
  production encoder。
- 收回仅文件内使用的 export、删除 UnwrapOptions 等零引用类型。
- 把陈旧 run-streaming-perf-compare.test.ts 更名为其当前静态 server 职责；保留 loopback
  traversal/security 行为测试。
- 删除指向已不存在 tooling/architecture/baselines 的 Tailwind source exclusion。
- 不为 requireCanonicalJson/canonicalizeJson 双命名新增无行为注释；没有净删除的机械改名
  也不设专项。
- public root command alias 的删除属于显式命令面变化，不在本规格默认授权内。

#### Wiki

- 删除只有测试消费的 modal route helper、character query、BoundedExpiryMap、fortune/quota/
  preference 一行 wrapper、applause Redis key convenience wrapper、Vinext manifest decode
  wrapper与零引用类型；保留真实 intercepted route、Redis Lua ABI 和 Vinext capability tests。
- 将重复的 server-version guard、Upstash store options、modal/character projection 折回各自
  已有 Wiki owner；只有确实逐字同构且行为边界相同的部分共享。
- 删除 UserPreferences Context 无消费者的 isImageHydrated 投影，保留 storage hydration。

#### Workshop / Catalog Data small surfaces

- Registry HTTP client decode codecs、path helpers、content-diff response envelope 与裸 schema
  只有在刷新搜索仍无生产消费者时删除；served routes、handler encoder 与 HTTP semantics
  verifier 保留。
- 对 app 内导出逐符号 triage：完全死的删除，内部使用的收回 export，真实测试 seam 保留。
  不设“删除约 250 个符号”的数量目标。
- 不在本规格中安装 knip 或把它加入 pnpm check。永久 dependency/gate 需要单独证明动态 routes、
  tooling entries 与目标态 schema 不会依赖大规模 ignore。
- 删除 CardManifest loadPublishedCardManifestExactNameIndex 的无生产消费者 wrapper/cache；
  保留底层 index builder 与 reviewed/snapshot loaders。
- Tavern/Search 明确 current-only 的手写 Envelope identity migration 可在触碰时改用现有
  createCurrentVersionedEnvelopeCodec；Search revision descriptor 等非同构 owner 保留。

#### Boundary stale edges

- 非 UI/schema 的陈旧手写允许边只在 fresh production consumer 与目标态搜索都证明无消费时
  逐条删除；它们不是 entry-family 表示法迁移的一部分，也不以“未被当前 import 命中”作为
  唯一删除依据。

所有测试清理遵循 AGENTS.md：不删除 test file 或 describe；先删除单个非契约断言，把存活行为
迁到真实 owner，只有获得显式规则例外才删除整个测试容器。

### [S2.4] Conditional candidates

以下方向有真实收益，但本规格不允许直接进入代码实施；先完成列出的证据门槛。

#### Wiki Modal manifest routes 镜像

routes 可由 versions[*].characters/aliases 推导，generated manifest 中约占 5,276 行，并依赖
约 85 行双向 closure 检查。当前 modal static-assets 规格选择 global route table 以获得
O(1) lookup。只有在下列条件满足后才可接受删除：

- 更新 owning spec，明确初始化时一次派生/cache，不能每请求全量重建；
- 证明跨版本 alias 改名、canonical 缺版本、published version 顺序、missing-in-version 与
  static params 完全等价；
- 保持请求图不导入 Catalog Data loader、文件系统、网络或 runtime crypto；
- 量化 server bundle/generated churn 的实际下降。

#### Scripts managed Worldbook snapshot

ownership scan 通过 getWorldbook 读取 controls，选中 managed Worldbook 后同一 capture 又走
完整 durable snapshot seam。可在同一次 capture 调用栈内复用 immutable validated projection，
并删除 getWorldbook capability，但必须：

- 不跨 action/chat/session 缓存；
- primary 与 managed Worldbook 不同名时分别读取；
- apply preflight、每次 mutation CAS 与写后 readback 继续 fresh read；
- 未被选中的普通 Worldbook 的非 Workshop entries 不因 projection 失败而阻断 scan；
- 最终确实删除旧 seam，而不是新增第三份 DTO。

#### Moderation version mirrors

sourceResponseSchemaVersion、sourceGovernanceSchemaVersion 与 administration client 的二次
版本检查只是外层 Envelope 的常量镜像，可作为窄 current-reader 清理。

sourceCommandSchemaVersion 与 audit source version 已进入 mutation lineage、数据库 audit JSON
和 Drizzle replay。它们需要独立证明所有 producer/readers 与现有远端数据能原子切换；任何
Preview/Production rebaseline 或清空仍需单独授权，不能与 reader 小清理捆绑。

### [S2.5] Blocked and rejected

#### 当前阻断

- **Registry Index v3-only reader**：本轮没有当前 Production R2/Registry/database/deployment
  fresh readback，tracked 文档还覆盖不同 migration target 的完成阶段。不得删除 v1/v2 reader、
  legacy composer 或历史 fixtures。只有证明 Preview/Production 所有 publisher、pointer、
  reader 和 browser pinned session 都不再可能取得 v1/v2 bytes 后，才重新提出 ADR。
- **342b... database consolidation equivalence gate**：未来可能净删约 8.4k–8.9k 行，但当前
  HEAD 的最终 Production cutover 和 fresh-connection exact catalog readback 未完成证明。
  在 cutover、deployment、artifact hash/commit、rollback dependency 全部确认前保留。

#### 明确拒绝

- 不合并 Scripts 的两个 chat_id_changed listener：bridge/public-content 与
  handshake-confirmed attempt/controller 拥有不同失败和 disposer 生命周期。
- 不删除 xyflow/vinext patches 或 capability verifiers，除非 pinned dependency 已包含等价
  行为并完成实际 build/browser 验收。
- 不删除 Wiki browser-storage 历史 readers、Tavern durable ledger readers、terminal-ready/
  terminal-ack、Controller outcome cache、host mutation latch、generated Catalog closure、
  Image Manifest 或 R2同步边界。
- 不恢复已关闭的 Whole-Draft 删除提案；当前 whole-Draft stack 保持。
- 不重新包装已实施的 CardManifest Presentation、Local Preview current-only 和 streaming
  comparator ADR 作为新候选。

## [S3] Out of Scope

- 不实施 T12/T13 两项未达到证据门槛的 conditional candidate；保持现有 modal route mirror
  与 `getWorldbook` capability。
- 不改写本规格列出的稳定 architecture 边界；已实施 ADR 对应的 current owner 事实同步到
  architecture 文档。
- 不连接、重建、清空或修改 Preview/Production Neon、R2、Registry、Queue、Workers 或 DNS。
- 不提交、推送、部署、发布 Scripts 或执行付费/破坏性操作。
- 不以 knip 数字、导出数量、文件长度或测试数量作为清理目标。
- 不删除 public command、route、API、historical reader 或测试容器，除非本规格明确列出并满足
  对应生命周期证据。

## Tasks

- [x] T1: 把 package command state 收敛进 WorkshopPreviewReactStore — acceptance: 新
  Boundary 不继承旧 failed/pending/lastIntent，旧 Promise 不能回写新 session，同 session
  status/action/retry 仍同步 (covers: S2.2)
- [x] T2: 缩小 Preview Worker browser view state — acceptance: 五组无人消费摘要从 current
  wire 与 fixtures 删除，保留 packageIntentDirection/card status/coreVersion、内部 closure、
  strict decoder 与 artifact closure (covers: S2.2)
- [x] T3: 由 Tavern apply phase 唯一推导 dismissibility — acceptance: apply-state wire 无
  dismissible，三种 phase 的 host latch/Workshop controls 行为保持，modal-state 与 terminal
  lifecycle 不变 (covers: S2.2)
- [x] T4: 实施 module-boundaries entry-family policy — acceptance: 完整 area universe 的
  source-target allow/deny relation 与当前生产 imports 的 verdict 均不变，两个展开笛卡尔积
  与重复 edge 归零，validator 拒绝未登记 source/target 与重复表示 (covers: S2.2)
- [x] T5: 将 window virtualizer 收敛到 @daoyuan/ui 显式 client 子路径 — acceptance:
  四个生产消费者共享同一生命周期实现，app-specific grid/presentation 不移动，浏览器滚动
  验收通过 (covers: S2.2)
- [x] T6: 删除 Catalog images → portraits → images 反向桥 — acceptance: SourceImageMap 是
  legacy ingress 后唯一图片中间事实，v49-v53 rebuild、alias/theme/stats 与 offline/R2 边界
  保持 (covers: S2.2)
- [x] T7: 合并 Registry lossless canonical wrapper — acceptance: 只剩一个 Registry-specific
  实现，canonical bytes、issue path、byte cap、签名/hash 与历史 reader 行为不变
  (covers: S2.2)
- [x] T8: 执行 cross-workspace/Scripts 窄死面清理 — acceptance: 每项有 fresh production
  consumer 搜索，真实 owner 保留，public commands、streaming security tests 与 canonical
  API 不发生未授权变化 (covers: S2.3)
- [x] T9: 执行 Wiki 窄死面与重复 helper 清理 — acceptance: 零消费者 helper/type 删除，
  intercepted modal、Redis Lua、Vinext capability 与 browser-storage contracts 保持
  (covers: S2.3)
- [x] T10: 执行 Workshop/Catalog Data 窄死面清理 — acceptance: 只删除无生产 consumer
  codec/export/wrapper，不删除 served routes、encoder、目标态 schema、reviewed loaders 或
  真实 test seams，不新增 knip gate (covers: S2.3)
- [x] T11: 收敛 current-only Envelope 手写 identity migrations — acceptance: 只替换与
  createCurrentVersionedEnvelopeCodec 同构的 codec，wire bytes 和 future-version rejection
  不变 (covers: S2.3)
- [x] T12: 为 Wiki modal routes 镜像补齐决策证据 — acceptance: owning spec、初始化缓存、
  跨版本 alias/missing/static params 等价性与 bundle/churn 量化完成；证据不足则保持现状
  (covers: S2.4)
- [x] T13: 证明或拒绝 managed Worldbook 同 capture snapshot 复用 — acceptance: freshness、
  ordinary-book tolerance、CAS/readback 边界明确，且实现方案能净删除 getWorldbook seam；
  否则记录拒绝 (covers: S2.4)
- [x] T14: 拆分 Moderation reader mirrors 与 durable audit lineage — acceptance: reader
  常量镜像可独立删除；durable source versions 在没有远端原子 cutover 证据时保持
  (covers: S2.4)
- [x] T15: 完成分单元验证与独立 review — acceptance: 每个实施单元先跑 focused
  test/typecheck/lint，再按边界运行 module/build/browser/PG17；review 分别确认 spec compliance、
  correctness 与 codebase consistency，无未解决 critical finding (covers: S2.1, S2.2, S2.3, S2.4)
