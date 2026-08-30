---
feature: workshop-immediate-cleanup-rebaseline
status: delivered
updated: 2026-08-27
branch: preview-cf
commits: "c31a3b2ed, 3b3dd2b6d, e5b2b3948; final implementation remains in the local working tree"
---

# Workshop Immediate Cleanup Rebaseline

> 发布状态修订（2026-08-30）：Workshop 已发布。本文的 rebaseline 只记录发布前实施；后续数据库、Queue、Workflow 与持久状态变更遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> 2026-08-29 lineage supersession：本规格交付的 event-driven Asset 运行时行为继续有效；其中把旧行
> 原地改造成终态的第三份 migration、Raw/GC staging 与 `asset-in-place` operator 已由
> [`workshop-database-single-baseline.md`](./workshop-database-single-baseline.md) 吸收到最终
> baseline/integrity 并删除。下文原始验证数字保留为当时证据，不代表当前 journal 或 catalog 身份。

## [S1] Outcome

Workshop 的上传、规范化、挂载和清理收敛为一个 current-only、短生命周期、Queue 驱动的契约：

- 不支持跨小时恢复旧 upload intent。最多 10 MiB 的单次上传从 intent 创建起使用一个绝对 3 分钟 deadline；
  过期、取消或失败后只能重新开始。
- 浏览器不再取得 presigned PUT。现有同源 normalize Route Handler 有界接收 exact binary body，源字节只存在于
  当前 invocation 内存；新协议不创建 Raw/quarantine 对象、grant 或 callback。
- `begin` 预留 declared source bytes 和 8 MiB normalization headroom。完整 body 被 claim 后立即释放 declared
  bytes；plan 前失败或取消立即释放剩余 headroom；plan 时原子把 headroom 换成 canonical object 的 exact bytes。
- `uploadDeadlineAt = createdAt + 3 minutes` 是 upload intent 唯一的业务时间边界；processing lease ID 只做并发
  ownership fence，processing 与 ready 都直接以该 deadline 判断有效性，不再保存或滚动续租第二个 expiry。
- canonical object 的 exact bytes 一直计量到 attach 后的正常持有，或 `DELETE + HEAD(null)` 证明删除后释放。
  active object 失去最后一个 owner/reference 时立即进入 Asset GC，不再等待 24 小时。
- Publication 的正常 continuation 由 Queue self-send 后 ack；真正的 provider/consumer/settlement 失败 retry 当前
  message，并使用现有 retry/DLQ 预算。Workflow poll 固定为 60 秒，不再把两小时写成领域等待时间。
- Cloudflare 继续只有三条业务 Queue：Asset expiry、Asset GC、Publication cleanup。Registry 继续使用既有数据库
  FIFO 和两小时 maintenance，不新增第四条 Queue、Outbox 或第二套状态机。
- 两小时 Cron 只做三条 Outbox 的 reconciliation/overdue observation，并运行既有 Registry maintenance；正常上传、
  publish、GC 和额度释放都不能等待 Cron。

## [S2] Server-owned bounded upload

- `begin` 在一个事务中校验权限、锁 profile usage、创建 `reserved` intent、预留
  `declaredByteLength + 8 MiB`，并写 deadline 对应的 `asset_expiry` Outbox。响应只包含 intent、deadline 和公开
  限制，不包含 provider URL/token、callback secret 或 pathname。
- `/upload-intents/[uploadIntentId]/normalize` 接收同源 binary body。它在读取前校验身份、intent、deadline、
  `Content-Length`、MIME 和 declared length，拒绝 multipart、未知/分块长度、超限、长度或类型不符。
- reader 同时受 10 MiB、declared length 和剩余绝对 deadline 约束。完整 body 到达前不取得 normalization claim，
  不调用 image normalizer 或 Blob provider；断开、超限或超时会取消 reader 并终结本次尝试。
- 完整 body 被 claim 后，在同一事务释放 declared reservation，只保留 8 MiB headroom。随后复用唯一 normalizer、
  canonical plan、既有有界 Blob PUT 和事务内 deadline-fenced finalize；只有在 provider 成功可观测且绝对 deadline 前
  才能返回 ready metadata，客户端随后立即 attach。
- 浏览器使用同一绝对 deadline、same-origin credentials 和现有 progress callback；失败时 best-effort cancel。删除
  generate-token、client PUT、upload callback、callback recovery、第二次空 JSON normalize 和旧 intent resume。
- 3 分钟是产品生命周期，不是 Raw retention horizon。新 runtime 没有 Raw 对象，也不增加 multipart、Durable
  Object、event notification 或后台上传协议。

## [S3] Quota ownership and immediate Asset GC

- intent 状态只有 `reserved -> processing -> ready -> attached` 与 `failed | expired` 终态；删除 `uploaded` 以及所有
  Raw/grant/callback/reconciliation 字段和运行时分支。
- object 状态收敛为 `planned -> active | pending_delete -> deleted`：
  - `planned` 已经持有 exact bytes，但尚未完成 canonical finalize；
  - `active` 可以被短期 ready owner 或真实引用持有；
  - plan 后失败、取消、upload deadline 到期或 active 最后引用消失，都进入同一个
    `pending_delete`；
  - 只有 `DELETE + HEAD(null)` 后进入 `deleted` 并释放 exact bytes。
- 删除 `providerWriteAuthorizedAt`、provider outcome-unknown、`abandoning/abandoned` 和永久复核状态。一个
  server-owned PUT 只在 caller signal 与既有 provider boundary 内有界等待；deadline 前可观测成功才可 finalize，失败或
  超时把 plan 交给统一幂等 GC。底层不可取消的 provider PUT 仍可能更晚完成，这是明确接受的残余风险，不为它引入
  heartbeat、bucket generation、第二状态机或永久占额。
- cancel 和 deadline expiry 共用一个事务 owner。plan 前终结会精确释放尚未转换的 8 MiB；plan 后 intent 不再
  持有 quota，object 进入 `pending_delete`。幂等 replay 不得重复释放或重复转账。
- normalization claim 写入 lease ID 作为当前 invocation 的并发 fence，但它没有独立 TTL：有效性直接截止到 intent 的
  `uploadDeadlineAt`，不得续租或延长。deadline 前 cancel、expiry 和 GC 不得抢先终结当前 owner；deadline 到达时无论
  provider 调用处于何种阶段都不得再 finalize，Queue 可以立即接管。
- normalization 成功后的 `ready` 也只由同一个 `uploadDeadlineAt` 保护初始零引用对象，不保存另一份 ready expiry。
  attach 增加引用并清除 ready ownership；取消或 deadline 到期会终结 intent 并立即写 GC Outbox。
- active object 的最后一个 Draft/Submission owner/reference 消失时，同一事务冻结 `unreferencedAt`、切换
  `pending_delete` 并写 `availableAt = unreferencedAt` 的 `asset_gc` Outbox；删除 24 小时 grace。
- GC 每次重新锁定并验证 object state、ready owner、引用、环境和 quota settlement。provider DELETE 或 HEAD 失败时
  持久化现有 backoff 并 retry 当前 Queue message；HEAD 为 null 时原子写 `deleted/quotaReleasedAt` 并释放 exact
  bytes。旧消息、重复 delivery 与重新挂载竞态继续由 row lock、CAS、引用数和 fail-closed attach 处理。

## [S4] Queue continuation semantics

- Asset expiry 与 GC 的 `not_due` / `lease_held` 先 self-send exact current envelope，再 ack 当前 message；所有
  `retryable`、provider/settlement failure、service throw 或 self-send failure 都 retry 当前 message。
- Asset GC 的 persisted `retryAt` 仍是数据库权威；DELETE/HEAD provider failure 不能通过不断新建消息绕过
  `max_retries` / DLQ。
- Publication service 只拥有 batch/item authority、lease/fence、provider verification 和数据库 next-at；删除固定
  两小时 poll policy。Cloudflare adapter 对 `continue` 立即 self-send，对 `workflow_wait` 60 秒 self-send，对
  `not_due` / `lease_held` 按 DB 时间 self-send，均在 send 成功后 ack。
- Publication `retryable`、service/codec/provider/settlement error 和 self-send failure retry 当前 message。send 成功但
  ack 前中断允许重复 delivery，既有 batch ID、CAS、lease/fence 和 terminal readback 必须保持幂等。
- 不新增通用 scheduler、continuation Outbox、retry ledger、Queue message 版本或 Registry wake lane。

## [S5] Current-data in-place rebaseline

- 追加一个 journaled、current-only migration；不修改已应用 migration 的 bytes/hash。runtime、schema、trigger、
  migration、snapshot 和 fixtures 一次性只支持最终形状，不保留 alias、dual write、历史 reader 或 staged rollout。
- 原地重用现有 Neon 数据库和现有 private bucket。不得创建 `-g2` bucket、切 R2 binding、复制 retained objects、
  重写 URL/ETag，或触碰 Publication artifacts 与 Registry pointer authority。
- rebaseline 终结旧协议的所有非 attached intent、删除 normalization permit 并释放 intent reservation；attached intent
  保留。有引用的 active canonical object 保持原 URL/ETag/byteLength 和 quota。
- 可能仍存在 provider object 的 planned/zero-reference/non-terminal canonical row 统一投影为 `pending_delete`，继续
  持有 exact quota，并创建立即 due 的 `asset_gc` Outbox。migration 不伪造物理删除，也不提前写
  `deleted/quotaReleasedAt`。
- legacy Raw/quarantine 只在以后获得固定目标远端授权时，由既有 rebaseline operation 在 migration 前精确枚举旧
  pathname，逐项执行 DELETE + HEAD；成功后才应用丢弃旧 Raw 字段并释放相应 reservation 的 migration。该步骤只做
  一次性同桶清理，不发展成通用 cutover framework、generation、manifest copy 或永久 runtime compatibility。
- 旧 presigned PUT 在某种极端时序下逻辑上可能于 grant 过期、DELETE + HEAD 和最终 inventory 复核之后才完成；当前
  server-owned R2 PUT 也可能无法在 3 分钟 deadline 到达时被底层调用真正取消，并于更晚时刻完成。但逻辑上可能发生，
  不等于值得把每一种可能性都升级成系统复杂度。这些是已接受残余风险，不把未被 provider 公开契约界定上限的理论可能性
  持久化成业务状态，也不为它引入 heartbeat、bucket generation、凭证轮换协议或永久观察器。operation 只对可观测的
  Raw 重现与 retained inventory 变化 fail closed，不声称数学上的绝对隔离。
- rebaseline checkpoint 精确绑定 `asset-in-place` 或 `destructive-reset`；Asset 操作在删除前持久化完整 Raw key 集，
  target resume 与解除 fence 前都必须证明 public inventory 完全未变、private inventory 精确等于初始 inventory
  减去该 key 集。旧 grant expiry + DELETE + HEAD 仍是一次性迁移的操作边界，不把它夸大成 provider 对已开始 PUT
  的无限期完成保证，也不为该极端迁移残余风险增加新存储架构。
- migration 重算 profile ledger，并为所有仍需处理的 Asset authority 重建 current Outbox；Publication cleanup 与
  Registry 数据不参与本次投影。apply 后由现有 immediate publisher 或 Cron reconciliation 完成交接，不伪造 Queue
  send 成功。
- 本轮只实现和验证本地 migration/rebaseline seam、second apply/idempotence 和 ledger consistency；不执行 Preview/
  Production migration、R2 删除、Queue 变更或部署。

## [S6] Remove Cron-era dead surfaces

- 删除已经永久返回 410 的 Asset maintenance 与 Publication cleanup Route Handler、contracts、runtime handler、
  Preview relay、provider re-export、route tests 和 build-trace obligation。保留 Publication consumer-cache
  revalidation route 与 Registry maintenance 的真实入口、认证和 relay。
- 删除 upload grant/callback/Raw runtime 的生产闭包、仅服务旧 direct-Cron batch 的 transport，以及已迁移到 Queue
  后不再有调用者的旧 exports。不得留下名字变窄但继续导出同一死能力的 facade。
- 保持 `wrangler.jsonc` 为现有三 Queue/三 DLQ、现有无后缀 private bucket 和每两小时一次的 Cron 事实源；不新增
  `cloudflare-cleanup-contract`、`cloudflare-storage-contract` 或重复 topology authority。
- private bucket CORS 收敛为当前 server-owned 协议所需的 GET/HEAD 读取面，删除浏览器 PUT，但不改桶身份。
- 文档只更新真正的当前事实源，并给旧 delivered spec/ADR 加简短 superseded 指向；不广泛重写无关历史文档。

## [S7] Verification and review

- 聚焦回归覆盖：3 分钟 bounded upload、未知/错误/超限 length 和断开、无 grant/callback/Raw、claim 后 declared
  reservation 释放、plan 前 8 MiB 立即释放、plan 后 exact allocation、统一 `pending_delete`、零引用 immediate GC、
  DELETE+HEAD settlement、attach/GC 竞态、Queue continuation 与真实失败 retry、Cron 只 reconciliation、dead routes
  消失、migration transform 和 ledger validator。
- 运行相关 Vitest、PGlite/PostgreSQL migration checks、Workshop typecheck/lint/database/module-boundary checks、根
  `pnpm check`、Cloudflare build 和 Vercel build。未运行真实浏览器/provider 的边界必须如实记录。
- 全部本地检查结束后，由 fresh reviewer 独立审查规格符合性、quota/data integrity、Queue at-least-once、删除安全、
  migration、route/import closure，以及是否引入新 scheduler、状态机、兼容层或不必要复杂度。修完实质 finding 后才
  标记 delivered。
- 本地可以编辑、测试和提交；禁止 push、Preview/Production rebaseline、部署、远端 Queue/R2/DB/Registry 写入或
  清理，除非用户另行明确授权。

## [S8] Out of scope

- 不改变 10 MiB source、8 MiB normalized、40 MP、4096 edge、lossless static WebP、LQIP 或 128 MiB 账号额度。
- 不改变 Publication/Registry artifact URL、pathname、ETag、schema、generation 或 publication authority。
- 不删除 Workflow terminal safety、数据库 transaction/CAS/lease/fence、at-least-once 幂等、provider backoff、DLQ、
  DELETE + HEAD 或两小时 reconciliation Cron。
- 不增加 private bucket generation、multipart、Durable Object、Workflow event subscription、第四条 Queue、第二张
  Outbox、generic scheduler、compatibility adapter、feature flag、dual read/write 或历史 reader。
- 不执行任何远端操作、部署、push 或真实 provider cleanup。

## Tasks

- [x] T1: 收敛 server-owned upload — acceptance: begin/normalize/client 只实现 3 分钟 exact binary 流程；claim 后立即
  释放 declared bytes；仓库不存在 presigned client PUT、callback、Raw runtime 或旧 intent resume（covers: S1, S2）
- [x] T2: 简化 Asset lifecycle 和 quota owner — acceptance: upload/object 状态、schema、persistence 和 tests 只保留
  current final model；plan 前立即释放 8 MiB、plan 后 exact bytes 只由 object 持有；删除 provider authorization、
  outcome-unknown、abandoning/abandoned（covers: S1-S3; depends: T1）
- [x] T3: 即时 canonical GC — acceptance: 唯一 upload deadline 到期或最后引用消失同事务写 immediate GC；统一
  `pending_delete -> DELETE + HEAD -> deleted`，quota 只在 verified absence 后释放，竞态和 replay fail safe
  （covers: S3; depends: T2）
- [x] T4: 修正 Queue continuation — acceptance: Asset/Publication 正常 continuation self-send+ack；真实 provider/
  consumer/settlement/self-send failure retry 当前 message 并可进入 DLQ；Publication Workflow poll 为 60 秒；仍只有
  三条 Queue（covers: S4）
- [x] T5: 追加同桶原地 rebaseline — acceptance: journaled migration 与既有 rebaseline seam 精确终结旧 intent、保留
  referenced canonical bytes、把 cleanup debt 投影为 current GC、重算 ledger；legacy Raw 只用一次性 exact
  DELETE+HEAD pre-step，不存在 generation/copy/binding/Publication/Registry 改写（covers: S5; depends: T2, T3）
- [x] T6: 删除 Cron-era dead surface 并恢复部署事实源 — acceptance: retired routes/runtime/grant/callback/Raw 闭包删除；
  当前无后缀 bucket、三 Queue和两小时 fallback 保持；无重复 Cloudflare contract 或 Registry Queue（covers: S6）
- [x] T7: 完成本地全门禁和独立复审 — acceptance: S7 检查通过，fresh reviewer 确认没有未解决 correctness、data
  integrity 或 overdesign finding；spec 记录 reviewed range、最终 commits 和未执行的远程边界（covers: S7; depends: T1-T6）

## Delivery

- reviewed range: `0872890ec8f4a04a0211a14018d79d9e5e4541e3` through the current local working tree；其中
  `c31a3b2ed`、`3b3dd2b6d`、`e5b2b3948` 已提交，最终实现仍未提交、未 push。
- fresh reviewer 分轮发现并复核关闭三处实质竞态：attach 在事务等待期间越过绝对 deadline 后仍可提交，normalization
  已取得 owner 后因 Draft 冻结而无法结算失败，以及 normalization finalize 通过早期时钟检查后跨过 deadline 仍可提交
  `ready`。最终 reviewer 结论为 CLEAN，没有新增 timing policy、scheduler、Queue、状态机或 storage architecture。
- 最终实现只保留 `uploadDeadlineAt` 一个 upload/normalization 业务时间边界；normalization lease ID 仅作 fence。代码中
  没有 upload/normalization heartbeat、renewal、`leaseExpiresAt`、`readyExpiresAt`、permit expiry、generation/g2、
  provider outcome-unknown 或第四条 Queue；private DELETE 的短并发 lease 仍只保护幂等 provider settlement。
- 相对 reviewed base，tracked diff 为 `+5,946/-8,874`；六个未跟踪交付文件共 12,757 行，其中 9,836 行是
  Drizzle generated snapshot。包含 snapshot 的表观净增为 9,829 行；排除 snapshot 后，当前手写/测试/migration 总体
  净减少 7 行。接近一万行的表观净增来自生成快照，不是新增运行时架构。

## Verification

- focused Asset integration/service regression: 4 files, 38 tests passed。
- root `pnpm check`: 47/47 tasks passed；Workshop Vitest 509 files / 3,906 tests，Workflow 8/8，Workers 6 files /
  31 tests，module-boundary graph 3,475 sources。
- `pnpm --filter @daoyuan/workshop db:verify:pg17`: PostgreSQL 17.10 rebaseline、current-lineage、idempotence、security
  和 concurrency checks passed。
- `pnpm build:cloudflare`: 5/5 tasks passed；`pnpm build:vercel`: 5/5 tasks passed。
- 没有运行真实浏览器或真实 provider 测试；没有执行 Preview/Production rebaseline、部署、远端 R2/Queue/DB 清理、
  push 或其他远端写入。
