---
feature: workshop-version-authority-v1-rebaseline
status: delivered
updated: 2026-08-25
branch: preview-cf
commits: 4399eab1a4a94f9bc34f120945954da249641627..6dfe6b7d701ae872261ae809cf3a545e8acf573d
---

# Workshop Version Authority v1 Rebaseline

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — Workshop 首发前的 37 个根版本权威（原 36 项加 Installation Ledger）已原子
重基线为唯一 current v1。producer、boundary decoder、数据库 lineage/约束、生成闭包、Tavern
controller/ledger、Worker、Resolver、Registry/CardManifest/ReleaseDocument、authoring/moderation、
publication/assets/cleanup 与 deployment artifact 全部切换到直接最终结构；旧 shape、reader、
migration、adapter、alias、dual-version path、V2+ 当前类型名和 identity migration 外壳均已删除。
Scripts release manifest、第三方格式、业务 SemVer、签名/normalizer revision 与其它保护边界保持不变。

Materialized Registry 现在是唯一公共读取 owner；没有生产入口的 Neon public service/runtime/
persistence 与 Publication adapter 已删除，Authoring 只拥有一个窄
readAvailableTargetPackageIds port。Dashboard nullable 字段必须显式存在；Image upload 只有
request/HTTP owner 构造含 provider grant 的公共 v1，service 内 reservation 保持无版本。Preview
Neon/R2/Registry/Worker 已通过固定 operator 完成 cutover：operation
10371b45-f8bf-49f0-9b43-1f0a4d67b8b8 清空原 public 13/private 6 个精确归属对象并重建数据库，
在 compatible Worker checkpoint 停止后部署 Worker deployment
cac7c4ea-0b6c-4019-abd3-a2992e215989 / version
a7c3e722-715a-4d6b-81a1-e555a6d51136，再从 checkpoint 恢复，未重复 purge/reset。最终 Registry
public/private 各 1 个合法对象，fence 已释放，独立 dry-run 为
complete/idempotent-verify-only、blockers=[]、mutationPerformed=false。

**Verification** —

- pnpm --filter @daoyuan/workshop test — PASS；Rust resolver 7/7，unit 509 files / 3963 tests，
  Workflow 8/8，Cloudflare Workers 6 files / 18 tests。
- pnpm --filter @daoyuan/workshop db:verify:pg17 — PASS；固定 PostgreSQL 17.10 容器无网络/无
  host port，candidate/current/replica/PGlite second apply 均为 0，45 tables / 577 columns /
  484 constraints / 208 indexes / 88 functions / 103 triggers，差异与安全策略全通过。
- pnpm check — PASS；47/47 tasks，Workshop 509 files / 3963 tests，verification 91/91，
  module boundaries 3455 production sources。
- pnpm build:cloudflare、pnpm build:vercel — PASS；两条 delivery line 均为 5/5 tasks。
- pnpm workshop:deploy:check:cloudflare:preview — PASS；Preview build、artifact、binding 与
  Wrangler dry-run 校验通过。
- 针对 dead Registry stack、Authoring relation port、Dashboard、Assets 与 current codecs 的 focused
  suites — PASS；其中最终 codec 收口为 2 files / 22 tests，Workshop typecheck PASS。两个实现提交的
  pre-commit gates 均为 41/41 tasks、365 files / 3072 affected tests。
- owner-aware residue/diff scans 与 git diff --check — PASS；37 个 owner 无对应
  V2/V3/V4/V11/V12 当前标识或历史 reader，剩余 ImageV2/UUID/catalog formats 为保护边界；
  Scripts release manifest/tooling 精确零 diff，生成时间戳噪声已还原。
- 独立 reviewer 对
  4399eab1a4a94f9bc34f120945954da249641627..6dfe6b7d701ae872261ae809cf3a545e8acf573d
  的完整 330-file feature diff 与最终增量复审 — PASS；spec compliance、correctness/security/data
  integrity、codebase consistency 全部通过，critical findings 为 0。
- pnpm workshop:db:rebaseline:preview / --apply — PASS；Wrangler account
  b6b67d619b10f984642b2391e7e15d3e，Worker 100% traffic compatibility tag
  workshop-db-4383767d0dd58f26c429715d0afe6fa7，remote journal 2 entries，runtime catalog
  6c1d2c02cd329977a49751d22c5da9643795095f8ccb7daf57afe0b45afb06d6；health 204、
  readiness 404（契约预期）、pointer 200、packages 200，最终独立 dry-run exit 0 且无 mutation。

**Journey log** —

1. 最初的 availability 子查询扩散来自共享 summary 类型边界；收窄后进一步确认真实 HTTP owner 是
   materialized Registry，因此删除了测试保活的整套 Neon public reader，而不是继续复制语义。
2. “值可为 null”与“字段可缺失”必须分开；Dashboard 的 default(null) 以及 Assets 内部版本
   Envelope 都是首发前兼容残留，分别改为 required-nullable 与无版本内部数据。
3. 全量 build 会刷新 Catalog 的非语义 generatedAt；这些时间戳必须精确还原，否则 remote operator
   会以 REPOSITORY_TARGET_EVIDENCE_FAILED 拒绝 dirty checkout，不能绕过该门禁。
4. operator 在 DB/R2 完成后按设计停在 compatible Worker checkpoint；部署新 Worker 后用同一
   operation 恢复，结果证明未重复 purge、reset 或 migration。
5. reviewer 发现两个非阻塞的派生 consumer page identity wrapper；为满足彻底 current-only 收口，
   一并改用 current helper，并经 focused verification、完整 pre-commit gate 与增量复审确认。

## [S1] Problem

Workshop 尚未正式发布，但当前代码、数据库、生成物与 Preview 远端状态中仍有 36 个
Workshop-owned/current-only 或首发前可清空重建的根版本权威使用 v2、v3、v4、v11 或 v12；
Installation Ledger 又单独保留了 v1/v2 历史 reader，并以 v3 写入。原 36 项加 Installation Ledger
合计 37 个根权威。它们没有需要继续服务的正式发布数据，却让 producer、reader、测试、fixture、
类型名、数据库约束和运维检查继续表达虚假的历史兼容承诺。

这次首发前收敛必须把 37 个根权威原子重基线为唯一的 v1：保留当前语义形状，删除旧形状、reader、
migration、adapter、alias、dual-version path 与 V2+ 当前类型命名，并清空重建 Preview 中可能残留的旧
bytes。只改版本常量而保留兼容状态机不算完成。

## [S2] Design

### [S2.1] One direct current v1 contract per authority

37 个根权威全部改为 `schemaVersion`/`protocolVersion`/`version` 等各自 owner 已有字段上的 v1。
现有最新形状直接成为新 v1，所有 producer 只写 v1，所有 boundary reader 从 `unknown` 经 Zod 只接受
该 v1；损坏输入和未知未来版本继续 fail closed。删除历史 schema union、migration、fallback、别名和
只为旧形状存在的分支、fixture、测试；当前 V2/V3/V4/V11/V12 codec、schema、type、projection 与 helper
统一重命名为 V1 或无版本名 owner，不留下暗示多版本并存的生产标识。

当前 v1 中声明的字段必须由 producer 完整写出：字段值允许 `null` 不等于字段可以缺失，reader 不使用
`.default()` 接受旧响应。只在同一进程函数间流动、不持久化也不跨 HTTP/Worker 边界的中间数据保持
无版本结构，不创建额外 `schemaVersion: 1` Envelope。reader schema 与 writer/persisted schema 完全
相同的 current-only owner 直接使用 `createCurrentVersionedEnvelopeCodec()`；不保留 identity migration、
reader/writer 双壳或无意义 facade。CardManifest 等依赖 strict outer Envelope 语义的 owner 保持其严格
校验，不为统一外观改变 unknown-field 行为。

Installation Ledger 采用同一规则：当前 v3 的 ledger 语义形状直接成为唯一 v1，删除旧 v1/v2 ledger
shape、decoder 与 migration，不回填、不 grandfather、不兼容已存在的历史 ledger bytes。现有 v1 binding
与 component selection 若已是当前唯一形状则保持 v1，不另造版本层。

本次固定的 37 个根权威如下，后续发现的 V2+ 名称如果只是这些 root 的 schema/type/helper 投影，应
随 owner 重命名或删除，不重复计数：

| Group | Count | Root authorities |
| --- | ---: | --- |
| Tavern / local runtime | 10 | Tavern session protocol；Preview Worker；Tavern apply Worker；local-preview detail Worker；resolver Worker；local preview resolution request；interaction projection；Resolver request；TrustedCatalogSnapshot；Resolver response |
| Registry / consumer projection | 12 | CardManifest；Registry Index；ReleaseDocument；Registry publication source；Registry maintenance summary；package list、release history、exact release、package detail、release relations 五个 HTTP response；consumer directory page；consumer publisher page |
| Publication / assets | 8 | Workshop image protocol；Dymod archive verification context；publication build plan；PackageRelease；workflow failure step input；workflow failure record result；blob cleanup batch；blob cleanup item |
| Authoring / moderation | 5 | authoring dashboard HTTP；package availability command；moderation HTTP；moderation audit；package governance |
| Deployment | 1 | Workshop deployment artifact manifest |
| Tavern durable ownership | 1 | Workshop package Installation Ledger |

### [S2.2] Atomic ownership closure

按现有 owner 更新 `apps/workshop`、Workshop-owned 的 Tavern controller、`apps/scripts` consumer、共享
`packages/catalog` codec、`packages/catalog-data` 生成输入与所有测试/fixture；不引入 app-to-app import
或第二套 codec。Tavern session Envelope、local Preview/Resolver/Worker、authoring/moderation、publication/
cleanup、Registry/CardManifest/ReleaseDocument、consumer projection、deployment artifact manifest 与
Installation Ledger 的 producer/consumer 在同一 checkout 一次性切换。

Registry 当前 v3 形状直接成为唯一 v1，ReleaseDocument 当前 v2 形状直接成为唯一 v1；删除 Registry
Index v1/v2 历史 reader/migration，不保留数字复用下的旧 v1 形状。所有 CardManifest 与 Registry 派生
artifact 用现有生成器从新 owner 重新生成，不能手工修补生成文件。

Materialized Registry 是 package list、history、detail、publisher 与 target search 的唯一公共读取 owner；
删除没有生产入口的直接 Neon 公共 service/runtime、Publication read adapter 及其宽 persistence port，
不再为第二套读取实现复制 materialized Registry 语义。Authoring 关系验证只保留实际需要的
`readAvailableTargetPackageIds` 窄 port 与 Drizzle adapter，并由 Authoring relation catalog 自己拥有。

Image upload 的唯一公共 v1 由 request/HTTP owner 在 provider grant 成功后构造并校验；asset service 仅
准备、持久化和投影无版本 reservation data。删除没有生产调用者的 service-level `beginUpload()` 和只为
它存在的内部版本 Envelope。Registry Index composer 的 failure union 只保留生产分支实际可产生的状态，
current-only 注释和测试措辞不再暗示 compatibility/migration。

### [S2.3] Direct persistence and generated-artifact rebaseline

Workshop 数据库 migration lineage、CHECK、seed/fixture、catalog manifest、compatibility hash 与验证工具
直接表达最终 v1，不新增 forward migration。Preview Neon 使用已 provision 的数据库原地清空重建；
Preview R2 只清理 Workshop rebaseline 工具精确枚举并证明归属的对象，随后重建 Registry 与关联生成物。
重建完成后，数据库、R2、Registry 与已部署 Worker 必须只产生/接受 v1，且旧 bytes、旧 reader 和旧
compatibility hash 均不可达。

### [S2.4] Explicit protected boundaries

以下版本权威不属于 37 项，必须保持原值和原语义：Scripts release manifest/metadata 与其 CDN release
contract、第三方格式、业务 SemVer、`.dymod` 内业务包版本、公钥/签名算法版本、normalizer/key revision、
Auth/Wiki/其它已上线或跨产品公共契约。不得运行 `release:script:*`、不得发布或提升 Scripts CDN
release、不得修改 Scripts release manifest。版本数字终扫必须以 owner allowlist 区分这些保护边界，
不能用全仓盲目替换。

### [S2.5] Preview cutover and operational proof

本地实现、完整验证与独立 review 通过后，使用仓库固定命令准备并部署 Cloudflare Workshop Preview
Worker；随后执行 Preview rebaseline operator，让 write fence、quiescence、精确 R2 purge、数据库重建、
compatible Worker checkpoint、Registry rebuild/smoke 与 release fence 按既有顺序完成。若 operator 在
compatible Worker checkpoint 停止，则只部署本次已验证的 Preview Worker 后从 checkpoint 继续，不绕过
保护。

完成后再次运行 Preview rebaseline dry-run/verify，证明 second apply 不会产生额外变更、远端 lineage
和 compatibility hash 与当前 checkout 一致、Registry 可读且只含 v1。授权范围仅限 Preview；不得 push、
merge、Production deploy/rebaseline 或任何 Production/R2/Registry 写入。

### [S2.6] Verification and residue proof

按最窄层开始验证 37 个当前 round-trip、未知/损坏/旧版本拒绝、生成闭包、数据库 current lineage、
部署 artifact 与 operator checkpoint。随后运行 Workshop/Scripts/catalog-data 的 typecheck、lint、测试，
数据库 rebaseline/current-lineage/PostgreSQL 验证、module boundaries、root `pnpm check` 和 Cloudflare/
Vercel builds。最终 owner-aware 扫描必须证明 37 个根权威全部为 v1，生产代码没有对应 V2+ 当前标识或
历史 reader，同时受保护版本没有变化。

## [S3] Out of Scope

- 不修改 Scripts release manifest、release metadata、CDN contract，不运行 `release:script:*`。
- 不修改第三方 wire/file formats、业务 SemVer、签名/密钥/normalizer revision 或 `.dymod` 包版本。
- 不为正式发布后的兼容、rolling deployment 或 Production 数据设计历史 reader、migration 或 dual write。
- 不修改 Wiki、Auth 或与 37 项无关的跨产品公共契约。
- 不 push、merge，不执行 Production deployment、database/R2/Registry mutation。
- 不引入通用版本框架、新依赖或为未来版本预留的抽象。

## Tasks

- [x] T1: 收敛 Tavern session、Installation Ledger、local Preview/Resolver 与 Worker contracts —
  acceptance: 当前形状均只以 v1 读写，ledger v1/v2 历史 shapes 和全部 V2+/V3+/V11/V12 当前命名消失，
  focused contract tests 证明 current round-trip 与旧/未知版本拒绝 (covers: S2.1, S2.2)
- [x] T2: 收敛 authoring、moderation、publication、assets、workflow 与 cleanup contracts —
  acceptance: owner、数据库字段/约束、fixtures 与 tests 一致使用唯一 v1，无历史 reader/adapter/alias，
  Dashboard nullable 字段必须存在，Image reservation 内部数据无版本且没有无人调用的 `beginUpload()`，
  observable behavior 保持不变 (covers: S2.1, S2.2, S2.3)
- [x] T3: 收敛 Registry、CardManifest、ReleaseDocument、consumer projections 与生成闭包 —
  acceptance: 当前 Registry v3 与 ReleaseDocument v2 形状成为唯一 v1，旧 Registry readers/migrations
  以及无生产入口的 Neon 公共读取栈删除，Authoring 只依赖自有窄 relation port；current-only codec 无
  identity migration/双壳，不可达 composer 状态消失；所有生成 artifact 经 owner 工具重建并通过
  closure/proof tests (covers: S2.1, S2.2, S2.3)
- [x] T4: 直接 rebaseline database lineage、deployment artifact、compatibility evidence 与架构事实 —
  acceptance: 最终 migrations/CHECK/catalog manifests/hashes 只表达 v1，deployment artifact 旧 reader
  删除，schema-evolution 与 operator 文档准确且保护边界未变 (covers: S2.2, S2.3, S2.4)
- [x] T5: 完成本地验证与 owner-aware residue scan — acceptance: focused/full tests、数据库 gates、
  module boundaries、`pnpm check`、Cloudflare/Vercel builds 与 diff checks 通过；37 个根权威全部为 v1，
  无对应历史 reader/V2+ 当前标识，受保护权威零 diff (covers: S2.4, S2.6; depends: T1, T2, T3, T4)
- [x] T6: 完成独立 code review 并修复所有 critical findings — acceptance: reviewer 分别确认 spec
  compliance、correctness 与 codebase consistency，无未解决 critical finding，修复后相关检查重跑通过
  (covers: S2.6; depends: T5)
- [x] T7: 执行授权的 Preview Worker + DB/R2/Registry 原子 cutover — acceptance: Preview compatible
  Worker 已部署，operator 成功通过 fence/purge/rebuild/smoke，重复 dry-run/verify 为幂等且远端只含当前
  v1 lineage；没有 Scripts release、push 或 Production 副作用 (covers: S2.3, S2.5; depends: T6)
- [x] T8: 记录交付证据并完成 feature document — acceptance: 本文更新为 delivered，填写 commits、
  Report、verification、journey log 与任何明确未验证边界 (covers: S2.6; depends: T7)
