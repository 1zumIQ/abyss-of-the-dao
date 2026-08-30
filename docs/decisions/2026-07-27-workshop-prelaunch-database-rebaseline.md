# ADR：Workshop 在首次公开发布前重建数据库迁移基线

> 发布状态修订（2026-08-30）：Workshop 已发布。本文只保留发布前数据库收敛的历史记录；已发布 SQL、journal、snapshot lineage 与 migration identity 不得再重基线，后续遵循 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md)。

> 状态：Implemented / Preview and Production remotely verified
>
> 日期：2026-07-27；实施收口：2026-07-28
>
> 详细规格：
> [`../architecture/workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
>
> 数据平台事实源：
> [`../architecture/workshop-content-platform.md`](../architecture/workshop-content-platform.md)
>
> 基线修订（2026-08-14）：本 ADR 的 15 条 migration lineage 已被
> [`2026-08-13-workshop-database-consolidation-rebaseline.md`](./2026-08-13-workshop-database-consolidation-rebaseline.md)
> 取代（consolidation 已完成本地 artifact；远端 cutover 尚未执行，远端数据库
> 切换前仍保留旧 lineage）。

## Context

Workshop 在八天内形成了 25 条、约 744 KiB 的内测 migration。2026-07-27
整改任务已明确允许丢弃并重建精确核验后的 Workshop Preview 与 Production
数据库，现有内测数据不保留；该授权不扩张到 Blob、Redis 或其它资源。

2026-07-27 09:41:06 UTC 的最新只读 Preview preflight 显示：

- PostgreSQL 为 17.10（`server_version_num = 170010`）；
- 旧 journal 共 25 条，waterline 为
  `2026-07-26T03:10:29.698Z`；
- 43 张 Workshop 表合计 38 行，其中 19 张非空；未读取任何行内容。

该观察证明执行时不能假定空库，但不再阻止已获准的数据丢弃。Registry
adoption 后的最终 fresh build、数据库、WASM 与浏览器矩阵先在本地通过。
2026-07-28，用户明确取消事故涉及 Preview 凭据的轮换与旧值失效验证前置条件、
接受仍有效凭据的剩余风险，随后明确授权本任务所需 GitHub、Workshop
Preview/Production 部署与两个精确数据库 rebuild。GitHub 自动 Quality 按用户
决定保持停用，由 `pnpm verify:local` 与 Husky pre-push 完成外部操作前门禁。

外部执行随后严格按本 ADR 顺序完成：冻结 writer/Cron/Workflow/maintenance/
deployment，对目标做 fresh identity、PostgreSQL version、journal、role、
locale、connection 与 durable row-count preflight；先重建并验收 Preview，
再重建并验收 Production，最后恢复入口。两环境均为 PostgreSQL 17.10、当前
journal 15、catalog difference 0；Registry history adoption 后 head/object/
request/snapshot 各 1 行且 request 为 `succeeded`。Production authoring、
downloads、registry readiness 均为 204。精确远端证据只由 living spec 的
`E-REMOTE-001` 与 `E-REMOTE-002` 登记，本文不复制凭据或建立第二份账本。

旧 lineage 截止提交为 `95e73f91d5f27114c5b8d0049ad0f0344b8ffdd6`；
末条 migration 为 `20260726031029_graceful_paladin.sql`，SHA-256 为
`63c84efe93b392d205f6698f6f998929da6a6ac437647eb92db8df164f097676`。
旧 migration tree OID 为 `0aba1778d9e719cd1da299ebe159c5ee2228b783`，
旧 journal SHA-256 为
`3b0e113f2bdf41bd933216fc6a6a904d89487fbb2da83d154bde1833ea667361`。

现有 history 同时暴露两个问题：

1. `20260725214403_broken_sister_grimm.sql` 给已有表直接增加无默认值的
   `NOT NULL` 列。该 migration 已出现在 Preview 的旧 journal 中，但任何
   停留在此前版本且已有图片记录的数据库都会确定性失败；
2. Drizzle migrator 会把全部 pending migration 包在一个事务中。全链包含全表
   backfill、普通索引、trigger replacement 与强锁；新数据库或滞后环境承担
   不必要的长事务和复杂升级面。

关系表、enum、index、foreign key 与 check constraint 由当前 Drizzle schema
声明，但 migration 还拥有大量 Drizzle 无法完整表达的 PostgreSQL functions、
regular/constraint triggers 与 deferred invariants。因此
rebaseline 不能只运行一次 `drizzle-kit generate` 后删除旧文件。

## Decision drivers

- 在首个需要保留的 Production 数据出现前消除已知错误历史；
- 新数据库从零创建时只执行当前结构，不重放八天内的中间状态；
- 保留所有数据库级 invariant、deferred check 与最小权限；
- 完成后恢复 migration history 不可变与 forward-only 原则；
- 外部删除和重建保持显式、分环境、可停止，不由 build/deploy 自动触发；
- 不为不存在的历史数据设计长期兼容 framework。

## Considered options

### 1. 保留现有 history，只增加 preflight

拒绝。它不修复故障 migration，也让每个新数据库继续重放全部中间结构与长事务。

### 2. 原地改写已经执行的 migration

拒绝。决策时 Preview 的旧 journal 已只读确认；Production 曾被报告执行同一
lineage，但当时尚未核验。原地改写会制造仓库与任何已执行旧 lineage 的数据库历史
不一致，而 Drizzle 不会主动报警。

### 3. 新关系基线 + 最终 integrity migration，满足前置条件后分环境重建

接受。该方案把 schema 声明与手写数据库 invariant 重新分开，同时保留运行时
行为。远端数据已获准丢弃，但目标与凭据仍必须在动作紧邻之前重新核验。

## Decision

1. 删除现有 25 条 SQL migration、对应 Drizzle snapshots 与旧 journal，生成
   一个以当前 TypeScript schema 为输入的新关系基线。
2. 新关系基线主要拥有 Drizzle 可表达的最终状态：
   - enum、table、column；
   - primary/unique/foreign key；
   - index；
   - check constraint。
   为保证 fresh table CHECK 可创建，它还 bootstrap
   `workshop_utf16_length` 与 `workshop_try_public_display_name` 两个 helper；
   Drizzle snapshot 不能表达
   `workshop_release_publication_objects_asset_fk` 的 deferrability，因此该 FK
   在 baseline 中有一个显式 `DEFERRABLE INITIALLY DEFERRED` 结构例外。
3. 紧随关系基线增加一条显式、可审查的 integrity migration，拥有当前其余最终
   版本的：
   - 75 个 PostgreSQL functions；两个 bootstrap helper 不重复声明；
   - regular 与 constraint triggers；
   - deferred cross-row/transaction invariants；
   - 其它 Drizzle schema 无法忠实表达的数据库对象。
   旧、新 SQL 均没有 `GRANT`、`REVOKE` 或 `ALTER DEFAULT PRIVILEGES`。Catalog
   contract 只盘点对象 owner、ACL 与 default privileges，不虚构 runtime/operator
   role grants。
4. Integrity migration 从“完整旧 history 执行后的最终 catalog”提取最终定义，
   不机械拼接所有历史 `CREATE OR REPLACE`，不保留已被替代的函数版本、临时
   backfill、trigger disable/enable 或中间约束。
5. 新基线必须在空 PostgreSQL 17 与 PGlite 上从零执行，并通过 catalog-level
   equivalence 检查：
   - tables、columns、types、nullability 与 defaults；
   - keys、checks、indexes 与 foreign keys；
   - functions、triggers、deferrability 与 enabled state；
   - object ACL 与 default privileges；
   - Drizzle schema 与 migration snapshot 一致。
   PostgreSQL 18 才把关系 `NOT NULL` 另存为 `pg_constraint.contype = 'n'`；
   parity contract 排除该版本专属表示，继续由 `columns.not_null` 比较语义。
   所有 77 个最终函数保持 `SECURITY INVOKER`，并固定
   `search_path = pg_catalog, public, pg_temp`；catalog parity 只对白名单中的
   精确 search-path header 做归一化，同时单独拒绝任何未硬化或
   `SECURITY DEFINER` 函数。
6. 依赖具体旧 migration 文件名或中间状态的 upgrade tests 删除或改写为：
   - fresh baseline creation；
   - integrity catalog contract；
   - transactional invariant behavior；
   - 后续 migration 的真实 expand/contract upgrade。
   不删除仍能证明业务 invariant 的 integration tests。
7. 本地变更通过 `db:check`、`db:verify-rebaseline`、
   `db:verify-current-lineage`、`db:verify:pg17`、Workshop unit/integration、
   module boundaries 与 Production build 后，才具备外部操作的必要条件；
   这些检查本身不解除 writer freeze 与 fresh preflight 前置条件。决策时仍
   存在的远端执行门禁后来由用户明确授权替换，不能由测试结果自行推断。
8. 外部重建顺序固定为：
   - 先暂停可能写库的 Workshop 入口、Cron、Workflow、maintenance 与部署；
   - 在同一冻结窗口内，分环境重新记录 database identifier、PostgreSQL major、
     UTC observation time、journal waterline、preflight query/version、逐表行数、
     `current_schema() = public` 以及受控的 session `search_path`；
   - 对任何非空环境先取得明确的数据处置决定；空表观察只对紧随其后的该环境
     动作有效；
   - 删除并重建 Preview；
   - 执行新 journal，验证 schema/readiness/关键流程；
   - 删除并重建 Production，执行同一 journal 并验证；
   - 恢复入口。
9. 当前整改任务已条件授权精确核验后的 Workshop Preview 与 Production
   数据库丢弃/重建；满足全部前置条件且目标身份完全匹配时无需重复请求同一
   授权。该数据库处置授权不包含 Blob、Redis 或其它数据库，也不允许为绕过
   Sensitive Environment Variable 而复制应用凭据。实施时先由本地全门禁与
   deployment gate 证明无自动构建，再按 Preview → Production 顺序执行；
   未删除 Blob、Redis 或其它资源。
10. 两个数据库完成重建后，本 ADR 的 rebaseline 例外结束。新基线与所有后续
    migration 不可改写；后续变更使用短小的
    expand/backfill/validate/contract migration。

### Post-baseline phase ownership

Initial pair 后、首次远端重建前形成的 review queue projection、validation
execution limits、image normalization permits 与 authoring Draft slices
不进入 baseline/integrity。image permits 是只增加新 table/constraints/index
且不重写历史行的独立 `expand`；其余需要历史数据收紧的变更不能把全表
mutation、constraint validation、`SET NOT NULL` 和 trigger replacement 混入
同一个 `expand`，必须按 `expand -> backfill -> validate -> contract` 连续记录。
旧 constraint 保留到 contract，backfill 只补 `NULL` 且不覆盖较新 writer 值。
Draft expand 的 insert initializer 兼容未提供 base identity 的旧 writer；
contract 后同一 trigger 继续填充缺省值并强制 initial base identity 相等，不能
以收紧列为由删除。当前获准的 freeze + rebuild 可以让这些 phase 在同一冻结
窗口连续执行，但 phase 独立事务、timeout budget、失败后的精确 journal prefix
和旧/新 writer compatibility 仍是发布契约。

Drizzle snapshot 记录每个 phase 可表达的结构状态，包括 nullable、旧/新
constraint 并存和最终 rename；其 metadata schema 不包含 PostgreSQL
`convalidated`，因此 `NOT VALID -> VALIDATE` 的事实只由 migration SQL、逐 phase
upgrade tests 和 final catalog policy gate 拥有。最终 catalog 必须拒绝任何未
validated constraint、disabled trigger 或 invalid/unready index。

Draft contract 的跨行事实不进入 Drizzle snapshot：父 row CAS 与 slice write
使用 PostgreSQL 17 的 transaction identity fence；slice guard 以
`parent.xmin = pg_current_xact_id()::xid` 证明当前事务拥有父 tuple，deferred
current-revision trigger 再以父、slice `xmin` 直接比较证明提交闭包。Validation
snapshot trigger 必须从 immutable base 按 owning addresses 物化 fixed、entry
和 style slices，并解释 entry/style tombstone；不能再把 base JSON 当成当前
Draft，也不能只信 source hash。

## Integrity SQL ownership

- `src/platform/database/schema/*` 的 Drizzle TypeScript 拥有 tables、columns、
  enums、relations、indexes 与 Drizzle 能忠实表达的 constraints；
- baseline 的两个 prerequisite helpers 与一个 deferred FK 是显式、受测试约束
  的 bootstrap/structure 例外；integrity migration 拥有其余 75 个 PostgreSQL
  functions、regular/constraint triggers 与 deferred/跨行约束；
- 所有函数保留 `SECURITY INVOKER` 并固定 search path。当前 catalog 沿用旧
  lineage 的 owner/ACL/default-privilege 状态，包括 PostgreSQL 默认的函数
  `PUBLIC EXECUTE`；在未知远端 runtime role 拓扑时不猜测或生成 grant。任何
  外部执行前必须只读核验目标环境的 runtime roles、schema CREATE 权限、对象
  ACL 与 default privileges；
- catalog inventory 和 invariant behavior tests 共同证明两类事实源组合后的
  最终 schema，不能以 Drizzle snapshot 单独宣称完整；
- 旧 lineage 中至少 16 个文件包含 custom function/trigger。可复现 verifier
  从固定 commit 的独立临时目录完整回放旧 lineage，并以稳定对象 key 输出
  added/removed/changed 差异；不维护第二份静态 runtime schema。

## Completion evidence

### 已完成的本地证据

- provenance：旧 commit
  `95e73f91d5f27114c5b8d0049ad0f0344b8ffdd6`、migration tree OID
  `0aba1778d9e719cd1da299ebe159c5ee2228b783`、25-entry journal SHA-256
  `3b0e113f2bdf41bd933216fc6a6a904d89487fbb2da83d154bde1833ea667361`
  与 waterline SHA-256
  `63c84efe93b392d205f6698f6f998929da6a6ac437647eb92db8df164f097676`；
- `pnpm --filter @daoyuan/workshop db:verify-rebaseline` 使用 `git archive`
  把固定旧 commit 提取到独立临时目录，完整回放旧 lineage，并只把新 journal
  的 initial baseline pair 作为候选；它逐对象比较并在失败时输出稳定 key 与
  row hash；catalog reader SHA-256 为
  `8a41f6fc2751815cc7cea517c4dcb868e3cd46b53b2e9c32b02284d350990d85`；
- runtime provenance 锁定在 catalog 相关依赖的已解析版本
  （`@electric-sql/pglite 0.5.4`、`drizzle-orm 0.45.2`，从安装的 package
  manifests 读取）与 PGlite 实测 `SHOW server_version`（`18.3`），不再哈希
  整份 `pnpm-lock.yaml`；无关依赖变动不会触发。验证失败后可用
  `pnpm --filter @daoyuan/workshop db:verify-rebaseline --refresh`
  在 parity 仍成立的前提下自动重写 fixture 的 runtime 段（parity 失败时
  拒绝改写），`db:verify-rebaseline:pg17 --refresh` 幂等支持自身阶段（链式
  命令会把参数只追加到末段，旧 pin 下请先执行 `db:verify-rebaseline --refresh`）；
- normalized catalog counts 为 namespace 1、enums 101、sequences 2、tables
  43、columns 647、constraints 484、indexes 200、functions 77、triggers
  86、default privileges 0；各类 hash 由版本控制 fixture 固定；
- initial pair 为
  `20260727090059_workshop_database_baseline.sql`
  (`f94663408ba37d29ccd28952929d6f3c70bf307e4a56c9b2d3c620ef8d6bf46f`)
  与 `20260727090100_workshop_database_integrity.sql`
  (`80ec760a3b05bb05e1e427ca25d86dde27c46f6af9d124cc94b932a2b03cd675`)；
  对应 snapshots SHA-256 分别为
  `8e18df62df78a1b79eb57a41bfcd1be9a07af523f4326493eb73d570b1fecde8`
  与 `47cb7f3bce84eb50f9129c22882a7b7e7a9aa1f8094607b50ab7914c3eb910bf`，
  initial-pair-only journal SHA-256 为
  `0ce962cfb8dd3702e7e0e8f994a45bb024b4fe168d777e1a141c9d941afc0350`；
- 本地官方 PostgreSQL 17.10 容器
  `postgres@sha256:a426e44bac0b759c95894d68e1a0ac03ecc20b619f498a91aae373bf06d8508d`
  通过 `db:verify-rebaseline:pg17` 在 `linux/arm64`、`--pull=never`、
  `--network=none`、零宿主端口下验证。该命令先强制运行 canonical PGlite/
  Drizzle migrator provenance gate，再以 psql 按 Drizzle
  `statement-breakpoint` 与 journal 语义在 PG17 执行：旧 lineage 首次 25/
  二次 0，initial pair 首次 2/二次 0；逐对象 manifest SHA-256 均为
  `b03210540cbaaf51ce1acec13ce1e2a407d30c9651bbc238ac0022d1d709821a`
  且差异为 0；最终为 43 tables、77 functions、86 triggers、0 个 PG18
  `contype = 'n'`，77/77 functions 为 invoker 且 search path 固定。验证器
  已清理自己创建的临时容器与目录。
- current lineage 由 initial pair 加 13 条 forward-only phase migration 构成，
  共 15 条；PGlite 与官方 PostgreSQL 17.10 均为 first apply 15、second apply
  0，最终 catalog difference 0，包含 510 constraints、210 indexes、
  86/86 hardened functions 与 95 triggers。官方 PG17 suite 还验证
  fresh/current/replica/combined 路径与真实双连接竞争的 1 winner/1 loser，
  并对 Draft slice WAL 设置自动预算。

本地重现命令：

```sh
pnpm --filter @daoyuan/workshop db:check
pnpm --filter @daoyuan/workshop db:verify-rebaseline
pnpm --filter @daoyuan/workshop db:verify-current-lineage
# 需先显式缓存上面的固定 image digest；命令自身不拉取镜像、不联网
pnpm --filter @daoyuan/workshop db:verify:pg17
```

数据库 focused suite 为 8 files / 75 tests 全部通过，Workshop
production/test TypeScript 检查通过。本轮全量 unit 的数据库测试及整仓最终
门禁均已通过；最终命令和计数由总整改规格的 `E-ALL-001` 统一登记，不以本
ADR 建立第二份证据账本。

### 已完成的外部证据

- Preview fresh preflight 精确确认 provider `polished-frog-76125629`、
  database `neondb`、owner `neondb_owner`、PostgreSQL 17.10、旧 journal 25、
  43 表/38 行，并确认无非 idle/open transaction writer；在冻结窗口内精确
  drop/recreate 后应用当前 15 migrations，second apply current，catalog
  difference 0；
- Preview 采用已存在且完成验签的 empty Registry generation 5，数据库
  head/object/request/snapshot 各 1 行、request `succeeded`，public/runtime
  probes 通过；
- Production fresh preflight 精确确认 provider `dawn-butterfly-89126363`、
  database `neondb`、owner `neondb_owner`、PostgreSQL 17.10、旧 journal 25、
  仅四条旧 Registry adoption 行，并确认 owner/locale/connection guard；
  精确 drop/recreate 后应用当前 15 migrations，second apply current，
  catalog difference 0；
- Production 采用已存在且完成验签的 empty Registry generation 1，数据库
  head/object/request/snapshot 各 1 行、request `succeeded`；authoring、
  downloads 与 registry readiness 均 204，custom-domain healthz 204；
- writer freeze 使用 project pause 与临时精确 maintenance firewall；验收后
  project 已 unpause，临时规则已删除，原四条 artifact firewall rules 保持；
- 没有删除 Blob、Redis 或其它资源，没有输出、复制或 hash credential。
  deployment、freeze 与完整命令证据由 living spec
  `E-REMOTE-001`～`E-REMOTE-002` 拥有。

## Consequences

### Positive

- 故障 migration 与历史长事务不再进入任何新数据库；
- 当前关系 schema 与手写 integrity ownership 清晰分离；
- 新环境创建更短、更容易审查和验证；
- 后续 migration tests 只覆盖仍真实存在的升级边界；
- 不引入长期 migration squash framework；本次数据处置只适用于精确核验后的
  Workshop Preview 与 Production 数据库。

### Costs

- 需要从最终 database catalog 提取并审查大量 functions/triggers；
- 旧 migration-specific tests 必须重写；
- Preview 与 Production 各需要一次独立、可停止且带 fresh preflight 的重建；
- schema equivalence、对象 ACL 与 default privileges 容易被普通 Drizzle
  snapshot 漏掉，必须有专门 catalog contract tests。

### Guardrails

- 不用 `drizzle-kit push` 代替 migration；
- 不用 `pg_dump` 全量输出直接充当未经整理的 migration；
- 不遗漏 deferred constraint trigger、function owner/search path、对象 ACL
  或 default privileges；
- 不在未知远端 role 拓扑时改变函数 ACL 或 default privileges；
- 不把旧 migration 的中间函数版本机械复制到新 integrity 文件；
- 不在 writer 尚未冻结或目标身份尚未 fresh 核验时执行 drop/recreate；
- 不让 Vercel build、应用启动、Cron 或普通请求自动执行重建；
- 不把这次 pre-launch 例外推广成定期 squash migration 的机制。

## Decision log

| ID | 问题 | 状态 | 结果 |
| --- | --- | --- | --- |
| D-001 | 两个数据库是否已有必须保留的数据 | Accepted | Workshop Preview 与 Production 内测数据均可丢弃；冻结 writer 后仍必须即时重验目标事实 |
| D-002 | 是否保留 25 条内测 migration | Rejected | 建立新的当前状态基线 |
| D-003 | 是否只依赖 Drizzle generated SQL | Rejected | 另设最终 integrity migration |
| D-004 | 是否原地改写已执行 migration | Rejected | 通过数据库重建切换到新 journal |
| D-005 | 本 ADR 是否授权外部重建 | Accepted / executed | 用户在本地全门禁后明确授权；writer freeze、fresh preflight、Preview → Production rebuild/readiness 已按顺序完成，授权未扩张到 Blob、Redis 或其它资源 |
