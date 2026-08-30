---
feature: workshop-authoring-review-publication-simplification
status: completed
updated: 2026-08-26
branch: preview-cf
commits: 792ba49f03fef9c0bfe153a05ed8744af56fd207..78cadc98ef144b5f59d23d245a500755cf140085, 3489d778c, ef15060b1, 6a05ad49f
---

# Workshop Authoring, Review, and Publication Simplification

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 2026-08-26 current-only supersession：S8 中保留 Validation reviewer manual-restart route 的
> 约束已废止。首次启动失败现在真实终结同一 run 为 `workflow_start_failed`；provider ACK 只拥有
> 30 秒首步 handoff fence，queued 精确重放由作者既有校验命令显式 dispatch，超时后仍由同一 owner
> 以新 dispatch 身份重驱。旧 route、successor/audit 与 Validation-only dispatch failure 字段已删除，
> 无消费者的旧 Validation provider alias/dispatcher 也已删除；不另建 scanner、facade 或第二套恢复状态机。
> 本地 current catalog 已原子刷新为 42 tables / 550 columns / 465 constraints / 198 indexes /
> 83 functions / 100 triggers，raw/runtime manifest 分别为
> `d42a53af5bccb038be7a881c6f6aa6597bda79365acc496518a1f550738a8136` 与
> `29eb7ca5ba3fb5b52bc0d00341b5e85486d8b2bc9771523f365012826557184c`。下文旧 catalog hash、
> compatibility tag 与 Preview cutover 仅保留为历史交付证据；本次 amendment 未执行远端 rebaseline/deploy。

## Report

本规格的 T1–T15 已全部完成，状态为 `completed`。既有 T1–T11 与 Preview cutover 证据保持不变；后续增量
处理了可复现的 validation report
identity 错误、真实 Cloudflare 路由验收缺口、初始认证读取死锁、由前述重构留下的无消费者 facade/DTO 与目标
路由过宽依赖闭包，以及独立于业务依赖图的本地 Cloudflare RSC loopback transport 回归。没有重开数据库
rebaseline、发布 Workflow 状态机或平台 provider 设计，也没有为了追求“纯净”执行全仓 barrel/dead-export 重写。

本轮 T1–T10 已全部交付，并保持 Workshop current-only v1：实现范围共修改 192 个文件，新增 3,347 行、
删除 5,796 行，净删 2,449 行；只重写既有两份 consolidated migration，没有新增 migration、schema
version、历史 reader、alias、dual write 或 replacement mirror。主要结果如下：

- WorkItem 只持久化五个最终业务状态；review 只保留一个显式 action command 与一个 `decide` owner。
- 删除无消费者的 Whole-Draft facade，同时保留完整 Draft storage/materialization/CAS，并让 slice 和
  mutation command 在各自信任边界只解析一次。
- 删除 Validation 手工 fingerprint/descriptor ledger、Registry release-state mirror 与重复 SQL JSON
  schema；保留 rulesetVersion、snapshot identity、关系约束、CAS/lease/immutability 和 canonical codec。
- 删除旧 publication dispatcher/provider/service fork；Cloudflare 与 WDK 复用唯一 business operations，
  WDK 只保留编译器要求的具名 direct-step durable graph。
- mutation URL 成为 locator owner；两个 production test-support export 已迁到 test tooling。

本地证据已通过 focused suites、Workshop 512 files / 3,959 tests、WDK Local World 8/8、Cloudflare
Workers 18/18、typecheck、lint、3453-source module boundaries、root `pnpm check` 47/47、两条 production
build，以及 database current catalog、rebaseline/current-lineage、second apply 和 PostgreSQL 17 gate。
fresh independent review 的 Critical/High/Medium finding 均为 0；唯一 Low 是本报告的旧统计，已在交付时
按最终实现范围修正。

已授权的 Preview current-only cutover 也已完成：固定 operator 在 operation
`e20cdb6b-4db0-4efb-bd43-d303ce395150` 中重建 Preview Neon、R2 与空 Registry，在兼容 Worker checkpoint
处保留 fence，部署匹配 Worker/Workflow 后从同一 operation 恢复，没有重复 reset 或 purge。最终独立
dry-run 为 `complete` / `idempotent-verify-only`、`blockers=[]`、`mutationPerformed=false`，且 fence 已释放；
Production、Queue、push/merge 和业务审核/发布均未变更。

## [S1] Problem

第一批已经在
[`workshop-review-publication-flow-convergence.md`](./workshop-review-publication-flow-convergence.md)
中删除 advisory review claim，并收敛作者提交门禁、publication 可见投影、provider 启动失败与
dispatch lease/retry fence。本轮不重复这些修复，而是继续删除创作、审核、校验、Registry 与发布平台中
仍然镜像同一事实或只由测试保活的第二、三批设计。

当前剩余复杂度集中在七条链路：WorkItem 复制 submission/publication 生命周期；审核动作在三层重新
推断；无路由消费者的 Whole-Draft 命令 facade 阻挡现有 current-draft source 成为唯一读取 owner；
Validation 用手工 fingerprint、派生 hash、进程内 Map 和数据库 descriptor ledger 假装证明可执行规则；
Registry 维护 release-state 镜像表和 SQL 版深层 JSON schema；旧 publication dispatcher 与新
workflow-dispatch 并存，Cloudflare/WDK 又复制业务 operation；mutation URL 与 body 重复携带同一资源
身份，同进程 service 仍把 typed command 降回 `unknown` 再解析。

这些机制增加了双写、双向 trigger、重复 Zod/JCS/deep-freeze、平台分叉和测试面，却没有增加真实授权、
持久化正确性或恢复能力。Workshop 尚未上线，本轮必须把完整 producer/storage/consumer closure 直接
切换到最终 current-only v1；不递增 schema version，不保留旧 reader、migration、alias、双写、view
或 grandfathering。

## [S2] Simplification rule and final ownership

- 只有能删除一个真实 owner、状态机、持久化副本或生产导出面的候选进入实现。仅把相同复杂度搬到新
  wrapper、repository、DTO 或共享 package 的方案拒绝。
- 数据库负责 PK/FK/unique、直接父子身份、CAS、lease、状态迁移、immutable fence 与可查询标量；Zod
  codec 负责完整 JSON shape、canonical bytes、hash 与密码学格式。二者不重复实现同一深层 schema。
- HTTP route 是 path identity 的唯一 owner；route 分别从 `unknown` 解码 path/body 后组装 typed domain
  command。同一进程的 request/domain service 不再重复解析已验证 command。
- 跨 HTTP、数据库、Workflow、R2、Registry 或签名 artifact 的输入仍从 `unknown` 严格解码；“parse
  once”只适用于同一信任边界或同一次 operation，不允许跳过独立读取边界。
- 保留不可变 submission、validation snapshot 内容身份、review mutation token/snapshot CAS、
  publication aggregate/attempt/lease、Registry head/object/snapshot CAS 和完整 Draft mutation CAS；
  本轮删除的是它们周围的镜像与 facade，不降低这些边界。

## [S3] WorkItem lifecycle and explicit review command

### [S3.1] One persisted WorkItem lifecycle

- `workshop_work_item_status` 最终只保留
  `draft | awaiting_review | rejected | approved | published`。提交事务创建 immutable submission 并把
  WorkItem 直接从 `draft` CAS 到 `awaiting_review`；删除同事务内不可观察的中间 `submitted` 状态。
- submission 实体、`submittedAt` 和 mutation outcome `submitted` 继续表达“提交已经发生”，不因删除
  WorkItem stage 而改名或消失。
- 审核通过后 WorkItem 保持 `approved`。publication 的 `pending | running | failed` 只由 publication
  aggregate、attempt、dispatch/execution/Registry lease 和共享 visible-state projector 拥有；失败不撤销
  已批准决定。发布最终事务成功时才把 WorkItem 从 `approved` 变为 terminal `published`。
- authoring dashboard/editor 继续显示 `publishing` 与 `publish_failed`，但它们成为 submission、review、
  publication facts 的派生 UI stage，不再从 WorkItem 原始状态读取。删除 WorkItem 与 publication
  running/failed 的双写、双向一致性 trigger、应用层 mirror check 和 Registry adoption 冗余查询；保留
  succeeded publication、published WorkItem 与 release lineage 的终态闭包。

### [S3.2] One review action contract

- 当前 review V1 mutation command 改为单一 `action` discriminated union：
  `approve` 携带 optional note，`reject` 携带 reason 与 optional feedback；共同携带 submission identity
  与 mutation token。保持 V1，不接受旧普通 union。
- UI 已知的 action 原样进入 wire；HTTP handler 直接复用唯一 schema；request service 解析 token 后只
  投影一次内部 typed command；domain service 只保留 `decide(command)`，全部分支使用
  `switch (command.action)`。
- 删除 handler-local union、`reason in`/`note in` 属性探测、parse-order 分支，以及无生产消费者的
  `approveSubmission`/`rejectSubmission` facade。持久化结果的 `outcome` discriminant、鉴权、幂等 token、
  snapshot CAS、approval 后 dispatch 与安全错误投影保持不变。

## [S4] Authoring current Draft owner and slice hot path

- 把 asset mutation 的锁外 AST 准备预读迁到现有 `current-draft-source`，复用其 actor/capability、owner
  visibility、integrity failure 与 `DRAFT_NOT_FOUND` 防枚举语义；不新建 asset-specific repository，
  不反向依赖 browser read model。
- 迁移唯一阻塞者后，删除无 route/UI 生产消费者的 Authoring `getDraft` 与 `listPackages` 完整 facade：
  command/DTO/response codec、request/domain service、persistence、Drizzle 查询、projection helper、
  export 和只证明 facade 的测试。Dashboard 继续由既有 dashboard read model 拥有 package list。
- “删除 Whole-Draft facade”不等于删除完整 Draft。immutable base + current slices 持久化、完整物化、
  Draft schema、canonical bytes/hash、validation/submission/diff/resolution、asset list/preview 和最终锁内
  mutation CAS 全部保留。AST 准备继续在 transaction 外；最终 mutation 重新物化并校验 revision、
  asset identity 与 source path，成功提交后才执行 outbox/GC side effect。
- Draft slice 写侧对已验证 slice 只编码一次；读侧在不可信 persisted envelope 边界完成一次
  address-specific value parse，apply 分支不再预解析后逐分支重解析。DB envelope、canonical hash/bytes、
  duplicate address、tombstone 和最终完整 Draft schema/hash 校验保持独立且失败关闭。

## [S5] Validation rules and snapshot ownership

### [S5.1] Honest ruleset identity

- 删除每条规则手工 `semanticFingerprint`、由它派生的 `definitionHash`、进程内 function-reference Map、
  ruleset descriptor/`manifestHash` 自校验链及其测试。它们只证明手工元数据彼此相等，不能证明
  evaluator 实现，也不能跨 isolate、部署或 durable retry 提供保证。
- active ruleset 的 `rulesetVersion` 是唯一整套语义身份。保留有序规则的 `ruleId`、用户可见
  `ruleVersion`、severity 与 evaluator；rule ID 在 active set 中唯一，数组顺序就是执行顺序。创建 run
  时持久化 rulesetVersion；claim/execute 前与当前版本不匹配就 fail closed，不能用新代码执行旧 run。
- 删除 `workshop_validation_rulesets`、run 对它的 FK、install-or-compare、descriptor rebuild 和所有
  manifestHash join/投影。`validation_runs.ruleset_version`、snapshot + rulesetVersion reuse identity、
  report/submission 的 rulesetVersion、实际 findings 和用户可见 rule identity 保留。

### [S5.2] One normalization per boundary or operation

- snapshot writer 一次构造并 parse 当前 Envelope v1，一次验证 frozen catalog identity，一次生成 JCS
  canonical bytes，并从同一 bytes 派生 snapshotHash/payloadBytes；不先 parse data 再由 codec 重验，
  不在 writer 做无边界价值的 clone/deep-freeze。
- 完整 DB reader 对 persisted `unknown` 一次验证 canonical bytes、hash、payload bytes、current v1 与
  catalog identity，返回 verified snapshot。独立 authoring/review/publication 请求仍各自在自己的 DB
  读取边界严格解码，不能跨请求缓存 parsed tree。
- 一次 Workflow claim/execute operation 只读取一个 verified snapshot，并在交给多条规则前最多原地
  deep-freeze 一次；runner、candidate projection 与 finalize 复用同一对象，不再 re-encode、re-hash、
  structuredClone 或重复 freeze。测试观察后续规则/candidate 未被前一规则 mutation 污染，不断言
  `Object.isFrozen` 实现细节。
- 普通 run/status read model 使用已有关系标量或有界 JSON projection，不为读取短 catalog/status 字段
  完整解析最多 16 MiB snapshot。publication planning 从已经冻结并批准的 submission candidate/content
  读取 asset source，不再为了同一事实读取完整 validation snapshot；Blob/object metadata 仍严格复验。
- snapshotHash、payloadBytes、catalogHash/trustedCatalog、draft/revision/source/base lineage、submission
  promotion safety 与 16 MiB budget 保留。

## [S6] Registry source, publication truth, and SQL boundary

### [S6.1] One source canonical-byte budget

- `registrySnapshotPublicationSourceCodec` 唯一定义 32 MiB canonical UTF-8 hard cap；encode 与 decode
  对同一 current v1 source 都使用该 owner，在持久化前拒绝注定无法安全处理的请求。
- 不新增 `source_byte_length` 镜像列，也不使用 `jsonb::text`、`pg_column_size` 或 SQL text length 冒充
  RFC 8785 canonical bytes。测试只覆盖代表性合法 source 与超过 cap 的 encode/decode 失败。

### [S6.2] Remove release Registry-state mirror

- 删除 `workshop_package_release_registry_states` 表、finalize insert/exact-row recheck、history-adoption
  空表检查及专属 trigger。它不再复制 release/package、release-document object、first snapshot/generation
  与 first-visible timestamp。
- governance publication set 直接由 authoritative closure 派生：succeeded `release_published` request
  唯一关联 published snapshot，并通过 environment + planned release 唯一关联 verified
  release-document object；继续验证 source codec/hash、locator、release/package identity 和缺失/歧义。
  若需要首次可见时间，直接投影 immutable snapshot `publishedAt`。
- request、object、snapshot、head CAS 与 R2 pointer publication 顺序保持不变；mirror 表不是原子发布
  决定者，删除后不得创建 replacement view/ledger/cache。

### [S6.3] Keep relational integrity, delete the SQL JSON schema

- 数据库保留 PK/FK/unique、direct-parent identity、current schemaVersion/kind/row-ID 最小绑定、request
  identity/idempotency/source hash 与 immutability、claim/lease/status generation、object
  planned→written→verified、snapshot lifecycle、verified Index 前置、head ETag/revision CAS、published
  immutable fence、failure/hash coherence 与 cleanup guards。
- 删除 request source 中 targetPackage、availability、artifact、publisher authority、revision/time parity
  等完整 mutation-union SQL 复刻；删除 descriptor signature Base64/algorithm/key syntax、精确七天时长等
  密码学协议复刻。完整 shape/canonical/signature 继续由 owning codec 和 persistence readback 验证。
- 删除 snapshot 上不服务 query/FK/CAS、只复制 descriptor 的
  `signature_algorithm`、`signing_key_id`、`descriptor_created_at`、`descriptor_expires_at` 标量及其
  equality trigger；保留 descriptor hash 与 snapshot/head 所需的最小 identity/CAS 绑定。

## [S7] One publication dispatch and business-operation path

- 删除零生产消费者的 `#workshop/provider/publication-workflow` alias、Cloudflare/Vercel dead provider、
  `dispatcher.ts`/`dispatcher-core.ts`、死 barrel/boundary entries 与只证明旧 exception-based
  `Promise<void>` 链的测试。真实启动 owner 继续是 `platform/workflow-dispatch` 的 structured
  `{ claimed, acknowledged }` service 和两个窄 provider adapter。
- 收窄 broad publication service locator：删除重复 dispatch/admin branches、零调用 request dispatch
  getter，以及只服务旧启动链的 prepare/start/start-failure persistence wrappers。保留真实 step runtime、
  窄 administration read runtime、窄 admin mutation runtime 和 live
  `publication-workflow-status` seam。
- `operations.ts` 成为唯一 publication business-operation owner。Cloudflare WorkflowEntrypoint 继续通过
  中立 `orchestration.ts` 把 `step.do`、event/context attempt、NonRetryableError 与 Sentry/reporting 映射
  到共享 operation；WDK 具名 `steps.ts` exports 保留稳定 step identity、`use step`、metadata、retry
  settings 和 Fatal/RetryableError，但函数体只做薄适配并调用同一 operation。
- WDK 编译器要求 workflow graph 中的具名 step call 静态可见；完整 unit/build gate 已证明把 step function
  当 callback 传给 generic orchestration 会把 `node:crypto`/`pg` step 依赖错误打入 sandboxed workflow
  bundle。因此 `release-publication.ts` 保留直接的 durable call graph 与稳定 `use workflow` identity；不为
  消除这段必要的平台编排而引入 generator/state-machine DSL、复制业务 operation，或关闭编译器边界检查。
- 不合并两套 SDK-aware dispatch provider，不让 Cloudflare 调 WDK step wrapper，不把 WDK step function
  降为 generic callback，不改 binding/class、
  deterministic instance ID、terminal restart、step names、attempt/generation/fence、三次尝试、
  retryAfter 或外层 failure reporter。
- 第一批 claim/ack/failPublication、provider result `unknown` decoder、lost start-response 竞争处理、
  visible failure 与 dispatch lease retry fence 必须原样保留；第三批不能重新引入第二套 attempt 状态机。

## [S8] URL-owned mutation identity and test-only support

### [S8.1] URL path is the resource locator

- 只处理现有 mutation route 中 path 已唯一决定且 body 重复携带的 ID：Authoring package/draft/entry/
  asset/style mutations、validation run/submission、rejected revision、review decision、publication retry 与
  validation manual restart。公开 URL、method、响应、auth/session/RBAC、Origin gate、状态码保持不变。
- body schema 省略 path locator；handler 分别解析 dynamic params 与 body，再组装并验证一次完整 typed
  command。删除 path/body equality branch 与 mismatch fixtures；request/domain service 不把 command
  降回 `unknown` 重复 parse。
- 新 style 的 path、cover deletion 的 assetId、expectedRevision、mutation token、snapshot hash、
  clientRequestId 等并非由 URL 决定的内容/并发/幂等字段继续留在 body。
- 不扩张到 GET/read route、provider output、DB/Redis、Workflow durable input、Registry、签名 artifact、
  Tavern 或其它真实跨进程 `unknown` 边界。

### [S8.2] Remove two production test-support leaks

- `dymod/server` production barrel 不再导出 `archive-test-fixtures`；fixture 移到 Workshop test tooling 的
  明确 `#test` 入口，只有对应 unit/integration tests 可导入。
- production validation server barrel 不再导出仅测试消费的 static catalog factory；factory 移入同一
  test-support owner，真实 catalog port、freeze/load factory 与 published runtime 保留。
- 本轮不借机搬迁所有 colocated fixture/harness，不引入新 package 或全仓 test graph 重写。

## [S9] Current-only database and authorized Preview cutover

- 直接重写 Drizzle schema、两份 consolidated current migrations、catalog/compatibility fingerprint、
  fixtures 与所有 producer/consumer；不增加第三份 migration，不升级任何 Workshop schemaVersion，
  不保留旧 enum/table/column/constraint reader、alias、view 或数据 backfill。
- 本轮本地实现和验证完成后，只使用固定 operator：先运行
  `pnpm workshop:db:rebaseline:preview` dry-run；无 blocker 且身份精确时，运行唯一
  `pnpm workshop:db:rebaseline:preview --apply` session。顺序固定为 fence/quiescence、精确 R2 inventory
  与 purge proof、Preview Neon current baseline、catalog second-apply、compatible Worker checkpoint、
  Registry empty rebuild/smoke、fence release。
- 若停在 `COMPATIBLE_WORKER_DEPLOYMENT_REQUIRED`，保留 fence，只运行已授权的
  `pnpm workshop:deploy:cloudflare:preview`，核对 compatibility tag 后用同一 fixed `--apply` 恢复；不得
  重复 purge/reset/migration，不得绕过 checkpoint。Workflow code 随同一 Workshop Worker bundle 切换，
  不创建或重建 binding/resource。
- 完成后独立 dry-run 必须为 `complete` / `idempotent-verify-only`、`blockers=[]`、
  `mutationPerformed=false`，并让 Worker tag、R2 inventory、Registry health/readiness/current/packages、
  fence/control release 与 structured result 一致。
- 授权仅覆盖 Preview Neon、R2、Registry、Workflow 与 Workers。Production、push/merge、Queue
  purge/replay、authenticated business mutation、Scripts/CDN release 和真实审核/发布不在授权内。

## [S10] Verification and review boundary

- 每个 owner 先以最窄行为测试证明删除前后的外部语义：review action/CAS，WorkItem/submission/
  publication projection，asset mutation/current source/slices，validation rules/snapshot，Registry
  finalize/governance/codec，workflow dispatch/WDK/Cloudflare，以及 HTTP path/body composition。
- 数据库依次运行 current catalog、rebaseline/current-lineage、second apply 与 PostgreSQL 17 gate；
  不能用 PGlite 或生成 SQL 成功代替真实 PG contract。
- 集成后顺序运行 Workshop unit、Workflow Local World、Cloudflare Workers runtime、typecheck、完整 lint、
  module boundaries、root check、Cloudflare build 与 Vercel build；测试只保留 observable behavior、
  security/data-integrity invariant 和真实回归，不为已删 facade/hash/Map/parse count 保留实现细节断言。
- 所有本地验证退出后，fresh reviewer 分别检查 spec compliance、correctness/security/data integrity 和
  codebase consistency。任何 critical finding 修复后重跑受影响验证并复审；远端 cutover 不与重测试或
  reviewer 并行。

### [S10.1] Real Authoring route and Worker module-graph regression

- Cloudflare production build 成功不能代替真实路由加载。Authoring Server Component 与 API 的运行时
  依赖图不得因为只读取 Publication 的一个纯 SQL helper 而加载 Publication 总入口、图片规范化实现或
  `sharp` 的 Node 原生模块加载器；依赖必须直接指向实际 owner 模块，不增加 externalization、runtime
  fallback 或兼容 wrapper。
- 本地验证必须命中真实 Vinext Cloudflare dev server，而不是 static React harness 或 stubbed fetch
  handler，并证明 `/workshop/dashboard`、`/workshop/create` 与 Authoring dashboard API 返回各自可控的
  页面/鉴权响应，不在 route hydration 阶段抛异常。
- Preview 验证必须覆盖真实已登录 dashboard 请求；公开未登录 shell、unit suite、构建或数据库 gate
  均不能替代该证据。若修复需要部署，仍只允许已授权的 Preview Worker/Workflow，不触碰 Production、
  Queue、Registry/R2 内容或业务数据。

### [S10.2] Preserve verified validation report wire identity

- Validation report current-v1 decoder 按 schema evolution 规则允许并剥离同版本 additive fields；持久化读取
  必须先验证原始 envelope 的 canonical bytes/hash，再把该已验证的原始 `reportHash` 与 normalized report
  一起返回。submission 成功和幂等 replay 绑定这个 verified wire identity，不得重新 encode normalized
  report 后拿新 hash 与 submission 比较。
- 修复只贯通既有 persistence read contract 与 submission outcome，不新增列、migration、schemaVersion、
  legacy reader、兼容分支、第二个 report DTO 或 hash fallback。未知旧版/未来版本、原始 hash 不匹配、
  submission 绑定错误仍然失败关闭。
- 回归测试从可观察行为证明：合法 current-v1 additive fields 的已验证报告可以完成首次提交和 replay；
  不匹配的 verified hash 仍被拒绝。测试不通过 source-text、调用次数或私有 helper 结构断言实现。

### [S10.3] Narrow route capabilities and test the real Cloudflare artifact

- Authoring 页面和 API 不再通过一个同时实例化 write、read、diff 与 resolution preview 的 broad runtime
  locator 获取能力；按现有责任边界提供最少的 mutation/read/diff/resolution runtime leaf，route 只导入其
  实际使用的 handler。不得引入 DI framework、generic capability registry、第二套 service 或兼容 facade。
- 本次只收窄 Authoring dashboard/create/editor 与 Review queue 实际触达的 server/client imports。跨模块
  import 直接指向已登记的 owner leaf；只有在确有多个合法消费者时才登记一个窄 public entry。保留现有
  UI 组件、URL、auth、错误投影、DOM/CSS 与数据获取行为，不借机重写全应用 barrel 或设计系统。
- 复用现有 fresh Cloudflare build + local Wrangler Playwright fixture，至少验证 dashboard 页面、Review
  页面及 unauthenticated Authoring API 的真实 artifact 路由加载：页面无 `pageerror`/错误 console，API
  返回受控鉴权 JSON 而非 500。该 gate 不断言 chunk 名、私有 DOM、source import 文本或精确 bundle byte。
- 现有 route wiring 合同补齐已存在但漏列的 Authoring/Review route method/runtime/dynamic surface；不重复
  handler 行为测试。Cloudflare Workers 的 Node harness 继续证明 operation adapter，但不得再被表述为
  RSC/API artifact 路由加载证据。

### [S10.4] Delete only proven post-refactor residue

- 删除全仓声明外零引用、且已被当前 transport contract 取代的 Review/Validation response schemas，删除
  无消费者的 Validation unavailable-catalog fallback；不删除当前 boundary decoder、persisted codec、
  read-model/outcome schema 或真实 fail-closed adapter。
- 删除 production 零消费者的旧 `map*Error(): Response` wrapper 与 Assets/Validation rename-only JSON
  parser facade；handler/tests 直接复用现有 projector、reporter 与共享 bounded JSON parser。保留错误 code、
  status、response schema、reporting owner 和 body-size/unknown JSON 边界。
- 可收窄仅由测试/tooling 保活的 server root barrel 和 Publication broad runtime object，但只有在所有真实
  consumer 能直接迁到既有 owner leaf、module-boundary 配置可保持清晰且不产生新入口时才删除。不得以
  静态引用次数删除数据库 schema/reflection symbol、动态注册 surface 或必要平台 seam。

### [S10.5] Resolve initial authentication and avoid unsolicited route work

- Workshop BrowserAuth Provider 启动时必须复用现有 facade 主动读取一次 session；facade 继续独占请求去重、
  primary→Workshop fallback、snapshot 发布、跨标签页同步和错误投影。不得为初始读取新增 Provider 状态、
  retry loop、第二套 session fetcher、测试开关或兼容分支。
- fresh Cloudflare artifact 必须观察到 `/workshop/api/auth/session` 回退响应，并证明 dashboard 不会永久停在
  session checking 状态、Review 会进入受控 401 数据状态。只断言页面 200 或任意标题不构成该行为证据。
- 页头品牌入口与其余 Workshop 导航复用现有 intent-prefetch owner，不允许原生 Next Link 绕过策略，在
  私有页加载时无用户意图地预取公开目录。保留 href、可访问名称与正常点击导航行为，不新增 prefetch
  配置层或特殊 runtime 分支。

### [S10.6] T13 Phase A: route capability graph and ownership baseline

2026-08-26 在任何 production source 修改前，以 `20c11960d` 为基线重新核对 T12–T14，而不是依赖旧
checkbox。开场 `git status --short` 只报告一个空的 `apps/workshop/src/platform/canonical-json/` 中间目录；
`git diff --stat`、`git diff` 与 `git ls-files --others --exclude-standard` 均无内容。逐项确认该目录为空后仅以
显式路径移除，随后 `git status --short --untracked-files=all` 为空。审计期间另一个并发工作把根
`AGENTS.md` 改为新的 guardrails；该修改不是本任务产生，必须原样保护、排除于本任务统计和提交。

源码证据复用 `tooling/verification/module-boundaries/graph.ts`，从仓库 production source roots 建图并只遍历
`!typeOnly && !dynamic` 的本地静态边；Next 隐式 layouts 作为额外 seed，Cloudflare/Vercel 的真实第三方
bundle/trace 仍分别由 fresh build artifact 补证。下表中的模块数量只用于定位 baseline，不作为测试阈值；
回归 gate 只断言具体 forbidden capability 不再可达，并在失败时报告首条最短链。

| 入口 | 实际需要的能力 | 当前业务 owner | 当前不合理的传递层 | 当前 forbidden closure | 计划后的唯一 owner |
| --- | --- | --- | --- | --- | --- |
| G1 `dashboard/page.tsx`、`api/authoring/dashboard/route.ts` | verified session、read-only actor、Dashboard query | `identity/server/drizzle-profile-persistence.ts` 的只读事务；`authoring/server/drizzle-read-model.ts:1472` | `authoring-page` / read handler → 通用 `request-identity-runtime` | `request-identity-runtime.ts:8` → Registry governance barrel → publication governance runtime/完整 mutation persistence；page 另经 broad domain barrel 到 publication build-plan | 一个真正只暴露 `readActor`/`withReadOnlyActor` 的 Identity leaf；Dashboard query 保持单一 owner并从 mixed read model 移出 |
| G2 `api/validation-runs/[runId]/route.ts` | read-only actor、run row/visibility、current catalog/version、status projection | `validation/server/drizzle-persistence.ts:1166` 的 DB read；`service.ts:112` 的 projection | route → aggregate handlers → `read-runtime` → full request/execution service；`executionRuntimeRequired` throwing stub | `execution-runtime.ts`、active executable rules、runner、mixed writer persistence，以及 Registry publication identity | 一个 Validation run-status query/handler leaf；persisted-run decoder/read 与 projection 各保留一份共享低层 owner，POST execution 反向复用 |
| G3 Dashboard/create/editor pages 与 dashboard/create/editor API | Dashboard projection；package-create authorization/mutation；editor workspace query，三者按真实页面分开 | Dashboard 与 editor 目前同在 2,183 行 `drizzle-read-model.ts`；create client operation 在 mixed `ui/api/packages.ts` | 12-method read model → mirror request service → `read-runtime`；create API 经 20-method authoring runtime；create page为权限加载完整 Dashboard | create API 到 Registry relation catalog、asset rewrite、cleanup、package deletion、PostCSS；create client 到 Review/delete；Dashboard/create/editor UI 本身当前已互不误带 | 独立 Dashboard query、package-create operation、editor query；共享现有 materialization/SQL primitives，移动后删除旧 method body与 aggregates |
| G4 basic/readme/style/entry `route.ts`（同文件含 GET 与 PUT/DELETE） | ordinary section read；一组共享的 section mutation；identity、transaction、CAS、quota、materialization | 读投影在 `drizzle-read-model.ts:1773` 起；mutation orchestration 在 `authoring/server/service.ts:331` 起；reducers 与 `applyDraftUpdate` 已是低层 owner | route 同时经 full read handlers/read runtime 与 full mutation handlers/runtime/request service/service | Registry relation/card catalog、resource-reference rewrite、cleanup/GC、package deletion、Review/Validation evidence、PostCSS；首边为 `authoring-runtime-handlers.ts:5` → `authoring/server/runtime.ts` | 一个 ordinary section read owner和一个 basic/readme/style/entry mutation owner；直接复用 `applyDraftUpdate`/slice materialization，删除 aggregate methods/wrappers |
| G5 Review queue/detail/section/rejection 与 asset preview；decision；publication GET/retry | DB-only reads；两阶段 DB→Blob preview；精确 mutation；publication read/retry | SQL/projection 分散在 mixed Review persistence/service；preview owner为 `review/server/asset-preview.ts`；publication read/retry分别已有 administration/request-orchestration owner | 11-method route service → request service → full Review service；两份 runtime/两份 rejected-revision locator；publication status full service + retry stub | DB reads误带 executable rules、full Blob upload/write adapter、rejected-revision/decision、Registry mutation persistence；decision也误带 asset preview；publication GET有 Registry mutation和 retry stub | DB-only Review read query group；独立 Blob preview leaf；现有 decision/rejected-revision/publication owners按真实依赖直接组合；删除 operational/full runtimes、locators与 stubs |
| G6 `ReviewQueueData`、`ReviewSubmissionData`、`ReviewPublicationData` 与 Review error boundary | 页面实际渲染的具体 display、form、retry、failure、navigation hooks/components | 现有 concrete component/hook 文件 | route-facing Client Component 又导入 `review/ui`、`review/ui/client`、`shell/ui` broad barrels；retry 借 mixed commands/domain barrel | submission/publication 到 Tavern controls、无关 diff/decision/forms、publication build-plan；queue 到 approve/reject/build-plan。确认 Overlay 对 retry/decision 是真实依赖，不作粗粒度禁止 | 直接导入现有 concrete component/hook/canonical protocol leaves；删除零消费者 Review UI barrels，`shell/ui` 仅缩小本组消费者 |
| G7 upload/begin/callback/attach/cancel/preview、normalize 与 Cloudflare Queue maintenance | request operations；Blob-backed preview；normalization；expiry/GC maintenance | 全部混在 `assets/server/service.ts` 与 `drizzle-persistence.ts`；低层 bounded read 为 `platform/blob/bounded-read.ts` | route → all-handler → `image-asset-runtime` → full `WorkshopImageAssetRuntime`；normalization又构造第二个 full runtime | ordinary request 到 normalization、expiry/GC、reconciliation、full Blob/Registry provider；`Pick<FullService>` 与 `unavailableImageNormalizer` throwing stub；normalize 到 publication image verifier | 按真实依赖集合移动现有 request/preview/normalization/maintenance operations与 persistence；Queue只组合 maintenance；删除 full runtime、Pick、stub和 all-handler/request-service |

首条污染边与重复 owner 审计的关键事实：

- G1/G2/G5 普通读的共同首边是 `app/workshop/_lib/request-identity-runtime.ts:8`；它总是实例化
  Registry publication governance producer。`WorkshopReadOnlyRequestIdentity` 当前反而扩展 mutation identity，
  不是静态只读边界。
- G2 的 `validation/server/read-runtime.ts` 与 G5 的 `review/server/operational-runtime.ts`、
  `publication-status-runtime.ts` 明确存在 full service + throwing stub，必须删除而不是换名。
- G3 Dashboard projection、G4 section reducer/orchestration当前都只有一份业务实现；本轮必须 move-and-delete，
  不允许复制后保留 12/20-method aggregate。G4 route 是文件级 GET+mutation closure，不能伪称按 method tree-shake。
- G5 的 section/readme/style/entry 当前先构造完整 submission detail，实际重复执行 catalog/resolution/diff；拆分同时
  删除这段不需要的运行时工作。asset preview 必须保留“读事务关闭后再打开 Blob”的生命周期。
- G6 broad Review UI barrels的 production consumers已闭合；`shell/ui` 仍有其他模块消费者，不能做全应用 barrel sweep。
  Queue/decision retry 的确认 Overlay 是真实依赖，测试必须按 entry × forbidden target 精确判断。
- G7 普通请求在 Cloudflare baseline 未加载 Sharp，但静态包含完整 normalization/maintenance；Vercel normalize 还会因
  image provider re-export 同时装入 publication verifier。Outbox exact-row handoff 是 correctness contract，只有 scheduled
  reconciliation 应从 request closure 移出。

T12 基线代码审计显示原始 report envelope 已在 persistence read 时验证并返回 persisted `reportHash`，submission
outcome 已使用该 verified hash；因此 T12 不阻塞 T13 的结构实施。仍需先用现有 additive-field 首次提交/replay与
hash-mismatch focused tests取得实际 exit status，成功后才更新 checkbox，不另行重写 Validation contract。

### [S10.7] T13/T14 final route boundaries and runtime evidence

2026-08-26 的实施没有修改 persisted/cross-process schema、wire codec、migration 或公开 URL。结构变更遵循
move-and-delete：先确定唯一业务 owner，再迁移全部消费者并删除旧 aggregate method/runtime/barrel；新增 leaf 只表达
真实静态 import 边界、HTTP transport 或 provider/transaction lifecycle，没有 endpoint-specific
service → request-service → runtime → handler 栈。

下表以 S10.6 的真实 baseline 入口为 before，使用同一套 `!typeOnly && !dynamic` transitive graph 作为 after。
after gate 不断言模块总数、chunk 字节或文件名形状；每个 case 只禁止真实无关 capability，并在失败时输出首条最短
污染链。12 个 capability-group case 连同既有 public graph gate 共 16/16 通过，所有列出的 forbidden capability
可达数均为 0。

| 组 | 代表入口 | before 不合理闭包 | after 实际依赖与唯一 owner | after 证据 |
| --- | --- | --- | --- | --- |
| G1 | Dashboard page/API | read actor 经完整 Registry governance/publication mutation identity | `read-only-identity.ts` + `drizzle-read-only-profile-persistence.ts`；真正 mutation 仍走 Registry-backed identity | Registry governance producer、publication mutation/persistence 0 可达 |
| G2 | `validation-runs/[runId]` GET | full Validation request/execution service、throwing executor stub、rules/runner/writer/Workflow | `run-read.ts` + `drizzle-run-read.ts` + status handler；只读 row/visibility、current catalog 与 projection | executor、rules、mixed writer persistence、Workflow/Worker/WASM 0 可达 |
| G3 | Dashboard/create/editor page/API | 2,183-line read aggregate、12/20-method mirrors、relations/rewrite/cleanup/PostCSS 与其他页面 UI | `dashboard-query.ts`、`package-create.ts`、`editor-query.ts`；共享 `draft-read-context.ts`/`read-sql.ts` | Dashboard/create 到 editor operational、Registry relation、rewrite/cleanup/PostCSS/Review 0 可达；editor 到 Dashboard/create/Review 0 可达 |
| G4 | basic/readme/style/entry routes | full Authoring runtime/request service/service，带 relation、resource rewrite、cleanup、delete 与 PostCSS | grouped `section-mutations.ts` + `persistWorkshopDraftMutation`；HTTP 只做 guard/decode/identity/error/response | 旧 aggregate、relation catalog、rewrite/cleanup/package deletion/PostCSS 0 可达 |
| G5 | Review queue/detail/section/diff/rejection、asset preview、decision/publication | full Review service/request-service/runtime、operational stub、full Blob 与 Validation/Publication | DB reads=`read-operations.ts`；Blob preview=`asset-preview.ts`；decision/publication/rejected revision 各用已有精确 operation | DB reads 到 Blob/executor/Publication/Registry mutation 0 可达；preview 到 maintenance/normalizer/decision/publication 0 可达；mutation 到旧 operational stack 0 可达 |
| G6 | Review queue/submission/publication Client Components 与 error boundary | `review/ui`、`review/ui/client`、`review/ui/data`、`shell/ui` broad barrels，带 Tavern/editor/无关 Review UI | route-facing component/hook 直接 import concrete display/form/retry/navigation leaf | broad Review/Shell barrels、Tavern controls、editor/local-preview UI 0 可达；fresh 两平台 build 通过 |
| G7 | upload/token/callback/attach/cancel/preview、normalize、Cloudflare maintenance | full `WorkshopImageAssetRuntime`、`Pick<FullService>`、normalizer stub、maintenance/GC/reconciliation/full provider | upload、attachment、preview、normalization、maintenance 按真实依赖集合分组；Blob read、normalizer、publication verifier 为真实 provider leaf | ordinary request 到 normalizer/maintenance/reconciliation/Sharp 0 可达；normalize 到 maintenance/full runtime 0 可达；maintenance 反向到 request/normalize operations 0 可达 |

最终 owner 与删除关系如下；表中的 factory 只出现在需要 transaction/provider/lifecycle 组合的边界，并且直接返回承载
业务行为的 operation，不存在镜像 interface 或只传递调用的 request-service/runtime。

| 业务行为 | 最终唯一 owner | 共享 primitive | 删除的旧 owner/wrapper |
| --- | --- | --- | --- |
| read-only actor/session | `identity/server/read-only-identity.ts` | 既有 session decode、authorization、profile transaction | mixed read/mutation identity body；read path 的 Registry composition |
| Validation run/status read | `validation/server/run-read.ts`、`drizzle-run-read.ts` | persisted run decoder、result/status projection | `read-runtime.ts`、GET runtime handler、executor throwing stub |
| Dashboard/editor/section read | `dashboard-query.ts`、`editor-query.ts`、`section-read-query.ts` | `draft-read-context.ts`、`read-sql.ts`、publication/rejection evidence | `drizzle-read-model.ts`、read-model request service/runtime、server barrel、broad page helper |
| package create | `package-create.ts` + `drizzle-package-create.ts` | mutation identity、transaction、quota/current Draft primitives | aggregate create methods、mixed client package API import |
| basic/readme/style/entry mutation | `section-mutations.ts` | existing reducers、`applyDraftUpdate`、CAS/quota/materialization/hash | aggregate methods、request mutation facade、writer ports/factories与 runtime handlers |
| Review DB reads | `review/server/read-operations.ts` + `drizzle-read-persistence.ts` | visibility、catalog baseline、transport projection | Review service/request-service/runtime/operational runtime、mixed Drizzle persistence |
| Review Blob preview | `review/server/asset-preview.ts` + `drizzle-asset-persistence.ts` | low-level Blob read、bounded read、metadata/hash verification | full Review runtime/full Blob platform/stub |
| Review decision/publication/rejected revision | `decision-operation.ts`、`publication-*-operation.ts`、`authoring/server/rejected-revision.ts` | mutation identity、transaction/token/lock、Registry/revision/workflow owners | publication request/status runtimes、retry stub、rejected-revision locators |
| Assets request/preview/normalize/maintenance | grouped `*-operations.ts` + matching Drizzle persistence | transaction、identity、Blob/provider、outbox、draft CAS | Assets service/request-service/runtime/index、aggregate Drizzle persistence、`WorkshopImageAssetRuntime`、normalizer stub |
| cleanup reconciliation | `cleanup/server/reconciliation.ts` | single-row publisher、outbox page read、failure projection | reconciliation body从 `publisher.ts` 删除；row publisher仍只有一份 |

本轮删除了 Review client/data/display/root barrels，所有 route-facing consumer 改为 concrete imports；删除了 Validation
read runtime、Authoring broad read/page composition、Review full operational composition、Assets full runtime，以及相应的
throwing/no-op stubs和只转发 wrappers。`projectRegistryWithdrawnPackageV1` 从 publication index composer 移到中性的
Registry snapshot owner并删除旧 body；Blob read、image normalizer、publication image verifier provider surface也按真实
consumer 拆开，不再由一个 provider barrel互相污染。

本地 gate 的最终结果：

- T12 focused identity gate：`service.test.ts` + `drizzle-persistence.integration.test.ts`，26/26，exit 0；覆盖
  additive-field 首次提交/replay、verified `reportHash` 与 hash mismatch fail-closed，因此 T12 是已交付代码的 stale
  checkbox，而不是需要新 contract 的 blocker。
- capability graph：`pnpm --filter @daoyuan/verification exec vitest run
  tests/workshop-public-initial-graph.test.ts --reporter=dot`，16/16，exit 0。
- 首轮 changed focused suite：41 files / 331 tests，exit 0；另有 Cloudflare image normalizer Workers 6/6，exit 0。
- `pnpm --filter @daoyuan/workshop typecheck`，四份 TypeScript config 全部 exit 0；
  `pnpm --filter @daoyuan/workshop lint`，exit 0。
- `pnpm validate:module-boundaries`，3,494 production source files，exit 0。
- `pnpm --filter @daoyuan/workshop test` 的第一次 unit stage 只有 scheduled-maintenance 的两条旧 mock path 失败；将
  mock 指向 move 后的唯一 reconciliation owner 后，focused 3/3 通过，完整 rerun 为 Rust 7/7、unit 514 files /
  3,878 tests、Workflow 8/8、Cloudflare Workers 6 files / 18 tests，最终 exit 0。
- `pnpm check` 初次为 47/47 tasks（24 cached、23 executed）；reviewer finding修复后的最终 rerun为
  47/47（26 cached、21 executed），两次均 exit 0。
- 删除旧 `.next`/`dist` 后运行 `pnpm build:cloudflare --force`，5/5、0 cached，exit 0；清除该产物后运行
  `pnpm build:vercel --force`，5/5、0 cached，Workshop Next compile/type/page route与 Wiki 9,072 static pages全部
  完成，exit 0。构建生成的 Catalog timestamp/modal manifest 差异逐项确认为本地生成噪声后显式恢复，没有进入任务
  变更。

真实运行时使用 `pnpm dev:workshop:cloudflare`，并以 `lsof`/进程 cwd 和 `X-Daoyuan-Zone: workshop` 证明 3001
监听属于当前 worktree。现有已登录 session 下，Dashboard direct URL + reload 均 200 并渲染完整空 Dashboard；create
显示真实 MOD form；有效格式但不存在的 editor Draft 进入受控 empty state；Review queue/detail均进入受控
`FORBIDDEN`，因为当前 actor无 reviewer role。另用不携带 127.0.0.1 cookie 的 `localhost` host验证匿名 Dashboard
direct URL + reload进入受控登录状态。匿名 Dashboard GET、Review queue GET、有效 Authoring basic PUT 分别返回受控
401 JSON；全部页面/API无 `pageerror`、console error、crash 或 HTTP 500。独立 Workshop zone 的 root
`/api/auth/session` 404 后由 `/workshop/api/auth/session` 200 fallback接管，符合现有多 zone facade行为。当前 Preview
没有可复用 Draft且 actor无 reviewer role，因此没有创建业务数据、授予角色或假称已验证登录后 mutation/detail。

本次不需要远端 artifact 才能证明 leaf/import 结构，因此没有部署，也没有主动访问部署后的 Preview 域名；没有修改
Preview Worker、Workflow、R2、Registry 或数据库，没有执行 Production、push、merge 或业务 publication。开发服务在验收
后以 SIGINT 停止并确认 3001 无监听。

最终 `numstat`（含尚未 staging 的 task-owned new files）：production `+15,191/-15,010`，净 `+181`，新增 75 / 删除 43 files；tests `+3,935/-5,355`，净 `-1,420`；docs `+135/-4`，净 `+131`。
package/module-boundary/performance tooling 为 `+586/-150`，净 `+436`；其中 graph gate 和行为测试计入 tests，不存在 generated diff。

fresh independent reviewer 对完整 diff 的结论为：代码行为与 ownership 无 P0–P2；没有重复 owner、endpoint-specific
capability stack、伪 DI/locator、full service + stub 或关键 integrity contract 回归。Reviewer 提出的两个 gate 完整性
finding 均在同轮关闭：G1/G3 page case 显式加入当前真实 root/private/segment layout seeds；module-boundary CLI 与 graph
test 改为复用同一个 production source-roots owner。修复后 graph 16/16、module boundaries 3,494 sources、verification
workspace typecheck/lint均 exit 0；reviewer focused re-review确认 P0/P1/P2/P3 actionable findings全部关闭且无新问题。

### [S10.8] Local Cloudflare RSC loopback transport regression

T13/T14 交付后，fresh `pnpm dev:workshop:cloudflare` 在真实 soft navigation 中间歇记录
`Network connection lost.`，并可能进一步投影为 Workshop `next-request` failure、Vinext server-render error 与 workerd
`internal error; reference = …`。实际 CDP 时间线证明代表性 `/workshop?_rsc` 只有一条 live navigation request，已收到
200 headers 与完整的 22,662 decoded bytes 后才被浏览器标记 `ERR_ABORTED`；不存在第二条 prefetch request，临时
`optimizeDeps.exclude` 对照也不能消除问题，因此没有保留 optimizer、manual chunk、dynamic import 或 externalization
配置。

根因与 Cloudflare workers-sdk [#14848](https://github.com/cloudflare/workers-sdk/issues/14848) 已确认的
Miniflare loopback keep-alive race 一致；官方在
[#14850](https://github.com/cloudflare/workers-sdk/pull/14850) 关闭 keep-alive timeout，并由
[#14898](https://github.com/cloudflare/workers-sdk/pull/14898) 发布对应版本。
[#14851](https://github.com/cloudflare/workers-sdk/pull/14851) 的 module invoke retry 是同一故障面的相关防御，
但 1.48.0 artifact 已经包含该三次 retry，不能算作本次 upgrade 的 before/after 差异。基线
`@cloudflare/vite-plugin@1.48.0`、`miniflare@4.20260722.1`、`wrangler@4.115.0` 位于修复发布前；当 Node loopback
server 按默认 5 秒关闭 idle socket 时，workerd 可能复用同一连接执行 `__VITE_INVOKE_MODULE__`，令 RSC/SSR child
environment 的 module transport 失败。最小修复只把根 catalog 与 lockfile 对齐到首个包含官方修复的稳定版本：
`@cloudflare/vite-plugin@1.49.0`、`miniflare@4.20260730.0`、`wrangler@4.116.0`。安装 artifact 明确新增
`server.keepAliveTimeout = 0`，并继续保留既有的三次 transient module invoke retry；没有修改 Workshop production source、
Vinext patch、Vite 配置、业务 route、schema、provider contract 或 capability graph。

fresh optimizer cache 启动后不再出现 inconsistent-optimization warning。真实浏览器已完成 Dashboard direct URL/reload、
create、Review 与多轮 configurations→root soft navigation；页面 title/受控状态正确，console error/warning 为空，HTTP
无 500，且修复后的日志中没有再出现 Workshop `next-request` failure 或 Vinext server-render error。workerd 在高频 full-page
cycle 或长 idle 后仍可能输出裸 `internal error; reference = …` 或裸 `Network connection lost.`；既有 transport retry
在 keep-alive race 被关闭后的剩余 transient failure 上仍会吸收它们，未再污染 module-runner session 或使页面失败。
这些原生 dev-runtime references 不能诚实表述为已经消失，
也不能用错误字符串过滤或 Vinext report-suppression patch 掩盖。Vinext 的 `compile: 178771…s` 是把时间戳显示为时长的
独立开发日志问题，不代表实际数十年编译时间，也不属于本轮业务依赖边界。

T15 的最终验证证据：

- `pnpm install` 与 `pnpm install --frozen-lockfile` 均 exit 0；后者确认 18 个 workspace 已是 lockfile 完整闭包。
  `pnpm why` 只解析出一份 Vite plugin、Miniflare 与 Wrangler，分别为 1.49.0、4.20260730.0、4.116.0；对应
  workerd 为 1.20260730.1，没有 5.x alpha、第二套 runtime 或额外业务 dependency。
- Cloudflare development/deployment focused tests 为 3 files / 21 tests，exit 0；Workshop typecheck、lint 与
  `pnpm validate:module-boundaries`（3,494 production sources）均 exit 0。
- `pnpm --filter @daoyuan/workshop test` 最终为 Rust 7/7、unit 514 files / 3,878 tests、Workflow 8/8、
  Cloudflare Workers 6 files / 18 tests，exit 0。根 `pnpm check` 为 47/47 tasks、31 cached，最终 exit 0。
- 在显式移走旧 `.next`/`dist` 后，`pnpm build:cloudflare --force` 与 `pnpm build:vercel --force` 均为
  5/5 tasks、0 cached、exit 0；Vercel build 完成 Workshop route compile/type/page gate 与 Wiki 9,072 个 static
  pages。构建生成的 Catalog `generatedAt` 与其派生 modal revision noise 经逐文件 diff 确认后按 22 个明确路径恢复，
  没有进入交付 diff。
- fresh independent reviewer 首轮只发现一个 P3 文档因果错误：1.48.0 已有三次 module invoke retry，不能归为
  本次新增修复。修正 S10.8/T15 后复核确认 P0/P1/P2/P3 actionable findings 全部为 0；版本闭包、最小性、
  T13/T14 交互、两平台构建与 auth/CAS/Registry/Revision/Blob contract 均无回归 finding。
- T15 没有修改 `apps/workshop/src` production/test source。交付增量只有 root catalog + lockfile 的等量版本替换和
  本规格证据；没有 schema、migration、remote artifact、Preview/Production write、deployment 或 push。

## [S11] Out of Scope

- 不重新设计审核权限、submission snapshot、mutation token/CAS、rejection feedback、自动 publication
  retry/reconciler、Queue/Cron/outbox 或 cleanup lifecycle。
- 不删除完整 Draft storage/materializer、asset list/preview、validation/review 对独立 DB bytes 的严格
  decode、publication visible projector、`published` WorkItem 终态、Registry CAS/head/object/snapshot
  ledger 或 live publication Workflow status provider。
- 不合并 Cloudflare 与 WDK 的 binding/SDK adapter，不改 workflow/step/binding/class identity，也不引入
  runtime failover。
- 不把 test-only helpers 提升为共享 runtime package，不执行全仓 dead-export/fixture 扫描，不删除 test
  file 或 `describe` 容器来追求数量。
- 不执行 Production 数据/对象/Registry/Worker/Workflow 操作，不 push、merge 或发布 Scripts/CDN。
- 不通过修改 Vinext、Cloudflare Vite plugin、`sharp`、Sentry 或 Node compatibility flags 掩盖本次依赖图
  错误；S10.8 的 Cloudflare 依赖升级只修复由官方 issue/patch 与版本对照独立证明的本地 transport bug，不替代
  T13 transitive graph gate。仍不为一个 owner import 建立新的 facade/barrel、bundle framework 或兼容路径。
- 不重构 Publication Workflow 的 Cloudflare/WDK durable graph、dispatch lease/CAS、binding/class/provider
  seam；审计已证明它们是平台约束下的必要复杂度，而非第二套业务状态机。
- 不新增数据库 migration、schema version、列或远端 rebaseline；不以 exact chunk/byte budget、source-text
  import assertion或测试数量作为依赖收窄的验收标准。

## Tasks

- [x] T1: 收敛 review mutation 为单一显式 action command — acceptance: UI→HTTP→request service→domain
  service 只存在一个 `approve | reject` discriminated union 和 `decide` 入口；普通 union、属性探测与动作
  facade 删除，auth/token/CAS/outcome/approval dispatch 回归通过 (covers: S3.2)
- [x] T2: 删除 WorkItem 的 submission/publication 镜像状态 — acceptance: 持久化 enum 只含
  `draft | awaiting_review | rejected | approved | published`；submit 直接进入 awaiting_review；running/
  failed publication 不双写 WorkItem；dashboard/editor 仍从 authoritative facts 显示发布中/失败，成功终态
  lineage 与 retry fence 保持 (covers: S3.1)
- [x] T3: 删除 Whole-Draft 命令 facade 并让 Draft slice 同边界 parse once — acceptance: asset mutation
  预读复用现有 current source；getDraft/listPackages 的 command→Drizzle 闭包和死 codecs/exports 删除；完整
  Draft storage/materialization/CAS、安全 AST/GC 时序与 slice canonical/hash/future-version 失败语义保持
  (covers: S4)
- [x] T4: 收敛 Validation 规则与 snapshot owner — acceptance: fingerprint/definitionHash/process Map/
  descriptor ledger/manifestHash 删除，rulesetVersion 继续阻止旧 run；每个 persistence boundary 一次验证，
  每次 workflow operation 复用一个 verified snapshot，status/publication 不重复解析完整 snapshot，
  report/submission provenance 保持 (covers: S5)
- [x] T5: 删除 Registry state mirror 并收窄 SQL JSON 约束 — acceptance: source codec 统一执行 32 MiB
  canonical cap；release registry-state 表与 descriptor mirror columns/专属 trigger 删除；governance 从
  succeeded request→published snapshot→verified object 派生；关系/CAS/lease/immutability 和 R2/head 原子
  发布闭包保持 (covers: S6)
- [x] T6: 删除旧 publication dispatcher 并复用唯一业务 operations — acceptance: dead alias/provider/
  dispatcher/over-broad service branches 不存在；platform/workflow-dispatch 仍是唯一启动 owner；Cloudflare
  与 WDK step adapter 复用唯一 operations；WDK 保留编译器要求的静态 direct-step call graph 和稳定
  durable identity，并通过 unit build-boundary 与两套真实 runtime suite (covers: S7)
- [x] T7: 让 mutation URL 独占 locator 并移出两个 test-support leak — acceptance: 目标 mutation body 不再
  重复 path ID，handler 组装 typed command且无下游重复 parse；URL/auth/CAS/body-only fields 保持；DYMOD
  fixture 与 static validation catalog factory 只能从 test tooling 导入，production graph 无对应 export
  (covers: S2, S8; depends: T1, T3, T4)
- [x] T8: 原子更新 current database lineage 与 owning architecture — acceptance: Drizzle、两份 consolidated
  migrations、catalog/compatibility evidence、fixtures、`schema-evolution`、content/authoring/Cloudflare 架构与
  全部生产 residue 一致；没有第三 migration、schema bump、legacy reader/alias/view/dual write
  (covers: S2, S3, S5, S6, S7, S9; depends: T2, T4, T5, T6)
- [x] T9: 完成本地顺序验证与独立评审 — acceptance: focused suites、DB current/rebaseline/PG17、Workshop
  unit/Workflow/Workers/typecheck/lint、module boundaries、root check、Cloudflare/Vercel builds 全部取得最终
  exit status；fresh reviewer 对 spec/correctness/security/data integrity/consistency 无未解决 critical
  finding (covers: S10; depends: T1, T2, T3, T4, T5, T6, T7, T8)
- [x] T10: 执行授权的 Preview current-only cutover — acceptance: fixed operator 在同一 operation 完成
  Preview Neon/R2/Registry rebaseline 与匹配 Worker/Workflow 切换，fence 已释放；独立 dry-run 为
  complete/idempotent-verify-only、blockers=[]、mutationPerformed=false，Production/Queue/push/业务发布零变更
  (covers: S9, S10, S11; depends: T9)
- [x] T11: 修复并证明 Authoring 真实路由依赖闭包 — acceptance: Authoring 只从 Publication retry owner
  读取所需 helper，Cloudflare Authoring/RSC 闭包不再包含 `sharp` 及其 `node:module.createRequire` 链；真实本地
  Vinext dashboard/create/API 与已登录 Preview dashboard 均不再在模块加载阶段失败，并由 fresh reviewer
  确认没有 externalization、兼容层或新的过度设计 (covers: S10.1, S11; depends: T10)
- [x] T12: 修复 Validation report 的原始 wire identity 绑定 — acceptance: persistence read 返回已验证原始
  `reportHash`，首次提交与 replay 均以该 identity 校验；current-v1 additive fields 成功且 hash mismatch
  失败关闭；无 schema/migration/version/compatibility 变化 (covers: S10.2)
- [x] T13: 收窄目标路由的 runtime/client capability graph 并删除精确残留 — acceptance: Authoring route
  不再依赖全能力 runtime locator，目标 Authoring/Review UI 使用 owner leaf；零消费者 DTO/fallback/mapper/
  parser alias 删除，所有 route/public entry/module-boundary consumer 闭合，外部行为不变 (covers: S10.3,
  S10.4; depends: T12)
- [x] T14: 完成真实 artifact 验收与 fresh review — acceptance: focused behavior/route tests、typecheck、lint、
  module boundaries、Workshop suites、Cloudflare/Vercel builds 与 fresh Cloudflare+Wrangler browser gate 均有
  最终 exit status；Provider 初始 session 读取、fallback、私有页面受控状态和无意图品牌预取均有真实行为
  证据；依赖闭包收窄有前后证据；fresh reviewer 无未解决 correctness/security/data-integrity/overdesign
  finding；不执行远端数据重置或 Production/push/merge (covers: S10, S10.3, S10.5, S11; depends: T12,
  T13)
- [x] T15: 收敛本地 Cloudflare RSC transport 回归 — acceptance: 最小升级到首个包含 Miniflare loopback
  keep-alive 修复的稳定 Cloudflare 版本族，并保留基线已有的 module invoke retry；fresh cache 的真实 Workshop
  soft navigation 不再升级为
  `next-request`/Vinext render failure，Dashboard/create/Review 与匿名 API 保持受控；focused provider tests、
  typecheck、lint、module boundaries、Workshop suite、root check、Cloudflare/Vercel fresh builds 与独立 reviewer
  全部取得最终结果；不保留 bundler workaround，不执行部署、远端写、Production 或 push (covers: S10.8, S11;
  depends: T14)

## Delivery Evidence

### Implementation and review

- Reviewed implementation range:
  `792ba49f03fef9c0bfe153a05ed8744af56fd207..78cadc98ef144b5f59d23d245a500755cf140085`.
- Final diff: 192 files changed, 3,347 insertions, 5,796 deletions; net deletion 2,449 lines.
- Fresh reviewer independently checked spec compliance, correctness, security, data integrity and repository
  consistency: Critical 0, High 0, Medium 0. The only Low finding was stale report statistics, corrected above.
- Reviewer independently probed the Registry source limit: both encode and decode rejected a raw v1 envelope above
  the 32 MiB canonical-byte cap, including over-budget additive fields that projection would otherwise strip.
- Runtime regression amendment reviewed range: `0675b0bfe..3489d778c`. A fresh reviewer found Critical 0, High 0,
  Medium 0, Low 0 and confirmed that the direct retry-owner entry, existing module-boundary registration and
  Cloudflare Sharp guard are the smallest current-only repair, with no externalization, compatibility path or new
  runtime abstraction.

### Local verification

- `pnpm check`: 47/47 tasks, exit 0.
- Workshop suite: Rust 7/7; Vitest 512 files / 3,959 tests; WDK Local World 8/8; Cloudflare Workers 18/18.
- Target typecheck, lint, module-boundary verification over 3,453 source files, and all focused regression suites:
  exit 0.
- Cloudflare production build and Vercel production build: exit 0.
- Runtime regression proof: the new Cloudflare bundle boundary first failed on the pre-fix Authoring closure's
  Node-native `sharp` module; after replacing the Publication barrel import with the exact retry owner, the same
  production build passed and `vinext-externals.json` remained empty. The Authoring/RSC closure therefore no longer
  contains Sharp's `node:module.createRequire` chain rather than hiding it behind externalization.
- Fresh local Vinext requests after the fix: `/workshop/dashboard` 200, `/workshop/api/authoring/dashboard` controlled
  unauthenticated 401, `/workshop/create` controlled unauthenticated route result instead of hydration 500, and
  `/workshop/review` 200. Focused Authoring read-model integration passed 9/9; the full 512-file / 3,959-test Workshop
  unit suite, typecheck, lint, Workflow 8/8, Cloudflare Worker 18/18 and 3,454-source module-boundary gate all passed.
- Database current catalog, rebaseline verification, current-lineage verification and PostgreSQL 17 gate: exit 0;
  PostgreSQL 17.10 second apply produced zero additional mutations. Final catalog is 42 tables / 553 columns /
  465 constraints / 200 indexes / 83 functions / 100 triggers, with runtime manifest
  `759e58514dfd4ffa2bc176cbc3875809a8a8d7f404f121e40596fa6bea210fec`.

### Preview cutover

- Exact target: Neon project `polished-frog-76125629`, endpoint `ep-long-resonance-azzgl69w`, database `neondb`;
  Worker `daoyuan-workshop-preview`; R2 buckets `daoyuan-workshop-preview-public` and
  `daoyuan-workshop-preview-private`.
- Initial dry-run: `blockers=[]`, active Workflow instances 0, nonterminal work 0, no open transaction or non-idle
  database connection, `mutationPerformed=false`.
- Fixed apply operation `e20cdb6b-4db0-4efb-bd43-d303ce395150` performed the destructive current-only reset and
  stopped at `COMPATIBLE_WORKER_DEPLOYMENT_REQUIRED` with the persistent write fence active, as designed.
- Compatible Worker/Workflow deployment succeeded: deployment `a8409233-0a3f-483c-aaf3-65bfbfdac9fb`, version
  `49043dc7-d76b-418d-8f15-950227435108`, 100% traffic, compatibility tag
  `workshop-db-f8e6404d31694820081f91f4c93397a9`.
- The Authoring runtime correction was deployed without another database/R2/Registry operation: deployment
  `3c2cfd47-0a5a-4087-8439-720e9a568880`, version `11fb5fc1-906b-4756-b600-deaeecf5f62b`, 100% traffic, with the same
  compatibility tag. The existing authenticated Chrome session rendered the complete `创作中心` dashboard, usage
  overview and work list; public probes returned dashboard 200 and controlled unauthenticated Authoring API 401.
- Resuming the same operation reported `resumed=true`, did not repeat database reset, R2 purge or migration, rebuilt
  the empty Registry, passed health/readiness/current/package probes and released the fence.
- Final independent dry-run: `plan.state=complete`, `disposition=idempotent-verify-only`, `blockers=[]`,
  `mutationPerformed=false`; active Workflow instances 0; Worker version/tag exact; Registry request/object/snapshot/
  head closure complete; public R2 contains one Registry object and private R2 contains one current pointer, with no
  unledgered or missing objects; database default read-only is off and operator control is absent.
- Production, Queue purge/replay, authenticated business mutations, Scripts/CDN release, push and merge were not
  performed.
