---
feature: workshop-registry-metadata-queue
status: delivered
updated: 2026-08-27
branch: preview-cf
commits: 7abf3daea..f3e7ed358
---

# Workshop Registry Metadata Queue

## [S1] Problem

Workshop 的资产过期、私有对象 GC 与 publication cleanup 已经由各自 Cloudflare Queue 执行，双小时
Cron 只补偿数据库提交到 Queue 发送之间的 Outbox 缝隙并观察逾期状态，这三条链路是必要的 Cron
职责。Registry metadata 则相反：package/release governance、publisher public profile、CardManifest
漂移和 snapshot descriptor 续期都已经写入同一套持久 Registry publication request ledger，却只能等待
双小时 Cron 通过私有 HTTP maintenance Route Handler 最多串行消费四条请求。

该 HTTP 控制面还保留 Vercel Cron、Production 到 Preview relay、手工 `registry:publish:*` 命令和
Cloudflare Worker 内部 synthetic request。它们不属于当前 Cloudflare 独立 Preview/Production Worker
拓扑，并把同一个 Registry owner 拆成 Cron、HTTP、relay 与脚本四套编排。CardManifest 变化又来自
部署 artifact，但当前 deployment 成功路径不触发检查，只能由时间轮询偶然发现；尤其
Cloudflare Workers Builds + GitHub integration 才是主要部署入口，单独修改 `workshop:deploy:*` 不能
闭合真实发布路径。

## [S2] One Registry metadata Queue and one durable authority

Preview 与 Production 各增加且只增加一条 Registry metadata Queue 及对应 DLQ。Queue 消息使用严格的
Workshop-only 当前版本 envelope，只有四种唤醒事实：

- `request_committed` 携带已提交的 Registry request UUID；
- `card_manifest_reconciliation` 表示需要把当前 CardManifest 收敛到 Registry；
- `scheduled_reconciliation` 表示 Cron 需要补偿未发送请求并检查 descriptor 续期；
- `continuation` 表示前一次有界消费后 ledger 仍有后续请求。

消息不是第二份工作状态。请求顺序、单写者锁、lease、代际分配、immutable source、failure lineage、
R2 current-pointer CAS 与数据库最终提交继续完全由现有 Registry publication request/snapshot/head ledger
拥有。消费者只解码消息，然后通过现有 Registry service 认领 ledger 当前 FIFO head；消息中的
`requestId` 只用于 correlation，重复、乱序或旧 wake 不创建第二份任务，也不会重复执行已终结 request。
`release_published` 继续只由 Publication Workflow 执行，因为 core publication 与
Registry ledger 必须在同一事务最终提交；metadata consumer 遇到 release writer 时按其 lease 重试，
不接管 release 请求。

Queue 采用单消费者并发，避免在 Cloudflare 层制造无意义竞争；数据库 writer lock 仍是最终安全边界。
不增加新表、通用 task framework、第二套 retry state、历史消息 reader、alias、dual write 或迁移。

## [S3] Event handoff, bounded draining, and necessary Cron work

package withdraw/restore、release yank/restore 与 publisher public profile 变化继续在业务事务中冻结并
prepare Registry request。事务成功返回后，请求边界通过 request lifecycle defer 精确发送
`request_committed`；Queue 失败只记录安全诊断，ledger 保留 pending 事实供 Cron 补偿。事务回滚不得
发送消息，公开 API response schema 不暴露内部 Registry request ID。

消费者每次有界 drain 现有严格 FIFO metadata 队列。成功且 `hasMore` 时发送 `continuation`；活跃 writer
或 post-CAS reconciliation 按 lease/固定基础设施间隔重试；已持久化的 terminal failure 记录诊断后确认
消息，不能靠 Cloudflare delivery retry 篡改为第二条 Registry failure lineage。成功切换 generation 后
复用现有 consumer-page cache refresh。

双小时 Cron 保留四项必要职责：三条 cleanup Outbox reconcile/overdue observation，以及发送一条
`scheduled_reconciliation`。该 Registry 消息先补偿 ledger 中未发送的 pending 请求，再仅检查七天
snapshot descriptor 的 24 小时续期窗口；续期的 prepare/publish 仍在 Queue consumer 内完成。Cron 不再
加载 CardManifest catalog、直接发布 Registry、调用内部 HTTP route 或跨环境 relay。

## [S4] CardManifest deployment hook

CardManifest 漂移由成功的 active Cloudflare deployment 触发。两条实际 active deploy 路径共用一个
部署后 hook：

1. 本地 `workshop:deploy:*` / `deploy:publish:cloudflare:*` 的非 dry-run `wrangler deploy`；
2. Cloudflare Workers Builds + GitHub integration 的 `cloudflare-builds:deploy`。

部署前用当前 account/token 只读解析目标环境的唯一 Queue ID；active deployment 成功后通过
Cloudflare Queue Push API 发送 `card_manifest_reconciliation`。Queue 查找、鉴权或发送失败使部署命令失败，
避免把成功部署错误报告为完整成功；重跑同一部署和重复消息均由 Registry drift identity 幂等收敛。
Cloudflare 默认 Workers Builds token 包含 Workers Scripts Edit，而 Queue List/Push API 接受 Workers
Scripts Read/Write，因此不增加新的 build secret 或 Queue ID 配置。

`cloudflare-builds:upload` 只创建未激活 preview version，不改变共享 Preview Worker 或其 route，不能向
共享 Preview Queue 发送漂移消息。build/prepare、dry-run、Vercel historical build 和普通 version upload
均不触发 Registry。hook 只传当前消息 envelope，不经公网 Workshop route、不复制 maintenance secret。

## [S5] Remove the historical maintenance control plane

删除 `/workshop/api/internal/maintenance/registry` Route Handler、maintenance summary transport、Preview
relay、provider maintenance-target 分叉、Cloudflare synthetic Registry request、Vercel Cron 配置和旧
`registry:publish:*` HTTP CLI，以及只 reset 不等待 signed snapshot 的 standalone
`registry:rebuild-empty:*` operator。consumer-cache 内部 route 继续服务 Publication Workflow，不与 Registry
历史入口一并删除。空 Registry 初始化只由 database rebaseline 通过同一 Queue 发布和认证。Next route budget、access proxy allowlist、README、Workers Builds 架构文档、Queue
rebaseline/readback 合同与旧 cleanup Queue 决策的 supersession 标记同步到唯一当前拓扑。

## [S6] Complexity budget

允许的新运行时结构只有：一个当前消息 codec、一个 Queue producer、一个 Queue consumer 路由和一个
部署 hook。Development 复用现有 Cloudflare Queue HTTP Push transport 指向 Preview Queue；部署 hook
与 Development producer 共用严格 Cloudflare Queue API 解码，而部署环境继续使用 native binding。
不为四种消息建立 handler/service/factory 链，不建立 Queue repository，不把现有 Registry publication
service 包进 facade，也不把三条 cleanup lane 合并成通用任务框架。

独立审查除正确性、规格符合性和代码库一致性外，必须单独判断：新增复杂度是否只服务上述四个真实
入口；是否存在可以删除的 pass-through、重复状态、兼容分支或过度抽象；旧 HTTP/Cron 路径是否完整
消失而没有暗中保留双执行。

## [S7] Verification and external boundary

验证覆盖严格消息解码、native/Development Queue 发送、consumer FIFO/blocked/failure/continuation、
事务提交后才 defer、Cron 仅做补偿与续期唤醒、active deploy preflight + post-deploy push、upload/dry-run
不触发、Wrangler Queue 合同/rebaseline readback、历史 route/CLI 静态消失，以及 Workshop
typecheck、lint、module boundaries、Cloudflare build 和适用完整测试。

初始实现阶段只修改并验证本地代码；后续明确授权仅覆盖 Cloudflare Preview。Preview 已完成 Queue/DLQ
创建、database rebaseline、active deployment、真实 Queue 消费与 Registry/health 读回。Production、
Git push 和 Workers Builds Dashboard 写入仍不在授权内；Preview 证据不能外推为 Production 已交付。

## Tasks

- [x] T1: 建立当前 Registry Queue contract 与 Cloudflare topology — acceptance: Preview/Production 各恰好新增一条 metadata Queue/DLQ，严格消息 codec、native/Development producer、Wrangler 与 rebaseline/readback 合同一致，未新增持久状态或兼容 reader (covers: S2, S6)
- [x] T2: 把 Registry metadata 执行迁移到 Queue — acceptance: governance/profile 事务提交后发送精确 request 唤醒，consumer 通过现有 ledger 有界 drain、续传、blocked/reconciliation retry、terminal failure 诊断和 cache refresh，release Workflow 所有权不变 (covers: S2, S3; depends: T1)
- [x] T3: 收敛 Cron 为补偿与 descriptor 续期触发 — acceptance: Cron 保留三条 cleanup reconcile/overdue 与一条 scheduled Registry 消息，不再加载 CardManifest 或直接执行 Registry publication (covers: S1, S3; depends: T2)
- [x] T4: 接入两条 active Cloudflare deployment hook — acceptance: 本地非 dry-run deploy 与 Workers Builds deploy 在只读 Queue preflight 后、成功部署后发送 CardManifest 消息；upload、prepare 和 dry-run 不发送，API 失败不会被报告为完整部署成功 (covers: S4; depends: T1, T2)
- [x] T5: 删除历史 Registry maintenance 控制面 — acceptance: HTTP route/summary、relay/target providers、synthetic Registry request、Vercel Cron、旧 publish CLI、standalone reset-only empty-Registry operator 及其无主 contracts/tests/config 全部删除；consumer-cache 路径保留，空 Registry 只由 database rebaseline 经 Queue 发布并认证 (covers: S5; depends: T2, T3, T4)
- [x] T6: 完成全链验证与独立复杂度审查 — acceptance: 定向、静态、Workshop 全门禁和 Cloudflare build 通过；fresh reviewer 分别确认规格、正确性、代码库一致性与复杂度合理性，无未处理 critical/high 或可操作 overdesign finding (covers: S6, S7; depends: T1, T2, T3, T4, T5)

## Delivery report

- Runtime：Preview/Production 各自只有一条 Registry metadata Queue lane；Queue 仅唤醒现有 ledger，
  没有新增表、第二任务状态、历史 reader、dual write 或 HTTP fallback。Consumer Pages 刷新失败时消息
  不确认，重投即使看到空 ledger/current drift 也会先重试刷新。
- Deployment：本地 active Cloudflare deploy 与 Workers Builds `cloudflare-builds:deploy` 共用
  Queue preflight 和 post-deploy CardManifest reconciliation；upload、prepare、dry-run 与 Vercel 路径不发送。
- Rebaseline：reset-only standalone operator 已删除；database rebaseline 在持久只读 fence 内执行
  `unfence → Queue push → exact certify → refence`。行为测试覆盖 push/wait/refence 失败及双失败原因保留。
- Baseline verification：`7abf3daea..3bb413c8e` 的 implementation pre-commit 门禁为 50/50 tasks；
  Workshop 509/509 test files、3895/3895 tests，Workflow 8/8，workerd 33/33，module boundaries
  3478 sources；随后 `pnpm build:cloudflare` 5/5 tasks 通过。
- Preview runtime hardening verification：真实 Queue smoke 暴露当前 workerd 在构造 synthetic Request
  时不接受 `redirect: 'error'`；改用 `manual` 并收紧响应/重投语义后，Resolver 7/7、Workshop
  unit/integration 509 files 与 3895 tests、Workflow 8/8、
  Cloudflare Workers suite 34/34、四套 TypeScript typecheck、变更文件 ESLint、module boundaries
  3478 sources 与 Cloudflare Preview deploy check 均通过。后续
  [`cloudflare-revalidation-dispatch`](./cloudflare-revalidation-dispatch.md) 又独立校正了与该 Request
  构造故障无关的 dispatch owner：默认 Worker Queue 使用 direct Vinext handler，只有具名 Publication
  Workflow 通过 default-export loopback。
- Independent review：fresh reviewer 对最终实现确认先前 cache refresh、旧 standalone operator、
  orphan surface、rebaseline fence lifecycle 与规格措辞 findings 均已关闭；新增的四操作 lifecycle
  primitive 不持久化状态、不构成第二状态机，复杂度与破坏性 rebaseline 风险相称。
- Preview remote：创建 `daoyuan-workshop-preview-registry-metadata` 及其 DLQ，consumer 固定 batch 1、
  concurrency 1、retry 32；database rebaseline 读回 `current-target`、`complete`、
  `idempotent-verify-only`，未重置已收敛 Registry。最终 active version
  `a5c35526-4435-4c85-9b64-380447e9488f` 的真实 Queue event 与内部 consumer-cache 204 均成功；
  主 Queue 实时 backlog 为 0，公开 Registry Index SHA-256 为
  `80b49c18d47bd92a46589d7bc698bd5f72f6f77f0a2dd75702e2af6035f145b0`，包含 5 个
  CardManifest、0 个 package。
- Preview diagnostic residue：DLQ 可只读 peek 到 3 条最终版本部署前产生的 wake-up（两条
  `card_manifest_reconciliation`、一条 `continuation`）；它们来自定位 Worker Request 兼容性问题时
  的旧 bundle，不代表最终 consumer 失败。本次未获得删除这些远端消息的单独授权，因此未 purge。
- External boundary：Cloudflare Workers Builds/GitHub integration 已只读确认保持现有主编排配置，未写
  Dashboard；Production、Git push 与任何 Production 数据/Queue/deployment 均未触碰。
