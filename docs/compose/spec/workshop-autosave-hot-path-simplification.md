---
feature: workshop-autosave-hot-path-simplification
status: delivered
updated: 2026-08-25
branch: dev-cf
commits: b57c6656880018c8267b8836d1c32ce2119254ff..606c0df898c8b71994c71433c26a25c0b5c9a343
---

# Workshop 自动保存热路径精简

## Report

**What was built** — 保留现有 base + slices、锁顺序、全局 revision CAS、父行完整 hash/bytes、
同步 quota 和数据库 invariants；删除无 Route consumer 的 whole-Draft `saveDraft` seam。真实
authoring/image mutation 现在声明现有 slice address footprint，写路径只编码并 upsert 声明 slices，
同时继续做一次最终完整 Draft Schema 与 canonical/hash。

领域 reducer 改为 readonly input 上的 immutable copy-on-write，删除重复完整 Schema 和整份
`structuredClone`；section size 只路由可能变化的 README/style/entry；payload bytes 不变时不写
quota allocation/profile usage。相同 7,866,047-byte PGlite fixture 下，README request p50/p95 从
247.84/267.71 ms 降到 161.09/163.59 ms，entry 从 253.21/263.26 ms 降到
167.26/183.30 ms；完整 materialize 与 canonical/hash 仍保留，因此没有宣称变成
`O(变化 slice)`，本地同进程结果也不作为生产网络 SLO。

**Verification** —

- `pnpm --filter @daoyuan/workshop profile:authoring-autosave` — PASS；修改前后均预热 2 次、
  README/entry 各 8 个样本，六类阶段均输出 p50/p95。
- Focused authoring/content/assets/API Vitest — PASS；18 files / 196 tests。
- `pnpm --filter @daoyuan/workshop typecheck` 与 `lint` — PASS；四套 TS config 与 ESLint 全绿。
- Commit affected gate — PASS；337 test files / 2913 tests、workflow 8/8、Cloudflare Workers
  6 files / 18 tests、26 tasks；module boundaries 通过 3456 个 production sources。
- `pnpm --filter @daoyuan/workshop build:cloudflare` — PASS；当前 reviewed Head 本地构建完成。
- Fresh reviewer 审查 `b57c6656880018c8267b8836d1c32ce2119254ff..606c0df898c8b71994c71433c26a25c0b5c9a343`
  — PASS；spec compliance、correctness/data integrity、codebase consistency 均无 critical 或
  actionable finding。

**Journey log** —

- 修改前 profile 证明全 slice planning 约占 49–50 ms，但完整 materialize/hash 仍是保留成本，
  因此没有扩大为存储模型重设计。
- 尝试 deep-readonly 会把只读类型扩散到大量无关 contract；改回浅 readonly + 已审查的
  copy-on-write reducer，符合“不引入 freeze/deep-freeze 框架”的边界。
- 删除 reducer 完整 Schema 后，领域测试暴露 Regex local ID 冲突依赖隐式全量校验；最终只保留
  该窄身份不变量，没有恢复完整 Schema。
- next-version 集成测试暴露一个直接 proposal 同时修改 version/README/assets 却漏报 basic slice；
  footprint 补齐后完整验证通过，证明持久化 reread 是有效的维护门。

## [S1] Problem

Workshop 已通过 base + slices 存储消除了自动保存时整份 JSONB 重写造成的数据库 WAL
放大，但当前应用层写路径仍在一次分区命令中重复处理完整 Draft：锁内完整 materialize 后，
proposal 前后有多份 `structuredClone`，领域 mutation、`applyDraftUpdate` 与 storage codec
重复执行完整 Schema，section-size 校验重新扫描所有 section，slice planner 再遍历并 canonical
比较所有 current/proposed slices；payload bytes 没变时仍更新 quota allocation。

浏览器 Route 实际只暴露分区命令；whole-Draft `saveDraft` 只存在于 domain/server/request/
persistence 泛化面和测试，没有真实 Route consumer。它迫使 persistence 接受任意完整 Draft，
再从完整 current/proposed 状态推断 mutation footprint。

现有 PostgreSQL 17 证据只证明 slice 存储显著降低 WAL，没有量化完整 materialize、proposal、
Schema、canonical/hash、slice planning 与锁持有对真实请求的影响。本次因此不重新设计 Draft
存储，也不设定未经测量的 `O(变化 slice)` 目标；只删除从当前代码可证明的重复工作，并建立
可复现的应用路径测量。完整 canonical hash 仍是父行契约，所以预期热路径仍为
`O(完整 Draft 字节数)`。

## [S2] Design

### [S2.1] 保留现有正确性与存储模型

以下事实保持不变：base + slices 物化语义、全局 `expectedRevision`、当前锁顺序、调用方单事务
原子提交、父行 `contentHash` / `payloadBytes`、同步 quota、完整 Draft 最终 Schema 与 canonical
hash、现有数据库 trigger 与 invariants。读取仍验证 base、每个 slice 和物化后完整 Draft 的
hash/bytes；写入仍先完成所有 ownership、workflow、quota ledger、allocation 与 Draft 行锁，再校验
revision。

不修改数据库表或 migration，不改变 quota 定义、snapshot lineage、slice 删除语义或 mutable
Draft identity，也不执行远端 rebaseline。

### [S2.2] 分区 mutation 显式声明写入 footprint

- 删除没有 Route consumer 的 whole-Draft command、service/request-service/persistence `saveDraft`
  seam 及仅覆盖该 seam 的测试；所有真实浏览器写入继续使用现有分区命令。
- `AuthoringDraftMutation` 与 image proposal 在完整 proposed Draft、identity delta 和 result 之外，
  返回现有 `AuthoringDraftSliceAddressV1` 表示的 `changedSlices`。每个领域 mutation 在 owning
  service 中声明它可能改变的 slice：basic、relations、readme、单个 style、单个 entry、entries
  order、assets；创建/删除 entry 或 asset 同时保留现有 exact identity-delta 校验。
- `applyDraftUpdate` 对地址执行现有 Zod 校验、去重并只读取/编码声明 slices；
  `persistAuthoringDraftSlices` 直接 upsert 已编码 writes，不再接收 base/current/proposed，也不再
  枚举所有地址或 canonical 比较所有 current/proposed slices。父行完整 hash 仍决定整份 Draft
  是否 no-op；若完整 hash 未变，不写父行、slice、quota 或 after-write side effects。
- proposal 是仓库内部、同 checkout 的可信代码。本次不为“proposal 修改未声明区域”新增第二套
  runtime diff/state machine；每一种生产 mutation 以持久化后重新读取的行为回归证明 footprint
  完整，类型与地址校验防止非法/重复声明。

### [S2.3] 每次 proposal 只保留一次必要完整处理

锁内热路径收敛为：持久化 current Draft 按现有完整性规则解码/物化一次 → readonly current Draft
上的不可变领域 mutation → proposed Draft 完整 Schema 一次 → 仅校验 declared changed sections
的大小 → 完整 canonical/hash 一次 → 编码并 upsert declared slices。

- `applyDraftUpdate` 不再为了防御同仓库 callback 对 current、proposal input、base 和 after-write
  input 反复 `structuredClone`。proposal 类型接收 readonly Draft；领域 mutation 必须以
  immutable copy-on-write 返回。物化过程继续通过现有 immutable slice apply 保持 base value
  不被修改，不再预先复制整份 Draft，也不新增 freeze/deep-freeze 框架。
- 领域 reducer 不再对完整 proposed Draft 再做一次 Schema parse；`applyDraftUpdate` 是 mutation
  后完整 Schema 的唯一 owner。storage encoding 复用这次 parse 的结果并直接 canonical 当前
  envelope，不通过会再次 parse data 的通用 codec `encode`。
- section-size 校验按 `changedSlices` 路由到现有 basic/relations/readme/style/entry/assets 局部
  校验；entries-order 等不改变 section bytes 的 mutation 不重复扫描内容。完整 Draft Schema
  仍覆盖所有结构约束。
- 读取侧现有完整 integrity 验证不在本轮改变；本轮目标是消除一次 mutation 内的重复工作，不把
  read model 与 write model 拆成新的 lineage。

### [S2.4] Quota 无变化时不写 allocation

MOD 写入仍用锁定的 profile usage、当前 allocation 与新 `payloadBytes` 计算候选
`unpublishedContentBytes` 并执行同一 quota 上限校验。只有新 `payloadBytes` 与锁定 allocation
不同，才更新 `workshop_unpublished_quota_allocations`；相同时 allocation 与 profile usage 都不写。
数据库 trigger、CAS 条件和事务闭包保持不变。

### [S2.5] 真实应用路径预算

在代码修改前后运行同一个本地、可复现的 authoring 应用路径 profile：使用现有数据库迁移与
真实 request service → domain mutation → Drizzle persistence → `applyDraftUpdate`，构造接近 8 MiB
quota 的 Draft，预热后重复 README 与单 entry 自动保存。诊断结果至少分别记录：

- materialize；
- proposal + proposed Schema；
- canonical + full hash；
- declared slice planning/encoding；
- 从进入可编辑 Draft 锁流程到事务写完的 lock-held duration；
- 完整 request transaction duration。

测量输出报告样本数与 p50/p95，以相同机器、相同 fixture 和相同命令比较修改前后的诊断结果。
该工具是显式本地 profiling，不在普通请求写日志，不访问远端 Provider，也不把当前机器的绝对
毫秒数固化为 CI correctness gate。交付标准是重复完整遍历/clone/slice diff 已删除，且最终结果
记录真实预算；如果精简后预算仍不满足产品需要，后续一次只评估一个架构事实。

### [S2.6] 验证边界

- 领域测试只保留 mutation 可观察结果、identity 与边界错误；不通过 mock call count 或源码文本
  断言实现步骤。
- persistence 集成测试覆盖每种生产 mutation 的 declared footprint，重新读取 Draft 证明目标
  section 持久化且无关 section 未变化；覆盖同 payload bytes 的内容变化不会写 quota allocation、
  payload bytes 变化仍同步 quota、revision conflict/no-op/rollback 等现有数据完整性语义。
- 运行 focused authoring/content/assets suites、Workshop typecheck/lint、module boundaries 和受影响
  build gate。全部验证完成后再由 fresh reviewer 分别检查 spec compliance、correctness 与
  codebase consistency。

## [S3] Out of Scope

- 不把目标改成 `O(变化 slice)`，不删除完整 Draft materialization、最终完整 Schema、canonical
  hash、父行 hash/bytes 或同步 quota。
- 不改数据库表、migration、trigger、base/slice 语义、slice 删除语义、quota 业务定义、snapshot
  lineage 或发布/冻结 identity。
- 不引入 cache、Merkle root、增量字节账本、两阶段事务、普通/结构 mutation 两套持久化框架、
  新 Draft 状态机、兼容 reader、dual write 或远端 rebaseline。
- 不为了 profiling 建立常驻 telemetry 系统或制定未经真实数据支持的生产 SLO。

## Tasks

- [x] T1: 建立修改前应用路径 profile — acceptance: 同一命令经真实 request/domain/Drizzle persistence 路径对近配额 README 与单 entry mutation 输出六类阶段的样本数和 p50/p95，结果记录在 Report；不访问远端且无 CI 毫秒门槛 (covers: S2.5)
- [x] T2: 删除 whole-Draft `saveDraft` 泛化面 — acceptance: domain command、service、request-service、persistence interface/implementation 和仅该 seam tests 移除，真实 Route 与公开分区命令不变 (covers: S2.2)
- [x] T3: 让全部生产 mutation 声明 `changedSlices` 并直接持久化这些 slices — acceptance: authoring 与 image proposal 使用现有 slice-address contract；planner 不再枚举/canonical diff 全部 current/proposed slices；每种 mutation 的持久化 reread 回归通过 (covers: S2.2; depends: T2)
- [x] T4: 收敛 proposed Schema、canonical、clone 与 section-size 工作 — acceptance: mutation 后完整 Schema 和完整 canonical/hash 各一次；proposal 无整份 defensive clone；size 只检查 declared changed sections；读取 integrity 契约不变 (covers: S2.3; depends: T3)
- [x] T5: 跳过 payload bytes 不变的 quota allocation 更新 — acceptance: 同 bytes 内容变化保持 quota allocation/profile usage 不写，bytes 变化仍执行现有 CAS、trigger 与 quota 上限语义 (covers: S2.4)
- [x] T6: 运行修改后 profile 与工程验证 — acceptance: 使用 T1 相同命令/fixture 记录 before/after，focused suites、Workshop typecheck/lint、module boundaries 与受影响 build 全部通过或失败有明确分类 (covers: S2.5, S2.6; depends: T3, T4, T5)
- [x] T7: 完成独立审查与交付记录 — acceptance: reviewer 对全部 acceptance criteria、正确性、数据完整性和代码库一致性无未解决 critical finding；spec 更新 reviewed range、verification 与 journey evidence (covers: S1, S2; depends: T6)
