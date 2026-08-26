---
feature: workshop-immediate-cleanup-rebaseline
status: in-progress
updated: 2026-08-26
branch: preview-cf
commits: pending
---

# Workshop Immediate Cleanup Rebaseline

## [S1] Outcome

Workshop 的上传、规范化、挂载与清理改成一个 current-only、短生命周期、Queue 驱动的最终契约：

- 不支持用户跨小时恢复旧 upload intent。单次最多 10 MiB 的上传从 intent 创建起最多运行 3 分钟；
  超时、取消或失败后不能继续使用旧 intent。
- 浏览器不再直接持有 R2 presigned PUT grant。Workshop Route Handler 在 3 分钟 deadline 内完成认证、
  `Content-Length` / MIME / declared bytes 校验和有界 body 读取，完整接收字节后才允许 server-owned R2
  写入。这样在 deadline 后没有浏览器能够新发起或恢复 Raw 写入。
- Raw 声明字节只覆盖仍可能存在的 quarantine 对象；服务端写入已经结束后，targeted expiry cleanup 立即
  DELETE，再以 HEAD 确认不存在，随后原子释放 Raw reservation。不得再用 intent TTL 或固定轮询窗口
  代替 provider completion 与物理不存在证据。
- normalization 的 8 MiB 峰值 headroom 只覆盖一次正在进行的规范化。创建 canonical plan 时已知精确
  `byteLength`，同一事务把 8 MiB 峰值转换为 exact object allocation；取消或确定性失败立即释放仍存在的
  headroom。可能晚到的 doomed canonical 对象继续由 planned → abandoning → abandoned GC、3 分钟静默期、
  30 分钟 reconciliation 和 DELETE + HEAD 负责，其精确字节在最终物理核对完成前继续计量。
- ready/attached 成功路径将 8 MiB headroom 转为真实 canonical byte allocation；Raw 删除确认后立即释放
  剩余 Raw reservation。所有额度投影仍由 profile ledger 与数据库 deferred validator 证明。
- active canonical private object 首次变成零引用时，同一事务立即写 `asset_gc` Outbox，不再等待 24 小时；
  Queue consumer 仍重新检查引用、环境、quota settlement、lease 和对象身份后才 DELETE + HEAD。
- Publication cleanup 的正常 continuation、Workflow 等待、领域 retry-at 和 lease-held 不再调用
  `message.retry()` 消耗失败预算，而是 send 一条同一 current V1 payload 的新消息并 ack 当前消息；
  `continue` 立即发送，Workflow 每 60 秒检查一次，数据库权威时间继续决定其他 delay。只有真正的 consumer、
  provider、settlement 或 self-send 失败使用 Queue retry / DLQ。
- 两小时 Cron 保留为三条 committed Outbox 的 reconciliation、overdue observation 与 Registry maintenance
  兜底；它不扫描领域表、不执行 Asset/Publication cleanup，也不决定正常路径时延。

## [S2] Bounded upload and Raw authority

### 三分钟 server-owned upload

- `begin` 继续在一个数据库事务中校验作者能力、锁 profile usage、创建 current intent、预留
  `declaredByteLength + 8 MiB` 并写初始 `asset_expiry` Outbox。它返回 intent ID、固定 3 分钟 deadline、
  公开大小/MIME 限制和同源 upload endpoint；不返回 provider token、R2 URL、callback secret 或可恢复 grant。
- upload endpoint 以动态 intent ID 和当前登录身份授权，拒绝 query、multipart、chunked/未知长度、长度不符、
  MIME 不符、deadline 已过及非 `reserved` replay。它用一个有界 reader 同时限制 10 MiB、declared bytes 和
  剩余 deadline；超限时取消 reader，且在完整 body 通过前不调用 Blob provider。
- 客户端 XHR/fetch 使用绝对 3 分钟 timeout、同源 credentials 和现有 progress 回调。失败后 best-effort
  cancel；成功响应已经包含服务端持久化的 uploaded authority，不再有独立 callback 或 callback-uncertain
  分支。
- R2 write 只由该 handler 发起并完整 await；不得把一个超时 race 后仍可能在后台完成的 write 当作失败。
  写成功后同一请求持久化 uploaded metadata。若 write 已成功而数据库 acknowledgement 不确定，intent 的
  targeted expiry authority 通过 HEAD 读取同一 server-owned pathname 并收敛；重复 upload 不允许覆盖
  已有对象。
- 当前 provider 没有公开的“presigned PUT 开始后最长还能写多久”保证，因此本契约不再保留 presigned PUT，
  也不虚构固定 Raw horizon。Raw 可结算条件是 server-owned write 已不再进行，且 DELETE + HEAD 已证明对象
  不存在；3 分钟是用户请求 admission/deadline，不是一个伪造的 provider retention TTL。

### 精确唤醒与结算

- `asset_expiry` Outbox 的正常首次 `availableAt` 是 intent deadline。取消、上传完成、规范化完成或失败等把
  cleanup due time 提前的事务，必须原子创建或提前同一 aggregate 的 pending Outbox；不能只改
  `cleanupNextAttemptAt` 而让已经 delayed 的 Queue message继续睡眠。
- Outbox 继续以 topic + aggregate current authority 去重，但应提供 owner-specific “schedule at or before”
  操作；不新增通用 scheduler、第二张 task 表、消息版本或 Queue cancellation 协议。
- expiry consumer 每次只按 intent ID 读当前权威：未到 deadline/仍有有效 server-owned 操作才返回
  `not_due`；一旦可清理便执行一次 DELETE + HEAD。成功后同一事务写 Raw deleted/reconciled fact、清零
  Raw reservation、更新 profile usage 并 ack；provider 失败才按数据库 backoff 再发。
- `rawDeletedAt` 表示实际确认不存在的时间，不能继续被迫等于五小时 settlement 时间；正常成功不得靠每小时
  重复 DELETE + HEAD 增加 attempt count。

## [S3] Immediate headroom and canonical GC

- `reservedBytes` / profile reservation 的最终约束要明确区分 Raw 声明字节和 8 MiB normalization
  headroom 的生命周期，即使继续用一个求和字段，也不得再从状态组合反推出五小时或 24 小时 retention。
  `planNormalizedImage` 首次冻结 exact `byteLength` 时，在同一事务从 intent/profile reservation 扣除完整
  8 MiB，并将 exact bytes 计入 object-owned `unpublishedPrivateBlobBytes`；幂等重放不得重复转账。
- cancel 可处理尚未完成 upload 的 `reserved` intent；terminal normalization failure 可处理
  `processing` intent。两者都在稳定 package → usage → intent → permit → private-object 锁序中精确释放尚未
  转换的 8 MiB 一次，并立即调度 Raw expiry。已有 plan 时 headroom 已经转换为 exact object allocation；
  failed object 只能进入 abandoning GC，不能再被挂载或激活，最终 reconciliation 精确释放 object bytes。
- normalization 成功只激活已经按 exact bytes 计量的 canonical object，并立即为初始零引用对象调度 GC；
  finalize 不再二次移动同一份额度。
- active object 的最后一个 Draft/Submission 引用消失时，既有 allocation trigger 继续立即释放 logical
  quota；producer 在同一事务写 `availableAt = unreferencedAt` 的 `asset_gc` Outbox。旧消息与重新挂载竞态
  继续靠 row lock、reference count、state CAS 和 fail-closed attach 解决，不增加撤回消息机制。
- 删除 24 小时 active-orphan grace 及数据库 `pending_delete_at >= unreferenced_at + 24 hours` 约束。
  planned/abandoning/abandoned 的 3 分钟 quiescence、30 分钟 late-write reconciliation、5 分钟 delete lease、
  provider backoff、exact-object identity、DELETE + HEAD 与 at-least-once 幂等保持不变。

## [S4] Publication Queue continuation

- Publication service 只拥有 workflow terminal 判定、batch/item authority、lease/fence、provider verification
  与数据库 `nextAttemptAt`；删除固定 2 小时 polling policy，`workflow_wait` 不再携带一个伪造的领域 due time。
- Cloudflare delivery adapter 拥有 60 秒 Workflow poll。对 `continue`、`workflow_wait`、`not_due`、
  `retryable`、`lease_held`，它复用已有 exact topic sender，先 send 新消息、成功后 ack 当前消息。send 成功但
  ack 前中断允许产生重复 delivery，既有 batch ID、CAS、lease/fence 和 terminal readback 必须证明安全。
- self-send 失败时不 ack 当前消息，转入现有 60 秒 Queue retry；服务抛错、provider/settlement 不确定和 poison
  message 也只使用失败 retry。`max_retries` / DLQ 因而只代表真实失败预算，不再代表正常 Workflow 生命周期。
- 管理投影与 overdue 观察同步采用新 continuation 语义，不再显示或等待两小时 planned-at；管理员 reprocess
  继续是经过权限、审计和 pending-Outbox 排他的显式恢复入口。

## [S5] Current-data in-place rebaseline

- Workshop pre-launch contract 采用一个追加、journaled、可原子应用的 current-only rebaseline migration；
  已应用 baseline/integrity migration 的字节与 hash 不修改。运行时代码、schema、trigger、migration、snapshot、
  fixtures 和 reader 一次性只支持最终形状，不保留旧字段别名、旧 TTL reader、dual write 或分阶段兼容。
- migration 在事务中重算所有非终态 upload intent 的 3 分钟 deadline、Raw/headroom reservation、cleanup due
  time和 profile ledger；对取消/failed intent 立即移除 8 MiB，对已确认 Raw 不存在的 terminal intent 结算
  Raw，对仍需 provider DELETE + HEAD 的行保留精确 Raw bytes。
- 所有受 5 小时/24 小时/2 小时门限影响且尚未完成的 aggregate 必须拥有立即或准确 due 的 current Outbox。
  migration 只写 durable DB authority，不伪造 Queue send 成功；后续 request-side publisher 或保留的 Cron
  reconciliation 负责交接。
- active 零引用 object 的 GC due 改为 `unreferencedAt`；planned/abandoning/abandoned 按 3 分钟/30 分钟真实
  安全边界重算。Publication waiting batch 保留 durable状态但不写两小时 due authority。
- 本轮只生成并在本地临时 PostgreSQL/PGlite 验证 migration 与 second-apply/idempotence。Preview 的 migration
  apply、Worker/Queue 部署和对现有 R2 对象的任何清理均需要用户另行、固定目标授权。

## [S6] Remove migrated dead surfaces and preserve one fallback

- 删除已经永久返回 410 的 Asset maintenance 与 Publication cleanup Route Handler、contracts、runtime handler、
  Preview relay、provider re-export、route tests 和 build-trace obligation；若 consumer-cache route 没有当前生产
  caller，同样删除其 retired route/helper。Registry maintenance 的真实入口、认证与 relay 保留。
- 删除仅服务旧 direct-Cron batch 的 batch-size/max-batches/duration/result envelopes、transport tombstone helper、
  broad maintenance exports 和陈旧 source closure。不得留下名称变窄但仍 re-export 同一死能力的 barrel。
- 用仓库现有配置/validator 的一个窄 declarative cleanup topology 作为本地 authority，验证每个环境一条
  `10 */2 * * *` reconciliation Cron、三条 Queue/DLQ、binding、batch/timeout/retry/concurrency 与 14 天
  retention；远程 rebaseline/readback 复用该常量，不新建部署框架。
- 更新当前架构、运行手册与 ADR 状态，明确正常 producer 是 transaction → Outbox → post-commit immediate
  publish，Cron 只补发 committed pending Outbox 和告警。历史 delivered spec 保留为历史证据，但用明确注记
  指向本 current-only rebaseline，不把旧 5h/24h/2h 重新描述为当前契约。

## [S7] Verification and delivery boundary

- 先补行为回归，再实现 current-only final shape。定向覆盖：3 分钟 bounded upload、oversize/unknown length/
  timeout、无 provider grant/callback、Outbox due-time advance、取消/失败 headroom 立即释放、Raw DELETE + HEAD
  后结算、late canonical 3m/30m、零引用 immediate GC 与 reattach/GC 竞态、Publication send-then-ack 与
  self-send failure、Cron 只 reconciliation、dead routes 消失、migration data transform 和 ledger validator。
- 运行定向 Vitest/PGlite/PostgreSQL migration checks、Workshop typecheck/lint/database/module-boundary checks、
  root `pnpm check`、Cloudflare build 与 Vercel build。没有运行浏览器/真实 provider 的地方必须如实记录。
- 所有检查结束后由 fresh reviewer 独立审查规格符合性、数据/配额正确性、Queue at-least-once 行为、删除安全、
  route/import closure、current-data migration，以及是否出现新 scheduler/状态机/兼容层或不必要复杂度；修完所有
  blocking/critical/high 和实质 correctness finding 后才标记 delivered。
- 本地可以编辑、测试和提交；禁止 push、Preview/Production rebaseline、部署、远端 Queue/R2/DB/Registry 写入或
  清理，除非用户另行明确授权。

## [S8] Out of scope

- 不改变 10 MiB Raw、8 MiB normalized、40 MP、4096 edge、lossless static WebP、LQIP 或 128 MiB 账号额度。
- 不删除 Workflow terminal safety、对象 identity/hash/ETag 验证、数据库 transaction/CAS/lease/fence、
  at-least-once 幂等、provider failure backoff、DLQ、DELETE + HEAD 或两小时 reconciliation Cron。
- 不增加 multipart、Durable Object、Workflow event subscription、第二张 continuation Outbox、Queue message V2、
  generic scheduler、兼容 adapter、feature flag、dual read/write 或历史数据 reader。
- 不执行任何远端操作、部署、push 或真实浏览器/provider smoke。

## Tasks

- [ ] T1: 固化 bounded upload final contract — acceptance: begin 只返回 current intent/deadline；同源 upload endpoint 在 3 分钟内有界读取 exact body 后才 server-write，客户端超时/失败取消，仓库中不存在 R2 client grant、callback 或恢复旧 intent 的生产闭包（covers: S1, S2）
- [ ] T2: 重构 Asset reservation 与 targeted wakeup — acceptance: 状态事务精确区分 Raw/headroom，取消/terminal normalization failure 即时释放 8 MiB，所有 due-time 前移都原子 schedule-at-or-before expiry Outbox，Raw 在一次 DELETE + HEAD 成功后即时结算且 ledger validator 一致（covers: S1-S3; depends: T1）
- [ ] T3: 删除 active-object 24h grace — acceptance: normalize/replacement/asset delete/package delete 都为首次零引用写 immediate GC handoff，consumer/DB 立即可 claim；reattach 竞态 fail safe，3m/30m canonical late-write 边界完整保留（covers: S1, S3）
- [ ] T4: 现代化 Publication continuation — acceptance: 所有正常 continuation 均 send 新消息再 ack，Workflow 60 秒 poll，只有真实失败调用 retry/DLQ；管理投影与测试不再含 2 小时领域 cadence（covers: S1, S4）
- [ ] T5: 追加 current-data rebaseline — acceptance: 一个 journaled migration 原子转换已有 intent/object/outbox/usage authority，旧 migration hash 不变，runtime 无兼容分支，本地 apply/second apply/ledger validation 通过（covers: S5; depends: T2, T3, T4）
- [ ] T6: 删除 Cron→Queue 死表面并收敛部署契约 — acceptance: retired Asset/Publication/无 caller consumer-cache HTTP closure 和 trace obligation 删除；当前 docs 只描述 Queue 正常路径与 Cron fallback；本地 validator 精确验证 Cron、六 Queue/DLQ、consumer 和 retention（covers: S6）
- [ ] T7: 完成本地全门禁和独立审查 — acceptance: S7 列出的聚焦与全量检查通过，fresh reviewer 确认无未解决 correctness/security/data-integrity/overdesign finding，规格记录 reviewed range、最终 commits 和未执行的远程边界（covers: S7; depends: T1-T6）
