---
feature: workshop-precommit-upload-grant
status: superseded
updated: 2026-08-27
branch: preview-cf
commits: 3d8eaa44f53181e7afacd42d227dcb6542b72c88..b2f9492c2d392c4ab5c842154991040216478252
superseded-by: workshop-immediate-cleanup-rebaseline
---

# Workshop Precommit Upload Grant

> 历史交付记录：其中的浏览器 presigned grant、`/workshop/api/assets/uploads`、provider callback 与 Raw
> reconciliation horizon 已由
> [`workshop-immediate-cleanup-rebaseline.md`](./workshop-immediate-cleanup-rebaseline.md) 的三分钟
> same-origin server-owned upload 取代；本文后续内容只保留当时的设计与验证证据，不再是当前架构事实源。

## Report

**What was built** — Workshop 当前客户端把 source MIME 随 begin command 发送；服务端在纯内存中
生成并完整校验 provider upload grant 与 begin response，成功后才开启数据库事务检查权限、草稿、
幂等键和配额并创建 reservation。R2、Vercel 与兼容 `/assets/uploads` route 复用同一窄 issuer；
新客户端直接消费 begin grant，正常路径不再产生第二次签发请求。幂等 replay 不增加 reservation，
且只在事务返回既有 intent 时于提交后为该持久化 policy 重新签发 grant。

上传或 normalize 失败后，浏览器会 best-effort 调用 owner-scoped 取消接口。取消立即释放 8 MiB
normalization headroom，并在 bearer capability 失效后提前尝试删除对象；declared raw reservation
仍保留到不可变 reconcile horizon，由定时清理完成最终释放。Dashboard 的总进度继续使用实际存储
加上传预留，同时在桌面、移动和可访问文本中分别显示两项数值。

**Verification** — 最终相关回归为 10 files / 140 tests PASS；Workshop 四套 TypeScript 配置、零警告
lint、`pnpm validate:module-boundaries`（3,319 production sources）和 `pnpm build:cloudflare`（5/5
tasks）均 PASS。两个实现提交的 pre-commit affected gate 均完成 42/42 tasks。附加
`verify:http-semantics` 未计入验收：该工具只接受 Vercel `.next` 生产产物，当前验证产物为
Cloudflare/vinext。未访问远端数据库或 R2，未部署、迁移或推送。独立 reviewer 复核完整提交范围后，
S2–S5、spec compliance、correctness/security 与 codebase consistency 全部 PASS，无任何 finding。

**Journey log**

- 9.7 MiB 来自旧流程先提交的 `declared bytes + 8 MiB` normalization reservation；随后
  `/assets/uploads` 的 503 不会自动回滚已提交的数据库事务。
- reviewer 首轮发现新 intent 持久化后仍会再次解析 response；实现随后改为事务直接返回已预验证的
  candidate，并增加 schema 失败时 mutation/reservation/project 均不执行的回归。
- 取消不能撤销已发出的 bearer capability；因此只即时释放 normalization headroom，raw quota
  继续遵守原始 reconciliation horizon，没有伪造跨 PostgreSQL、HTTP、浏览器与 Blob 的原子事务。
- `preview:workshop:vinext-auth` 的根路径 `GET / 404` 在 Wiki/Vite 启动前就已出现，来自 Wrangler
  为 `remote: true` 的 R2、Images 与 Flagship binding 建立的 remote-binding 连接所转发的根路径
  探测；preview runner 自己轮询的是 `/workshop`。该 404 与页面、HMR、上传和配额均无关。

## [S1] Problem

Workshop 图片上传当前先通过 `POST /workshop/api/assets/upload-intents` 在 PostgreSQL
事务中创建 intent 并预留 `declared bytes + 8 MiB`，再由浏览器调用
`POST /workshop/api/assets/uploads` 生成 provider upload grant。第二步中的 HMAC、R2
预签名或响应 Schema 构造一旦失败，数据库已经提交，导致没有发生 Blob 上传却出现一笔
最高可达 18 MiB、当前实例为 9.7 MiB 的配额预留，直至清理任务回收。

PostgreSQL、HTTP 响应、浏览器与 R2/Vercel Blob 不共享分布式事务，因此整个上传不能成为
单一原子提交。可以消除的是新 intent 在本地 grant 构造失败前就提交的非必要窗口；响应丢失、
浏览器取得 grant 后放弃上传等提交后失败仍必须由幂等、取消和到期清理处理。当前 dashboard
还把实际私有图片字节和临时上传预留合成一个主数字，compact 模式不显示两者明细，容易把
reservation 误解为已经保存的图片。

## [S2] Precommit grant and reservation boundary

当前图片 begin command 以同版本可选字段增加已在浏览器解码验证的 source MIME；当前 writer
总是发送该字段。begin response 以同版本可选字段增加 opaque upload grant；当前 writer 在
收到 source MIME 时总是发送该字段。旧 client/server 会剥离或省略这些可选字段，因而继续
使用既有 `/workshop/api/assets/uploads` token route；新 client 在 grant 存在时不得再发该
请求。所有跨 HTTP JSON 仍从 `unknown` 经 owning Zod Schema 解码，响应保持 `private,
no-store`，grant 不进入日志。

新 begin 流程固定为：

1. 解码 command，在内存中生成候选 intent/object ID、server-owned quarantine pathname、
   10 分钟 token expiry、reservation/retention timestamps 与 provider-neutral policy；
2. provider adapter 只使用已解析运行时配置和候选 policy，完成 HMAC/token、exact-path
   presign 与 grant/response Schema 校验；该阶段不读取或写入数据库，也不执行 Blob I/O；
3. grant 完整构造成功后，才进入现有 mutation actor 数据库事务，重新检查 session actor、
   capability、可编辑 draft、幂等 `clientRequestId` 与配额，并原子创建 intent、私有对象计划
   身份和 reservation ledger；
4. 事务提交后直接返回预先验证的 begin response 与 opaque grant，不再执行可能使新
   reservation 变成孤儿的 provider/schema 工作。

provider-neutral private Blob port 提供一个窄的 grant issuer，R2 与 Vercel adapter 都复用
各自既有 upload protocol 校验和签发实现；兼容 token route 也复用同一 issuer，不能维护第二套
签名逻辑。R2 grant 继续固定 pathname、`PUT`、source MIME、`If-None-Match: *`、callback
claim 与短 TTL；Vercel grant 继续固定 pathname、media allowlist、最大字节、write-once 与
completion callback。

并发或重试使用相同 `clientRequestId` 时，事务可能返回先前创建的 intent，而不是本次候选
intent。若事务返回候选 `uploadIntentId`，直接返回预构造 grant；若命中既有 intent，则丢弃候选
grant，在事务提交后为既有 policy 重新签发仍未过期的 grant。该重放分支不会创建或增加
reservation；若既有 grant 已过期则稳定失败，由调用方以新的上传操作重试。新建 intent 的路径
必须证明所有 grant 与 response 构造失败均发生在 persistence 调用之前。

## [S3] Cancellation, expiry, and reconciliation

保留 `clientRequestId` 的 owner-scoped 幂等约束、10 分钟 upload capability、现有有界 intent
retention 与定时清理。新增 authenticated cancellation endpoint，body 与 path 使用同一 intent
ID，并只允许 owner 对仍处于 `reserved` 或 `uploaded` 的 intent 请求取消。

取消不能撤销已经签发的 bearer capability，因此不能立即释放全部 reservation。数据库事务会
把 intent 关闭为 `expired`，立即释放不会再使用的 8 MiB normalization peak headroom，同时
保留 declared raw bytes reservation。现有数据库把 `expires_at` 与
`raw_reconcile_until_at` 作为不可变上传身份；在不做 migration 的边界内，取消会从
`max(now, uploadTokenExpiresAt + 3 minutes)` 开始提前删除并持续对账，但剩余 raw reservation
仍保留到原始 reconcile horizon，最后一次 authoritative delete reconciliation 后才释放。
重复取消保持幂等；processing/ready/attached/failed 等不能安全取消的状态不被回退或覆盖。

浏览器在已经取得 begin response、但 upload 或 normalize 尚未成功时，以短 deadline 发起
best-effort cancellation；取消失败不得替换原始上传错误。页面关闭、响应丢失或取消请求丢失
仍由 expiry batch 兜底。不得通过提前释放 raw quota、可覆盖对象、长数据库事务、后台浮动
Promise 或新的分布式补偿框架伪造原子性。

## [S4] Quota presentation

Dashboard 继续以 `privateBlobBytes + privateBlobReservedBytes` 计算总配额压力和 meter 百分比，
不改变 read model 或 quota enforcement。图片空间 meter 必须在 compact 桌面与移动布局中都
可见地分别显示“实际存储”和“上传预留”，并保留总量 `/ 128 MiB`；screen reader 同样获得
两个有标签的数值。草稿内容 meter 和其它 dashboard 行为不变。

## [S5] Error and verification boundaries

已知 domain/protocol 错误继续映射为稳定 no-store envelope；意外 grant/provider 异常只记录
不含 token、presigned URL、private pathname、credential 或 provider 原文的结构化固定类别，
客户端仍收到通用 `503`。回归测试在最窄层证明签发失败时 persistence 未运行、成功路径的
签发/事务边界、幂等 replay、兼容 fallback、取消后的两阶段 quota 释放以及 UI 明细。

交付验证包括相关 unit/integration tests、Workshop typecheck、lint、模块边界和 Cloudflare
build；不访问远端数据库/R2，不部署 Worker，不运行 migration 或外部写入。

## [S6] Out of Scope

- 不声称 PostgreSQL、HTTP、浏览器与 Blob provider 组成原子事务，也不引入 2PC、Queue、
  Workflow、Durable Object 或新的数据库表/迁移。
- 不撤销已签发的 R2/Vercel bearer capability，不修改不可变 raw reconcile horizon，也不在
  该 horizon 前释放 raw quota。
- 不改变图片大小、normalization、attach、private/public object identity、callback 验证、
  Registry、Auth/session、RBAC、access flag、cron 频率或部署配置。
- 不删除兼容 `/workshop/api/assets/uploads` route；当前客户端成功取得 begin grant 后不再调用它。
- 不修改 dashboard read-model Envelope 或 quota enforcement，只改已有字段的可见呈现。

## Tasks

- [x] T1: 扩展 additive begin command/response contract，并建立 provider-neutral precommit grant
  issuer — acceptance: 当前 client command 携带 source MIME，R2/Vercel issuer 返回经 Zod
  校验的 opaque grant，兼容 token route 复用相同签发逻辑，旧字段缺失仍可解码
  (covers: S2, S5)
- [x] T2: 重构 begin orchestration 与幂等 replay — acceptance: 新 intent 的 grant/HMAC/presign/
  response Schema 失败时 mutation persistence 调用次数为 0；成功时一次事务提交后直接返回
  grant；相同 `clientRequestId` replay 不增加 reservation 并返回既有 intent 的有效 grant
  (covers: S2; depends: T1)
- [x] T3: 增加安全的 best-effort cancellation 与两阶段 quota 回收 — acceptance: owner 可取消
  reserved/uploaded intent，8 MiB normalization headroom 立即释放而 declared raw reservation
  保留至不可变 reconcile horizon 和 Blob 删除确认；重复取消幂等，非法 owner/状态失败关闭，客户端
  原始错误不被取消失败覆盖 (covers: S3, S5; depends: T2)
- [x] T4: 分项呈现图片配额 — acceptance: dashboard 的总量/进度仍使用 actual + reserved，桌面、
  移动和可访问文本均分别显示“实际存储”与“上传预留”，草稿 meter 不变
  (covers: S4)
- [x] T5: 更新 Workshop object-plane 文档并完成本地验证 — acceptance: 文档准确描述
  precommit grant、兼容 fallback、取消与不可原子边界；相关 tests、typecheck、lint、模块边界和
  Cloudflare build PASS，或准确记录 pre-existing failure (covers: S2, S3, S5; depends: T1, T2,
  T3, T4)
- [x] T6: 独立 review — acceptance: reviewer 分别确认全部 acceptance criteria、正确性/安全性和
  codebase consistency，且无 critical finding (covers: S2, S3, S4, S5; depends: T5)
