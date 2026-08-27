---
feature: workshop-sql-expression-runtime-decoding
status: delivered
updated: 2026-08-27
branch: dev-cf
commits: 7be70733d9922022ca96cf8c9e36ccfeb73ff233..db39539d786a7ee71211deb42c5b0e24e19cdbbe
---

# Workshop SQL Expression Runtime Decoding

## Report

**What was built** — authoring publication activity timestamp 与 Publication statement clock 现在都在
Drizzle selection 边界通过 `mapWith(workshopReleasePublications.updatedAt)` 复用现有 `timestamptz`
column decoder。创作中心和编辑器共享的 publication projection 因此只接收真实 `Date`；statement clock
删除了业务层 `z.coerce.date()`，并在数据库没有返回必需时钟行时明确抛出 `TypeError`。SQL、publication
状态、schema、migration 与 wire/persisted contract 均未改变。

全仓审计覆盖 Workshop production source 的 84 个显式 `sql<T>`：26 个 Date、17 个 number、8 个
boolean、33 个 string。26 个 timestamp expression 中，14 个会作为 JavaScript `Date` 越过 selection
边界，修复后全部绑定 column decoder；其余 12 个仅用于 predicate、order、update assignment 或嵌套
SQL。number expression 的 JavaScript 可见 count 均 cast 为 `integer`，retention sum cast 为
`double precision`，两个 raw bigint `byteLength` projection 已绑定源列 decoder。没有为原生安全类型或
SQL 内部表达式机械添加 mapper，也没有引入全局 parser、通用 wrapper、decoder registry 或兼容 reader。

**Verification** — 两组 `node-postgres` driver-value regression 在旧实现上分别观察到派生 timestamp
仍为 string、缺失时钟行泄漏 `ZodError`；修复后 3/3 通过。相关 authoring/Publication 测试 35/35、
Workshop 四套 typecheck、Workshop lint、根级 `pnpm check` 50/50 tasks、Workshop 511 files / 3912
tests、Workflow 8/8、Cloudflare Worker 34/34、3479 个 production sources 模块边界与 Cloudflare build
5/5 均通过；`git diff --check` 通过。全新独立 reviewer 对完整实现范围给出 no findings，并分别确认
spec compliance、runtime correctness、codebase consistency/test quality，以及新增复杂度合理且无过度设计。

**Journey log**

1. PGlite 集成测试会把 timestamp 读为 `Date`，无法证明 Cloudflare 使用的 `node-postgres` driver parity；
   精确 driver-value 回归在旧代码上直接得到 string，重现了 Preview 的真实断点。
2. 全仓扫描没有止于故障行，而是逐一分类所有 84 个 `sql<T>`。只有两个点需要收敛：一个导致页面故障，
   一个虽然靠业务 coercion 正常工作但拥有相同的错误解码边界。
3. 最终修复复用仓库已有 `.mapWith(sourceColumn)` 约定，没有创建 helper、facade、global parser 或第二套
   runtime contract；纯 SQL 表达式继续留在数据库内。
4. 本轮只完成本地代码、测试、构建、提交和独立审查；没有 push、deploy，也没有修改 Preview 或
   Production 数据、Worker、R2、Workflow 状态。

## [S1] Incident and scope

Cloudflare Preview 的 Workshop 创作中心读取已成功发布的作品时，authoring read model 选择
`greatest(publication.updated_at, latest_attempt.updated_at)` 作为活动时间。该表达式只用
`sql<Date | null>` 声明 TypeScript 类型，没有运行时 mapper；`node-postgres` 实际返回 timestamp 字符串，
随后调用 `toISOString()` 失败，并被收敛为 `AUTHORING_READ_MODEL_INTEGRITY_FAILED`，最终导致 Server
Components render error。

仓库审计覆盖所有 Drizzle `sql<T>` 表达式及其静态选择闭包。Drizzle 只存在于 Workshop delivery unit；
同类风险限定为“raw SQL 派生值被返回到 JavaScript，但静态类型没有对应 runtime decoder”。纯 SQL
predicate、order、update assignment、window rank 和被数据库进一步格式化为 string 的表达式不越过该
边界；PostgreSQL 原生返回为 JavaScript string、boolean、int4 或 double precision 的表达式也不需要
额外 mapper。

除故障点外，Publication 数据库时钟读取也将 raw `timestamptz` 静态声明为 `Date`，但目前在业务返回处
依靠 `z.coerce.date()` 接受字符串。它没有造成当前页面故障，却属于同一个错误的解码所有权，应与故障点
一起收敛。

## [S2] Decoder ownership

会作为 JavaScript `Date` 返回的 raw PostgreSQL timestamp 表达式必须在 Drizzle selection 边界通过
`mapWith(timestampColumn)` 复用现有 timestamp column decoder。authoring publication 活动时间复用
`workshopReleasePublications.updatedAt`；Publication statement clock 复用同一 timestamp contract。

业务投影继续只接收 `Date`，不得放宽为 `Date | string`，不得在投影、页面或 API handler 中添加 coercion。
不设置全局 `pg.types` parser，不新增通用 query wrapper、decoder registry 或平行数据库抽象。Workshop
仍只发出当前 contract，不承担历史 reader、alias、dual write、schema migration 或兼容成本。

## [S3] Failure semantics

authoring read model 对真实损坏或不完整 lineage 继续失败关闭；修复只恢复查询契约承诺的 runtime `Date`，
不吞掉解析错误，也不改变现有可见 publication 状态计算。statement clock 查询必须返回一行；若数据库未
返回时钟行，则抛出明确的完整性错误，不把缺失值 coercion 为无效日期。

## [S4] Verification

回归测试必须通过 Drizzle `node-postgres` adapter 注入 PostgreSQL timestamp 字符串 driver value，证明
authoring 派生活动时间在进入业务投影前已解码为 `Date`，并证明 statement clock 仍返回规范 ISO 时间。
前一个断言必须在旧实现失败，不能用仅有 PGlite 的集成测试替代。

验证还需覆盖现有 authoring dashboard/editor read model、Publication persistence、Workshop typecheck、
lint、根级 `pnpm check`、Cloudflare build 与 `git diff --check`。独立 reviewer 必须明确评价规格符合性、
运行时正确性、与现有代码的一致性，以及新增复杂度是否必要；任何未解决 finding 都需修复后重新验证。

## [S5] Out of scope

- 不修改数据库 schema、migration、persisted/wire contract 或 publication 状态语义。
- 不为纯 SQL 内部表达式或 PostgreSQL 原生安全返回类型机械添加 mapper。
- 不新增全局 PostgreSQL parser、业务层 coercion、兼容 reader、通用 wrapper 或静态源码扫描框架。
- 不部署、不 push，不修改 Preview/Production 数据、Worker、R2 或 Workflow 状态。

## Tasks

- [x] T1: 添加真实 driver-value 回归 — acceptance: `node-postgres` timestamp 字符串在 authoring
  publication selection 中解码为 `Date`，旧实现上的断言失败；statement clock 输出保持规范 ISO
  (covers: S1, S2, S4)
- [x] T2: 收敛 timestamp expression decoder — acceptance: 两个越过 JavaScript 边界的 raw timestamp
  expression 都复用现有 column mapper；业务 contract 不接收 string，移除 statement clock coercion，
  无新抽象、schema 或兼容路径 (covers: S2, S3; depends: T1)
- [x] T3: 完成全仓分类审计与本地验证 — acceptance: 所有 Workshop `sql<T>` 均按 S1 分类，定向与既有
  read/persistence 测试、typecheck、lint、`pnpm check`、Cloudflare build 和 diff check 通过
  (covers: S1, S4, S5; depends: T2)
- [x] T4: 完成独立审查 — acceptance: reviewer 对规格符合性、正确性、代码库一致性与复杂度给出四项
  明确结论，且无未解决 finding (covers: S2, S3, S4, S5; depends: T3)
