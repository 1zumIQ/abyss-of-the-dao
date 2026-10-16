---
feature: workshop-hot-path-performance
status: delivered
updated: 2026-10-16
branch: codex/workshop-hot-path-performance
---

# Workshop 编辑、读取与 Workflow 热路径收敛

## Problem and scope

优先消除合法大内容上可达到百毫秒或秒级的重复全量工作，而不是为微小耗时增加
缓存、状态机或服务层。实际热点包括 Draft slices 的平方级 map 复制、共享 canonical
serializer 的重复整树克隆、审核首屏的重复完整提交读取、状态轮询的全站目录重建、
Publication 每对象反复取得相同锁，以及 ELK 在主线程重复计算相同拓扑。

本次保留公共 URL、原默认 API、身份与权限、全局 revision/CAS、配额、历史 JSON
reader、签名及 immutable object identity。实现阶段仅在本地验证；随后授权的 Preview
迁移与远端验收记录见文末。数据库迁移必须在对应应用发布前按既有流程完成。

## Implementation

- `applyAuthoringDraftSlices` 是单条与批量 slice 的唯一实现 owner；每批只复制被
  改动的 entries/styles 集合一次，顺序应用 tombstone、ordering 与 opening presets。
  materializer 仍验证 base、所有 slice 和完整 aggregate hash/bytes。
- canonical JSON 保留 strict JSON/I-JSON 输入检查和既有 RFC 8785 serializer，删除
  两次 `z.json()` clone、输出 `JSON.parse()` 和重复输出检查。Unicode 检查优先
  使用原生 `isWellFormed()`，缺少该能力时沿用现有实现。合法输入的字节与历史 hash 不变。
- 纯 Draft mutation 显式经过读取/计算、锁定/身份复核和共用原子提交阶段。数据库
  context proposal 继续锁内运行。入口 actor profile 锁仍然存在；新的 authoring
  `lock-held` 指标不能冒充整个事务或同 actor 请求串行时间。
- 新审核页面首次 opt-in 请求 `include=initial-sections`，用一次已验证 submission
  投影原有各分区第一页，并预填既有 actor-scoped SWR keys。普通 detail GET 与后续
  metadata refresh 保持小响应。完整文本 diff 仅在展开时生成；metadata 与 full diff
  共用身份、移动和内容变化语义，但 metadata 不复制正文、映射字段详情或生成行差异。
- 审核图片直接复用同请求已验证、已验权的 submission，再读取存储绑定；字节发送前
  的完整图片 SHA-256/length 验证仍保留。
- 输入侧将完整条目订阅下移至选中行的问题提示，排序位置用一次 Map 构造，隐藏的
  JSON 只在展开时生成。既有 Markdown 组件使用 React deferred/memo 边界，保留安全资源策略。
- Validation 沿用完成 hook，根据保守的已耗时间续租，不再为每条快规则启动事务。
  Publication 单事务推进既有 written/verified ledger，复用同一锁和 fence；单图片
  步骤只投影封存的不可变 submission 中本资产 source，保留所有 lineage 和实际字节检查。
  已 planned 单资产路径从 4 个事务/38 条显式 SQL 收敛到 3 个事务/22 条显式 SQL，
  计数不含 BEGIN/COMMIT 和 trigger 内部 SQL。九条快 validation rule 的正常运行不再
  固定产生九个续租事务；长任务仍按实际耗时续租并由最终 fence 保护。
- OpeningDirectory 每批最多四个文档并发，且根据 pinned Index 的 byteLength 将同批
  输入限制在既有单文档预算内；每批续租一次，失败先 drain，再传播原错误，不发布 partial。
- 浏览器 ELK 使用现有双 Provider 的 Worker 资产管线及库自身协议，没有新增应用消息协议。
  仅复用当前拓扑的几何 Promise；节点 ID、边 ID/端点、固定尺寸决定几何，展示状态、标题、
  无障碍文本始终重新投影。代码与库 Worker 由同一构建生成，不依赖 mutable 外部 Worker URL。

## Trusted catalog identity

`workshop_trusted_catalog_identity` replaces repeated full catalog rebuilding. Rebuild frozen catalog only when identity changes. Cache at most two database bindings and 8 MiB canonical content, excluding permissions, transactions, mutable decisions and credentials; no TTL framework.

Six statement triggers cover catalog-relevant columns and insert/delete/truncate of package/release/relation/entry/asset/publication-object sources. Lease/fence/status-only publication updates do not invalidate catalog. A nonrollback sequence supplies revisions while identity writes remain transactional; rollback-observed generations cannot be reused by later commits.

Vercel isolates distinct connection configurations by digest, even for database clones sharing UUIDs. Cloudflare has one fixed `WORKSHOP_DATABASE` per Worker deployment; module/environment lifetime owns caching. Dynamic Hyperdrive connection strings or credentials are not durable identity. Credential rotation does not change catalog identity; retargeting Hyperdrive or changing database clones requires a new Worker deployment and fresh module cache. Modules pin their own CardManifest inputs.

Repeatable Read retains its snapshot. Read Committed checks identity before/after cold reads and bounds retries; never cache mixed generations. Preserve `catalogHash`, `catalog_changed` for queued/running/completed validation and stale reasons. Running status does not bypass freshness.

Append-only migration order is:

1. `20261012190843_expand_trusted_catalog_identity.sql` creates sequence/table/function without invalidation triggers.
2. `20261012190844_backfill_trusted_catalog_identity.sql` initializes the singleton.
3. `20261012190845_contract_trusted_catalog_identity.sql` installs six statement triggers.

The complete compatibility gate requires all three before new application deployment. Old readers work through intermediate phases; new applications fail the gate. Trigger-installation table locks wait for old writers, preventing a trigger-before-singleton window. Shipped SQL and migration metadata remain immutable.

## Review HTTP lifecycle and compatibility

Producer is Workshop review detail; storage is HTTP, old/in-flight pages and actor-scoped browser cache, not a new database format. Response V2 adds optional `initialSections`; historical V1 remains immutable. Emit it only for the explicit new query, so old default URLs retain their old shape. New clients accept V1/V2 without initial sections and use existing section reads. Only old-server `400 INVALID_REQUEST` for the new query falls back to the default URL; authentication/403/decode errors do not retry. Existing section projectors/decoders remain the owners.

## Dashboard and section selective reads

`content/server/draft-read-projection.ts` selects consumed fields from immutable base and owning slices. Dashboard is one batch with three SELECTs; single sections retain two. SQL projects entry identity/name and CSS UTF-8 length without unused bodies. A target slice row is authoritative, including corrupt rows/tombstones; never fall back to base. Complete selected slices retain schema/hash/bytes/revision verification, and SQL CASE avoids transmitting an overridden base target.

From `unknown`, decode consumed fields and shipped base/slice V1/V2; normalize V1 presets to empty and reject future versions. Lists do not read bodies merely to rehash them; projections do not prove the full base/aggregate hash. Safety depends on the verified full writer, immutable base/frozen values, parent CAS, slice revisions and freeze constraints. Full save/snapshot/submit/diff/review/artifact execution retains complete materialization and validation. Unrelated bad bodies do not block healthy sections; selected corrupt targets and full reads still reject.

Shared domain rules own unique asset paths, source blob/key alignment and exact preset collection/order permutation. Frozen card thumbnails project immutable Submission V1/V2 package/assets, checking package ID/type/version and draft/revision lineage; bad targets yield no thumbnail instead of mutable-draft fallback. This projection does not claim a full Submission hash check; protected images and execution preserve it.

RSC layout reads a narrow shell; leaves combine permissions, their section and necessary assets in their own read snapshot. They do not reread full catalog/report/decision/publication evidence. Existing layout survives navigation. An old section cannot write under a newer shell revision: the coordinator's conflict/blocked path prevents overwrite. Share focus/online/poll in-flight reads only within the same lifecycle generation. Structural mutations, reconciliation and cross-section WebMCP submission explicitly request fresh data even if draft revision is unchanged, so no pre-mutation response can be reused. Findings append does not reload page one unless run identity changes. Publication UI consumes latest lifecycle state without overwriting polling updates with an older section snapshot.

## Validation report projection

Full ValidationExecutionReport V1 decoding validates raw hash, normalizes once and freezes only its Zod-owned tree. Preserve normalized hash, same-version extension stripping and future rejection. Encoding freezes its owned output without freezing callers.

Shell/release SQL projects only source version, status, run/snapshot/draft/source hashes, ruleset identity, summary or failure. Producer/storage is still the complete verified terminal immutable ValidationRun V1; projection is request-local and does not change persisted or HTTP formats. Reuse owning field schemas from `unknown`; check relational lineage/counts/gate and failed-start/code. On this path reportHash is lineage, not proof of full findings or findings-summary agreement. UI `canSubmit` is not submission authorization. Findings API, submission/replay, review, publication and execution retain full raw hash/schema checks. Large-report regression proves equivalent DTOs with under 4 KiB total shell SQL rows; unrelated bad findings are ignored by metadata but rejected by full readers, while bad consumed identity/count/gate still rejects.

## Reproducible measurements

All values below are local fixed-fixture scopes, excluding remote I/O. They are not production SLOs, whole-page latency or PostgreSQL wire byte counts. SQL sizes mean UTF-8 JSON row-array bytes. JSONB projections can still decompress TOAST; less response data does not prove no internal large-object reads.

A 7866098-byte PGlite draft, two warmups and eight samples measured initial README/entry request P50 131.93/138.26 ms versus 46.41/46.05 ms. Individual application of 4096 entries measured 1088.271 ms versus batch overlay 0.234 ms, with identical output; complete validated materialization was 151.989 ms. Reproduce with `profile:authoring-autosave` and `profile:draft-materialization` under `pnpm --filter @daoyuan/workshop`.

Selective-read fixture: 8323072 bytes, 4096 entries, seven styles, 1 MiB README, full base at revision zero, real migrations/guards, two warmups/eight serial samples. Thirteen original output hashes/lengths were equal. Before section SQL returned 8323679 bytes and Dashboard 8323878 bytes.

| Read | Previous P50 ms | Selective P50 ms | SQL JSON bytes |
| --- | ---: | ---: | ---: |
| Dashboard | 128.373 | 14.455 | 1156 |
| Basic | 136.817 | 10.832 | 784 |
| Relations | 125.878 | 6.860 | 704 |
| Entry list | 124.307 | 48.362 | 912157 |
| Entry | 119.825 | 5.555 | 1676 |
| Style list | 120.204 | 12.302 | 186281 |
| Style | 118.244 | 5.953 | 710 |
| README | 120.351 | 7.749 | 1049245 |
| Assets | 121.848 | 4.929 | 669 |
| Opening presets | 122.211 | 8.000 | 721 |
| Shell | 124.824 | 31.767 | 1012 |

原分区每次返回 8,323,679 B SQL JSON，Dashboard 为 8,323,878 B。样本中的 README
确实有 1 MiB，因此只读 README 仍需传其全文；style list 还验证 owning ordering，包含
运行条目 ID，未将它误称为只传七个长度。完整条目列表仍需按列表规模工作。

真实 basic/entries leaf P50 为 11.554/47.691 ms、各两条 SELECT。layout shell + leaf
两个 RR 事务串行测量为 42.102/78.133 ms，P95 为 50.792/84.213 ms、总计五条 SELECT；
这是本地保守串行范围，RSC 可重叠执行。两个旧 PageBundle 对比为了保持原输出字段，
在同一 RR 内组合 shell + leaf，P50 为 46.042/77.339 ms，不能当作 leaf-only 成本。
复现：`pnpm --filter @daoyuan/workshop profile:authoring-reads`；设置
`WORKSHOP_AUTHORING_READ_PROFILE_FIXTURE` 可保存／重读同一 synthetic PGlite 数据目录。

ValidationExecutionReport V1 的完整解码删除 decode→encode 两次重复 Schema parse 和
structuredClone，只解析一次并冻结已拥有的 Zod 树；raw hash 先验、normalized hash、
同版本 extension 剥离、未来版本拒绝保持。encode 同样只冻结其 Schema-owned 输出，不
冻结调用者。合法 4096 findings、每条 1000 字符/32 related locators 的 23,532,110 B
压力样本，统一 nearest-rank P50 为 792.521 → 584.028 ms。较小 1.6/5.3 MB 样本分别
48.942 → 35.759、60.951 → 41.313 ms；它们原本不是常规百毫秒 CPU 热点。
这是完整报告消费者的有限简化，不新增缓存或报告格式。复现：
`pnpm --filter @daoyuan/workshop profile:validation-report`。

Shell/release 的报告读取进一步改为固定 SQL metadata 投影：只生成原 V1 source version、
status、run/snapshot/Draft/source hashes/ruleset identity、summary 或 failure。producer
和 storage 仍是完整报告的已验证 writer 与终态不可变 ValidationRun；投影只存在于请求
内，不产生另一份持久 Report，也不改变 HTTP shape。目标字段使用原 owning field schemas，
继续核对关系 lineage、计数、gate 和 failed start/code；reportHash 在该路径仅作为 lineage，
不重新验证完整报告或 findings↔summary 全文。UI canSubmit 不作为提交授权证据。
Findings API、提交／重放、审核、发布与执行继续完整 raw hash/Schema 检查。
大于 1 MiB 的真实 report 集成回归证明 shell 所有 SQL 返回行合计小于 4 KiB，DTO 等价；
无关坏 finding 不阻断状态，但完整 findings reader 拒绝；坏目标 identity/count/gate 仍拒绝。
可复现 profiler 将相同报告一次存入临时 JSONB 表，计时执行实际 production SQL 投影与
metadata decoder，不在每次请求参数中再次传入大报告。1.6/5.3/23.5 MB 三个来源均只返回
605 B SQL JSON，P50 为 0.408/1.287/5.077 ms。该范围含本地数据库 JSONB 读取，不含
完整 shell、认证、HTTP 或远程网络；旧 792.521 ms 是完整报告 decoder 的 CPU 范围，
不能把两者的差值称为线上端到端收益。普通状态不再承担完整 findings 工作，完整报告
消费者仍需处理实际全文。

本阶段独立 code/复杂度/文档复审最终 APPROVE，无未处理 finding。最终 `pnpm check`
exit 0：Workshop 611 文件／5478 项、Workflow Local World 9 项、Cloudflare 52 项全部
通过；typecheck、零警告 lint、4087 production sources 模块边界通过。导航浏览器回归
5/5 通过。最终 `pnpm build:cloudflare` 与 `pnpm build:vercel` 均完整 exit 0；未执行
远端迁移、push、deploy 或 release（当时状态）。本阶段不增加 migration；仍保留本报告前一阶段
追加的三条目录 migration。构建引起的同一批 25 个 Orama 排序生成物已验证并精确恢复。

PostgreSQL 的 JSONB 路径投影仍可能解压 TOAST 中的 base，不能从少传 JSON 推断数据库
内部完全不访问大对象。上述数据是本地固定样本；生产慢查询计划、交互 trace 与真实网络
延迟尚未取得。

## Pre-commit simplification

提交前再次从实际消费者审查所有未提交代码，删除重复工作与无用状态：

- 版本页直接使用 layout 的 `shell` 请求键，删除内部 `release` bundle 别名；既有
  React request cache 共享同一结果，公开 `/release` URL 和界面不变。
- Draft summary 只由 shell 读取，findings 分页不再遍历无关 entry/style 集合。Findings
  仍选择完整报告并核对原始 hash；不把完整报告校验误改为 metadata 读取。
- 两个已发布 slice 版本均为 identity migration；首次 persistedSchema/hash/bytes/address
  校验后直接进入 owning value schema，删除第二次同一 Envelope/data parse。
- 当前目录的校验、hash、freeze 由 catalog port 唯一拥有，审核读取和决定不再次整树
  rehash；基线 port 仍核对持久化 hash/版本/release 血缘，消费者不再次克隆已解码正文。
- 私有 diff 计算只消费已验证投影；公开 projection 入口的严格输入校验与完整 diff
  输出校验保留。Metadata 不再为丢弃的全文执行相同输入 parse。
- 目录容量复用首次 canonical 编码的 UTF-8 字节数，随 server-internal frozen frame
  传给容量检查，不新增存储或 HTTP 字段，不重复 stringify。最多两个缓存条目的容量
  在 miss 时局部求和，移除重复 byte 字段及跨请求 running total。
- 图布局 hook 只保存使用中的布局，移除未读取的 graph 包装状态；sticky/cancel 语义保留。
- 当次旧 PageBundle 对照数据仍保留为历史验证证据；两个临时 compatibility composed
  benchmark 已删除，profilers 只保留公开 reads、真实 leaf 和实际 shell + leaf 场景。

清理增量独立复审 APPROVE。聚焦回归 10 文件/104 项与追加 4 文件/48 项通过，覆盖历史
slice、坏目标/无关内容、目录容量、release/baseline、full/metadata diff 和布局生命周期。
最终 `pnpm check` exit 0（611 文件/5478 项 Workshop tests，Workflow 9/52 项），
双平台完整 build、15 条 migration contract 与导航浏览器 5/5 均通过。已精确恢复构建
产生的 25 个既有搜索排序漂移文件。提交时正常执行 `pnpm check:affected` hook，必须
等待实际最终退出状态，不跳过 hook 或把仍运行的任务记作成功。

## Preview migration acceptance

2026-10-13 UTC（2026-10-12 America/Los_Angeles），在明确授权后完成 Preview 的
append-only forward migration。Neon 项目 `polished-frog-76125629`（preview）、
branch `br-lucky-sea-az2qy70h` 与 endpoint `ep-long-resonance-azzgl69w` 经 Neon
只读控制面确认；当前 `daoyuan-workshop-preview` 的 `WORKSHOP_DATABASE` 绑定及
Hyperdrive `6b1b4100c5ed44729f85372639074d42` 的 origin 指向同一 endpoint／neondb。
原 Vercel env wrapper 的旧 project 无法读取，改用现有 ignored 环境文件中的已确认
Preview unpooled 连接运行同一个仓库迁移器，未 relink、创建资源或更换业务目标。

发布顺序必须是以下三条 SQL，全部完成并通过 compatibility gate 后才发布新应用：

1. `20261012190843_expand_trusted_catalog_identity.sql`：创建 sequence、identity table
   与 trigger function；尚不安装失效 trigger。
2. `20261012190844_backfill_trusted_catalog_identity.sql`：初始化唯一 singleton。
3. `20261012190845_contract_trusted_catalog_identity.sql`：在六张目录来源表安装
   statement triggers。安装表锁等待既有 writer，旧应用可以跨迁移窗口继续使用。

实际执行 `db:preflight:preview` → `db:migrate:preview` → `db:verify-remote:preview`
→ `db:preflight:preview` → `db:migrate:preview`。每条迁移沿用现有 advisory lock、
独立事务和 journal 前缀验证；没有 reset、rebaseline 或手工改 migration journal。

- 远端 PostgreSQL 17.11，journal 水位由 12 到 15，第一次应用三条，重复运行应用零条。
- 远端 catalog 对完整 15 条参考 lineage 的 `differenceCount` 为 0；ownership、
  grants、constraints、indexes 和 triggers policy 全部通过，disabled trigger 为 0。
  远端 ownership-normalized manifest 为
  `fbb971663192d5dd1d1eaca54778bfab894582e6a0295170d4bc98f85aef64ad`。
- 原有 43 张业务表的 row counts 与 Workflow status counts 前后相同；新增 identity
  table 仅一行。草稿 9 行、slice 215 行、submission 8 行、validation run 11 行保留。
  既有业务表未观察到行数净变化；不替代主键集合或逐字节数据审计。

推送前完整 `pnpm verify:local` 首次在 resolver generated-artifact drift 门禁停下。
solver 源码、Cargo.lock、Rust 1.92.0 和 wasm-bindgen 0.2.126 均未变化；在不同绝对
路径、全新 target cache 的临时 workspace 重建并重复生成，六个产物逐字节一致。
因此仅刷新 WASM 与其 integrity manifest，保留原 drift 门禁，没有添加构建兼容层。

## 2026-10-13 follow-up

本轮基于已合并的 `128b3048b`，本地分支为
`codex/workshop-performance-followup`。重点消除仍由真实调用者触发的重复工作，
不新增数据库迁移、依赖、通用缓存或服务框架。本节是本地实现与验证记录；前文
Preview 发布证据只对应上一轮代码。

### Changes

- Dashboard 的 workflow、validation、publication attempt 与 release 窗口子查询，
  在排序前限制为现有权限条件允许访问的完整 package partitions。保留原来的
  active-first、最新记录和 semver 选择规则；其他查询默认行为不变。
- 纯 Draft mutation 的 changed slices 在既有 `PreparedDraftUpdate` 阶段完成编码，
  正式提交只写入已编码的值。内容 hash/bytes 不变时跳过 slice 编码；依赖数据库
  锁状态的 proposal 仍在锁内准备，原 CAS、配额和原子提交规则保持。
- Publication planning 按私有对象与继承 release 来源批读，用同一个 owning resolver
  替代逐资产串行 SQL；来源查询从 N 次降到至多两次。继承来源始终按精确
  `(releaseId, assetId)` 配对，每个来源继续核对 environment、package、可用性和
  frozen metadata。单资产 Workflow step 复用同一 owner。
- Review projector 直接复用 decoder 给出的当前 content/report envelope，删除后续
  重复 encode/parse/clone；approved decision 的 build plan 只由严格 decoder 校验
  raw hash。原始字节 hash/length、历史 reader 与全部 submission/snapshot/run 血缘
  检查保持。
- Metadata diff 只对既有 delta 计算改动数量，不再复制 package/opening 正文并构造
  随后丢弃的字段详情。完整 diff 保留原映射，metadata/full summary 继续一致。
- Completed validation findings 的分页追加不再重新读取第一页；run 改变仍从第一页
  加载，每页沿用原 run identity 和权限检查。
- 发布页直接显示 lifecycle store 的最新状态，移除旧 release section 快照对轮询结果
  的覆盖。Release section 仍承担 structural mutation 与不确定网络结果的恢复。
- Shell 的 focus/online/poll 共享既有 lifecycle store 中同一代的在途请求；结构操作
  和 reconcile 明确开启新请求，不能复用 mutation 前的响应，即使 Draft revision
  没有改变。WebMCP 提交在其他分区也使用主动刷新，因此保留该路径，不承诺每次
  submit 只发一个 GET。没有新增跨请求缓存、额外请求协调器或独立状态层。

### Measurements

以下均为本地范围的对照，不能换算为线上整页或 Workflow 总延迟：

| 范围与固定数据 | 修改前 | 修改后 | 口径 |
| --- | --- | --- | --- |
| Dashboard：1 个可见 Draft、1000 个其他作者的合法 package/workflow/draft | workflow rank 输入 1001 行 | 输入 1 行 | 同库 `EXPLAIN (ANALYZE, BUFFERS)` |
| 上述 Dashboard SELECT | 1.691 ms | 0.154 ms | 单次本地 query execution；没有网络 |
| 上述 Dashboard read + Repeatable Read | P50 4.515 ms | P50 3.940 ms | 2 次预热、8 次样本；输出 912 B，SHA-256 相同 |
| Review：4096 条目、4096 warning findings | P50 102.270 ms | P50 82.626 ms | content/report codec 阶段；正文 8,322,503 B、报告 5,325,389 B，2 次预热、8 次交替计量，输出 deepEqual |
| 原 autosave fixture 的 README 更新 | lock-held P50 2.47 ms | 2.24 ms | package lock 取得后；7,866,098 B 草稿，2 次预热、8 次样本 |
| 同一 autosave fixture 的 300 KB 条目更新 | lock-held P50 4.82 ms | 4.13 ms | 同上 |

Dashboard 对照启用当前 migrations 与真实 guards，执行 `ANALYZE` 后比较原始查询和
修改后的查询。这里只扩展无关 workflow 库存，没有据此推算大量 publication/release
库存的收益。临时测量脚本已删除，未加入测试或构建流水线。

Autosave request-total P50 分别为 README 45.31→43.16 ms、entry 44.52→43.62 ms；
materialization 本身也存在波动，不能把整段差值全部归因于 slice 前移。入口 actor
profile 锁仍然覆盖草稿准备，`lock-held` 不能表示整个请求已解除同作者串行。
复现现有 autosave fixture：`pnpm --filter @daoyuan/workshop profile:authoring-autosave`。

本轮还读取 Preview Neon 的 `outliers`、`locks` 和 `table-sizes`，目标是
`polished-frog-76125629`／`br-lucky-sea-az2qy70h`／`neondb`。观测时没有持锁；
Dashboard 4 次调用累计执行 55.879 ms，占该次统计结果 45%。样本过少，且不包含
应用 CPU、HTTP 和网络等待，不支持据此宣称线上根因或扩容需求。没有执行任何远端写入。

### Verification scope

复用既有数据库与组件回归验证 CAS/no-op/配额、作者及管理员权限、历史内容、精确来源
绑定、metadata/full parity 与发布阶段可见更新。只扩展实际新行为或缺失的数据完整性
场景，不新增测试文件、source-text 断言、私有实现断言或永久性能测试。

- Authoring persistence：既有 47 项通过，含 CAS/no-op/quota；Dashboard read model
  与 publication timestamp 投影：既有 16 项通过。
- Publication persistence：40 项通过，只新增混合来源与精确 release/asset 绑定的
  一项数据库行为回归。
- Review persistence 与历史 baseline：17 项通过；完整/metadata diff：16 项通过；
  移除重复 plan hash 后的 review persistence 与 Publication canonical 回归通过。
- Editor 四个既有测试文件：44 项通过。新增一项发布进度可见更新回归；迁移已有
  竞态场景，覆盖慢 focus refresh、同 revision 的 validation 成功、操作后 fresh
  reload 与随后到达的旧响应。新增发布进度测试在旧实现失败；竞态场景在取消 fresh
  读取时失败。
- Workshop typecheck 的四组配置、全 Workshop 零警告 lint、4087 个 production
  source 的模块边界检查均通过；最终编辑后补充类型检查与聚焦 lint。
- 独立审查对正确性、历史兼容、数据完整性及净复杂度给出 APPROVE。审查发现并修复
  同 revision mutation 复用操作前响应的竞态，最终无剩余 finding。

未重复上一轮全仓测试、双平台完整构建或浏览器/远端 Preview 验收。本轮没有改变
workspace、provider、部署和 route public entry 边界，不需要数据库迁移，也未执行
push、deploy 或 release。

普通分区 targeted reads 已走 owning SQL projection，没有完整 materialization fallback，
本轮未再建立一套读取实现。publication shell 的摘要仍有 JSONB entry/style 计数，
后台计时器仍可能在页面隐藏或离线时刷新；reviewer status 端点的权限不适用于作者，
本轮没有通过误用该端点来绕开这些成本。跨组件本地规则缓存的潜在收益不足以支持
额外共享机制，未实施。

## 2026-10-16 single-issue follow-up

本轮从干净的 `32e794a19` 接续上一节，只修复编辑器自动状态读取绕过既有隐藏／离线
暂停规则的问题，不重新探索已经完成的 Draft、目录缓存或 Workflow 优化。

### Evidence and change

实际调用链是 `DraftEditorShell` → `DraftEditorProvider` 的 focus/online 与 5 秒 poll
→ `getEditorShell` → `GET /workshop/api/drafts/:draftId/editor` →
`getWorkshopAuthoringEditor` → `withReadOnlyActor` → `readAuthoringEditorShell`。
该链读取身份／权限、Draft context、validation/review/publication evidence 与内容摘要；
它不推进发布、不启动 Workflow，也不是后台任务的恢复机制。自动请求原先没有检查
`isWorkshopDataPaused`，与已有[重新验证政策](../../architecture/workshop-client-data-plane.md#55-重新验证)
及 Validation/Dashboard 等读取不一致。

`draft-editor-provider.tsx` 直接复用该现有判断，隐藏或离线时跳过自动读取，新增
`visibilitychange` 到原 focus/online 回调以便返回页面立即收敛。保留前台轮询间隔、
在途请求共享、generation/revision 栅栏、错误后下次 poll 恢复及终态停止行为。
显式 `refreshEditor(true)`、mutation/reconcile 和自动保存不受暂停条件影响。
没有新缓存、状态、依赖、协议、公共入口或服务层；已发出的请求不取消，原有有界
timer 仍运行，只在 tick 时跳过读取。

### Comparable evidence and limits

同一个新增 HTTP 边界回归，在修改 production code 前后各运行一次：真实 Provider、
typed API client 与响应 decoder，只有 fetch 响应及可见性／联网状态受控。固定
`publishing` 响应、同一机器、60 秒 fake-timer 逻辑时钟，记录实际发起的 URL：

| 场景 | 修改前请求数 | 修改后请求数 |
| --- | ---: | ---: |
| 可见且联网 | 12 | 12 |
| 隐藏且联网 | 12 | 0 |
| 可见但离线 | 12 | 0 |

暂停期间的 focus/online/visibility 事件同样不发请求；恢复可见或联网后立即读取一次，
显示 `published`，随后 60 秒不再轮询。显式隐藏刷新可用，卸载后事件不再触发请求。
修改前两项暂停回归均以收到 12 次请求失败，修改后四项回归全部通过。
复现：`pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/authoring/ui/state/draft-editor-refresh.test.tsx`。

这里只证明该客户端链减少了不必要的请求尝试；逻辑时钟没有模拟浏览器后台 timer
节流，离线 transport 也使用受控响应，因此不是生产每分钟请求率或成功请求数。
未测量包含内部调用、数据库及 Workflow/Queue/scheduled 等后台任务的完整 CPU，
不宣称单请求加速、全项目 CPU 降幅或账单收益；后台发布任务没有被取消或转移。

### Verification and next boundary

- 聚焦 Provider、HTTP refresh、mutation coordinator、发布控件、Validation polling 与
  WebMCP 回归：6 文件／82 项通过，包含已有慢请求不重叠、迟到响应及 mutation fresh-read
  场景；新增回归不依赖私有 helper 或 DOM/CSS 实现。
- 另补跑 client-data 及 Dashboard 既有回归：4 文件／19 项通过。一次额外筛选误指不存在的
  `scope.test.tsx`，没有执行测试；已改用实际测试路径，不把该次空运行计作通过。
- Workshop 四套 TypeScript 配置通过；两个变更 TSX 文件的零警告 ESLint 通过；
  `pnpm validate:module-boundaries` 通过 4087 个 production sources；`git diff --check` 通过。
- 独立只读复审 APPROVE，无需修改的 finding；复审另行重跑上述聚焦 82 项及 diff 检查通过。
- 未重跑全仓测试、双平台构建或真实浏览器／远端验收；未改变 workspace、路由接线、
  provider 或部署边界，没有迁移、commit、push、deploy 或 release。

比较支线仅只读复核 ImportGraph 双遍 AST 收集；近期记录已试验后撤回合并遍历，
缺少新瓶颈证据，本轮不重复重构。到此停止。若下一轮继续性能调查，先取得脱敏的
实际前后台请求分布及包含内部调用／后台事件的完整 CPU 证据，再决定是否值得改动；
不扩张本轮为统一 polling 框架或新增缓存。
