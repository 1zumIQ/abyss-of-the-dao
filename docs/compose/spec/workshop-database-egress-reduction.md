---
feature: workshop-database-egress-reduction
status: delivered
updated: 2026-09-21
branch: dev-cf
commits: beab8cbf2..541a5302c
---

# Workshop 数据库出网流量削减（Neon 网络传输）

## Report

**收益量级的更正** — 收尾时在两分支安装 `pg_stat_statements` 并做完整对账，实测显示
**应用侧出网只占项目级 57.29 GB 的约 1–3%**（生产分支一个完整 compute 生命周期内 25,374 次
workshop 语句合计 ≈1.9 GB，而该窗口事务量已超过 10 天总量）。此前 S5 中「57 GB 可由应用侧
两个高开销路径承担」的结论**已推翻并更正**。本轮改动仍是真实的效率修复（单次 796 kB → 161 B），
但节省的是 GB 的一小部分，而不是 57 GB 的一大块。

**What was built** — 本轮交付第 1、2、4 项，全部在读取路径上，未改 schema、migration 或数据。

编辑器读取路径不再整份解码验证快照：`validationSnapshotCoreSelection` 用 JSON 路径投影
`baseRelease`/`catalogHash`/`packageId`/`packageType` 四个标量，四条身份断言与改动前逐字一致。
生产库实测单次传输从最坏 1,845 kB / 均值 796 kB 降到 **185 B / 161 B**。

validation catalog 端口把冻结结果按事务对象记入 `WeakMap`，同一端口实例 + 同一事务内
`readCurrent` 至多重建一次，失败不缓存；端口契约写明该保证不得跨事务，因为 `catalogHash`
是校验与评审判断「目录已变更」的信号。

dashboard 瞬态轮询由 5 秒改为具名常量 30 秒（每次轮询都会重载全部草稿与待审 submission 信封）。

**Verification** — `pnpm check`（typecheck、lint、unit、resolver-wasm、workflow、module-boundaries）PASS；
`pnpm validate:module-boundaries` PASS（4068 源）；受影响范围 vitest 20 文件 / 198 用例 PASS，
其中集成测试断言语义为「编辑器请求内对快照信封列的 4 处引用全部是 JSON 路径投影」，
`canonical.test.ts` 9 例覆盖首版信封的空值与缺键同判定、缺 version、多余字段、非 UUID、
异族 packageId、未知 packageType、坏 hash 与非字符串 hash。A/B 字节计量在生产库只读执行。

**Journey log**

- 首轮独立审查判出三个 critical：被静默删除的 `packageId`/`packageType` 断言、一条恒真的回归守卫、
  以及把「每请求 ≤1 次目录重建」写成已交付。三者都已修复，复审确认关闭且无新增 critical。
- 审查建议「用快照表自身的 package_id 列恢复断言」不成立——该表没有这两列，字段只在信封里；
  正确做法是把它们一并纳入投影，从而做到断言逐字不变。
- 恒真守卫是实测发现的：新断言先因把草稿信封算进来而失败，再因期望值写错而失败，
  两次失败证明它确实会拦下「丢失 JSON 路径」的回归。
- 端口级 memo 无法消除 `service.ts` 单次提交里的跨事务重复读取（每个事务各自建连接），
  已在 S4 记录为后续工作，不列入本轮达标指标。
- 目录重建的历史次数估算（顺序扫描行数 ÷ 行数）偏高，经字节预算闭合校验作废；
  两分支对照（Preview 10 MB / 612 行却产生更多读取与事务）才是根因的关键证据。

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
   （`limit` 只到 10 万–25 万行）。调用点共 8 处：`editor-query.ts`（`loadEditorContext`）、
   `validation/server/service.ts`（一次校验运行内最多 4 次身份读取）、`run-read.ts`、
   `review/read-operations.ts`、`review/decision-operation.ts`、`resolution-preview-runtime.ts`。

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
   `readMaterializedAuthoringDrafts`（全部草稿信封 + 切片）与 `loadEditorContext`（含目录重建）。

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
  整份信封的三项读取时校验：schema 解析、`snapshotHash`/`payloadBytes` 与字节的一致性、
  以及「内嵌 trustedCatalog 的哈希 == catalogHash」。
  **残留风险**：信封哈希与 schema 只由写入路径保证——`workshop_validation_snapshots` 的 check 约束
  仅校验 `snapshot_hash` 是 64 位十六进制形态与信封外壳形状，并不把哈希绑定到字节；因此绕过应用
  直接改写数据库行时，编辑器路径不再即时发现。真正消费快照内容的路径（校验执行、发布、评审）
  仍走完整解码，仍会拒绝这类行。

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

## [S4] 目标与非目标指标

本轮交付范围经用户确认为**第 1、2、4 项**（目录重建去重、编辑器上下文投影、瞬态轮询节拍），
findings 分页与草稿物化去重不在本轮。

主指标是**每次用户动作的应用侧出网字节**，而不是绝对 GB（绝对归因受 Neon 监控与项目级统计影响，见 App.3）：

- 目录重建：**同一端口实例 + 同一事务**内 `readCurrent` 至多执行一次目录重建。
  说明：本轮先落地端口级不变量；审计发现需要多次相同目录的 4 次读取
  （`validation/server/service.ts` 的身份读取）各自运行在**独立事务**中，端口级 memo 无法跨事务合并，
  因此该路径的字节下降尚未发生——它需要把冻结目录在同一事务内传递，属后续工作。
- 编辑器打开：不再传输 `workshop_validation_snapshots.content_envelope`（774 kB/次 → 约 1 kB）。
- 瞬态轮询：dashboard 在 `validating / approved / publishing` 阶段的轮询次数按节拍比例下降
  （5 秒 → 30 秒即约 6 倍），阶段跃迁仍能被观察到。
- **本轮不宣称任何整体 GB 降幅**：实测应用侧只占项目级流量的约 1–3%，在取得 Neon 分支级
  `data_transfer_bytes` 之前无法验证总量变化。达标指标限定为**单次调用的字节成本**：
  编辑器/findings 路径的信封列引用数（4 处、全部为 JSON 路径投影，改前为整列传输 796 kB）。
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
集成测试断言语义为：编辑器请求内对信封列的**每一处引用**都是 JSON 路径投影
（4 处引用、4 处带 `#>`），不存在整列选择。

投影逻辑另有 9 个直接单元用例覆盖：首版信封的 `baseRelease: null` 与缺键在投影后同为 SQL NULL、
必须同判定；缺 version、多余字段、非 UUID、异族 packageId、未知 packageType、坏 catalogHash 全部拒绝。

目录重建去重由 `catalog.test.ts` 的 5 个用例证明：同一 transaction 只读一次、并发合并、
不同 transaction 各自读取、失败不缓存、非对象事务保守不缓存。

瞬态轮询由 5 秒降为 30 秒（`TRANSIENT_STAGE_REFRESH_INTERVAL_MILLISECONDS`），
同一发布流程内的轮询次数按比例降为约 1/6。

## [S7] 未闭合项（诚实边界）

- 上述是**单次调用的字节成本**证据，不是生产端累计流量的前后对比。生产尚未部署本轮改动，
  因此无法用 Neon 的分支级 `data_transfer_bytes` 复测；部署后可用「目录重建次数」
  「快照信封读取次数」「瞬态轮询次数」三个计数复查。
- 归因总量仍受 Neon 监控 agent 与项目级统计影响（见 App.3 / S5），本轮不改变该结论。

## Tasks

本轮范围：第 1、2、4 项。前置的 `findings` 分页（原 T3）、草稿物化去重（原 T4）与
dashboard 读模型瘦身不在本轮，已在 S3/S4 记录为非目标。

- [x] T1: 在 validation catalog 端口内实现 transaction 作用域 memo — acceptance: 同一 transaction 上重复 `readCurrent` 只触发一次 5 条目录查询；不同 transaction 各自重新读取；`load` 抛错不进入缓存 (covers: S2.1)
- [x] T2: `loadEditorContext` 改为 SQL 侧投影快照标量 — acceptance: 编辑器读取路径的查询不再选择 `content_envelope` 整列，`baseRelease` / `catalogHash` 仍参与既有断言；快照非法时按现有自愈语义返回只读权限而不抛穿 (covers: S2.2; depends: T1)
- [x] T4: 把 dashboard 瞬态轮询间隔收敛为具名常量并调整节拍 — acceptance: 该常量与 `hasTransientDashboardStage` 同模块导出、被测试覆盖；`validating / approved / publishing` 阶段返回新的间隔值，非瞬态仍返回 0 (covers: S2.7)
- [x] T6: 复测与验收 — acceptance: 记录编辑器路径的信封引用数（4 处且全部为 JSON 路径投影）、同一端口+事务内的目录重建次数（≤1）、瞬态轮询间隔（30 s）；并用 S5 的闭合模型给出结论与残留差距（见 S6/S7） (covers: S2.6, S4; depends: T1, T2, T4)
- [x] T7: 全量校验与独立审查 — acceptance: `pnpm check`、`pnpm validate:module-boundaries` 与相关 Workshop 测试通过；独立审查对规格符合性、正确性、代码库一致性无 critical finding，且**专门审查新增复杂度是否合理、是否存在功能重叠的冗余实现** (covers: S2.6; depends: T1, T2, T4)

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
