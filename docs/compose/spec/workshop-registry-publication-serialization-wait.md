---
feature: workshop-registry-publication-serialization-wait
status: delivered
updated: 2026-08-30
branch: codex/ui
commits: 5468b934b1cce0117627ffb7c1d0d2dae1312a5f..c9005805710bcc5bddc9c44a59fd37afad5d475c
---

# Workshop Registry Publication Serialization Wait

## Report

- Registry writer contention 已从普通三次 transient retry 预算中分离；Release publish 与 failure
  reconciliation 都返回同一个有界 `waiting` 结果，并由 Cloudflare Workflow / 历史 WDK adapter 使用
  Provider 原生 durable sleep 后重新观察当前 FIFO head。
- 每次 Release claim 前会在同一数据库事务中续租 exact Publication execution fence、读取 statement
  timestamp，再调用既有 `claimNextRequest`。active writer 按真实 lease 剩余时间加一秒余量等待，最长
  六十秒；pending head 使用六十秒有界观察，不产生热轮询。
- 严格 FIFO、Registry request fence、post-CAS recovery 与 metadata `release_workflow` 阻塞协议保持原有
  owner；没有新增数据库状态、Queue、Cron、repair、直接状态写或第二套队列状态机。
- 已发布的 Registry publish durable output 与 failure-record result 从 V1 演进为当前 V2 writer；reader
  继续接受 shipped V1 并归一化到当前结果，未知未来版本失败关闭，不做 alias、dual write 或历史重写。
- 最终实现提交的 pre-commit 完整门禁 28/28 tasks 通过，其中 Workshop unit 为 524 个文件、4,076 个
  测试，WDK Workflow 为 9 个测试，Cloudflare Workflow 为 36 个测试；typecheck、lint 与生产模块边界
  检查同时通过。当前 HEAD 的 Workshop Cloudflare build、`db:check`、`db:verify-rebaseline` 也全部通过，
  数据库二次应用数为 0。
- fresh reviewer 对需求/规格、竞态/fence/FIFO、V1→V2 生命周期与测试、复杂度比例四个维度全部给出
  PASS，并独立重跑 10 个文件、137 个聚焦测试及 `git diff --check`；无 critical/high/medium finding，
  明确认定 `waiting + durable sleep` 是最小合理复用原语，没有形成第二状态机或重复调度框架。
- 未执行 push、部署或远端数据写；真实 Cloudflare crash/resume 与 Neon/R2/metadata Queue 多 package 并发
  仍属于部署后验证边界，不由本次本地交付宣称证明。

## [S1] Problem

Release Publication Workflow 与 Registry metadata consumer 共享同一个持久 Registry request ledger、
严格 FIFO head 和单写者 lease。多个 package 同时发布时，后到的 Release request 正常收到
`REGISTRY_PUBLICATION_QUEUE_BUSY`，但 Cloudflare Workflow 当前把它当成普通基础设施失败，只在约六秒内
以固定一秒间隔执行三次重试。重试耗尽后 Workflow 转入 failure recorder；failure recorder 又通过同一
短窗口竞争 Registry writer，仍被阻塞时整个 Workflow errored，未决 Release request 可能永久留在 FIFO
队首。后续人工重试还必须等待 Publication execution lease 与 Registry request lease，用户最终看到
`PUBLICATION_EXECUTION_LEASE_EXPIRED` 并被迫手工恢复一个本应自动串行完成的发布。

该状态不是对象发布、CAS 或业务事实失败，而是已有单写者协议的正常排队。修复必须让等待持续到既有
ledger 允许该 Release 获得队首所有权，同时保留所有 execution/request fence、失败 lineage、
post-CAS recovery 和 metadata consumer 隔离。

## [S2] Durable queue-turn wait

- `REGISTRY_PUBLICATION_QUEUE_BUSY` 仍由 Registry publication service 在既有 `claimNextRequest` 结果上
  判定，但不再消耗普通 transient failure 的三次预算。Registry publish step output 与 failure-record
  result 各自写入 V2 `waiting` 结果，携带下一次观察所需的有界毫秒数；reader 同时验证并归一化已经
  shipped、可能由 in-flight Workflow 恢复的 V1 completed/failed/recorded/recovered 结果。Cloudflare 使用
  `WorkflowStep.sleep`，历史 WDK adapter 使用 `workflow.sleep`，等待本身由 Provider 持久化且不占用
  运行资源；不原地改变 shipped V1 的判别集合。
- 若 FIFO head 正被 writer 持有，等待时间取“Registry lease 剩余时间加一秒边界余量”与六十秒观察间隔
  的较小值；这样不会睡过失效 lease，也能在 writer 正常提前完成后有界观察到空闲。若队首仍是尚未领取
  的 pending request、没有 lease 时间，则使用同一六十秒持久观察间隔。每次观察都重新读取权威 ledger，
  不把先前延迟当作新的事实源。
- 每次 Release claim 或 failure reconciliation claim 前，在同一数据库事务内先通过既有
  `WorkshopPublicationPersistence.renewLease` 和原 execution fence 续租 Publication execution、读取权威
  statement timestamp，再调用既有 `claimNextRequest`。该顺序保持 package/publication → Registry 的现有
  锁顺序；busy 观察连同续租正常提交，失效、被接管或不匹配的 fence 继续失败关闭，不能因等待获得额外
  写权限。
- 普通 provider、数据库、R2、projection 或 CAS transient failure 继续使用现有最多三次重试与
  `retryAfterMs`；只有明确的 Registry queue-turn contention 是无该短预算的正常等待。等待结果不写入
  Publication failure、不改变 request status，也不形成用户可见失败。

## [S3] Failure reconciliation must also wait

`publish_registry_snapshot` 在普通失败重试耗尽后仍沿现有 Registry-owned failure recorder 协调指针与
ledger。若 recorder 暂时拿不到 writer，它返回与正常 publish 相同的 `waiting` 结果，Workflow durable
sleep 后重做同一个 recorder operation，而不是让 Provider retry exhaustion 终止协调。

获得队首后，recorder 仍只能执行现有两种结果：若 ready snapshot 已切换 pointer，则通过
post-CAS recovery 原子完成 Release；否则在原 execution/request fence 下原子写入 Publication failure 与
Registry pre-CAS failure。不得直接清除 claim、改 request status、跳过 pointer readback，或创建另一条
reconciliation request。等待期间原始失败事实保持冻结，不能被 queue contention 覆盖成新的业务失败。

## [S4] FIFO and metadata isolation

FIFO 顺序继续只由 `queueOrdinal`、Registry writer lock 与 `claimNextRequest` 决定。Release Workflow 只能
领取自己已 prepare 的 exact request；后到 Release 不能越过更早 pending/running head。metadata drainer
遇到任意未决 `release_published` head 继续返回 blocked 并按现有 Queue retry 重新调度，不能 claim、失败、
确认或绕过该 Release。Release 完成或失败后，既有 ledger terminal transition 自然释放队首，下一次
Workflow/metadata wake 再认领新的 head。

不新增数据库列、表、migration、Queue lane、Queue message、Cron 扫描、后台 repair、HTTP route、
状态 alias、与排队相关的历史 reader 或第二套 retry 状态。唯一保留的 shipped V1 durable output reader
属于发布后 schema 演进要求；Workflow 的 wait event 只是 Provider 已有 durable scheduling，Neon ledger
仍是排队、lease、failure 与终态的唯一业务权威。

## [S5] Regression and verification boundary

- Registry service 回归证明 active writer 的 delay 由当前 lease 和观察上限计算，pending head 使用有界观察
  间隔；每次 publish/failure reconciliation claim 先续租 exact Publication fence，之后仍通过既有 FIFO
  claim，失效 fence 不可推进 Registry。
- Cloudflare Workflow 回归让 publish 连续超过三次收到 queue busy 后再成功，证明 durable sleep 次数不受
  transient retry limit 截断；另一条回归让 failure recorder 连续超过三次 busy 后完成原子失败记录，证明
  Release 不会因 recorder 竞争永久停在队首。普通 transient failure 仍恰好在三次重试后进入既有失败路径。
- 历史 WDK adapter 覆盖同一 V2 waiting codec、V1 durable output 恢复、sleep 与恢复行为；Registry
  persistence/metadata consumer 测试继续证明 release head 严格阻塞 metadata，且 lease 到期前不能由
  其它 token 接管。
- 运行 focused domain/service/Workflow/Cloudflare Worker tests、Workshop typecheck/lint、数据库与
  module-boundary checks，以及适用 Cloudflare build。全部验证结束后再由 fresh reviewer 分别审查规格
  符合性、正确性、代码库一致性与复杂度；任何第二状态机、重复 retry framework、无界热轮询、绕 fence
  状态写或 metadata 越过 Release 都是 critical finding。

## [S6] Out of Scope

- 除 Registry publish step output 与 failure-record result 按发布后规则从 V1 演进到 V2 外，不改变十分钟
  Registry claim lease、十五分钟 Publication execution lease、现有 failure code、Registry wire schema、
  request/snapshot/head/CAS protocol 或人工 retry gate；不修改或删除 shipped V1 reader。
- 不用 metadata Queue 执行或唤醒 Release，不增加 Publication Queue、Cron resurrection 或通用调度框架。
- 不直接修改本地或远端数据库状态，不 rebaseline Neon/R2，不部署 Preview/Production，不 push。
- 不保证 Provider 本身永久可用；非 queue contention 的基础设施失败仍遵守现有有界 retry 和安全失败。

## Tasks

- [x] T1: 建立串行等待回归 — acceptance: Cloudflare publish 与 failure recorder 各自在连续超过三次
  `REGISTRY_PUBLICATION_QUEUE_BUSY` 后继续 durable wait 并最终收敛，旧实现因固定三次 retry 失败；普通
  transient retry exhaustion 行为保持 (covers: S1, S2, S3, S5)
- [x] T2: 收敛 Registry queue-turn contract — acceptance: busy classification 携带由 active lease/pending
  head 计算的有界等待时间；publish 与 recorder 每次 claim 前续租 exact Publication fence，并继续只调用
  既有 FIFO `claimNextRequest`，无直接状态写或新持久状态 (covers: S2, S3, S4; depends: T1)
- [x] T3: 接入两个 Workflow Provider 的 durable sleep — acceptance: 两个持久结果 codec 以 V2 单一
  `waiting` primitive 服务 publish 与 failure recorder、继续读取 shipped V1；Cloudflare/WDK 都在不消耗
  transient retry budget 的情况下重做原 operation，普通失败预算与 terminal recovery 不变
  (covers: S2, S3; depends: T2)
- [x] T4: 证明 FIFO、边界与完整门禁 — acceptance: focused tests、Workshop typecheck/lint、数据库与
  module-boundary checks、适用 Cloudflare build 通过；现有 metadata release-head blocked 测试继续证明
  无越过，未产生 schema/migration/Queue/config drift (covers: S4, S5, S6; depends: T3)
- [x] T5: 完成独立审查与复杂度收敛 — acceptance: fresh reviewer 对规格、正确性、一致性和新增复杂度分别
  给出通过结论，无未解决 critical finding，且确认没有第二状态机、重复调度框架或可删除 pass-through
  (covers: S5, S6; depends: T4)
