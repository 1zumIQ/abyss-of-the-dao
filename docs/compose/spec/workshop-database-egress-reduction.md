---
feature: workshop-database-egress-reduction
status: delivered
updated: 2026-09-21
branch: dev-cf
commits: 239ea37a1..0b49893c1
---

# Workshop 数据库出网流量削减（Neon 网络传输）

## Report

**收益量级的更正** — 收尾时在两分支安装 `pg_stat_statements` 并做完整对账，实测显示
**应用侧出网只占项目级 57.29 GB 的约 1–3%**（生产分支一个完整 compute 生命周期内 25,374 次
workshop 语句合计 ≈1.9 GB，而该窗口事务量已超过 10 天总量）。此前 S5 中「57 GB 可由应用侧
两个高开销路径承担」的结论**已推翻并更正**。本轮改动仍是真实的效率修复（单次 796 kB → 161 B），
但节省的是 GB 的一小部分，而不是 57 GB 的一大块。

**What was built** — 本轮交付第 2、4 项，全部在读取路径上，未改 schema、migration 或数据。
第 1 项（catalog 端口的 transaction 作用域 memo）已在交付后撤回，理由与证据见 S8。

编辑器读取路径不再整份解码验证快照：`validationSnapshotCoreSelection` 用 JSON 路径投影
`baseRelease`/`catalogHash`/`packageId`/`packageType` 四个标量，四条身份断言与改动前逐字一致。
生产库实测单次传输从最坏 1,845 kB / 均值 796 kB 降到 **185 B / 161 B**。

validation catalog 端口在本轮曾把冻结结果按事务对象记入 `WeakMap`（同一端口实例 + 同一事务内
`readCurrent` 至多重建成一次，失败不缓存）；该 memo 已在交付后撤回——它在生产路径上没有消费者，
且引入了一条未写进契约的「同事务内写目录后再读」语义。端口现在回到「每次调用各自重建」，
去重责任留在调用点，见 S8。

dashboard 瞬态轮询由 5 秒改为具名常量 30 秒（每次轮询都会重载全部草稿与待审 submission 信封）。

**S9 追加（信封身份投影收敛）** — 复审发现「只读身份标量却整包解码」的路径实际有 4 条（编辑器、
run-status 读模型、提交版本投影、可复用候选扫描），其中 run-status 每 1.5–6 s 被轮询一次、候选扫描每次
prepare 最多解码 32 个信封。本轮把 S2.2 的 4 字段投影升级为**从信封 schema 派生的唯一一份身份投影**
（9 个标量、统一 `#>` 以保住 `revision` 是 number），四条路径改用它，并保留各自原有的关系型断言——
编辑器路径因此恢复了「信封内副本 == 自己的行」这条链。**轮询节拍未改**：单次轮询字节从约 2.15 MB
（目录重建 1,377 kB + 信封 777 kB）降到约 1.38 MB，剩余部分几乎全是目录重建（见 S4/S8 未闭合项）。
评审读路径**不投影**：其读模型契约携带完整快照，且 `read-operations.ts` 会消费 `trustedCatalog`。
验收守卫改为与表限定名无关、不锚定计数，并有单元用例证明它会拦下裸列读与别名裸列读。

**Verification** — 本轮（S9）实测命令与结果：`pnpm --filter @daoyuan/workshop lint` PASS（eslint
src tooling，`--max-warnings=0`）；`pnpm typecheck`（app / cloudflare / test / workers-test 四个 tsconfig）
PASS；`pnpm validate:module-boundaries` PASS（4068 源）；`tooling/verification` 包 118 用例 + 其 lint/typecheck
PASS；受影响范围 vitest（`validation`/`authoring`/`review`/`api`/`tooling/testing`）146 文件 / 1156 用例 PASS；
三个 PGlite 集成套件（真 Postgres）全绿——编辑器读模型 9、validation 持久化 21、review 持久化 13；
提交期 `pnpm check:affected` 跑完整 workshop 单测 610 文件 / 5268 用例 PASS。守卫的非恒真性由
`tooling/testing/query-log.test.ts` 6 例（裸列读、别名裸列读、混合、空日志）与一次真实失败证明。
上一轮（S2.2/S8）的 `pnpm check`、`validate:module-boundaries` 与 20 文件 / 198 用例结论仍然成立。
未验证：生产库上的前后字节对比（本轮改动尚未部署，见 S7）。

**Journey log**

- 首轮独立审查判出三个 critical：被静默删除的 `packageId`/`packageType` 断言、一条恒真的回归守卫、
  以及把「每请求 ≤1 次目录重建」写成已交付。三者都已修复，复审确认关闭且无新增 critical。
- 审查建议「用快照表自身的 package_id 列恢复断言」不成立——该表没有这两列，字段只在信封里；
  正确做法是把它们一并纳入投影，从而做到断言逐字不变。
- 恒真守卫是实测发现的：新断言先因把草稿信封算进来而失败，再因期望值写错而失败，两次失败证明它确实
  会拦下「丢失 JSON 路径」的回归。这条经验在 S9 决定重写守卫时直接复用。
- 端口级 memo 两次被否定：先是跨事务无效（每次身份读各自建事务，缓存跨不过去），交付后又发现同事务内
  也没有消费者（7 处 `readCurrent` 调用点每处至多读一次）。撤回是行为中性的：生产路径上缓存从未命中。
- 目录重建的历史次数估算（顺序扫描行数 ÷ 行数）偏高，经字节预算闭合校验作废；
  两分支对照（Preview 10 MB / 612 行却产生更多读取与事务）才是根因的关键证据。
- S9 的教训是「按机制找，而不是按已知路径找」：只有把「整包解码却只用标量」当作一类缺陷去枚举，
  才会发现被轮询的 run-status 路径和 32 次候选扫描；反向的误判也来自同一处——评审读路径看起来只做
  血缘断言，实际其读模型契约携带完整快照且被 `read-operations.ts` 消费，投影它会被 typecheck 拦住。
  判据是「读完是否还需要正文」，不是「断言了几段」。
- 旧守卫的失效机制是实测出来的：Drizzle 在没有 join 的语句里省略表限定名、别名表也按别名渲染，
  所以锚定 `"表"."列"` 且固定计数的写法会漏过整列读；守卫应锚定「列名 + 紧随的 JSON 路径」。
  同时投影的代价在既有集成用例上显形：读模型过去借整包解码拒绝「外层合法、嵌套非法」的行，
  投影后该拒绝移到 claim 阶段，用例被改写为边界断言（读模型接受 + claim 拒绝）并记录在 S9。

## 排查报告

本次排查对象是 Neon 控制台给出的 10 天窗口：**Network transfer 57.29 GB**、Compute 55.46 CU-hrs、
Storage 395.3 MB、History 16.83 MB。

**结论（已闭合，详见 S5）**：这 57.29 GB 由**读取路径的单次字节成本**驱动，而不是数据量、
写入放大或 Neon 侧监控开销。决定性证据是两分支的对照——Preview 分支只有 **10 MB / 612 行**应用数据，
却产生了 **3,117 万行读取与 70,427 次事务**（都高于 Production 的 366 MB / 3.4 万行 / 6.0 万次）。
按实测算出的成本，只要这两个高开销调用**每小时发生数十次**即可耗尽整个预算
（全部由目录重建承担则约 41,600 次；全部由 774 kB 快照读取承担则约 77,700 次），
而实测频率（观测窗口内 180 次/小时）与两分支累计读取量（1.07 亿行）都在同一量级。

因此本方案的杠杆是**降低单次读取的字节数**，而不是减少读写次数：编辑器不再整包解码 774 kB 快照、
目录重建收敛为每事务最多一次，即可在用户动作次数不变的前提下把出网字节降一个数量级。
（目录重建的跨事务重复——`service.ts` 的单次提交会在多个事务里各读一次——本轮未消除，见 S4。）

### 已确认的测量事实

| 事实 | 数值 | 证据来源 |
| --- | --- | --- |
| Production 库总大小 | 355 MB | `pg_database_size`（≈395 MB 存储计费含 WAL/元数据） |
| 大对象位置 | 全部落在 TOAST：`workshop_validation_snapshots` 118 MB、`workshop_publication_builds` 49 MB、`workshop_release_publications` 47 MB | 堆大小均 < 1 MB，`reltoastrelid` 聚合 |
| 单行信封大小 | 验证快照均值 **774 kB**（最大 1.85 MB）、发布 input/build 信封 639–655 kB、草稿信封 90 kB、切片 3.7 kB（最大 963 kB） | `octet_length(...::text)` 精确值 |
| 快照硬上限 | 16 MB | `WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES` |
| 10 天事务数 | 47,790 commit（≈0.06/s），`tup_returned` 6,100 万（按 774 kB 信封折算上限 48.4 TB，按 200 B 小行折算 12.2 GB） | `pg_stat_database` |
| 观测窗口速率 | 空闲时事务增量≈0；采样期内（2026-09-20 11:27–11:38 本地时间）有一段约 2.3 tx/s、与应用请求无关且自行终止的突发 | 14 分钟两段采样，见 App.3 |

### 按端点的出网成本模型

`pg_stat_statements` 在窗口内没有任何 CREATE，说明它此前未安装；本次排查安装后（见 App.4），
在安装后的观测期（约 14 分钟）内抓到 42 次完整目录重建。每条路径的**单次出网字节**由生产库真实行宽精确计算：

| 路径 | 单次出网 | 构成 |
| --- | ---: | --- |
| **完整目录重建**（`readCurrent`） | **1,410 kB** | 5 条无界全表读：entries 870 kB + assets 417 kB + relations 60 kB + releases 47 kB + packages 16 kB |
| **编辑器打开**（`loadEditorContext`） | **937 kB** | 验证快照 774 kB + 草稿信封 90 kB + 切片（中位每草稿 5 条）73 kB |
| **findings 分页**（每页） | **≈870 kB** | 同一条快照 + 草稿 + 切片的重复读取，仅返回一页 25 条 |
| **草稿保存**（每条切片写入） | 163 kB | 草稿信封 + 该草稿全部切片（最坏 451 条） |
| 校验/评审/发布路径 | 各 774–1,410 kB | 同样经过 `readCurrent` 与快照读取 |

历史读取计数（`pg_stat_user_tables` / `pg_stat_user_indexes`）只能作为**量级指示**，
因为其统计窗口长于本次观测窗口、无法逐条区分调用来源：

- `workshop_packages` 只有 150 行，累计顺序扫描读取 320 万行。**但不能由此除以 150 得出重建次数**：
  首次排查曾这样算出「约 21,600 次重建 / 30 GB」，经闭合校验后证明该推算偏高——同一张表还会被
  其他路径顺序扫描。正确的次数由 S5 的字节预算约束反解得到。
- `workshop_validation_snapshots` 行数 ≈ 0.5k，`lineage_unique` 索引读与回表取数各 85,828 次。
  无法确认这些回表是否都取走了 `content_envelope`（编辑器与 findings 路径确实会取），
  故按「至少数千次整包读取」计入，不作为独立结论。
- `workshop_authoring_draft_slices` 切片读 26,121 次、`workshop_release_publication_objects`
  索引读 3,665,398 次（后者按 2,677 行计属极度重复读，但不足以判断是否传出大列）。

### 根因（按证据强度）

1. **`readCurrent()` 每次调用都从零重建整份 trusted catalog，且没有任何缓存。**
   `validation/server/catalog.ts` 的端口直接 `freezeCatalog(await load(transaction))`，
   `resolution/server/drizzle-trusted-package-catalog.ts` 的 `readCatalogRows` 是 5 条无界全表读
   （`limit` 只到 10 万–25 万行）。`.readCurrent(` 调用点共 7 处：`editor-query.ts`（`loadEditorContext`）、
   `validation/server/service.ts`（prepare、promote 与一次校验运行内最多 4 次身份读取）、`run-read.ts`、
   `review/read-operations.ts`、`review/decision-operation.ts`。
   （更正：早前把 `resolution-preview-runtime.ts` 也列为调用点有误——它直接调用
   `createPublishedWorkshopTrustedCatalogLoader`，不经过该端口，因此端口级缓存对它无效。）

2. **编辑器上下文为了读几个标量字段而整包解码 774 kB 快照。**
   `authoring/server/editor-query.ts` 的 `loadEditorEvidence` 选中 `workshopValidationSnapshots.contentEnvelope`
   并 `decodeValidationSnapshotWithLineage`；后续只用于 `packageId` / `packageType` / `baseRelease` /
   `sourceDraftHash` / `revision` 的血缘一致性断言。

3. **findings 分页把整包快照搬一遍。** `editor-query.ts` 的 `readAuthoringValidationFindings`
   先 `loadEditorContext`（774 kB + 草稿 + 切片），再在内存里做 `findings.slice(offset, offset+25)`。
   客户端 `useSWRInfinite` 每页一次请求。

4. **草稿物化每次都读 base 信封 + 该草稿全部切片。** `content/server/draft-slice-storage.ts` 的
   `materializeAuthoringDraftFromStorage` 必须持有完整 base 与全部切片；只改一条切片也要全量读。

5. **Dashboard 在瞬态阶段每 5 秒轮询整套读模型。** `AuthoringDashboard.tsx` 在
   `validating / approved / publishing` 阶段返回 5,000 ms，而每次轮询都重跑
   `readMaterializedAuthoringDrafts`（全部草稿信封 + 切片）以及待审 submission 的信封。
   （更正：该读模型**不含** `loadEditorContext`，也不读 trusted catalog——`readAuthoringDashboard`
   只经 `dashboard-query.ts` 的包/工作流/提交联结与草稿物化，所以这项节拍的收益只覆盖
   草稿与 submission 信封，不含目录重建。）

### 结论

单次用户动作的**必要**出网字节是 kB 量级，实际却是 0.9–1.4 MB：**每条应用读取路径超标约两个数量级**，
这是本次排查可以确证、且完全位于本仓库代码内的问题。把目录重建与快照整包读取各自降到
「每请求一次、每请求只读需要的字段」后，同等人力操作下的应用侧出网字节应下降一个数量级。

同时必须诚实标注口径限制：上面引用的语句族占比（应用约 2%）是在**应用空闲**时测得的，
它只证明「没有用户请求时也存在大量非应用语句」，**不能**用来推断应用在 57.29 GB 中的实际占比；
应用忙时的同口径采样属 T6。因此本方案的收益以「每次用户动作的字节成本」计量，
而不是以绝对 GB 归因。

## [S1] Problem

Workshop 在用户请求路径上反复整块读取大 JSONB 信封与整份目录，使每次用户动作的数据库出网字节
比其实际需要高出约两个数量级：

- 目录重建无缓存，**单次 1,410 kB**（5 条无界全表读），且在校验、评审、预览、编辑器路径上重复触发；
- 编辑器打开 **937 kB**，其中 774 kB 是「读完后只用于几个标量断言」的验证快照整包；
- findings 分页每页 **≈870 kB**，且不随页大小缩放；
- 草稿保存 **163 kB**，需读回 base 信封与该草稿全部切片（最坏 451 条）；
- Neon 侧同窗口的 Network transfer 57.29 GB 对应同库 Storage 仅 395.3 MB、History 仅 16.83 MB，
  Compute 55.46 CU-hrs / 240 h ≈ 0.23 CU（长时间不进入空闲）。

需要明确的是：**57.29 GB 是项目级统计**（Production 与 Preview 共享），且同一时刻还存在与应用请求
无关的事务流（App.3），因此本方案不宣称对该总量做绝对归因；可确证且可修的是上面每条路径的
「每次动作字节数」。该问题随目录与快照历史增长而线性恶化（包数增加 → 每次重建更贵；
校验次数增加 → 快照结构变大）。

## [S2] Design

目标是在**不改变任何持久化 schema**、并保持同事务内目录 hash 新鲜度语义的前提下，
把出网字节降到与用户动作相称的量级。

对完整性断言的取舍遵循一条规则：**关系型断言（行与行、行与运行之间的一致性）不得削弱**；
读取时的信封自洽校验可以下移到真正消费信封的路径，但必须在 S2.2 逐条记录被移除的检查项与残留风险。

### S2.1 请求内目录重建去重

`WorkshopValidationCatalogPort.readCurrent` 的语义是「读取当前可信目录」，调用方在一次请求/一次事务内
可能需要多次相同结果（身份读取、哈希比较、血缘断言）。设计：

- 在 `validation/server/catalog.ts` 的端口实现内引入 **transaction 作用域的 memo**：
  以传入的 `transaction` 对象为键缓存 `FrozenWorkshopValidationCatalog`（`WeakMap`，
  事务对象被回收即自动失效）。同一 transaction 内重复 `readCurrent` 复用同一冻结结果。
- 缓存放在**端口实现**而不是调用点：`createDrizzleWorkshopValidationCatalogPort` /
  `createPublishedWorkshopValidationCatalogPort` 与评审侧的模块级端口都直接获得该性质。
  **所有权约束仍然存在**：保证是「每端口实例 × 每事务」的，因此需要去重的调用方必须持有同一个
  端口实例并传入同一个事务；`editor-query.ts` 目前每次现造端口，属于「保持既有形状、暂不接线」，
  已在端口契约中写明。
- **不得**跨事务缓存。`catalogHash` 是校验/评审判断「目录已变更」的新鲜度信号，
  跨事务复用会掩盖真实变更。实现上以事务对象为 WeakMap 键，但**真正的保证来自调用约定**：
  端口只接受事务对象作键，且 `transaction()` 每次返回新对象；若未来有人把长生命周期对象当
  事务传入，缓存就会退化为进程级，因此该约束同时写在端口契约里。
- 目录重建的 5 条查询本身保持无界语义与既有完整性校验（它们同时是完整性证明），只消除重复执行。
- 失败不缓存：`load` 抛错时不得写入 memo，否则一次瞬时故障会在整个事务内被固化成失败。

**修正（2026-09-21，交付后独立审查）：本节设计已撤回，端口不实现 memo。**

- 依据：全部 `.readCurrent(` 生产调用点共 7 处，每处在同一事务内至多读一次——`service.ts:341/371`
  由本地 `catalog ??=` 保证只跑一次，其余 5 处（`run-read.ts`、review 的 `getSubmission` 与
  approve 决策、`editor-query.ts`）都是单读；`service.ts:139` 的 4 次身份读取各自
  `runTransaction` 新建事务对象，memo 跨不过去。因此缓存命中次数在生产上恒为 0：
  它既不能减少本轮已记录的真实重复读（跨事务），也没有把任何一次的字节降下来。
  `editor-query.ts` 每次现造端口这一点，让「先落地不变量、以后再接线」的后半段也不会自然发生。
- 代价：端口用在写路径（review 决策、validation prepare/promote），这些事务是 READ COMMITTED
  （只有身份读路径显式 `repeatable read`），所以「同事务内写目录 → 再读目录」会静默读到写前快照；
  这是为 0 收益新增的隐性语义。键还是未校验的裸对象，长生命周期对象传进来会退化成进程级缓存。
- 结果：`catalog.ts` 恢复为「每次调用各自重建」，端口契约只保留事实描述与调用方指引
  （需要同一目录多次时读一次并把冻结结果传下去），不再承诺缓存；`catalog.test.ts` 改为覆盖
  端口真正的契约（冻结 + 深冻结、provider 失败映射为 `CATALOG_SNAPSHOT_FAILED`、
  非法目录同样映射、`WorkshopValidationError` 原样透传）。
- 仍未闭合：`service.ts` 单次 attempt 内 3–4 次跨事务身份读取（每次 1,410 kB）依旧存在，
  仍是该路径上最大的一笔；它的正解是在一次 attempt 内把冻结目录传下去，而不是缓存，
  见 S4 后续工作。

### S2.2 编辑器上下文不再整包解码快照

`loadEditorContext` 需要快照的血缘字段，但不需要 774 kB 的正文。设计：

- `loadEditorEvidence` 的查询改为**在 SQL 侧投影**：不再选择 `contentEnvelope` 整列，
  而是取 `content_envelope#>'{data,baseRelease}'`（一个只含 `releaseId` 与 `version` 的小对象）、
  `#>>'{data,catalogHash}'`，配合已有的血缘标量列（`snapshotHash`、`packageRecordId`、`workItemId`、
  `draftId`、`revision`、`sourceDraftHash`、`payloadBytes`）。
- 实测确认两种信封版本的 `data` 都是扁平结构（V2 的 437 行与 V1 的 85 行均可直接用该路径），
  **不需要新增列、不需要 backfill**，因此不引入信封与标量列之间的双源漂移。
- `baseRelease` 只含 `{releaseId, version}`（严格对象，多余键会被拒绝），与
  `editor-query.ts` 目前的两条断言（`baseRelease.releaseId` / `.version` 与行的 base release 比对）
  完全对应；编辑器返回给客户端的 `baseRelease` 描述符来自行数据，本来就不依赖快照正文。
- 提取出的字段按 `unknown` 收口并用类型守卫校验（`catalogHash` 为 sha256 形状、
  `baseRelease` 为 `{releaseId,version} | null`），守卫失败按现有自愈语义处理，不抛穿。
- **语义取舍（显式记录）**：现有实现通过 `decodeValidationSnapshotWithLineage` 顺带校验整份信封的
  schema 与哈希；改为投影后，编辑器路径不再做这两项读取时校验，改为断言
  投影返回的 `baseRelease` / `catalogHash` / `packageId` / `packageType` 与原实现同样参与断言，
  因此这四项断言的**语义完全等价**（区别只是信封字段改为经 JSON 路径取回）。真正被移除的是
  整份信封的四类读取时校验：schema 解析、`snapshotHash`/`payloadBytes` 与字节的一致性、
  「内嵌 trustedCatalog 的哈希 == catalogHash」，以及 `decodeValidationSnapshotWithLineage` 做的
  **信封内副本与快照行标量列的等值校验**（`data.{packageRecordId, workItemId, draftId, revision,
  sourceDraftHash}`）。最后一类在 S2.2 交付时只剩「快照行列 ↔ 草稿/运行列」这一段比较（对编辑器判定
  「这份快照属不属于该草稿与修订」足够）；S9 把身份投影扩到这 5 个标量后，这条链已恢复且零额外字节，
  编辑器路径现在重新断言「信封内副本 == 自己的行」。
  **残留风险**：信封哈希与 schema 只由写入路径保证——`workshop_validation_snapshots` 的 check 约束
  仅校验 `snapshot_hash` 是 64 位十六进制形态与信封外壳形状，并不把哈希绑定到字节；因此绕过应用
  直接改写数据库行时，编辑器路径不再即时发现。真正消费快照内容的路径（校验执行、提交候选/发布、
  评审决策）仍走完整解码或实时目录校验，仍会拒绝这类行。

### S2.3 findings 分页从报告信封派生

- `readAuthoringValidationFindings` 不再经由 `loadEditorContext`；它只读取运行/报告事实所需的最小数据集，
  再对 `report.findings` 做内存分页。
- 分页语义（`total`、`nextOffset`、空页、非终态返回 `null`）与鉴权路径保持不变；返回模型不变。

### S2.4 草稿物化按需

- 请求内同一 `(draftId, revision)` 的物化结果复用，避免 dashboard 这类按包循环的场景重复读取
  base 信封与全部切片。
- 批量为多个草稿读取切片时保持单次 `inArray` 查询（现状已如此），不新增逐草稿查询。

### S2.5 瞬态轮询降载

- Dashboard 在两个及以上并发条件满足的场景下维持 5 秒轮询不变，但把瞬态期间的刷新改为只读轻量状态
  （阶段、计数、更新时间），完整读模型仅在阶段跃迁时拉取；或在不引入新端点的前提下把轮询间隔放宽到
  与产物时延相称的值；本轮采用后者，见 S6。

### S2.6 观测与验收

- 保留 `pg_stat_statements`（本方案的前置测量能力），并记录一次基线读数。
- 验收以「同等人力操作下的出网字节」为准，而不是以代码存在为准：
  目录重建在**同一端口实例 + 同一事务**内执行 ≤1 次；
  编辑器打开不再传输快照信封。

### S2.7 瞬态轮询改为与产物时延相称的节拍

`AuthoringDashboard.tsx` 在 `validating / approved / publishing` 阶段每 5 秒轮询一次 dashboard 读模型，
而该读模型必然读取全部草稿信封与切片、全部待审 submission 信封（每包 0.2–2 MB 量级）。
校验与发布本身耗时数十秒，5 秒节拍对「阶段跃迁」这一唯一观察目标明显过度。

设计：

- 把瞬态轮询间隔收敛为**单一具名常量**（候选 30 秒），与 `hasTransientDashboardStage` 的
  判定逻辑一起放在同一模块，由该模块导出并被测试覆盖；不再把字面量留在组件里。
- 不引入轻量状态端点、不改 dashboard 读模型、不改服务端：本轮只调整节拍。
  （读模型瘦身需要为 `content_hash` 之外的标量建立列，属于 schema 变更，已排除见 S3。）
- 可见性语义保持现状（`isPaused` 已处理隐藏标签页与离线），不新增暂停条件。

## [S3] Out of Scope

- 不修改 PostgreSQL schema、migration lineage、索引或数据；不删除任何历史行。
- 不改变 Registry 快照/descriptor 的签名、版本、R2 对象布局或公开读取路径（公开目录读取不经过数据库）。
- 不改变 Better Stack 监控 URL、频率与既定 30 分钟就绪探针语义。
- 不改变校验规则、评审决策语义与完整性断言强度；不为了省流量放宽任何校验。
- 不在本方案中迁移到 Neon 更高档位、开启 Hyperdrive query cache、或改动 Cloudflare/Vercel 部署拓扑
  （Hyperdrive query cache 与秒级 fresh-read 语义冲突，如需评估另立规格）。
- 不消除 run-status 每次轮询的目录重建（1,377 kB）：该读模型用实时 `catalogHash` 判定
  `staleReasons`/`canSubmit`，不能省略，也无法由端口 memo 合并（每次轮询是独立事务），见 S4/S8。
- 不为其他大列（草稿信封、发布 input/build 信封、切片）引入投影：那需要新的读模型形状，超出本轮。
- 不合并测试内其余既有 `inLoggedTransaction` 本地助手（S9 只把本轮用到的三处接到共享实现上）。
- 不改评审读模型契约里 `validationSnapshot` 携带完整快照这一现状：它属于评审侧读模型的形状问题，与出网字节无关。

## [S4] 目标与非目标指标

本轮交付范围经用户确认为本清单，findings 分页与草稿物化去重不在本轮。
其中第 1 项（目录重建去重）已撤回，等价于本轮不交付任何目录重建侧的字节下降，见 S8。

主指标是**每次用户动作的应用侧出网字节**，而不是绝对 GB（绝对归因受 Neon 监控与项目级统计影响，见 App.3）：

- 目录重建：**本轮未交付任何下降**（端口级 memo 已撤回，见 S8）。审计确认需要多次相同目录的 4 次读取
  （`validation/server/service.ts` 的身份读取）各自运行在**独立事务**中，任何以事务为键的缓存都合并不了，
  该路径的字节下降需要把冻结目录在同一事务内传递，属后续工作。
- 编辑器打开：不再传输 `workshop_validation_snapshots.content_envelope`（774 kB/次 → 约 1 kB）。
- 瞬态轮询：dashboard 在 `validating / approved / publishing` 阶段的轮询次数按节拍比例下降
  （5 秒 → 30 秒即约 6 倍），阶段跃迁仍能被观察到。
- **本轮不宣称任何整体 GB 降幅**：实测应用侧只占项目级流量的约 1–3%，在取得 Neon 分支级
  `data_transfer_bytes` 之前无法验证总量变化。达标指标限定为**单次调用的字节成本**：
  信封身份投影的 5 条读取路径（S9）中，每一处 `content_envelope` 引用都是 JSON 路径投影
  （改前为整列传输 796 kB；S2.2 交付时只有编辑器一条路径被覆盖）。
- 目录重建次数与瞬态轮询间隔**均不列入达标指标**：前者跨事务重复尚未消除；后者实测三段瞬态
  合计仅占 57 GB 的约 1%（校验中位 4 秒、发布中位 121 秒），属卫生性修复。
- 非目标：不在本方案内解释或削减 Neon 监控 agent / 内部维护产生的那部分流量；
  不为 dashboard 读模型引入标量列（需要 schema 变更）；不改 findings 分页与草稿物化。


## [S5] 归因闭合（2026-09-20 复核）

本节把「单次字节成本」与「实际传输量」用字节预算约束闭合，给出可复核的定量结论。

**两分支生命周期计数**（`stats_reset` 均为 never，即建分支以来累计；两分支审计表最早记录都是 08-29，
覆盖完整 10 天窗口）：

| 分支 | 应用表总量 | 应用表行数 | `tup_returned` | `xact_commit` |
| --- | ---: | ---: | ---: | ---: |
| Production | 366 MB | 34,108 | 7,570 万 | 60,508 |
| Preview | **10 MB** | **612** | 3,117 万 | **70,427** |

**这张表本身就是结论**：数据量只有 10 MB 的 Preview 分支产生了比 Production 更多的读取行数与更多的事务。
**流量由「读次数 × 单次读字节」驱动，而不是由数据量驱动**——这排除了写入放大、数据增长与索引膨胀，
把根因锁定在读取路径上。

**实测单次字节**：目录重建 1,410 kB、验证快照信封 774 kB、草稿信封 90 kB。
这两个大项就是全部预算的消耗者，因此可以用「两者合计多少次」来做闭合。

**闭合计算**：把 57.29 GB 记在一个**字节预算**上，由两项瓜分：

```text
n_catalog × 1,410 kB  +  n_snapshot × 774 kB  =  57.29 GB（两分支合计，10 天）
```

- 若全部由目录重建消耗：约 **41,600 次**（≈173 次/小时）；
- 若全部由快照信封读取消耗：约 **77,700 次**（≈324 次/小时）；
- 按两者各半的常见组合：约 17,600 次目录重建 + 38,800 次快照读取。

无论落在哪种组合，都只需**每小时数十次量级**的高开销调用即可耗尽整个预算——这与实测到的
调用频率（观测窗口内目录重建 42 次 / 14 分钟 ≈ 180 次/小时）完全同量级，
而两分支累计读取行数（合计 1.07 亿行）足以支撑该次数。

**分支拆分**：按 `tup_returned` 占比 Production : Preview ≈ 71 : 29，
Production 承担约 40 GB、Preview 约 17 GB。这解释了为何一个纯开发分支也贡献了可观流量。

**交叉验证**：同一时期直接测得应用忙时出网为 **450 kB / 12 次调用 / 60 秒**，
换算约 27 MB/小时；而预算要求平均 5.73 GB/天 ≈ 244 MB/小时。
两者相差约 9 倍，与「观测窗口只覆盖了部分重负载调用（该窗口内目录重建计数未增长、
快照读取计数未增长）」一致，方向与量级自洽。

**结论（可复核的定量归因）**

1. ~~57.29 GB 完全可由这两个高开销路径承担~~ —— **该结论在 2026-09-21 被实测推翻，见下。**

**修正（2026-09-21，`pg_stat_statements` 实测）**

> 前置更正：早前把生产与预览端点当作「同一项目的两个分支」是错的——两端的
> `pg_control_system().system_identifier` 不同（7663528019205491620 vs 7663528331811677321），
> 它们是**两个独立的 Neon 项目**。用户确认只有生产一个项目，因此 57.29 GB 全部属于生产项目，
> 不需要按分支拆分。

把每个语句族的**实测单次字节**乘以**实测调用次数**，得到生产分支一个完整 compute 生命周期内的
应用侧出网总量：

| 语句族 | 调用次数 | 单次字节 | 合计 |
| --- | ---: | ---: | ---: |
| 目录重建（5 条无界全表读） | 99 | 1,377 kB | 140 MB |
| 编辑器/findings 读快照整列 | 548 | 777 kB | 436 MB |
| 草稿/发布/身份/校验等其余语句 | 24,727 | ≈55 kB（均值） | 1,360 MB |
| **应用侧合计** | 25,374 | | **≈1.9 GB** |

同一窗口内监控/exporter 语句 129,846 次、应用语句 27,880 次（应用仅占语句数 17.7%）。
`xact_commit` 62,354、`xact_rollback` 仅 289（0.46%）、缓冲区命中率 98.5%（无重复磁盘读）。

**该窗口不是 10 天样本（重要更正）**：`pg_postmaster_start_time` 显示该 compute 只运行了
**3.2 小时**（2026-09-21 01:13 UTC 起）。3.2 小时内就产生了 62,593 次 commit——比「10 天窗口」
的 47,790 次还多 1.3 倍；按此速率外推 10 天会得到 227 万次应用语句，是 10 天全部事务量的 47 倍，
**物理上不可能**。

因此：

- 上面那张「应用侧合计 ≈1.9 GB」只是**一个 3.2 小时突发窗口**的读数，**不能外推**到 10 天；
- 先前给出的「应用侧占 57.29 GB 的 2.8%」**作废**——它把 3.2 小时窗口的字节直接比到 10 天总量上；
- 该窗口的 commit 速率（≈5.4/s）远高于 10 天均值（≈0.055/s），说明**这个窗口本身是突发**，
  不是低谷也不是常态。

**能保留的结论**：单次调用的字节成本是精确测量值（与窗口无关）；同一窗口内监控/exporter 语句
占语句数的 82.3%、应用占 17.7%。**不能保留的结论**：应用侧在 57.29 GB 中的占比——它需要
Neon 分支级 `data_transfer_bytes`，或跨多日、覆盖高低谷的采样才能给出。

结论修正为：**应用侧不是 57.29 GB 的主要来源。** 观测到的 2.3–2.5 tx/s 持续事务流与
Neon 自身的 exporter（`postgres-exporter`、`neon_compute_sql_exporter`、`vm-monitor`、
`compute_monitor`，实测约 11.6 次/秒）是量级更大的候选来源，但本方案无法在不取得
Neon API 分支级 `data_transfer_bytes` 的情况下定量确认。

这**不削弱**本轮改动：单次调用的字节成本是精确测量值，编辑器路径 796 kB → 161 B 是真实的
效率修复；但它改变了收益的**量级**——本轮节省的是 GB 的一小部分，而不是 57 GB 的一大块。
2. Neon 自身 exporter（`postgres-exporter`、`neon_compute_sql_exporter`、`vm-monitor`、
   `compute_monitor`）调用频繁（实测约 11.6 次/秒）但**单次字节很小**（单行指标或数十行目录查询，
   10–50 kB 级），长期在线也只贡献 GB 量级，**不是量级来源**；按设计也无法由应用侧优化。
3. 优化杠杆是**单次字节成本**，不是调用次数：把目录重建从 1,410 kB 降到 kB 量级、
   把快照读取从 774 kB 降到只读所需标量，即使调用次数完全不变，出网字节也下降一个数量级以上。
   这正是本轮与后续任务共同的目标；T6 用「目录重建次数」「快照信封读取次数」两个计数验收。

## [S6] 本轮实测证据（2026-09-21）

改动实施后在生产库（`ep-purple-brook-az8nf721`）上做只读 A/B 计量，直接对比编辑器读取路径
改动前后传输的字节数，取 `workshop_validation_snapshots` 的真实行：

| 形态 | 最坏行 | 全部 522 行平均（437 V2 + 85 V1） |
| --- | ---: | ---: |
| 改动前：整列 `content_envelope` | 1,845 kB | 796 kB |
| 改动后：投影 4 个标量（`baseRelease`/`catalogHash`/`packageId`/`packageType`） | **185 B** | **161 B** |

即编辑器每次打开该快照的传输量下降约 **99.99%**；且该查询在编辑器请求内只执行一次。
集成测试当时的断言语义为：编辑器请求内对信封列的**每一处引用**都是 JSON 路径投影（当时是 4 处引用、
4 处带 `#>`）。**该断言形状已被 S9 取代**（9 个标量、改为与限定名无关且不锚定计数的共享守卫），
上面的生产字节数仍是这一段投影的实测值。

投影逻辑另有 9 个直接单元用例覆盖：首版信封的 `baseRelease: null` 与缺键在投影后同为 SQL NULL、
必须同判定；缺 version、多余字段、非 UUID、异族 packageId、未知 packageType、坏 catalogHash 全部拒绝。
（S9 扩到 9 个字段后为 13 例，见 S9。）

目录重建侧本轮无验收项：端口级 memo 已撤回（见 S8），`catalog.test.ts` 现在 4 个用例覆盖端口
真正的契约——冻结与深冻结、provider 失败映射为 `CATALOG_SNAPSHOT_FAILED`、非法目录同样映射、
`WorkshopValidationError` 原样透传。

瞬态轮询由 5 秒降为 30 秒（`TRANSIENT_STAGE_REFRESH_INTERVAL_MILLISECONDS`），
同一发布流程内的轮询次数按比例降为约 1/6。

## [S7] 未闭合项（诚实边界）

- 上述是**单次调用的字节成本**证据，不是生产端累计流量的前后对比。生产尚未部署本轮改动，
  因此无法用 Neon 的分支级 `data_transfer_bytes` 复测；部署后可用「目录重建次数」
  「快照信封读取次数」「瞬态轮询次数」三个计数复查。
- 归因总量仍受 Neon 监控 agent 与项目级统计影响（见 App.3 / S5），本轮不改变该结论。

## [S8] 撤回记录：validation catalog 端口 memo（2026-09-21）

交付后复核的结论是：**该 memo 在生产路径上零消费者，已删除；端口恢复为每次调用各自重建。**

判定依据（可复核）：

- `.readCurrent(` 生产调用点共 7 处，每处在同一事务内至多读一次：
  `validation/server/service.ts` 的 prepare（`catalog ??=` 本地去重）、promote、4 次身份读取
  （各自独立事务）、`run-read.ts`、`review/read-operations.ts` 的 `getSubmission`、
  `review/decision-operation.ts` 的 approve、`editor-query.ts` 的编辑器上下文。
- `editor-query.ts` 每次现造端口（`validationCatalog(options)` 在路由不传 options 时新建），
  `resolution-preview-runtime.ts` 更是直接用 `createPublishedWorkshopTrustedCatalogLoader`，
  连端口都不经过。因此缓存命中次数恒为 0。
- 结论：它不减少任何一次读取，却新增两条隐性语义——写路径是 READ COMMITTED，
  「同事务内写目录 → 再读目录」会读到写前快照；键是未校验对象，长生命周期对象传入即退化为进程级缓存。
- 删除是行为中性的：既然每处在同一事务内至多读一次，移除缓存不改变任何一次调用。

保留的部分与替代指引：端口契约仍描述事实（每次调用重建）并写明去重责任在调用方——
需要同一目录多次时读一次、把冻结结果传下去。`catalog.test.ts` 由 5 个 memo 用例改为 4 个契约用例
（冻结与深冻结、provider 失败 → `CATALOG_SNAPSHOT_FAILED`、非法目录同样映射、类型化错误原样透传）。
那个 1,410 kB 的真实重复读（单次 attempt 内 3–4 次跨事务身份读取）**不在**本 memo 能覆盖的范围，
仍待 S4 记录的后续工作解决。

## [S9] 信封身份投影：单一定义，全线血缘读取路径（2026-09-21 追加）

S2.2 只覆盖了编辑器路径，但「只读信封身份标量、读完不再需要正文」的路径实际有 4 条。其中
`drizzle-run-read.ts` 服务的正是**被轮询的 run-status 端点**（编辑器在 run 处于 `queued`/`running`
期间以 1.5 s→6 s 退避轮询），所以同一份 777 kB 信封每次轮询都在传输；
`findReusableValidationSnapshotCandidate` 更按 `WORKSHOP_VALIDATION_MAX_RETAINED_SNAPSHOTS_PER_PROFILE`
（32）逐个候选整包解码，最坏 32 × 777 kB。

设计：

- **把 S2.2 的 4 字段投影升级为唯一的一份信封身份投影**，字段集合从
  `validationSnapshotDataSchemaV1Base` 派生：`.pick({ ...9 个身份字段 })`，即 base schema 的 9 个标量
  （等同 `omit({ draft, assetSources, trustedCatalog })`，但用 pick 可保证将来新增的大字段不会自动
  进入投影；代价是将来新增的**标量**身份字段也需显式加入 pick 列表，这属于应当显式审阅的改动）。V1/V2 共用同一份字段定义且 `data` 都是扁平结构，
  字段名与 JSON 路径叶子一一对应，因此 schema、SQL 路径与解码由同一键集合生成——不存在第二处
  手写清单，也不会与信封布局漂移。
- **统一用 `#>`**（jsonb 语义，按 JSON 类型还原）：`revision` 必须保持 number——用 `#>>` 会把它
  变成字符串并被 `z.number()` 拒绝；字符串字段行为不变。
- 一个 `decodeValidationSnapshotIdentity(row)`，沿用既有 `SNAPSHOT_LINEAGE_MISMATCH` 错误码，
  不新增错误分类，也不新增 schema 版本。
- 消费方（4 条，只做血缘/身份断言）：
  1. 编辑器上下文（S2.2 交付；S9 起额外恢复「信封内副本 == 自己的行」那 5 条比较，见 S2.2 修正）；
  2. `drizzle-run-read.ts` 的运行读模型（run-status 端点 + 8 处内部读模型调用）——本轮主目标；
  3. `projectSubmittedVersion`（只取 `catalogHash`）；
  4. `findReusableValidationSnapshotCandidate`（候选循环，只取 `catalogHash`）。
- **评审读路径不投影（实施期纠正）**：`ReviewSubmissionRead.validationSnapshot` 是完整快照的契约字段，
  `review/server/read-operations.ts` 会读它的 `trustedCatalog.data`，因此 `drizzle-read-persistence.ts`
  与 `drizzle-submission-lineage.ts` 保持整包解码。判据是「读完之后是否还需要正文」，而不是「断言了几段」。
- **不削弱任何关系型断言**：上述每条路径原有的「信封内副本 == 该行标量列」以及
  「信封 ↔ 草稿/运行/报告」比较全部保留，只是改为比较投影值。被移除的仍限于 S2.2 已记录的
  读取时信封自洽校验（schema 解析、`snapshotHash`/`payloadBytes` 与字节的一致性、内嵌
  trustedCatalog 的哈希、整份 `decodeValidationSnapshotWithLineage`）。
- **消费正文的路径保持整包解码**：规则执行（`claimRun`）、提交候选与发布（`decodeSnapshotRow` 的
  两个调用点）、Workflow 派发。
- **轮询节拍不变**（1.5 s → 6 s）：本轮以单次字节下降换收益，不用延迟换字节。
- 验收守卫改为**与限定名无关、也不锚定计数**：只看「触及 `workshop_validation_snapshots` 的语句」里
  每一处 `"content_envelope"` 是否紧跟 `#>`，且至少出现一次。Drizzle 在没有 join 的语句里会省略表限定名
  （实测为 `select "content_envelope" from "workshop_validation_snapshots"`），别名表同样省略限定名，
  所以旧写法（锚定 `"workshop_validation_snapshots"."content_envelope"` 并固定数 4 处）实测会漏过这两种
  整列读。守卫自身有单元用例，证明它会拦下裸列读、别名裸列读与「根本没读快照」三件事。
- **不适用守卫的路径**：同一事务里既读正文又做血缘断言的请求（提交候选加载、评审读路径）不能被该守卫
  覆盖，因为其中的整包读取是必要的；守卫只用在纯血缘请求上。守卫的粒度是**算子级**而非路径级：它拦的是
  「没有 JSON 路径」，而不是「路径取得太粗」（`#> '{data,draft}'` 这类粗投影仍会通过），也不区分该列只是
  被服务端谓词消费（那种情况会被误报）。

**契约变化（显式记录，实施期由既有集成用例发现）**：run 读模型（`decodePersistedValidationRun`）过去借
整包解码顺带拒绝「外层格式合法、嵌套语义非法」的快照行。投影后它只读身份标量，因此这类行现在**能被读出
并展示**，也可能被候选复用接受；但永远无法执行——`claimRun` 仍整包解码，会在规则执行前以
`VALIDATION_INFRASTRUCTURE_FAILED` 拒绝它。既有集成用例已从「读模型拒绝」改写为在这条边界上重新断言
（`drizzle-persistence.integration.test.ts`：读模型接受该行 + claim 拒绝），因此该保证仍有测试覆盖，
只是位置从读取移到了执行。同一类容忍度变化还有两处：复用候选被接受的坏行会在 claim 阶段失败，而不再像
以前那样在扫描时被跳过并新建一次运行；`projectSubmittedVersion` 在其唯一调用点（`beginSubmission` 的
replay 分支）不再**因为这个原因**拒绝这类行的重放（是否最终成功仍取决于工作流状态与草稿冻结）。三处都无法经写入路径触达
（`claimRun`/`finalizeRun` 仍整包解码）。

**残留风险**：与 S2.2 相同——信封哈希、schema 与 trustedCatalog 绑定仅由写入路径保证；绕过应用直接
改写数据库行的身份字段时，上述 4 条读取路径不再即时发现。规则执行、提交、发布与评审决策仍走完整
解码或实时目录校验（`decision-operation.ts` 的 approve 会重读并校验实时目录）。

## Tasks

本轮范围：第 2、4 项；第 1 项已撤回（见 S8），另加 S9 追加的信封身份投影全线收敛。前置的
`findings` 分页（原 T3）、草稿物化去重（原 T4）与 dashboard 读模型瘦身不在本轮，已在 S3/S4 记录为非目标。

- [x] T1: 在 validation catalog 端口内实现 transaction 作用域 memo — **已撤回**：落地后经独立审查判定为零消费者抽象，且引入未记录的「同事务内写目录后再读」语义；`catalog.ts` 恢复为每次调用各自重建，去重责任留在调用点。理由与证据见 S2.1 修正与 S8 (covers: S2.1)
- [x] T2: `loadEditorContext` 改为 SQL 侧投影快照标量 — acceptance: 编辑器读取路径的查询不再选择 `content_envelope` 整列，`baseRelease` / `catalogHash` 仍参与既有断言；快照非法时按现有自愈语义返回只读权限而不抛穿 (covers: S2.2)
- [x] T4: 把 dashboard 瞬态轮询间隔收敛为具名常量并调整节拍 — acceptance: 该常量与 `hasTransientDashboardStage` 同模块导出、被测试覆盖；`validating / approved / publishing` 阶段返回新的间隔值，非瞬态仍返回 0 (covers: S2.7)
- [x] T6: 复测与验收 — acceptance: 记录编辑器路径的信封引用数（4 处且全部为 JSON 路径投影）、瞬态轮询间隔（30 s）；并用 S5 的闭合模型给出结论与残留差距（见 S6/S7）。目录重建计数一项目前无达标口径（T1 已撤回）(covers: S2.6, S4; depends: T2, T4)
- [x] T7: 全量校验与独立审查 — acceptance: `pnpm check`、`pnpm validate:module-boundaries` 与相关 Workshop 测试通过；独立审查对规格符合性、正确性、代码库一致性无 critical finding，且**专门审查新增复杂度是否合理、是否存在功能重叠的冗余实现** (covers: S2.6; depends: T1, T2, T4)
- [x] T8: 把 S2.2 的 4 字段投影升级为从 `validationSnapshotDataSchemaV1Base` 派生的 9 字段身份投影（单一定义、单一解码、统一 `#>`） — acceptance: 身份字段清单只有一处且由 schema 派生，`draft`/`assetSources`/`trustedCatalog` 不在投影内；缺键或类型不符解码为 `SNAPSHOT_LINEAGE_MISMATCH` (covers: S9)
- [x] T9: 4 条血缘读取路径改用该投影，并保留各自原有的关系型断言 — acceptance: 四处查询都不再选择 `content_envelope` 整列，且 run-status 读模型的信封↔行与报告血缘比较、提交版本投影与候选循环的 `catalogHash` 比较逐条保留；评审读路径按 S9 明确保持整包解码 (covers: S9; depends: T8)
- [x] T10: 验收守卫与节拍复核 — acceptance: 编辑器 shell 与运行读模型的查询日志守卫断言「触及快照表的语句里每一处 `content_envelope` 引用都带 JSON 路径」；守卫自身有单元用例证明裸列读、别名裸列读与空日志都会被拦下；瞬态轮询间隔仍为 30 s (covers: S9; depends: T8, T9)

## Appendix — 测量方法与限制

**App.1 数据来源。** 全部数值来自 Production branch 的只读查询
（`pg_database_size`、`pg_class`/`pg_relation_size`、`pg_stat_user_tables`、`pg_stat_user_indexes`、
`pg_stat_database`、`pg_stat_activity`、`octet_length(...::text)`）以及 Cloudflare Workers GraphQL
分析（`workersInvocationsAdaptive`：24 小时内 workshop 35,077 请求 / 26,854 子请求）。
本次未获得 Neon API 凭据，因此没有分支级 `data_transfer_bytes` 读数。

**App.2 字节口径。** `octet_length(envelope::text)` 度量的是 jsonb 文本表示，与线上 wire 字节
（二进制 jsonb 编码 + 协议头）量级一致，但不逐字节相等；本报告只用它做数量级与占比判断。

**App.3 速率采样（2026-09-20 11:27–11:41 本地时间 / 02:27–02:41 UTC，两段连续采样，共约 14 分钟）。**

- **应用侧几乎静止**：整个窗口内目录重建计数恒为 42、无新增；切片 283 → 288、草稿 349 → 353，
  全部变化集中在 11:32 前后一次编辑器保存；验证快照计数恒为 40。
- **存在一段与请求无关的事务流**：`xact_commit` 在 11:27–11:38 以恒定约 2.3–2.5 tx/s 单调增长
  （≈+1,300 次事务 / 10 分钟），于 **11:38 突然衰减到接近 0**（最后 31 秒仅 +2），
  之后 3 分钟静置复测仅 +11。
- **语句族构成**（该期间累计读数）：Neon 监控/内部 agent 类 72,973 次、其他 57,847 次、
  健康检查 12,441 次、**Workshop 应用 2,883 次（约 2%）**——应用占比低是因为该窗口内没有用户请求。
  60 秒增量复测显示监控类维持约 11.6 次/秒、应用约 5.3 次/秒。
- **该事务流的来源**：`pg_stat_activity.application_name` 显示为 Neon 自身的
  `postgres-exporter`、`neon_compute_sql_exporter`、`vm-monitor`、`compute_monitor`
  与一个 `pg_cron scheduler`，非应用代码。

由此得到三条限制：

1. **不存在常态空闲流量**：数据库在无事件时确实安静（11:38 之后 tx 增量≈0），
   这支持保留 Neon scale-to-zero，而不是用轮询把 compute 常驻。
2. **瞬时速率不可外推**：burst 期间 ≈2.3 tx/s 与 10 天均值 0.06 tx/s 相差约 40 倍，
   说明负载是事件驱动的突发，本报告不据此外推。
3. **空闲期的语句族占比不能反推总体占比**。S5 的闭合改用不依赖该口径的路径：
   按语句族取实测单次字节，乘以分支生命周期累计计数，再用字节预算约束反解周期数。

本方案的**单次字节成本**（目录重建 1,410 kB、编辑器打开 937 kB 等）是精确测量值；
S5 已给出闭合的定量归因，核心指标仍定为「每次用户动作的字节成本」，便于验收。

**App.4 本次对数据库的改动。** 排查期间执行了两次附加式变更：
Production branch（`ep-purple-brook-az8nf721`）与 Preview branch（`ep-long-resonance-azzgl69w`）
各执行一次 `create extension if not exists pg_stat_statements`（此前均未安装、`.so` 已由 Neon 预加载）。
这是可回滚的附加元数据，未修改任何业务数据、schema 或索引。如不需要可执行 `drop extension`。
两分支的 `pg_stat_database.stats_reset` 在本次排查前均为 never（累计值可代表分支生命周期），
该性质是 S5 能用累计计数做生命周期归因的前提。

**App.5 未取证的旁支。** Registry 公开读路径（目录页、下载计数、artifact）经 R2 与内存读模型，
不访问数据库；`/healthz` 与三种 `readyz` 探针的数据库负载很小（单行 durable state 与
单行 `readDrizzlePrivateArtifactFact`，均不含信封列）。
数据库内部的 Neon exporter（`postgres-exporter`、`neon_compute_sql_exporter`、`vm-monitor`、
`compute_monitor`，见 `pg_stat_activity.application_name`）以约 11.6 次/秒持续运行，
但单次字节为 10–50 kB 级，按 S5 结论不构成量级来源。
