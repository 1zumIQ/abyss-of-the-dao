# Workshop V2 Patch 1：登录保护的私有 `.dymod` 交付规格

> 状态：P1-D001 至 P1-D015 已确认；private `.dymod` 交付已在 Cloudflare 线实施（能力 Envelope + exact-object presigned R2 GET，见 [`workshop-cloudflare-runtime.md`](./workshop-cloudflare-runtime.md)）
>
> 日期：2026-07-24
>
> 最近更新：2026-08-14
>
> 配套 ADR：[`2026-07-24-workshop-v2-patch-1-private-artifact-delivery.md`](../decisions/2026-07-24-workshop-v2-patch-1-private-artifact-delivery.md)
>
> V2 总规格：[`workshop-tavern-integration-v2.md`](./workshop-tavern-integration-v2.md)
>
> 认证事实源：[`discord-auth-spec.md`](./discord-auth-spec.md)
>
> Registry wire：[`workshop-registry-wire-v1.md`](./workshop-registry-wire-v1.md)

本文定义 Workshop V2 Patch 1 如何把正式 `.dymod` 从匿名 public Blob
交付改为“登录后取得 private Blob 短期签名 URL”。Patch 1 只改变正式
artifact 的存储和下载边界，不改变公开目录、作者创作、审核、PackageRelease
身份、`.dymod` 签名格式、浏览器 resolver 或 Tavern 本地写入模型。

本文记录的是目标设计；private `.dymod` 交付已在 Cloudflare 线实施，但不代表
Production 数据迁移与历史 public artifact 清理已经完成。已确认决策登记在第
10 节；实现不得临时改写这些边界。

## 1. 已确认目标

1. RegistrySnapshot descriptor、Registry Index、ReleaseDocument、README、
   正式图片和其它展示内容继续位于当前环境 public Blob Store，匿名可读。
2. 每个正式 PackageRelease 的完整 `artifact.dymod` 改写入当前环境 private
   Blob Store。知道 private pathname 或对象 URL 本身不能读取 bytes。
3. 普通 MOD/DLC 下载与 V2 安装入口都必须先验证有效 DaoYuan 登录，再为该
   精确 artifact 签发短期 URL。
4. 签名 URL 只允许读取一个精确 pathname，最小 operation 为 `GET`，并带
   明确绝对过期时间。不得签发 store wildcard、目录前缀或写操作能力。
5. 公开页面、Index、ReleaseDocument、RSC props、HTML、浏览器持久缓存和
   日志不得包含 private Store credential、delegation token、client signing
   token 或仍有效的 presigned URL。
6. 本方案只阻止匿名直接下载、永久 hotlink 和未登录批量抓取。它不阻止已
   登录用户在有效期内复制临时 URL，也不阻止用户转发已经下载的明文
   `.dymod`。
7. 不增加 DRM、设备绑定、逐用户加密、在线解密、远程证明、客户端防调试或
   本地不可篡改设计。
8. 下载属于普通 consumer 请求，不是 Workshop 创作、审核、发布或管理能力。
   它复用 `wiki.applause.v1` 已有的非高风险请求认证流程，不创建第二套认证
   coordinator。

## 2. 存储边界

Production 与 Preview 继续各自使用一个 public Store 和一个 private Store，
且只注入本环境凭据：

| 对象 | Store | 可发现性 | 读取方式 |
| --- | --- | --- | --- |
| Registry descriptor / Index | public | 公开 | 匿名 HTTPS |
| ReleaseDocument | public | 公开 | 匿名 HTTPS |
| README 与正式图片 | public | 公开 | 匿名 HTTPS |
| `artifact.dymod` | private | 只通过安装 API | 登录后取得短期签名 URL |
| 草稿、submission、quarantine | private | 非公开 | 既有作者/审核接口 |

正式图片与 `.dymod` 可以继续使用相同的逻辑 release 前缀，但位于不同物理
Store：

```text
public Store
└─ packages/{packageRecordId}/releases/{version}/
   ├─ release-document.json
   └─ assets/{sha256}.webp

private Store
└─ packages/{packageRecordId}/releases/{version}/artifact.dymod
```

pathname 不是秘密，也不承担授权。授权只来自 private Store 的访问控制和有界
短期签名。Production 与 Preview 的 private Store credential、签名 token 和
对象不能互相读取或回退。

发布构建器继续确定性生成并自检同一 `.dymod` bytes，但把 artifact 写入
private Store，把 ReleaseDocument 和图片写入 public Store。PackageRelease
只有在两边对象都写入、回读并核对 hash、length、media type、store identity
与 pathname 后，才能进入新的 signed Registry generation。任一边失败都不
切换 `current`。

数据库和发布对象账本保存稳定的 private object identity、store identity、
pathname、hash、length、content type 与 provider metadata；不得持久化任何
短期签名 URL。cleanup 继续以 Neon 账本为事实源，不从 Blob `list()` 推断。

## 3. Public Registry 与 wire 演进

公开 Registry 继续对所有用户发布相同目录、展示和 resolver 事实，不按登录
状态生成两套 Index，也不把 Workshop session 绑定到 Registry generation。

现有 Registry Index v1 把 available release 的 `artifact.pathname` 定义为
相对 descriptor `contentBaseUrl` 的 public locator。把同一个字段改解释成
private Store pathname 会破坏现有 reader，禁止原地偷换语义。

Patch 1 因此要求显式演进 Registry Index：

- Index v2 的 available/yanked artifact 都只公开不可变 identity：
  `sha256 + byteLength + mediaType`；
- Index v2 不公开可直接读取的 artifact pathname、private object URL 或短期
  签名 URL；
- public Workshop API/UI 可以按 `packageId + version` 生成 canonical 同源
  安装入口，但该入口不是 Blob locator；
- private pathname 与 store identity 由 Workshop server 的已验证发布事实
  解析，不能由请求 body、query、客户端 URL 或作者字段选择；
- ReleaseDocument 继续交叉携带相同 artifact identity，不复制访问凭据。

Registry v1 已写出的 bytes 保持不可变。新 writer 只产生当前 Index v2；reader
必须先按历史 v1 wire 验证 hash/schema/identity，再纯迁移为当前内存模型。
未知未来版本失败关闭。descriptor 与 ReleaseDocument 是否需要独立升版，只
由它们自身 wire 是否改变决定，不能为了“版本看起来一致”联动升级。

## 4. 下载与安装流程

目标流程固定为：

```text
Workshop iframe / browser
  └─ 请求 canonical 同源 artifact 安装入口
       ├─ 校验 Workshop zone 与 request shape
       ├─ 验证允许的 DaoYuan 登录会话
       ├─ 执行统一 consumer limiter admission
       ├─ 读取服务端当前权威、完整的 Registry generation
       ├─ 按既有 Workshop 规则确认 package/release 当前可安装
       ├─ 忽略旧 generation 或客户端计划携带的授权结论
       ├─ 绑定当前可安装事实中的 artifact identity
       ├─ HEAD：返回无 Location、无签发、无计数的 no-store 空预检响应
       └─ GET
            ├─ 解析 server-owned private store + exact pathname
            ├─ 签发 exact-path + GET-only + short-expiry URL
            ├─ 由计数 authority 原子确认日去重并更新累计值
            └─ 返回 200 no-store 下载能力 Envelope
                 └─ 浏览器以 credentials: "omit" 发起独立 Blob GET
                      ├─ 不携带 Cookie、Authorization 或 DPoP headers
                      ├─ 直接读取 private Blob bytes
                      ├─ 核对 length 与 SHA-256
                      └─ 把原始 bytes 交给 Scripts controller 最终验签/解包
```

### 4.1 普通 consumer 鉴权

artifact 安装入口固定归类为统一认证规格中的 `accessClass: "consumer"`，
其身份获取与 `wiki.applause.v1` 完全使用同一条流程：

1. 先确认当前上下文可用的 Cookie session；服务端读取顺序固定为
   `primary → embed`，合法 primary 始终优先。
2. Cookie 无法在当前受支持的嵌入上下文完成往返时，允许既有
   sender-constrained DPoP consumer fallback。
3. Cookie 与 DPoP 都只还原为已验证的普通 DaoYuan consumer subject；它们
   不创建或提升为 `WorkshopActor`，也不获得 authoring、review、publication、
   governance 或 administration 权限。
4. 两条路径进入同一个 artifact 可安装性检查与签名 URL 签发 service，不能
   因认证 transport 不同而产生两套下载业务逻辑。

这里的 DPoP 授权对象是 Workshop 的 canonical 服务端签发 endpoint，不是
private Blob 本身。DPoP access token/proof 只随同源 Workshop 请求发送；
Workshop 完成服务端验证后才使用本环境 Store credential 签发 URL。DPoP
principal、`@daoyuan/auth/browser`、iframe host 与 Scripts controller 都不得
选择 pathname，也不得获得独立的 private object fact、Store identity、
delegation/client signing token 或 provider credential。短期 capability URL
本身可能包含 provider pathname；pathname 不是秘密，不能脱离有效签名参数承担
授权。

客户端必须直接复用 `@daoyuan/auth/browser` 的既有 `AuthProvider` /
`AuthFlowCoordinator`、Cookie probe、external OAuth 与 DPoP adapter，只以新的
Workshop consumer policy ID 请求当前精确资源。服务端 Cookie 路径直接复用
`readVerifiedAuthSession(..., {
sources: AUTH_SESSION_PRIMARY_WITH_EMBED_FALLBACK
})` 的现有语义。

DPoP 的 attempt、token、proof、replay、typed outcome 与资源验证机制也必须从
现有 `wiki.applause.v1` 实现中提取并复用。由于 Wiki 与 Workshop 两个 delivery
unit 都会消费 server runtime：

- `@daoyuan/auth/server/dpop-consumer` 拥有 server-only policy schema、
  `workshop.artifact-download.v1` 的唯一规范定义、token/proof verifier primitive
  与窄 replay/clock port；
- Wiki 独占 OAuth、grant、token exchange、access-token mint 和全局 registry
  composition，并从该共享定义注册 Workshop policy；
- Workshop 从同一共享定义装配 resource verifier，并独占 current Registry、
  limiter、下载计数、private object fact 与 Blob 签发业务。

禁止从 `apps/workshop` 导入 `apps/wiki` 源码，禁止两边复制 claims 常量，也
禁止建立 Workshop 专用 token coordinator。

Workshop 必须登记独立的 `workshop.artifact-download.v1` consumer policy：

| 固定项 | Patch 1 值 |
| --- | --- |
| method + resource | `GET` 或 `HEAD /workshop/api/registry/packages/:packageId/releases/:version/artifact`；两种 method 分别精确登记，动态段必须通过既有 canonical schema |
| audience | `urn:daoyuan:workshop:artifact-download:v1` |
| scope | `workshop:artifact:read` |
| access class | `consumer` |
| DPoP grant / access TTL | 与 DPoP v2 共用一枚固定 30 天 grant；resource access token 固定 300 秒且只在内存 |
| resource proof / replay | freshness 最长 60 秒、允许 5 秒偏差；新 `jti`，replay claim 保留 71 秒 |
| method 语义 | `GET` 是唯一 Blob URL 签发与下载计数路径；`HEAD` 只做已鉴权预检 |
| Cookie source | `primary → embed` |
| Cookie 不可回传时 | 受支持嵌入上下文允许 DPoP fallback |

独立 policy 是最小权限隔离，不是第二套流程。`wiki.applause.v1` token 必须被
Workshop artifact endpoint 拒绝；`workshop.artifact-download.v1` token 也
必须被 applause、其它 Workshop API 与管理 API 拒绝。客户端不得提交或扩大
audience、scope、method、route、TTL 或签名 URL 权限。该新增 policy 落地时
必须同步更新统一认证规格与服务端登记表；本文不把当前仅登记 applause 的
运行时代码误写成已经完成。

DPoP v2 grant 使用冻结 allowlist。先于 Workshop policy 签发的旧 grant 不会
静默扩权；首次下载时客户端保留旧 bundle，提示用户明确重新登录，只有新
credential transaction 提交后才继续原下载意图一次。policy 缺失不能销毁旧
grant 的 applause 能力，服务端 `consumer-not-authorized` 也不能触发循环登录。

未登录、Cookie/DPoP 无效或认证依赖不可用时，入口失败关闭且不调用 Blob
签名。认证响应继续使用统一认证的 typed outcome 与 `private, no-store`
边界。

artifact 入口直接复用 applause consumer limiter 的实现与参数，但使用
`workshop.artifact-download.v1` 独立 policy/keyspace：

- Cookie 与 DPoP 都先归一为同一个稳定、policy-scoped consumer subject；
- `GET` 与 `HEAD` 合计，每个 subject 每 60 秒最多接受 120 次入口请求；
- 超限统一返回 `429` 与准确 `Retry-After`，不调用 Registry authority 或
  Blob 签名；
- Cookie 与 DPoP 共享同一配额，切换认证 transport 不能获得新额度；
- Workshop download 流量不消耗 applause 的 policy quota，反之亦然；
- 复用现有 limiter primitive、原子窗口和 typed outcome，不复制第二套实现。

该 limiter 只保护签发入口和下游 provider，不定义下载排行。排行榜必须使用
独立、持久的聚合事实，不能读取临时 rate-limit bucket 冒充业务计数。

Workshop 的 Cloudflare WAF（历史 Vercel 线为 Workshop Project Firewall）还必须为该唯一 canonical route 配置独立的边缘
Firewall。精确 path regex 固定为：

```text
^/workshop/api/registry/packages/[^/]+/releases/[^/]+/artifact/?$
```

本功能的托管边缘清单只拥有以下四条规则：

| 规则 | 环境 | 条件 | 动作 | 默认状态 |
| --- | --- | --- | --- | --- |
| Workshop artifact unsupported method deny | Preview + Production | 精确 path 且 method 不在 `GET, HEAD` | deny | 开启 |
| Workshop artifact GET HEAD rate limit | Preview + Production | 精确 path 且 method 在 `GET, HEAD` | `fixed_window`，10 秒 50 次；Cloudflare 当前 characteristics 为 `cf.colo.id + ip.src`，具备 entitlement 并经评审后才加入 JA4；历史 Vercel 为 `ip + ja4`；超限 deny | 开启 |
| Workshop artifact Preview emergency stop | Preview | 精确 path，所有 method | deny | 关闭 |
| Workshop artifact Production emergency stop | Production | 精确 path，所有 method | deny | 关闭 |

`GET` 与 `HEAD` 共用边缘 `50/10s` bucket。该 bucket 在认证前按网络/客户端
特征做粗粒度成本保护，不是用户身份、授权或业务额度，也不能替代应用层按
稳定 Cookie/DPoP subject 执行的独立 `120/60s` policy limiter。边缘限流响应
不承诺应用 Envelope；客户端把边缘 `429` 视为可重试的入口拥塞，保留当前
Cookie/grant，不把 Firewall deny 猜成 `reauth-required`。Workshop runtime
仍必须独立拒绝非 `GET`/`HEAD`、非 canonical path、任意 query/body 和所有
不匹配 policy 的请求，不能把 WAF 当成鉴权。

四条规则和同步工具都属于 `apps/workshop` 及 Workshop 的 Cloudflare WAF tooling（历史 Vercel 线为 Workshop Project），不放入
Wiki、共享 Auth package 或 `vercel.json`。本地 manifest/sync 必须从远端
`unknown` 解码，默认 dry-run，保留不归它拥有的规则、字段与优先级；若远端
已有未发布 draft，必须失败并原样保留，不能自动合并或丢弃。只有获得目标
远端的独立授权后才能 apply，并在发布后回读、再 dry-run 确认零 drift。两条
emergency stop 的 `active` 是独立运维状态：仓库基线为
`false`，普通结构同步必须保留线上当前激活值，不能意外开启或关闭；启停必须
显式选择 `preview` 或 `production`、核对精确 rule ID，并在写入后回读。

emergency stop 只阻断新的 canonical Workshop 入口。它不删除 private object、
不改变 Registry，也不能撤销此前已签发且尚未超过 300 秒的 Blob URL。Preview
与 Production 必须独立启停，禁止一个环境的操作联动另一个环境。

DPoP v2 的 30 天 grant 采用客户端撤销模型，因此最大业务损失明确接受为：
持有合法 grant 与绑定私钥的 consumer 可以在 grant 有效期内，按 current
Registry 与每 60 秒 120 次限流请求全部当前可安装的已发布 artifact，并转发
300 秒 URL 或下载后的明文。该能力不包含未发布 artifact、草稿、submission、
quarantine、authoring asset、写操作或任何 Workshop profile/RBAC 权限。

### 4.2 Artifact 预检与签发

`GET` 与 `HEAD` 都必须：

- 只接受 canonical `packageId + exact version`，拒绝任意 Blob URL/pathname；
- 从服务端当前权威 Registry 重新取得该 release 的可安装结论；
- 不信任旧 Registry generation、resolver 结果、客户端计划、页面展示状态或
  先前签发结果中的 `available` / `installable` 值；
- 返回 `Cache-Control: private, no-store`、
  `Cloudflare-CDN-Cache-Control: no-store`（历史 Vercel 线为 `Vercel-CDN-Cache-Control`）与 `Referrer-Policy: no-referrer`；
- 对未登录返回 `401`；release 能否下载完全沿用既有 Workshop 上架、下架与
  当前 Registry 投影规则，当前规则判定不可安装时返回不带 locator 的稳定
  失败；
- 不在失败正文、日志、trace、分析或遥测中记录 private URL、query token、
  store ID、pathname 或 provider 原始错误。

只有 `GET` 是能力签发操作。`GET` 在上述检查后使用当前部署环境唯一 private
Store credential，把 URL scope 限定到一个精确 artifact pathname 和 `GET`；
`validUntil` 固定为服务端签发时刻之后 300 秒。客户端不能提交 TTL，服务端
不能滚动延长或续租现有 URL。provider/signing 不可用时 `GET` 失败关闭。

成功 `GET` 固定返回 `200 application/json` 的专用下载能力 Envelope v1，
不返回 `Location`，也不使用跨源 `3xx` 自动跳转：

```json
{
  "schemaVersion": 1,
  "data": {
    "packageId": "mod:pub_v1_0123456789abcdef0123456789abcdef.example",
    "version": "1.2.3",
    "artifact": {
      "sha256": "<lowercase sha256>",
      "byteLength": 123456,
      "mediaType": "application/vnd.daoyuan.dymod+zip"
    },
    "signingKeyId": "<dymod signing key id>",
    "download": {
      "url": "https://<private-blob-provider>/<exact-signed-object>",
      "validUntil": "2026-07-24T12:34:56.000Z"
    }
  }
}
```

该 response 使用 Workshop Registry domain 拥有的独立
`artifactDownloadCapabilityResponseCodec` lineage：writer 只输出 v1，浏览器
从 `unknown` 解码，未知未来版本失败关闭。现有
`artifactDownloadResponseCodec` 的 `artifact.downloadUrl` 表示 canonical
同源 Workshop API path；禁止把该既有字段原地改解释为 presigned URL。

服务端在编码前必须再次校验 response 中的 package、exact version、artifact
identity、signing key、HTTPS URL 和 `validUntil` 都来自本次已验证的 current
Registry、private object fact 与 signer 结果。`download.url` 只允许绝对
HTTPS、无 userinfo、无 fragment 的 exact capability；Envelope 不提供独立的
private pathname、Store identity、provider credential 或可扩大 operation/TTL
的字段。签名 URL 可能按 provider 规则包含 pathname，但该路径本身没有授权
含义。

浏览器只在 Envelope 精确匹配当前固定计划的 package/version/artifact identity
且 `validUntil` 尚未到期时发起第二跳。第二跳固定为独立 `GET`，使用
`credentials: "omit"` 与 `referrerPolicy: "no-referrer"`，不添加 Cookie、
`Authorization`、`DPoP` 或其它 DaoYuan credential header；即使 provider
发生后续 redirect，这些凭据也不存在。短期 URL 只留在当前操作内存，不进入
Auth facade 的 canonical resource request、浏览器持久存储、controller 消息或
错误上下文。首跳网络结果未知时不自动重放签发；由当前用户操作显式重试。

`HEAD` 是已鉴权、method-bound 的只读预检，不是下载能力签发的别名。它仍执行
与 `GET` 相同的 request shape、Cookie/DPoP、共享 consumer limiter、canonical
resource 与 current Registry 可安装性检查，成功时返回 `200` 空响应，并沿用
现有 `X-Daoyuan-Artifact-SHA256` 与
`X-Daoyuan-Artifact-Byte-Length` 公开 identity headers。`HEAD` 不调用 private
Blob signer 或下载计数 authority，不产生 `artifact_url_issued`，也不返回
`Location`、presigned URL、`validUntil`、private pathname、Store identity 或
provider metadata。signer/计数 authority 故障不影响合法 `HEAD`；预检成功也
不保证之后的 `GET` 一定成功。

当前 route 的通用 `createWorkshopRegistryHeadHandler(GET)` 会执行 `GET` 再投影
响应 headers，因此当前 public artifact 的 `HEAD` 会继承 `307 Location`。
Patch 1 必须把 artifact route 从该通用投影中拆开，让 `GET` 与 `HEAD` 只共享
签发前的鉴权、limiter、canonical resource 和 current Registry authority，
不得让 `HEAD` 调用完整 `GET` handler 后再剥离 body。

短期签名 URL 是 Bearer capability，不是持续回查 Workshop session 的连接。
它在过期前可以被复制和重复使用；退出登录不会主动撤销已经签发的 URL。该
限制属于已确认威胁模型，不增加 per-URL revoke store 或单次消费数据库。

签发 service 不新增一份 `available` / `yanked` / `withdrawn` 状态表。它必须
直接复用现有 current-snapshot artifact loader/projector 的可安装性判定，或
把该判定小范围提取为 Registry server 内唯一的可复用 authority。Patch 1 只
把判定成功后的 public locator 投影替换为 server-owned private object fact
与短期签名；原有 Workshop 上架、下架、恢复和精确版本可安装规则保持不变。

URL 过期后，客户端只能重新请求 Workshop 安装入口。重新签发必须再次验证
登录、release 可安装性和当前环境，不得延长旧 URL、降级为 public locator
或让客户端提交旧 token 换新 token。

300 秒只约束每个新的 private Blob HTTP 请求是否仍可凭该 URL 被接受。已经
在过期前被 Blob 接受的 response 不要求 Workshop 建立中途断流通道；过期后
发生的重试、Range 或新 GET 必须失败，客户端再从 canonical 安装入口重新
鉴权和签发。Patch 1 不增加 URL refresh endpoint、续租状态或后台保活。

### 4.3 下载排行原始事件

下载排行的服务端原始事件固定为 `artifact_url_issued`：请求已经通过认证、
consumer limiter 与 current Registry 可安装性检查，private Blob signer
成功返回并经服务端校验为当前 exact artifact 的 300 秒 URL，计数 authority
已经原子确认该 subject/artifact 当日资格并完成必要的累计更新，Workshop
即将返回成功签发响应。

以下情况不产生该事件：

- 任何 `HEAD` 预检，无论成功或失败；
- 未登录、认证无效、consumer 超限或依赖不可用；
- package/release 按 current Registry 的既有规则不可安装；
- private object fact 不匹配、signer 失败或签发结果校验失败；
- 计数 authority 不可用、原子去重/聚合失败或返回非法结果；
- 浏览器随后对 Blob 的 GET、Range、重试、缓存命中、过期或传输失败；
- controller 验签、解包、计划确认或 Tavern 写入成功/失败。

因此公开所称“下载次数”的精确定义是“成功签发下载能力的计数”，不是完整
bytes 传输证明、安装完成数或使用量。客户端不提交计数事件，也不通过完成
callback 增加次数；签发 service 从自己的已验证 consumer subject、
`packageId + exact version + artifact identity` 构造服务端事件。公开查询只
暴露聚合结果，不暴露 consumer subject、签名 URL 或逐用户历史。

排行计数按北京时间自然日去重。签发 service 使用与 Cookie/DPoP transport
无关的同一 consumer subject，并以：

```text
beijingDay + consumerSubject + packageId + exactVersion + artifactSha256
```

作为计数资格。该组合在同一自然日第一次成功 `artifact_url_issued` 时为聚合
值贡献 `1`；重复点击、并发签发、URL 过期重签、Range 或 transport 切换都
不能再次贡献。次日第一次成功签发可以再次计数；同一 package 的不同 exact
version / artifact 在同一天各自拥有独立资格。

资格判定与聚合增量必须在服务端原子完成，直接复用 applause 已有的北京时间
period 与 account-day 原子状态模式；不能用进程内 Set、先读后写或客户端
idempotency key。去重 subject 只用于服务端 policy-scoped HMAC/Redis key，
不得公开 Discord ID 或可跨 policy 关联的身份。

计数 authority 属于签发成功条件，不是 `after()`、日志或 best-effort
analytics。signer 可以先在服务端内存产生候选 URL，但只有计数 authority
成功返回权威结果后才能把 URL 写入响应。计数读取、去重或聚合失败时返回稳定
`503 SERVICE_UNAVAILABLE` 与有界 `Retry-After`，丢弃候选 URL，不写入响应、
日志或重试上下文，也不产生 `artifact_url_issued`。不增加 outbox、异步补计
或客户端完成回调。

该 fail-closed 边界只适用于 limiter/计数 durable authority。公开排行查询的
Runtime Cache/CDN 仍只是可丢失的读优化：缓存故障正常回源，不能阻断一个
健康 authority 的查询。

### 4.4 下载量查询 API 与缓存

主排行主体固定为稳定 `packageId`，把该 MOD/DLC 全部 exact version /
artifact 的有效计数相加。同一 subject 在同一天下载同一 package 的两个不同
exact artifact，会按已确认的 artifact 级去重规则分别为 package 聚合贡献
一次。Patch 1 不建立 exact-version 排行。

下载量通过匿名公开 API 提供。Workshop 目录卡片与 package 详情使用下载图标和
compact 数字展示历史累计值；目录批量读取当前页最多 60 个 package，避免逐卡片
请求。当前仍不增加榜单页面或独立客户端 store，三个查询 API 也不接受任何排序
参数；目录排序是纯客户端展示状态，规则见
[`workshop-content-platform.md`](./workshop-content-platform.md) §7：

```text
GET|HEAD /workshop/api/registry/downloads/rankings?ps={pageSize}&pn={pageNumber}
GET|HEAD /workshop/api/registry/packages/{packageId}/downloads
GET|HEAD /workshop/api/registry/downloads/counts?packageId={packageId}[&packageId=...]
```

分页排行只接受 `ps` 与 `pn` 两个 query 参数；两者都是 canonical 十进制正
整数，`ps` 最大 `100`。缺失、重复、空值、前导零、超限、额外参数或会造成
安全整数 offset 溢出的组合返回稳定 `400`。超出最后一页返回成功空 `items`，
不把大页号映射回最后一页。单 package endpoint 不接受 query，并以既有
canonical `packageId` schema 校验 path。

目录批量接口只接受 `1..60` 个 canonical、唯一且按 binary ascending 排序的
`packageId` 参数，返回当前 Registry 中仍公开可见的请求子集。单次读取使用同一
authority 快照；withdrawn 或不存在的 package 被省略，避免旧 pinned Registry
客户端通过计数接口重新暴露 tombstone。

三个 API writer 都只产生当前版本 Envelope。分页响应固定为：

```text
asOf + pn + ps + totalItems
+ items[{ rank, packageId, downloadCount }]
```

`downloadCount` 是该 package 全部版本的历史累计有效签发数；排序固定为
`downloadCount DESC`，相同计数按 `packageId` binary ascending，`rank` 是该
稳定全序中的一基位置。单 package 响应固定为
`asOf + packageId + downloadCount`；目录批量响应固定为
`asOf + items[{ packageId, downloadCount }]`。三个接口都不接受
period/window/sort 参数，也不返回 day/week/month/year 维度。HEAD 与 GET 使用
完全相同的参数、快照、状态码与缓存语义，但不返回 body。

公开可见性直接继承既有 Registry 投影，不为排行维护第二套状态：

- durable aggregate 按稳定 `packageId` 保留历史累计值，release yank、package
  withdraw、恢复或当前没有可安装版本都不清零、不搬移计数；
- 主排行只包含当前 public Registry 中 `available` 且至少有一个
  `available` release 的 package；
- withdrawn 或不存在的 package 不进入排行，单 package API 按既有公开详情
  语义返回 `404`，不借计数接口重新暴露 tombstone；
- package 仍为 available、但全部 release 已 yanked 时不进入主排行；由于其
  精确历史详情仍公开，单 package API 继续返回累计 `downloadCount`；
- package 恢复或重新拥有可安装 release 后，原累计值重新进入主排行，不从零
  开始，也不补算隐藏期间不存在的签发事件。

缓存边界直接参考 applause rankings：

1. durable aggregate 是唯一 authority；Runtime Cache（历史 Vercel 线为 Next.js/Vercel Runtime Cache）与 CDN
   都只是公开读优化，缓存故障必须回源，不能改变计数或 API 可用性。
2. Runtime Cache 保存一份已解码再编码的当前版本规范排行快照，不按 `pn/ps`
   为每页重复读取 durable store；分页 API 从同一快照稳定排序后切片，单
   package API 从同一快照按 `packageId` 精确投影。
3. Runtime Cache key 至少绑定 schema version、部署环境以及影响公开 package
   投影的 Registry identity；未知、未来或不匹配快照失败关闭并回源。并发
   miss 使用同一个 in-process singleflight。
4. Runtime Cache value 复用 HTTP response codec；读取把外部值视为 `unknown`
   并经 Zod/versioned Envelope 解码，writer 只写当前版本。后台 cache write
   使用 `after()`，失败不把成功的 authority read 改成失败响应。
5. Runtime Cache 与 CDN 共用从 authority `asOf` 开始的 15 秒传播预算：
   最多 11 秒 public `s-maxage`，最后 4 秒保留给整数秒 Age、cache miss 与
   前台传输。排行是历史累计总量，没有自然 period 换代或 period cache key。
6. 成功响应使用
   `Cache-Control: public, max-age=0, must-revalidate`、
   `Cloudflare-CDN-Cache-Control: public, s-maxage={0..11}`（历史 Vercel 线为
   `Vercel-CDN-Cache-Control`）、环境隔离的 `Cache-Tag`（历史 Vercel 线为
   `Vercel-Cache-Tag`）与 authority-age metadata。`s-maxage=0` 时使用
   `no-store`，不能发送已经过传播预算的 snapshot。
7. CDN 按 canonical path/query 缓存最终分页或单 package HTTP 响应；Runtime
   Cache namespace、tag 与 key 使用 Workshop download 专属前缀，不与
   applause、Preview 或 Production 共享。
8. 这些匿名聚合响应不进入 Service Worker、浏览器持久存储或 auth/session
   cache，也不返回 consumer subject、逐用户去重状态或签名 URL。

## 5. V2 iframe 与本地 controller

Workshop iframe 仍是 artifact 网络获取方；Scripts controller 不接收 Cookie、
session、presigned URL、delegation token 或 private Store credential，也不
从 Tavern origin 直接访问 Blob。

iframe 只把已经取得的原始 `.dymod` bytes 和固定公开 identity 通过既有有界
transferable buffer 协议交给 controller。controller 继续独立验证：

- 固定 Registry identity 与 ReleaseDocument/artifact identity；
- artifact 完整 SHA-256 与 byte length；
- `.dymod` 历史 manifest 原文 Ed25519 签名；
- strict ZIP profile、文件闭包、ordering、schema 与 hard caps。

成功下载不等于允许 Tavern 写入；controller 的 snapshot CAS、ownership、
preview/plan binding 与 D-007 首错停止模型保持不变。presigned URL、下载时间
和 Workshop account 不进入 Tavern ledger 或 `planHash`。

不需要新 artifact bytes 的纯卸载、关闭或本地修复是否仍要求在线登录，由
既有计划输入决定：Patch 1 不为了证明在线而下载无关 artifact。任何真正发起
private `.dymod` 获取的路径都必须经过本规格的登录入口。

## 6. 缓存与 URL 泄漏边界

- public Registry、ReleaseDocument 与图片继续使用既有 public immutable
  cache policy。
- private `.dymod` 可以由 R2 exact-object presigned GET 提供读取（历史 Vercel 线为 Vercel Blob 签名 URL），但
  private object 本身不能因缓存变成匿名 public。
- Workshop API、HTML/RSC、Service Worker、Cache Storage、`localStorage`、
  IndexedDB 和应用日志不得持久化仍有效的签名 URL。
- 业务状态只保存 artifact hash/length 和公开 package/release identity；
  重试时重新请求安装入口，不从持久化 URL 恢复。
- 下载能力 JSON 响应和 Blob 请求都使用 `no-referrer`；Workshop 不把签名
  URL 作为站内导航、分享链接、analytics 属性或错误上下文。

浏览器或用户已经取得的 `.dymod` bytes 不可被远程撤回。Patch 1 不把浏览器
HTTP cache、内存 buffer 或用户文件系统描述成平台可撤销存储。

## 7. 迁移与兼容

Patch 1 实现不能只把新入口加登录，同时继续把相同 `.dymod` 留在 public
Store；那只是隐藏入口，不满足已确认目标。

每个环境的切换顺序至少为：

1. 为已发布 release 写入并验证 private Store artifact 副本；
2. 部署能够读取 private publication fact、验证登录并签发 exact URL 的
   Workshop runtime；
3. 发布不再暴露 public artifact locator 的 Registry Index v2；
4. 验证匿名 direct URL 失败、登录签发成功、过期 URL 失败和 controller
   验签成功；
5. 再按独立、可恢复的 cleanup 计划移除仍存在的 public artifact 对象。

既有 public URL、第三方缓存或用户已经下载的 bytes 无法获得追溯保密性。
Patch 1 只保证切换完成后的新匿名读取被 private Store 拒绝，不声称撤回历史
公开内容。

Preview 与 Production 分别迁移、分别验收，不跨环境复制 credential 或签名
URL。本文不授权执行 Blob 复制、删除、Registry 发布、部署或 Production
切换。

### 7.1 并行实施边界

以下 workstream 可以按本文同时开工，只有列出的 contract 发生依赖：

| Workstream | 唯一拥有 | 只消费 |
| --- | --- | --- |
| Shared Auth | `@daoyuan/auth` 的 `ConsumerPolicyId`、browser codec/facade 与 server-only `workshop.artifact-download.v1` definition/verifier primitive | 不读取 Registry、Blob、计数或 Firewall |
| Wiki Auth | OAuth、30 天 grant、token exchange、access-token mint 与全局 policy registry composition | Shared Auth policy definition；不实现 Workshop route |
| Workshop artifact | capability response codec、Cookie/DPoP resource composition、subject limiter、current Registry admission、计数、private object fact 与 signer | Shared Auth verifier；不签发 OAuth/grant/access token |
| Workshop publication | private artifact object ledger、Index v2 writer/v1 reader migration 与 public-object cleanup plan | Workshop Registry domain identity；不实现认证 |
| Workshop Firewall | `apps/workshop/tooling` 中四条托管规则的 manifest、dry-run/sync/readback 与独立 emergency activation | 精确 route regex；不进入 Auth claims 或 runtime business service |
| V2 iframe/controller | iframe 的 Envelope decode、无凭据 Blob 第二跳、bytes hash/length；controller 的既有最终验签/解包 | Shared Auth facade 与 capability codec；iframe 不把 credential/签名 URL 传给 controller，controller 不接收 Store fact |

为避免并行分支复制契约，三个共享碰撞点各只有一个 writer：

1. Shared Auth workstream 先固定 policy definition/export，Wiki 与 Workshop 只
   import，不各写一份常量；
2. Workshop artifact workstream 固定 capability response codec，iframe 只
   import decoder，不手写 Envelope；
3. Workshop Registry domain 固定 current installability authority，publication
   与签发 route 都调用它，不分别实现 yank/withdraw 状态机。

各 workstream 可以在固定 contract 上独立提交；最终启用
`workshop.artifact-download.v1` 必须等待 Wiki mint、Workshop verifier/route、
browser policy、private object/Index v2 与目标环境 Firewall 同时就绪。Scripts
controller 不构成启用依赖，只需保持现有原始 bytes 验证回归通过。

## 8. 验收标准

最低验收矩阵包括：

- 匿名请求 canonical 安装入口返回 `401`，不产生 Blob 签名调用；
- primary Cookie、embed Cookie 与合法
  `workshop.artifact-download.v1` DPoP consumer 都进入同一个 artifact
  authority 与签发 service；
- Wiki token mint 与 Workshop resource verifier 必须消费同一个共享 policy
  definition；任一侧改写 method、audience、scope、TTL 或 route 都失败；
- applause DPoP token 不能下载 artifact，Workshop download token 不能调用
  applause 或任何 Workshop 高风险接口；
- 旧 grant 不含 Workshop policy 时只触发一次明确重新登录，新 credential
  提交后原下载意图最多继续一次，不能循环 OAuth；
- Cookie 不可回传的受支持嵌入上下文直接复用现有 consumer DPoP flow，不出现
  第二套 OAuth、token coordinator 或自定义 Bearer；
- 只有 pathname 的匿名 private Blob 请求不能读取 bytes；
- 已鉴权 `GET` 只能取得所选 exact release 的 GET URL，不能扩大到其它 pathname、
  HEAD/PUT/DELETE 或 Store；
- 已鉴权 `GET` 返回 `200` 下载能力 Envelope v1 且没有 `Location`；浏览器从
  `unknown` 解码并核对 package/version/artifact identity 后，以
  `credentials: "omit"`、`no-referrer`、无 Cookie/Auth/DPoP headers 的独立
  Blob GET 读取 bytes；现有 canonical API `downloadUrl` 字段没有被偷换语义；
- 已鉴权 `HEAD` 成功返回 `200` 空响应和公开 artifact identity headers，但
  不调用 Blob signer/计数 authority，不返回 `Location`、URL、`validUntil`
  或 private object metadata，也不产生 `artifact_url_issued`；
- `HEAD` 与 `GET` 共用 request-shape、认证、policy-scoped limiter 和 current
  Registry 语义；当前通用 GET-to-HEAD 投影必须被 artifact route 的独立
  preflight handler 取代；
- URL 在服务端签发后的 300 秒有效期内读取正确 bytes，过期后的新 GET、Range
  或重试失败；
- URL、delegation/client signing token 与 private credential 不进入公开
  Registry、ReleaseDocument、HTML/RSC、浏览器持久存储、日志或错误正文；
- available release 可以下载；yanked、withdrawn、missing release 不签发；
- 在旧 generation 或旧客户端计划仍把版本标为可安装、但服务端 current
  Registry 已按既有规则判定不可安装时，不签发 URL；
- 上架、下架、恢复后的签发结果与既有 Workshop artifact loader 对同一
  current Registry 的判断一致，不在 Blob 签发层维护第二套状态规则；
- 只有即将返回成功签发响应的请求产生 `artifact_url_issued`；认证、限流、
  availability、signer、计数 authority 或结果校验失败均不产生；
- 计数 authority 故障返回 `503` 且响应不含 `Location`、签名 URL 或 private
  locator；不能先交付 URL 再异步补计；
- Blob GET/Range、传输结果、controller 或 Tavern 操作不会额外增加签发计数；
- 同一 subject 对同一 `packageId + exactVersion + artifactSha256` 在北京时间
  同一自然日最多贡献一次，Cookie/DPoP 切换或并发请求不能绕过去重；
- 排行分页 API 只接受有界 `ps/pn`，单 package API 返回同一快照中的精确
  `packageId` 下载量，目录批量 API 从同一快照投影最多 60 个公开 package；
- 目录卡片与 package 详情以下载图标和 compact 数字展示累计值；读取失败只让
  该弱化指标显示不可用占位，不阻断 Registry 浏览或安装；
- 排行固定按历史累计 `downloadCount DESC, packageId ASC`，分页与单 package
  响应都没有 period/sort 参数或日周月年字段；
- Runtime Cache miss/写入失败回源 durable aggregate；CDN 与 Runtime Cache
  共用 `15s = 11s shared + 4s headroom` 传播预算；
- withdrawn package 的单包计数为 `404`；available 但全部 release yanked 的
  package 只允许单包计数读取、不进入排行；恢复后沿用原累计值；
- public Registry、README、ReleaseDocument 和图片仍可匿名读取；
- Production/Preview credential 与对象严格隔离；
- Workshop edge provider 的精确 method rule 拒绝 artifact route 上除 `GET`/`HEAD`
  外的方法；边缘使用 provider-specific network characteristics 的固定窗口把两种方法合计限制为 `50/10s`，应用层再
  按同一稳定 Cookie/DPoP subject 合计限制为独立 policy 的 `120/60s`；
- Preview 与 Production 各有一条只覆盖精确 artifact route、仓库默认关闭的
  emergency stop；普通 WAF 同步不改变其线上激活值，显式启停和 apply 均完成
  目标环境、rule ID、发布后回读与零 drift 验证；
- 边缘 deny/`429` 不删除 Cookie 或 DPoP grant、不产生 signer/计数调用；
  emergency stop 生效后不能撤销此前已经签发且仍在 300 秒内的 URL；
- 下载 bytes 的 length/hash 与 Registry identity 一致；
- controller 对篡改、错 release、坏签名、坏 ZIP、超限或未来 schema 继续
  失败关闭；
- provider/signing/Registry 不可用时不回退 public URL 或服务端无鉴权代理；
- 迁移验收确认 public Store 不再保留可匿名读取的正式 `.dymod`。

## 9. 明确不做

- 不阻止已登录用户复制短期 URL 或转发已下载 `.dymod`。
- 不把 package 变成付费 entitlement、订阅、许可证或设备席位模型。
- 不新增 DRM、逐用户 artifact、账户水印或设备绑定密钥。
- 不把 `.dymod` bytes 代理穿过 Next.js Function 作为默认下载路径。
- 不让 Tavern controller 持有 DaoYuan 登录凭据或 Blob credential。
- 下载排行不等于安装次数、活跃使用量或 Tavern 实际写入次数，不能用于授权
  或改变 release 可安装性。
- 不因 private artifact 改变 `.dymod` Ed25519 平台签名语义。

## 10. Patch 1 决策登记

| ID | 决策 | 状态 | 当前建议 |
| --- | --- | --- | --- |
| P1-D001 | 展示与 artifact Store 边界 | 已确认 | 展示 public；`.dymod` private |
| P1-D002 | 下载授权形式 | 已确认 | 登录后 exact-path、GET-only、短期签名 URL |
| P1-D003 | 防盗威胁模型 | 已确认 | 防匿名直链/抓取；不防登录用户再分发 |
| P1-D004 | Registry locator 演进 | 已确认 | Index v2 移除 public artifact pathname |
| P1-D005 | 普通下载的认证等级与 fallback | 已确认 | 与 `wiki.applause.v1` 一致：consumer；primary → embed Cookie，必要时 DPoP；DPoP 只授权服务端签发 endpoint，不直接授权 Blob |
| P1-D006 | 是否要求 Workshop profile/RBAC | 已确认 | 与普通 applause consumer 一致：不读取或创建 Workshop profile，不执行 RBAC |
| P1-D007 | 签名 URL TTL | 已确认 | 服务端签发后固定 300 秒，不滚动；过期后重新完整鉴权 |
| P1-D008 | 当前可安装事实的 authority | 已确认（继承既有规则） | 只信服务端 current Registry；版本资格完全沿用现有 Workshop 上下架规则，不新增决策 |
| P1-D009 | 应用层 consumer 防滥用边界 | 已确认 | 复用 limiter primitive，但使用独立 Workshop policy/keyspace；Cookie/DPoP 归一为同一 subject，`GET + HEAD` 合计每 60 秒 120 次，`429 + Retry-After` |
| P1-D010 | 下载次数排行 | 已确认 | `packageId` 历史累计总量；仅 `ps/pn` 分页排行 API + 单包计数 API；无 period/前端；复用 applause 缓存 |
| P1-D011 | 下架与历史计数的公开可见性 | 已确认 | 计数保留；排行与单包 API 继承现有 public Registry 可见性，恢复后沿用累计值 |
| P1-D012 | 计数 authority 故障时是否签发 | 已确认 | fail closed：返回 `503` 且不交付签名 URL；Runtime Cache/CDN 故障仍回源 |
| P1-D013 | artifact `HEAD` 是否签发和计数 | 已确认 | `HEAD` 只做已鉴权预检并返回公开 identity headers；不调用 signer/计数、不返回 `Location`、不产生 `artifact_url_issued`；只有 `GET` 签发和计数 |
| P1-D014 | `GET` 如何把短期下载能力交给浏览器 | 已确认 | `200` 专用版本化 JSON Envelope；浏览器以 `credentials: "omit"`、`no-referrer`、无 Cookie/Auth/DPoP headers 的独立请求读取 Blob；不沿用跨源 `307` 自动跳转，也不偷换现有 canonical API `downloadUrl` 语义 |
| P1-D015 | Workshop artifact 双层限流与紧急停止 | 已确认 | Workshop edge provider 精确允许 `GET/HEAD`；provider-specific network `50/10s` 与应用 subject `120/60s` 独立叠加；Cloudflare 当前使用 `cf.colo.id + ip.src`，JA4 只在 entitlement 可用并经评审后加入；Preview/Production 各一条默认关闭、独立显式启停的 exact-route emergency stop |

其余 HTTP adapter、Zod codec、provider 调用和测试夹具等能由现有仓库能力推导
的实现细节，不升级成额外产品决策；若后续扩大产品或安全边界，再追加新的
显式 decision。
