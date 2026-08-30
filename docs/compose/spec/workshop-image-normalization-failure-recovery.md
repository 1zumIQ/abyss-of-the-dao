---
feature: workshop-image-normalization-failure-recovery
status: superseded
updated: 2026-08-26
branch: preview-cf
commits: pending
---

# Workshop Image Normalization Failure Recovery

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> Historical design record. Its quarantine, `abandoning`, provider-reconciliation,
> and multi-hour Asset timing model is superseded by
> [`workshop-immediate-cleanup-rebaseline.md`](./workshop-immediate-cleanup-rebaseline.md),
> which is the current Asset lifecycle authority.

## [S1] Problem

Preview 的 managed-image 上传在 `normalize` 阶段返回
`NORMALIZATION_FAILED` / HTTP 422 后，服务端已经把 upload intent 转为
`failed`，浏览器仍无条件请求 `cancel`，因而紧接着产生
`UPLOAD_INTENT_STATE_CONFLICT` / HTTP 409。这个补偿请求既不能改变权威状态，又掩盖了首个失败。

同一条服务端失败转换只释放 normalization permit，没有同步收敛上传预留。即使失败发生在创建
canonical private object 之前，intent 和 `workshop_profile_usage` 仍保留“原图声明字节 + 8 MiB
规范化峰值”的全部预留，直到后续维护回收。原始 quarantine Blob 在 upload token 失效并经删除、
对账前应继续按实际声明字节计费；没有对应 canonical object 的 8 MiB headroom 则不代表任何仍存活
对象，应在失败事务内立即释放。

当前结构化日志只记录 `WorkshopImageError` 的公共 `code`。读取源图、主图与 LQIP 转换、输出容器
检查、完整画幅投影和 canonical 持久化的不同失败全部折叠成同一个
`NORMALIZATION_FAILED`，无法从 Preview 日志判断具体阶段。作者端也只显示通用 422 文案，无法说明
这是服务端规范化失败，而非用户图片尺寸或大小不满足已公开限制。

本次实际失败原图为标准 RGB PNG（1055×1491、2,698,070 bytes）。它通过当前 Node normalizer，生成
同尺寸、2,026,786 bytes 的 lossless WebP，证明图片本身满足现有应用契约。Cloudflare adapter 仍会把
binding 的原始调用异常和我们独立检测出的输出契约违规都映射为 `NORMALIZATION_FAILED` / 422，因而
历史日志已经无法判断是 provider 配置、容量、配额或运行时拒绝，还是 provider 返回了不合法输出。

Workshop 尚未上线。本次只形成当前最终行为，不增加历史 reader、兼容字段、别名、双写、回填或
远程修复任务。

## [S2] Design

### 服务端拥有规范化失败和额度转换

- `failNormalization` 在既有 package → profile usage → workflow → draft → upload intent → permit →
  private object 稳定锁顺序内完成一个原子转换。失败发生在 canonical object plan 建立前时，同时从
  intent `reservedBytes` 和 profile `privateBlobReservedBytes` 精确扣除
  `WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES`，只保留 quarantine 原图声明字节。
- 若 canonical object plan 已存在，则继续保留 8 MiB normalization reservation，直到该对象进入
  abandoning GC、删除并完成 provider reconciliation 后再由既有 GC 权威路径释放。不能在仍可能存在
  canonical Blob 时提前减少账本。
- 原图声明字节继续由现有 upload-expiry maintenance 在 token quiescence、Blob 删除和 reconciliation
  后释放。失败事务不得把仍存在或仍可能 late-write 的原图当作已删除；最终维护完成后 intent 与
  profile reservation 都必须归零。
- 账本更新和 intent 状态更新必须同一事务提交，继续由现有 deferred ledger validator 证明
  `sum(intent.reservedBytes) === profile.privateBlobReservedBytes`。不新增第二套补偿队列或修复扫描。

### 浏览器补偿只覆盖上传阶段

- begin 成功、quarantine PUT 未成功时，浏览器继续 best-effort cancel，保留原始上传错误；取消失败
  不覆盖首因。
- quarantine PUT 一旦成功，completion callback 只作为低延迟通知：网络拒绝、非成功响应或非法响应
  均不得把已提交字节重新解释为上传失败，也不得触发 cancel。浏览器继续请求 normalize，由服务端
  对 quarantine object 执行 HEAD 并权威补记同一份上传 metadata。
- PUT 成功后 normalize 的确定性失败由服务端转为 `failed` 并调度清理；非确定性失败由服务端
  release/expiry 生命周期接管。浏览器不在已失败、处理中或结果未知的 intent 上制造竞争和 409 告警。
- attach 仍只在 normalize 成功后执行，现有 URL、请求 envelope、认证和 draft CAS 不变。

### 封闭且脱敏的失败阶段

- 新增当前唯一的 `NORMALIZATION_PROVIDER_UNAVAILABLE`。Cloudflare binding 的 source inspection
  或 transformation 调用直接拒绝时返回 HTTP 503；由 Workshop 自己验证出的 media type、WebP
  container、lossless、完整画幅、尺寸或 metadata 违规继续返回 `NORMALIZATION_FAILED` / 422。不得靠
  provider message、stack 或未声明字段猜测分类。
- 只读取 Wrangler 生成类型和 Cloudflare 文档声明的数字 `ImagesError.code`：9412/9413 分别归入无效
  输入/像素上限，9422 归入用量上限，9432 归入 binding 不可用，已公开内部错误归入 provider
  internal，其余数字或非结构化异常归入封闭的 rejected/exception。日志仅记录稳定 `reason` 枚举，
  不记录原始 code、message、stack 或 provider payload。
- 两类错误都代表本次一次性上传已经终止，均通过同一个服务端失败转换释放 permit、在无 canonical
  plan 时立即释放 8 MiB headroom，并调度原图清理；503 不进入“结果未知”的客户端 mutation 分支。
- source `info()` 通过后，从同一份原图并行启动两个采用相同自动定向语义的独立 transformation：
  T1 生成最长边 4096、quality 100 的 canonical lossless WebP，T2 生成最长边 10、quality 70 的
  LQIP WebP。上传阶段固定为两次 transformation；不把主图作为 LQIP 输入，也不追加 provider
  re-decode。
- 两份返回字节分别在本地严格验证 MIME、字节上限、精确 WebP container、静态、metadata、尺寸和
  完整画幅投影；主图额外验证 lossless profile，并以主图到 LQIP 的有界 scale-down 投影证明两者表达
  同一个自动定向后的完整画幅。所有检查完成后才冻结 SHA-256、metadata 和待写入字节。
- publication 边界继续重新读取持久化主图和 metadata 内的 LQIP，分别要求 provider 做完整解码。
  这是独立于上传派生的终端验证，不把同一个 provider 对刚生成字节的再次编码误作独立信任来源。
- 为真实 `WorkshopImageError` 增加可选、严格枚举的 normalization failure stage 与 provider reason。
  stage/reason 只表达代码所有者定义的阶段，不包含原始 message、stack、URL、pathname、用户内容、
  provider payload 或实体 ID；公共 HTTP error envelope 仍只返回稳定 `code` 和既有安全 message。
- Cloudflare normalizer 对 source provider info、main transform/output/frame projection、LQIP
  transform/output/frame projection 和 compute deadline 分阶段标记；上传阶段不存在 main/LQIP
  provider verification phase。
  normalization operation 对 adapter output、canonical plan/identity/write 等持久化阶段标记。
- assets HTTP owner 在验证错误对象真实身份、code、stage 和 reason 后，把后两者投影到既有安全日志
  `error.phase` / `error.reason`；非法或缺失值省略并继续 fail closed。不得读取或记录 error
  cause/message。

### 作者反馈与验证

- `NORMALIZATION_FAILED` 显示明确但不归咎用户的契约失败提示；
  `NORMALIZATION_PROVIDER_UNAVAILABLE` 明确说明图片处理服务暂时不可用。两者都说明本次上传预留将
  自动回收；尺寸、原始大小、规范化后大小仍沿用各自更具体的 error code 文案。
- 行为回归覆盖：normalize 422 后不请求 cancel；quarantine PUT 失败仍请求 cancel；PUT 成功后的
  callback 网络拒绝、5xx 和非法 JSON 均继续 normalize；无 planned object 的 deterministic failure
  立即释放 8 MiB 但保留原图字节，最终维护归零；有 planned object 的失败在首次删除后仍保留 8 MiB，
  late-write reconciliation 终点再次删除并确认后精确释放一次；每个关键 Cloudflare 阶段和 HTTP 日志
  投影仅暴露闭合集合中的 phase。
- 运行定向 Vitest/PGlite、Workshop typecheck、lint、module-boundary/affected checks；不启动服务、部署、
  推送或修改 Preview/Production 数据、R2 和数据库。

## [S3] Out of Scope

- 不改变 10 MiB 原图、8 MiB normalized image、40 MP、4096 edge 或 128 MiB 账号图片额度。
- 不改变 lossless static WebP、完整画幅、LQIP 和 fail-closed 校验要求，也不放宽 Cloudflare 与 Node
  normalizer 的输出契约来绕过当前失败。完整 provider decode 只属于读取持久化字节的 publication
  边界，不属于上传派生阶段。
- 不缩短 quarantine TTL、token quiescence 或 late-write reconciliation，不在 Blob 被确认删除前释放
  对应实际字节。
- 不为修复部署前已经存在的 failed intent 增加 backfill、兼容状态、远程 cleanup 或数据修复命令；
  它们继续由现有 maintenance 生命周期回收。
- 不执行 Preview/Production 部署、远程数据库/R2 写入或 push。

## Tasks

- [ ] T1: 固化失败所有权和额度账本回归 — acceptance: quarantine PUT 失败仍 best-effort cancel；PUT 成功后 callback 不确定或 normalize 失败均不 cancel；无 planned object 的失败事务立即释放 8 MiB headroom 且 intent/profile 账本一致，最终维护释放剩余原图字节（covers: S2）
- [ ] T2: 实现单一服务端失败转换 — acceptance: `failNormalization` 按既有稳定锁序原子更新 usage、intent、permit 和可选 planned object；有 canonical plan 时继续由 GC 承担 8 MiB reservation，任何路径均无提前释放或重复扣减（covers: S2; depends: T1）
- [ ] T3: 增加安全错误分类、阶段诊断与作者反馈 — acceptance: source info 后主图与 LQIP 从原图并行派生且上传阶段恰好两次 transformation；binding 调用拒绝使用 `NORMALIZATION_PROVIDER_UNAVAILABLE` / 503，独立输出契约违规保留 `NORMALIZATION_FAILED` / 422；关键阶段与公开 provider 错误类别映射为严格枚举并仅进入 sanitized log `error.phase` / `error.reason`，HTTP body 不泄漏内部信息，作者端显示对应的可操作提示（covers: S2; depends: T1）
- [ ] T4: 完成端到端本地验证 — acceptance: 定向 client/HTTP/Cloudflare/PGlite 回归、Workshop typecheck、lint、module boundaries 与 affected checks 通过，并明确未执行远程写入（covers: S2; depends: T2, T3）
- [ ] T5: 完成独立审查与交付记录 — acceptance: fresh reviewer 复核规格符合性、额度与 Blob 数据完整性、错误隐私及回归风险，无未解决 critical finding；本规格记录最终 reviewed range 和验证结果（covers: S2; depends: T4）
