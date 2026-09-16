# ADR：Workshop V2 Patch 1 使用私有 `.dymod` 与短期签名 URL

> 状态：Accepted
>
> 日期：2026-07-24
>
> 详细规格：[`../architecture/workshop-v2-patch-1-private-artifact-delivery.md`](../architecture/workshop-v2-patch-1-private-artifact-delivery.md)
>
> 上位 ADR：[`2026-07-23-workshop-tavern-integration-v2.md`](./2026-07-23-workshop-tavern-integration-v2.md)
>
> 平台修订（2026-08-14）：本文的 Vercel Blob SDK 私有访问机制与 Workshop
> Vercel Project 边缘配置是历史 Vercel 线实现；Cloudflare 线以每环境独立 R2
> buckets + exact-object presigned capability 交付，private `.dymod` 交付已在
> Cloudflare 线实施完成（见
> [`2026-07-30-workshop-vinext-cloudflare.md`](./2026-07-30-workshop-vinext-cloudflare.md)
> 与 [`../architecture/workshop-cloudflare-runtime.md`](../architecture/workshop-cloudflare-runtime.md) §5.4/§16）。
>
> 产品修订（2026-09-17）：决策 19 中“展示累计值不改变默认排序”只描述当时状态。
> 公开目录现提供 `sort=latest|random|downloads`，默认随机，并新增随机排序，均为
> 客户端展示状态；三个下载量查询 API、榜单页面与隐藏 popularity score 的禁令
> 不变（见
> [`../architecture/workshop-content-platform.md`](../architecture/workshop-content-platform.md) §7）。

## Context

现有 Workshop V1 把 Registry、ReleaseDocument、正式图片与 `.dymod` 全部写入
public Blob Store。公开 artifact API 只根据 signed Registry availability
产生 public immutable URL redirect，不读取登录会话。该设计适合匿名目录和
浏览器本地预览，但不满足 Workshop V2 的新产品目标：普通 MOD/DLC 只有登录
用户才能下载，知道最终 Blob URL 后也不能永久绕过登录入口。

仅在现有 redirect 前增加 Cookie 检查没有实际访问控制。当前 Index v1 已经
公开 artifact pathname，public Store 又允许匿名读取；URL 一旦从浏览器、
日志、缓存或其他用户处获得，就可以长期直接下载。

V2 同时仍要求目录、ReleaseDocument、README 和图片匿名展示，并且不试图用
DRM 阻止已登录用户转发已经取得的内容。因此需要把“展示事实”和“完整安装
归档”拆成两个访问等级，而不是把整个 Registry 私有化。

## Decision drivers

- `.dymod` 的匿名 direct URL 必须失效，登录入口不能只是 UI 隐藏。
- 公开目录、搜索、详情、README、图片和本地 resolver 继续匿名工作。
- V2 iframe 负责网络获取，Tavern controller 不持有站点 Cookie 或 Blob
  credential。
- 已有 artifact hash、Ed25519 签名与 controller 最终输入验证继续保留。
- 普通下载是非高风险 consumer 请求，必须复用 `wiki.applause.v1` 已有认证
  coordinator、Cookie fallback 与 DPoP 机制。
- Production 与 Preview 的 Store 和 credential 必须物理隔离。
- 不增加 DRM、逐用户加密、设备绑定或 per-URL revoke store；下载次数排行是
  已确认产品需求，但不能与安装完成或实际使用混为一谈。
- 方案必须使用当前 Vercel Blob SDK 已提供的 private access、exact operation
  delegation 与 presigned URL 能力，不自研签名协议。

## Considered options

### 1. Public Blob + 登录后返回现有 URL

拒绝。它只能限制发现入口，不能限制已知 URL、浏览器缓存、hotlink 或匿名
抓取，不符合“拿到 Blob URL 后仍不能长期匿名读取”的目标。

### 2. Workshop Function 鉴权后代理完整 `.dymod` stream

拒绝作为默认路径。它会把全部 artifact 流量、Range/重试、Function 时长与
带宽压力放到 Workshop runtime，并复制 Blob 已有的私有读取和 CDN 能力。
没有需要逐 chunk 回查 session 的产品要求，不值得引入该长期代理面。

### 3. Private Blob + 登录后签发短期 exact URL

接受。Workshop server 验证登录与 release 可安装性，再使用本环境 private
Store credential 签发绑定单一 pathname、`GET` operation 和绝对过期时间的
URL。Workshop `GET` 以 `200` 版本化 JSON Envelope 交付该能力，浏览器再以
`credentials: "omit"`、无 Cookie/Auth/DPoP headers 的独立请求从 Blob 读取；
controller 只接收并验证原始 bytes。

### 4. DRM、设备绑定或逐用户加密 artifact

拒绝。明文内容最终必须在用户控制的 Tavern 中使用，这些机制只能增加成本和
兼容风险，不能彻底阻止再分发，超出已确认威胁模型。

## Decision

1. RegistrySnapshot descriptor、Index、ReleaseDocument、README 与正式图片
   保持 public、匿名可读。
2. 正式 `artifact.dymod` 改存当前环境 private Blob Store；public Store 不再
   保留可匿名读取的正式 artifact。
3. canonical Workshop 安装入口必须先验证允许的 DaoYuan 登录会话，再确认
   exact release 当前允许安装，并签发 exact-path、GET-only、短期 URL。成功
   `GET` 返回 `200` 专用下载能力 Envelope，不返回 `Location` 或跨源 `3xx`；
   浏览器使用无 DaoYuan credential 的独立 Blob GET。
4. 签名 URL、delegation token、client signing token 与 private Store
   credential 不进入公开 wire、HTML/RSC、持久浏览器缓存、Tavern 协议、日志
   或遥测。
5. private pathname 不是 secret；访问控制不能依赖 UUID、路径不可猜或
   `packageRecordId` 隐藏。
6. Registry Index v1 的 available artifact pathname 仍永久保持原 public
   locator 语义。Patch 1 使用 Index v2 移除 public artifact pathname，只
   保留 artifact identity；不能让新 writer 在 v1 字段中偷换 private 语义。
7. V2 iframe 获取私有 bytes 后，Scripts controller 继续独立核对 Registry /
   ReleaseDocument/artifact identity、hash、Ed25519 manifest 签名、ZIP 闭包、
   schema 与 hard caps。成功下载不等于授权 Tavern 写入。
8. 短期 URL 是过期前可复制、可重复使用的 Bearer capability；退出登录不会
   主动撤销已经签发的 URL。系统不增加 per-URL revoke store 或单次消费记录。
9. 本决策只阻止匿名直链、永久 hotlink 和未登录批量抓取，不阻止已登录用户
   转发 URL 或已经下载的 `.dymod`。
10. limiter 与下载计数 durable authority 都是签发成功条件。计数 authority
    不可用或无法原子确认去重/聚合时，入口返回
    `503 SERVICE_UNAVAILABLE`，丢弃且不交付候选签名 URL。Runtime Cache/CDN
    故障仍按公开读缓存语义回源，不触发该签发失败规则。
11. 普通 artifact 下载固定使用与 `wiki.applause.v1` 相同的
    `accessClass: "consumer"` 流程：primary Cookie 优先、合法 embed Cookie
    fallback；当前嵌入上下文不能回传 Cookie 时，允许既有 sender-constrained
    DPoP consumer fallback。
12. 下载登记独立的 `workshop.artifact-download.v1` policy、audience、scope
    和精确动态 route matcher。它直接复用既有 Auth coordinator、attempt、
    token、proof、replay 与 typed outcome 代码，但不能复用
    `wiki.applause.v1` 的权限；两个 policy 的 token 必须互相拒绝。
13. DPoP token/proof verifier、policy schema 与
    `workshop.artifact-download.v1` 的唯一规范定义由
    `@daoyuan/auth/server/dpop-consumer` 共享。Wiki 独占 OAuth、grant、token
    exchange、access-token mint 与全局 registry composition；Workshop 从同一
    定义装配 resource verifier，并独占 current Registry、limiter、计数和 Blob
    签发。不得 app-to-app source import、复制 claims 常量或建立第二套
    Workshop token coordinator。
14. 与 applause 普通 consumer 一致，下载只要求已验证的 consumer subject，
    不读取或创建 Workshop profile，也不执行 Workshop RBAC。
15. private Blob URL 从服务端签发时刻起固定有效 300 秒，不滚动、不续租。
    过期后的新 GET、Range 或重试必须重新经过 canonical 安装入口的完整鉴权
    与可安装性检查；不要求为过期前已被 Blob 接受的 response 建立中途断流
    通道。
    DPoP 的授权对象只是 canonical Workshop 服务端签发 endpoint；DPoP
    principal 不使用 DPoP credential 直接访问 Blob provider，不能选择
    pathname，也不接收独立 private object fact、Store identity 或任何签名
    credential。最终短期 URL 可能包含 provider pathname，但该路径本身不是
    授权。`workshop.artifact-download.v1` 与 DPoP
    v2 共用固定 30 天 grant，使用独立 300 秒 access token、最长 60 秒 resource
    proof freshness、5 秒时钟偏差与 71 秒 replay claim。旧 grant 不含新 policy
    时必须经用户明确同意重新登录一次，不能本地扩张 allowlist 或循环 OAuth。
16. 签发 service 只接受服务端 current Registry 的权威可安装事实，不接受旧
    generation、resolver 结果、客户端计划或先前响应携带的授权结论。版本能否
    下载完全继承既有 Workshop 上架、下架、恢复和 artifact loader 规则；
    Patch 1 不定义第二套 yank / withdraw 决策。
17. 签发业务层直接复用 applause consumer limiter 的实现与参数：同一个稳定
    policy-scoped consumer subject 的 Cookie / DPoP 请求共享每 60 秒 120 次
    额度，超限返回 `429 + Retry-After`。Workshop download 与 applause 使用
    独立 policy/keyspace，不能互相消耗额度。
18. Workshop 需要下载次数排行。原始事件固定为通过认证、限流与 current
    Registry 可安装检查后，private Blob URL 成功签发且即将返回成功响应的
    `artifact_url_issued`。排行榜使用独立持久聚合事实，不复用临时 limiter
    bucket；Blob GET/Range、完整传输、controller 或 Tavern 结果不计数，也
    不能把该指标表述为安装完成或实际使用次数。同一 policy-scoped consumer
    subject 对同一 `packageId + exactVersion + artifactSha256` 在北京时间
    同一自然日最多贡献一次；资格与增量在服务端原子执行，Cookie/DPoP 切换、
    重签和并发请求不能重复累计。只有计数 authority 成功后才能返回 URL；
    不使用 best-effort analytics、异步补计或客户端完成 callback。
19. 主排行按稳定 `packageId` 汇总全部 exact version/artifact 的有效计数，
    不建立 exact-version 排行。Patch 1 只提供接受 `ps/pn` 的匿名公开分页
    `GET|HEAD` API、按 canonical `packageId` 单独读取下载量的 `GET|HEAD` API，
    以及供目录当前页使用的有界批量读取 API。目录卡片与 package 详情使用下载
    图标和 compact 数字展示累计值，不改变默认排序，也不增加榜单页面。
20. 三个查询 API 直接复用 applause rankings 的缓存结构：durable aggregate
    是唯一 authority；Runtime Cache 保存版本化规范快照并 singleflight，
    CDN 缓存最终页片/单包响应；二者共用从 `asOf` 起 15 秒传播预算，其中最多
    11 秒 shared cache、4 秒 headroom。缓存故障回源，不能改变 API 可用性。
21. 排行固定按 package 的历史累计有效下载量排序，只返回
    `downloadCount` 总量；分页与单 package API 都不接受 period/window/sort
    参数，也不返回 day/week/month/year 维度。稳定全序为
    `downloadCount DESC, packageId binary ASC`。
22. 历史累计值按稳定 `packageId` 保留，yank、withdraw 与恢复不清零。主排行
    只投影当前 available 且至少有一个 available release 的 package；
    withdrawn package 的单包 API 返回 `404`，available 但全部 release yanked
    的 package 可读取单包累计值但不进入排行。恢复后原累计值重新可见。
23. artifact `HEAD` 是已鉴权预检，不是签发别名。它与 `GET` 共用精确 policy、
    method-bound DPoP proof、canonical resource、consumer limiter 与 current
    Registry 检查；成功时返回 `200` 空响应和公开 artifact identity headers，
    但不调用 Blob signer 或下载计数 authority，不返回 `Location`、presigned
    URL、`validUntil` 或 private object metadata，也不产生
    `artifact_url_issued`。只有 `GET` 能签发和计数。Patch 1 必须替换当前会
    执行完整 `GET` 并继承其 `307 Location` 的通用 GET-to-HEAD 投影。
24. `GET` 的下载能力 wire 使用 Workshop Registry domain 拥有的独立 Envelope
    v1，固定包含 package、exact version、artifact identity、signing key、
    absolute HTTPS `download.url` 与 `validUntil`。它不能把当前
    `artifactDownloadResponseCodec` 中代表 canonical 同源 API path 的
    `artifact.downloadUrl` 原地改成 presigned URL。浏览器从 `unknown` 解码并
    核对当前计划 identity 后，以 `credentials: "omit"`、
    `referrerPolicy: "no-referrer"` 且无 Cookie、`Authorization`、`DPoP`
    headers 的独立 GET 获取 Blob；短期 URL 只留在当前操作内存。
25. artifact 入口采用双层、互不替代的防滥用边界。Workshop 应用层把 Cookie
    与 DPoP 归一为同一稳定 policy-scoped subject，`GET + HEAD` 合计
    `120/60s`，并使用与 applause 隔离的 policy/keyspace。Workshop Vercel
    Project 另配置精确 route 的 `GET/HEAD` method allow、`IP + JA4`
    `50/10s` fixed-window edge limit，以及 Preview、Production 各一条默认
    `active: false` 的 exact-route emergency stop。emergency stop 必须按环境
    显式启停，普通结构同步保留其线上激活值；它只阻断新入口，不能撤销已签发
    且尚未过期的 URL。

本 ADR 取代上位 Workshop V2 D-006 中“`.dymod` 是 public immutable bytes、
iframe 以 `credentials: "omit"` 获取 artifact”的部分。D-006 的本地最终
验签、解包和 controller 不信任 iframe 解码对象等其余决定保持有效。

## Migration

每个环境必须先把所有仍可安装 release 的精确 artifact 写入并验证到 private
Store，再为对应 Workshop Project 以 dry-run、显式 apply 授权和发布后回读
装配精确 Firewall，然后部署鉴权签发入口和发布 Index v2。只有新链路验收
完成后，才能按独立 cleanup 计划移除 public Store 中相同 `.dymod`。

切换不是追溯保密：曾经公开的 URL、第三方缓存或用户已经保存的 bytes 无法
远程撤回。Preview 与 Production 分别迁移，不共享 credential、对象或签名
URL。本 ADR 不授权执行 Blob 复制、删除、Registry 发布或部署。

## Consequences

### Positive

- 登录门槛由 private Store 强制，不再依赖隐藏按钮或不可猜 URL。
- public Registry 和展示资产不需要登录，目录、SSR 与本地 resolver 保持
  简单。
- artifact bytes 继续由 Blob/CDN 直接交付，不把大文件流量代理穿过 Workshop
  Function。
- 现有 hash、签名和 controller 最终输入验证继续承担内容真实性，不与下载
  授权混为一谈。

### Costs

- 发布、清理、数据库对象身份和环境配置必须区分 public 展示对象与 private
  artifact。
- Registry Index 需要从 v1 演进到 v2，并保留历史 reader/migration。
- 安装流程新增登录、签名服务可用性、URL expiry 和重试失败状态。
- Workshop Registry domain 需要新增专用下载能力 Envelope codec，browser
  需要把带 Cookie/DPoP 的同源签发首跳与无凭据的 Blob 第二跳明确分开。
- 统一认证登记表需要加入 Workshop download consumer；目前位于 Wiki 的
  app-neutral DPoP server 机制需要收敛到两个 delivery unit 共同消费的
  `@daoyuan/auth` 边界。
- Workshop Project 需要拥有精确 method、边缘限流和两条环境隔离 emergency
  stop 的本地清单、同步与回读验证工具；远端 apply 仍需独立授权。
- 下载排行需要独立的持久聚合与查询投影，不能从短期限流状态推导。
- 分页和单 package 查询需要稳定排序、版本化 Envelope、Runtime Cache
  snapshot 与 CDN page cache，但不增加任何前端 surface。
- 旧 public artifact 需要显式迁移；已经传播的历史 bytes 无法撤回。

### Guardrails

- 不得以 public Blob + 登录 redirect 冒充访问控制。
- 不得签发 wildcard pathname、非 GET operation、超过固定 300 秒或无界/
  滚动过期 URL。
- 不得把 presigned URL 写入 Registry、ReleaseDocument、HTML、RSC、Tavern
  ledger、Cache Storage、日志或分析。
- 不得让客户端选择 Store、环境、private pathname、operation 或 TTL。
- 不得在 Blob 签发层复制 Workshop availability 状态机，或信任客户端提供的
  generation / installable 结论。
- 不得把 limiter bucket 当作下载排行事实，也不得把排行计数描述为安装成功
  或实际使用。
- 不得在计数 authority 失败时先交付签名 URL，再依赖日志、`after()`、outbox
  或客户端 callback 补计。
- 不得让 artifact `HEAD` 进入 signer、计数或 `GET` redirect/response
  projection，也不得在预检响应中携带任何下载能力。
- 不得让带 Cookie、`Authorization` 或 `DPoP` 的 canonical Workshop 请求自动
  跨源跳转到 Blob；不得把现有 canonical API `downloadUrl` 字段偷换为
  presigned URL。
- 不得用 applause token 下载 artifact，也不得用 download token 调用
  applause 或任何 Workshop 创作、审核、发布、治理和管理接口。
- 不得把边缘 `IP+JA4` limiter 当作 consumer subject 或授权，也不得因 WAF
  deny/`429` 清除 Cookie、grant 或猜测 `reauth-required`。
- 不得用一个环境的 emergency stop 操作联动另一环境，普通 WAF 结构同步也
  不得意外改变 emergency stop 的当前激活值。
- 不得让 Tavern controller 接收 Cookie、session、签名 token 或 private
  Store credential。
- provider、Registry 或鉴权失败时不得回退 public artifact URL。

## Implementation status

本 ADR 与配套规格的 P1-D001 至 P1-D015 已全部确认，本文记录目标边界。
2026-08-14 修订：private `.dymod` 交付已在 Cloudflare 线实施完成（能力
Envelope 首跳 + cookie-less exact-object presigned R2 GET，见
[`../architecture/workshop-cloudflare-runtime.md`](../architecture/workshop-cloudflare-runtime.md)
§5.4/§16 与 2026-08-03 Production 部署事实），历史 Vercel 线保持可构建参考。
