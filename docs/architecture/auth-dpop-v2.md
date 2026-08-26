# Auth DPoP v2 持久化消费者凭据规格

状态：历史目标设计（2026-07-24）；实现后的当前 wire 版本与兼容范围以
[`discord-auth-spec.md`](./discord-auth-spec.md) 和
[`schema-evolution.md`](./schema-evolution.md) 为权威。

架构决策见 [`2026-07-24-persistent-dpop-consumer-grants.md`](../decisions/2026-07-24-persistent-dpop-consumer-grants.md)。本文保留最初定稿时的 v1 lineage 与发布推导，不应被当作当前 wire schema 清单，也不得据此声称任一运行环境已经完成协调部署。

## 1. 目标

DPoP v2 让无法可靠回传 Cookie 的 TauriTavern/WebView 消费者在关闭并重新启动宿主后，能够从本地持久凭据静默恢复受限授权，不必每次重新完成 Discord OAuth。

“关闭 TauriTavern”与“退出登录”是不同动作：

- 关闭或重启宿主保留合法持久凭据，下一次启动静默恢复。
- 用户主动退出登录时把当前 Wiki origin 下的 DPoP 状态原子推进为新的匿名 generation；下一次使用需要重新登录。

## 2. 权限边界

DPoP v2 只服务于服务端显式登记的低至中风险 consumer policy：

- 当前已实现的 `wiki.applause.v1`；
- 已确认但尚未实施的 `workshop.artifact-download.v1`，用于 Cookie 无法回传的
  受支持嵌入上下文请求 Workshop 服务端为当前可安装的正式 `.dymod` 签发
  短期下载能力。

目标文档中的 policy 登记不是当前运行时授权。任何新增 consumer 必须先在本
规格登记精确 method/path、audience、scope、grant/access TTL、最大业务损失、
配额、限流、幂等与恢复语义，再由 Wiki 签发侧与对应资源服务的 route
composition 分阶段显式启用。

DPoP v2 不得：

- 转换为 Cookie session 或 `WorkshopActor`；
- 读取或修改草稿、submission、审核材料、未发布 artifact、作者 private asset、
  quarantine、发布状态、角色、处罚或管理员状态；
- 授予作者、审核员、发布者、角色管理或管理员能力；
- 通过路径、方法、audience 或 scope 通配形成通用用户 Bearer/DPoP 框架。

Blob 的物理存储等级不单独决定 DPoP 风险等级。Patch 1 把已经发布、公开列入
Registry 的正式 `.dymod` 放入 private Store，只是为了阻止匿名永久直链；
该对象仍可通过以下唯一例外由低至中风险 consumer 取得：

1. DPoP principal 只调用 canonical Workshop artifact endpoint，不直接用
   DPoP credential 调用 Blob provider，也不能选择 pathname，或接收独立的
   private object fact、Store identity、delegation token、client signing token
   或 Store credential；最终短期 URL 可能包含 provider pathname，但 pathname
   本身不是授权；
2. Workshop 服务端重新验证 token/proof、current Registry 可安装性、限流与
   下载计数 authority 后，才使用本环境凭据在服务端签发一个 exact-path、
   `GET`-only、固定 300 秒的 private Blob URL，并以 `200` 版本化 JSON
   Envelope 返回，不用跨源 `3xx`；
3. 客户端从 `unknown` 解码并核对 artifact identity，随后以
   `credentials: "omit"`、`no-referrer` 且无 Cookie、`Authorization`、
   `DPoP` headers 的独立请求使用该短期 Bearer capability 读取已发布 bytes。
   URL 在到期前可复制，
   已下载明文可再分发，退出不会撤销已签发 URL；这些限制属于 Patch 1 已接受
   的普通 consumer 威胁模型；
4. 该例外不扩张到同一 private Store 中的草稿、submission、quarantine、
   authoring asset 或任何未发布对象，也不允许客户端选择 pathname、Store、
   operation、TTL 或 Registry 可安装结论。

### 2.1 `workshop.artifact-download.v1` 目标登记

该 policy 与 `wiki.applause.v1` 使用同一份持久 key/grant，但 access token、
audience、scope、route、限流与资源服务完全隔离。目标登记固定为：

| 固定项 | 登记值 |
| --- | --- |
| method + resource | `GET` 或 `HEAD /workshop/api/registry/packages/:packageId/releases/:version/artifact`；两种 method 分别精确登记，动态段必须通过既有 canonical schema |
| audience | `urn:daoyuan:workshop:artifact-download:v1` |
| scope | `workshop:artifact:read` |
| access class | `consumer` |
| grant / access token TTL | grant 固定 30 天且不滚动；access token 固定 300 秒且只在内存 |
| resource proof freshness / clock skew | 最长 60 秒，允许 5 秒时钟偏差；每次请求使用新 `jti`，replay claim 保留 71 秒 |
| consumer request limit | 每个 policy-scoped consumer subject 每 60 秒最多 120 次；Cookie 与 DPoP 共用额度 |
| method 语义 | `GET` 是唯一能力签发路径；`HEAD` 只做已鉴权预检，不调用 Blob signer 或下载计数 authority |
| 业务计数幂等 | 仅成功 `GET` 可以产生 `artifact_url_issued`；北京时间同一自然日内，同一 subject 对同一 `packageId + exactVersion + artifactSha256` 最多贡献一次 |
| 恢复 | URL 到期重新完整鉴权；resource `401` 只执行第 6.3 节的一次 exchange + 一次原请求重试；未知 `GET` 结果不自动重放签发 |

`HEAD` 仍必须验证 access token、method-bound DPoP proof、canonical path、共享
consumer limiter 与 current Registry 可安装性；因此它不是匿名元数据旁路，也
消耗同一 policy 的 request limit。成功时只返回 `200` 空响应、现有公开 artifact
identity headers、`Cache-Control: private, no-store`、
`Cloudflare-CDN-Cache-Control: no-store`（历史 Vercel 线为 `Vercel-CDN-Cache-Control`）与
`Referrer-Policy: no-referrer`。它不得返回 `Location`、presigned URL、
`validUntil`、private pathname 或 Store metadata，不得调用 Blob signer、下载
计数 authority，也不得产生 `artifact_url_issued`。其 request shape、认证、
限流与 current Registry 失败状态和 `GET` 在签发边界前一致；signer 或计数
authority 的可用性不影响 `HEAD`。

成功 `GET` 只把 DPoP 用在 canonical Workshop 首跳。其下载能力响应使用
Workshop Registry domain 拥有的独立 Envelope lineage，固定返回
package/exact version/artifact identity、signing key、absolute HTTPS
`download.url` 与 `validUntil`，不返回 `Location`、private pathname 或 Store
metadata。现有 artifact response 中表示 canonical 同源 API path 的
`artifact.downloadUrl` 不得被偷换为 presigned URL。Blob 第二跳不经过 Auth
facade 的 resource adapter，也不得复制首跳 headers；这样 provider 或其后续
redirect 永远不会收到 DaoYuan Cookie/access token/proof。

该 policy 的 `120/60s` 是 Workshop 应用层按稳定 subject 计算的唯一身份限流，
Cookie 与 DPoP 共用、`GET` 与 `HEAD` 合计，并与 applause 使用独立 keyspace。
Workshop edge provider 还在认证前叠加 exact-route `GET/HEAD` method rule 与
provider-specific network characteristics 的 `50/10s` fixed-window edge limit；
Cloudflare 当前使用 `cf.colo.id + ip.src`，具备 entitlement 并经评审后才加入 JA4，
历史 Vercel Project Firewall 使用 IP + JA4。Preview、Production 各保留一条
默认关闭的 exact-route emergency stop。边缘层不是 consumer policy
authority；其 deny 或 `429` 不得清除 grant、触发 `reauth-required` 或改变
应用限流状态。emergency stop 只阻断新签发，不能撤销已经签发且仍在 300 秒
内的 Blob URL。

最大业务损失按 Patch 1 的已确认产品边界接受：持有合法 DPoP grant 与绑定私钥
的已登录 consumer，可以在 grant 最长 30 天生命周期内按 current Registry 和
上述限流反复请求全部当前可安装的已发布 `.dymod`，并可转发 300 秒 URL 或已
下载明文。系统不承诺 DRM、逐用户加密、单 grant 服务端撤销或阻止再分发；其
最大权限不包含任何未发布内容、写操作、Workshop profile/RBAC 或治理能力。

旧 grant 的冻结 allowlist 不会自动获得本 policy。客户端首次请求时必须按
第 3.3 节保留旧 bundle，并在用户明确同意后完成一次 OAuth；只有新 credential
transaction 提交后才继续原下载意图一次。不得用本地字符串修改 allowlist，
也不得因为 policy 缺失废弃仍可用于其它 consumer 的旧 bundle。

## 3. 已确认的凭据模型

### 3.1 IndexedDB 是客户端持久化事实源

DPoP v2 使用精确 Wiki origin 下的 IndexedDB 保存持久 credential bundle。`localhost`、`127.0.0.1`、不同 scheme 或端口属于不同 origin，也属于不同凭据空间。

持久私钥必须是 Web Crypto 生成的 P-256、ECDSA、不可导出 `CryptoKey`。不得把私钥导出或降级保存为 JWK、PKCS8、字符串、`localStorage`、Cookie、URL、BroadcastChannel、`postMessage`、Analytics 或日志。Tavern 父页面和 Scripts host bridge 不接收私钥、grant 或 access token。

access token、刷新中的 Promise 和待重试操作只存在于当前运行上下文内存，不写 IndexedDB。

DPoP v2 当前只建立一份 active credential bundle：一枚不可导出私钥和一枚绑定该私钥的持久 grant。不得预先为每个 `consumerPolicyId` 建立独立 key、grant、object store 或登录状态机。

IndexedDB 物理布局固定为：

```text
database: "daoyuan-auth-dpop"
database version: 1
object store: "state"（无 keyPath、无 index）
record key: "active"
```

记录使用 out-of-line key，通过 `state.put(value, "active")` 原子写入。记录的持久 schema v1 为：

```ts
type DpopPersistentStateV1 = {
  schemaVersion: 1;
  generation: string;
  credential: null | {
    privateKey: CryptoKey;
    publicJwk: JsonWebKey;
    grant: string;
  };
};
```

`privateKey` 必须是不可导出的 P-256 签名私钥。`publicJwk` 只用于生成 DPoP protected header 和计算 thumbprint，必须是与私钥匹配的 P-256 public JWK，且不得包含私钥参数 `d`。grant、私钥和 public JWK 只能作为同一条 `active` 记录在一个 read-write transaction 中原子提交。

grant 到期时间、冻结 policy allowlist 和其它 JWT claims 不重复持久化。v2 不建立历史表、token 表、consumer 表、migration journal、quarantine、多凭据记录或持久刷新状态。

`generation` 是退出、重新登录和迟到异步结果之间的 compare-and-swap guard：

1. 登录开始时读取并记住当前 `generation`；
2. OAuth 完成后，在一个 read-write transaction 中重新读取 `active`；
3. 只有持久 `generation` 仍与登录开始时一致，才能提交候选 credential；
4. 登录成功、主动退出和 `reauth-required` 都写入新的随机 `generation`；
5. 主动退出和 `reauth-required` 写入 `credential: null`，不删除 `active` 记录。

登录候选在提交前必须已完成本地结构验证。提交成功时把新 key、public JWK、grant 和新 generation 一次性写入；事务提交后才能更新内存认证状态。若 generation 已变化，迟到结果失败关闭，不得覆盖较新的登录、退出或失效决定。

首次初始化、损坏记录、未知未来 schema 或不可迁移记录统一原子替换为新的匿名状态：

```ts
{
  schemaVersion: 1,
  generation: crypto.randomUUID(),
  credential: null
}
```

正常初始化、退出、`reauth-required` 和记录级损坏只重写 DPoP 自己的 `active`，不删除整个 database、同 origin 的其它 IndexedDB 或任何 Web Storage。

若 database 本身无法按已支持版本打开、`state` store 缺失或结构损坏到无法重写 `active`，当前客户端必须关闭自己持有的连接，只对 `daoyuan-auth-dpop` 执行一次有界的 delete-and-recreate，并创建新的匿名 generation。该恢复只适用于 DPoP 专用 database，不得扩张到 origin 级清理；若删除被其它上下文阻塞或重建仍失败，则返回 `storage-unavailable`。正常凭据失效不得用删除 database 代替 generation transaction。

#### 持久 transaction 是成功条件

IndexedDB 是持久事实源，因此 credential transaction commit 属于认证操作本身，而不是成功后的 best-effort 副作用：

- DPoP 登录只有在新 `{ generation, credential }` transaction 提交后才成功；提交前不得采用候选 key/grant、继续原业务操作或广播；
- 主动退出立即清除当前运行上下文的 access token、刷新工作和 key 引用，但只有新的匿名 generation 提交后才报告退出成功；
- transaction abort、database open/upgrade failure、CryptoKey clone failure 或其它持久化失败统一成为稳定的客户端 `storage-unavailable` failure；
- `storage-unavailable` 不得降级为只存在内存的 v1 登录，不得写 `localStorage`/字符串私钥，也不得要求用户清除站点数据。

登录提交失败时销毁候选引用并保留原持久记录。退出提交失败时当前运行上下文保持未认证并明确报告退出未完成，但不能谎报旧持久 credential 已删除，也不能广播成功状态。

处理 `reauth-required` 时若匿名 transaction 失败，客户端同样清除当前内存并报告 `storage-unavailable`；用户随后明确重新登录时，允许以读到的当前 generation 为 compare-and-swap 基线，用新的合法 bundle 原子覆盖旧记录。兼容恢复不要求先成功写入中间匿名记录，但新登录本身仍必须以 transaction commit 为成功条件。

实现可以在当前操作内对可恢复的 IndexedDB open/transaction failure 做一次有界重试，但不得建立后台循环或第二持久介质。永久不可用的存储能力属于环境不可用，不得伪装成成功的 DPoP v2。

#### 跨页面失效同步

复用现有 `daoyuan:auth` channel 的版本化、无凭据 `session-changed` 消息。该消息只表示认证状态可能变化，不携带 generation、grant、key、token、账户标识或新的认证状态，也不是持久事实源。

登录、主动退出或 `reauth-required` 的 IndexedDB transaction 成功提交后，发起方广播一次 `session-changed`。接收方必须重新读取 `active`；若持久 generation 与当前内存 generation 不同，则立即丢弃所有内存 access token、刷新 Promise、私钥引用和待重试操作，再采用最新持久状态。

BroadcastChannel 是 best-effort 优化，不能成为正确性依赖。客户端还必须：

- 在每次受保护操作开始前读取 `active` 并核对 generation；
- 在既有 focus/visibility 恢复入口重新读取并核对 generation；
- 在 BroadcastChannel 不存在、构造失败或消息丢失时执行相同读取流程。

v2 不增加 `localStorage` 事件兜底、定时轮询、跨页面锁、leader election 或在消息中复制 credential。已经发出的请求不能被客户端退出可靠撤销；generation guard 只保证后续操作和迟到 OAuth 结果不会继续采用旧持久状态。

#### 现有 Cookie 优先级的持久化集成

Cookie principal 的选择、优先级与账户语义仍由现行 [`discord-auth-spec.md`](./discord-auth-spec.md) 定义，不属于 DPoP v2 的新策略。当前 browser facade 在确认有效 Cookie session 时已经清除内存 DPoP consumer credential；v2 只扩展该既有失效动作，使其同时在 `active` 中写入新的匿名 generation。

只有权威 session response 明确确认 Cookie session 有效时才执行该持久清理。网络失败、未知状态、匿名响应或普通 DPoP/resource failure 不得触发。transaction 提交后再清理剩余内存状态并广播。v2 不增加 subject 比对、账户冲突状态、双凭据关联或 Cookie/DPoP 自动兑换。

### 3.2 固定 30 天 grant 与短期 access token

grant 从 Discord OAuth 成功签发时起固定 30 天到期，不因启动、使用或换取 access token 而滚动延长。

access token 继续固定 5 分钟。客户端恢复持久 credential 后，可以在受保护操作需要且当前 access token 已到期或不存在时，使用合法 grant 和绑定私钥静默换取新的短期 access token；静默换取不能延长 grant 的绝对截止时间。

access token 只在受保护操作实际需要时按需取得。未到服务端返回的 `expiresAt` 时直接复用，到期后才调用 grant exchange；客户端不在启动时预取，不建立后台刷新 timer，也不增加任意的提前刷新窗口。实现只需避免同一 policy 在同一运行上下文中发起重复的并发 exchange，不把内存 Promise、缓存键或调度细节变成持久协议。

grant 到期后必须重新登录，并建立新的 credential generation。不得签发 30 天 access token，不签发无限期或滚动 grant。

### 3.3 grant 是无状态、服务端签名的 JWT

grant 是由 DaoYuan 服务端签名、客户端持有的 JWT。服务端不为每一枚 grant 建立 Redis、数据库或其它持久记录。

grant 必须绑定签发时的 DPoP public-key thumbprint 和服务端登记的 consumer policy。客户端不能提交或覆盖 audience、scope、TTL、route pattern、配额或限流。JWT 的 protected header、claims schema、issuer/audience 和 key derivation 由本节以下条款固定。

grant 包含服务端在 OAuth 成功时签发并冻结的精确 `consumerPolicyIds` allowlist。allowlist 只能包含当时已实施、已登记且允许持久授权的低至中风险 consumer；客户端不能提交、增加或替换其中成员。

静默换取每次只选择一个 grant allowlist 内的 `consumerPolicyId`。服务端还必须确认该 policy 仍存在于当前 registry 且仍允许 DPoP v2，再签发只绑定该 policy 的 5 分钟 access token。access token 的 audience、scope 和 route 继续来自服务端 policy，不从 grant 请求复制。

grant 签发后新增的 consumer 不自动加入旧 allowlist。用户首次使用该 consumer 时可以通过一次重新登录取得按当前服务端 policy set 签发的新 grant。

若当前客户端请求的已登记 policy 不在本地解码出的冻结 allowlist，客户端可以提示用户明确重新登录，但在新登录 transaction 成功前保留旧 bundle，使其它既有 consumer 继续可用。若 exchange 在 policy 已存在于 grant allowlist 时仍返回 `consumer-not-authorized`，客户端停止并保留 bundle，不猜测重新登录能够修复服务端 registry 或 route composition。

只有未来某个 Workshop consumer 具有明显不同的风险或用户授权含义时，才通过新的 spec/ADR 决定是否拆分独立 grant。当前不得为该可能性预建多凭据体系、通用授权组合器或 grant 管理 UI。

grant JWT 使用 `HS256`，签名 key 从现有 `DAOYUAN_AUTH_SESSION_SECRET` 通过 HKDF-SHA-256 派生。参数固定为：

```text
IKM: DAOYUAN_AUTH_SESSION_SECRET 解码后的现有 session secret
salt: "daoyuan-dpop-grant-key:v1"
info: "environment:<environment>"
L: 32 bytes
```

这里的用途隔离字符串是 HKDF `salt`；环境应用上下文是 HKDF `info`。该参数顺序与现有 DPoP access-token key 派生保持一致，只使用独立的 grant salt。grant、现有 DPoP access token 和 Cookie/JWE 不得直接共用同一派生 key。

DPoP v2 不新增 grant 专用环境变量、非对称签名基础设施、`kid` 路由或历史 key ring。session secret 更新可以使旧 grant 失效，并统一进入 `reauth-required` 恢复路径。protected header 的 `typ` 与 `alg` 由服务端固定并严格验证，客户端不能选择。

grant protected header 固定为：

```json
{
  "typ": "daoyuan-dpop-grant+jwt",
  "alg": "HS256"
}
```

grant payload 使用独立的 claims schema v1：

```text
schemaVersion: 1
iss: "daoyuan:<environment>"
aud: "urn:daoyuan:auth:dpop-grant:v1"
sub: <现有伪名化账户 subject>
iat: <签发秒>
exp: <iat + 固定 30 天>
consumerPolicyIds: <服务端排序、去重并冻结的非空精确列表>
cnf.jkt: <持久 P-256 public-key thumbprint>
```

grant schema 从 v1 开始；功能名称中的“DPoP v2”不是该 JWT lineage 的 `schemaVersion`。decoder 必须严格验证 protected header、issuer、audience、固定期限、伪名化 subject、policy 列表和 `cnf.jkt`。

grant 不包含 `jti`、服务端 grant ID、credential generation、Discord profile/guild/原始 ID、设备名、WebView/TauriTavern 版本、客户端 scope/audience/TTL 或其它权限字段。本地 credential generation 只属于 IndexedDB 原子替换元数据，不参与授权。

同一枚 grant 在固定 30 天生命周期内保持不变。只有完成 Discord OAuth 才能签发 grant；静默换取只返回新的 5 分钟 access token，不返回、不替换也不延长 grant。重新登录生成新私钥、新 grant 和新 credential generation。

无状态 grant 不做日常轮换。轮换不能让上一枚 JWT 失效，只会制造多枚同时有效的 grant，并引入服务端响应与 IndexedDB 提交之间不必要的崩溃窗口。服务端签名密钥或签名代际更新属于发布兼容问题，不属于 grant 日常轮换。

“无状态”只描述 grant 的签发与验证；DPoP proof replay、consumer 限流和业务配额可以继续使用现有短期服务端状态。

### 3.4 接受客户端撤销语义

无状态 grant 不支持服务端单独撤销某一枚 grant。主动退出执行以下客户端动作：

1. 清除当前内存 access token 和签名句柄；
2. 在 `active` 记录中写入新的匿名 generation 和 `credential: null`；
3. 通过同源、非识别性的认证状态消息通知其它正常运行的 DaoYuan 上下文清除对应凭据。

服务端签名的 grant 在密码学上仍可能有效到原定 30 天截止，但正常客户端移除绑定私钥后无法继续使用。已经在其它执行上下文中加载的私钥只能 best-effort 清除；同源恶意代码、被攻陷的运行上下文或完整设备失陷不因客户端 logout 获得服务端强制撤销保证。

服务端可以按签名代际全局拒绝一组 grant，但不能在保持 grant 完全无状态的同时承诺单设备、单 grant 即时撤销。

这一限制适用于所有获准的低至中风险 consumer，不只适用于 applause；高风险能力不得接受该退出模型。

## 4. 升级与自恢复硬约束

大量用户运行长期存在的 WebView。任何服务端、Scripts、Wiki 或协议升级都不得要求用户手工清除 IndexedDB、`localStorage`、站点数据或 TauriTavern 应用数据。

以下是 DPoP v2 的发布门禁：

1. IndexedDB 读取值一律视为 `unknown`，由版本化运行时 decoder 校验；writer 只写当前版本。
2. 新 reader 显式兼容和迁移所有仍受支持的历史正式 writer 版本。本文不承诺旧 reader 理解新 writer。
3. 损坏、无法迁移、与私钥不匹配或不再受服务端支持的 credential 可以要求重新登录。
4. 任一旧 credential 失败都不能永久遮挡新登录；成功的新登录必须能够原子安装新的 current credential。
5. 客户端只能自动清理自己拥有的 DPoP credential store，不得清空同 origin 的其它 IndexedDB、`localStorage` 或业务数据。
6. 若持久私钥无法反序列化、算法/usage/extractable 属性非法或实际签名失败，客户端按不可恢复 credential 处理，不导出、不修补密钥。
7. 未知未来版本失败关闭，不能被重新解释成 legacy scalar、旧 JWT 或匿名成功；恢复动作必须最终收敛到“清理 DPoP credential 后重新登录”。
8. 用户可以接受因不兼容升级重新登录，但重新登录必须建立独立的新 credential generation，并摆脱旧 grant、旧 key 或旧 token 的失败循环。
9. DPoP 登录与退出的持久 transaction 必须提交后才产生成功结果；`storage-unavailable` 不能被兼容层吞掉。

DPoP v2 不承诺旧 grant 跨服务端版本继续有效。新服务端可以停止接受旧 grant claims schema、签名代际或其它旧凭据语义，不需要保留覆盖最长 30 天自然到期时间的完整验证窗口。

服务端从 DPoP v2 首版起必须保留稳定、类型化的 `reauth-required` 结果。它只表示当前持久 credential 已不可恢复，客户端必须：

1. 立即停止使用对应 grant、私钥和内存 access token；
2. 自动用新的匿名 generation 替换自己拥有的旧 DPoP credential，不要求用户清除浏览器存储；
3. 允许下一次完整 OAuth 登录建立服务端当前格式的新 credential；
4. 确保新登录成功后，旧 bundle 即使仍有残留也不能重新成为 active。

任何服务端、客户端或持久 schema 不兼容都可以退化为一次重新登录，但一次使用当前客户端完成的重新登录必须恢复正常使用。若重新登录仍会签发或重新激活服务端已经拒绝的 credential，属于发布阻断故障。

### 4.1 `reauth-required` 用户流程

启动、Widget 初始化或后台恢复期间的静默换取若返回 `reauth-required`，客户端自动废弃旧 credential，但不得自动打开系统浏览器或启动 Discord OAuth。

客户端进入明确的“需要重新登录”匿名状态。用户下一次发起点赞、安装或其它受保护操作时显示登录 Dialog；只有用户明确点击“使用 Discord 登录”后，才启动 external OAuth。从设置页明确点击登录同样可以直接启动正常流程。

由受保护操作触发的重新登录成功后，客户端自动继续当前页面内存中原本的用户意图，不要求用户再次点击点赞或安装。该待继续意图不写 IndexedDB、Web Storage、URL 或消息协议；页面销毁后可以丢失，用户再次操作即可。

重新登录被取消或失败时不得执行原操作，也不得把失败意图留给下一次无关登录。

浏览器 bundle、grant JWT、attempt HTTP/Redis/OAuth state、token exchange request/response 与认证状态消息是不同 schema lineage，不能共用一个 `schemaVersion` 表达所有代际。各 lineage 均从本文登记的正式 v1 开始，后续按仓库 schema evolution 规范独立演进。

## 5. OAuth 签发与一次性交付

DPoP v2 复用现有短期、单次消费的 DPoP attempt relay，不建立新的 authorization-code、refresh-token 或 grant 恢复系统。

登录开始前，客户端读取当前持久 generation，生成候选 P-256 key pair，并用 public-key thumbprint 创建绑定 attempt。poll secret 只存在当前登录运行上下文内存；attempt 继续固定 5 分钟有效。

attempt 继续绑定触发本次登录的一个精确 `consumerPolicyId`。联合启用 Patch 1
前它只能是 `wiki.applause.v1`；联合启用后也可以是
`workshop.artifact-download.v1`。该 initiating policy 只绑定登录意图和 route
eligibility，不由客户端决定 grant 权限集合；callback 仍按服务端当前 registry
冻结全部允许持久授权的低至中风险 policy。

Discord OAuth callback 成功取得身份后，服务端必须：

1. 从服务端 registry 选择当前允许持久授权的精确 `consumerPolicyIds`；
2. 使用 attempt 的 `jkt`、伪名化 subject 与该冻结 allowlist 签发 30 天 grant；
3. 将 grant 仅作为该 attempt 的短期完成结果写入既有 relay；
4. 不创建 Cookie session，也不在 callback URL、HTML、BroadcastChannel、`postMessage` 或日志中暴露 grant。

relay 中短暂保存尚未交付的 grant 不构成 per-grant 服务端持久状态。它继续受 attempt 的 5 分钟 TTL、poll secret 绑定和单次消费约束，消费或到期后删除。

poll 成功结果只交付与原 `attempt/jkt` 匹配的 grant，不直接返回 access token，也不重复返回 grant expiry 或 policy allowlist。grant 的 `exp` 和 `consumerPolicyIds` 是这些字段的唯一持久事实。

客户端接收成功结果后必须：

1. 核对返回 attempt 与当前登录 attempt 完全相等；
2. 对 grant 结构、protected header、`cnf.jkt` 和必要 claims 执行有界本地解码，但不把本地解码当作服务端签名验证；
3. 在 IndexedDB read-write transaction 中重新核对登录开始时捕获的 generation；
4. generation 未变化时，将新 generation 与 `{ privateKey, publicJwk, grant }` 原子写入 `active`；
5. transaction 提交后更新内存、广播 `session-changed`，再按需调用 grant exchange 取得 access token 并继续原操作。

若 generation 已变化，客户端丢弃迟到结果和候选 key。若 relay 响应在单次消费后丢失，允许用户重新登录；v2 不增加二次领取、grant 恢复队列或服务端补偿记录。

项目尚未正式发布现有 DPoP attempt 契约，因此不为开发期 access-token success shape 建兼容层。v2 继续使用现有：

```text
POST /api/auth/dpop/attempt
POST /api/auth/dpop/attempt/result
GET  /api/auth/discord/start?mode=dpop&attemptId=...
```

attempt/create/result HTTP codec 继续以 `schemaVersion: 1` 作为首次正式发布版本。pending、cancelled 和 failed 状态保持原语义；succeeded 数据的正式 v1 shape 固定为：

```json
{
  "schemaVersion": 1,
  "data": {
    "status": "succeeded",
    "attempt": {
      "schemaVersion": 1,
      "data": {
        "attemptId": "<attempt id>",
        "consumerPolicyId": "<initiating registered policy ID>",
        "jkt": "<public-key thumbprint>"
      }
    },
    "grant": "<30-day signed grant JWT>"
  }
}
```

正式 v1 success 不再包含 `accessToken` 或 `expiresAt`。功能名称中的“DPoP v2”不等于任何 HTTP Envelope 必须使用 `schemaVersion: 2`。不新增 `/grant/attempt` 路由、`mode=dpop-grant`、双响应 codec 或开发期 v1 migration。

## 6. Grant exchange

DPoP v2 只新增一个窄作用域 grant exchange，不实现完整 OAuth token server：

```http
POST /api/auth/dpop/token
Content-Type: application/json
Accept: application/json
DPoP: <proof>
```

客户端固定使用 `credentials: "omit"` 和 `cache: "no-store"`，不读取、不写入也不混用 Cookie session。grant 只进入版本化请求体，不进入 URL，也不冒充 resource access token 写入 `Authorization`：

```json
{
  "schemaVersion": 1,
  "data": {
    "grant": "<30-day signed grant JWT>",
    "consumerPolicyId": "<selected grant policy ID>"
  }
}
```

### 6.1 Renewal DPoP proof

renewal proof 的 protected header 包含固定 `typ: "dpop+jwt"`、`alg: "ES256"` 和对应 public JWK；payload 包含：

- 至少 96 位密码学随机 `jti`；
- `htm: "POST"`；
- 由 `DAOYUAN_AUTH_ORIGIN` 和固定 path 构造的规范公开 `htu`；
- 当前 `iat`。

renewal proof 不包含 `ath`。`ath` 只用于携带 access token 的受保护资源请求；grant exchange 通过 grant 的 `cnf.jkt` 与 proof public-key thumbprint 相等来验证持有同一私钥。

服务端只接受短 freshness window 内的 proof，并在该窗口内对 `jti` 执行一次性 replay claim。暂不引入 DPoP nonce；短期 access token、短 proof freshness 和服务端 replay claim 是当前低至中风险 consumer 的固定边界。未来明显提高风险时必须另行决策，不能在 v2 首版预建 nonce 状态机。

### 6.2 服务端验证与成功响应

服务端依次验证：

1. 有界 HTTP body 与 Envelope v1；
2. grant 的签名、protected header、claims schema、issuer、audience、固定 30 天期限与冻结 allowlist；
3. proof 的 header、signature、`jti`、`htm`、`htu`、`iat` 和 replay claim；
4. proof key thumbprint 等于 grant 的 `cnf.jkt`；
5. 所选 `consumerPolicyId` 同时存在于 grant allowlist 与当前服务端 registry，并且该 policy 仍允许 DPoP v2；
6. access token 的 audience、scope、TTL 与 route policy 全部来自当前服务端 registry。

成功响应为 no-store Envelope v1，只返回一枚所选 policy 的 5 分钟 access token：

```json
{
  "schemaVersion": 1,
  "data": {
    "consumerPolicyId": "<selected grant policy ID>",
    "tokenType": "DPoP",
    "accessToken": "<5-minute access token>",
    "expiresAt": "<canonical ISO timestamp>"
  }
}
```

响应不返回、不轮换也不延长 grant。请求、响应和任何日志都不得记录 grant、proof 或 access token。

### 6.3 失败语义

exchange 使用自己的版本化成功/失败 codec。现有 Auth adapter 只按非成功 HTTP status 粗略分类，不足以决定持久 credential 的生命周期；v2 adapter 必须在非 2xx 响应上先执行有界 JSON/Envelope 解码，再按类型化错误采取动作。

错误响应使用独立 Envelope v1，并沿用仓库现有的 `{ error }` data shape：

```json
{
  "schemaVersion": 1,
  "data": {
    "error": "reauth-required"
  }
}
```

| HTTP | 错误 | 语义 | 客户端动作 |
| --- | --- | --- | --- |
| `400` | `invalid-request` | 请求体、Envelope 或其它非 credential 输入无效 | 保留 grant；停止本次请求 |
| `400` | `invalid-dpop-proof` | proof 签名、时钟、`htm`、`htu`、`jti` 或 replay claim 无效 | 保留 grant；最多使用新 proof 立即重试一次 |
| `401` | `reauth-required` | grant 已过期，或其签名、schema、issuer、audience、固定期限、`cnf.jkt` 已不受当前服务端接受 | 原子写入新的匿名 generation；等待用户明确重新登录 |
| `403` | `consumer-not-authorized` | policy 不在冻结 allowlist，或当前 registry 不再允许该 policy | 保留 grant；不得签发 token |
| `429` | `rate-limited` | exchange 请求超过服务端登记限制 | 保留 grant；只从 `Retry-After` header 取得重试时间 |
| `503` | `service-unavailable` | grant exchange 或 replay/security store 暂不可用 | 保留 grant；稍后重试 |

错误 data 不增加 message、reason、details、嵌套 cause 或 retry metadata。所有错误响应同样 no-store，且不得回显 grant、proof 或 token。

只有成功解码、HTTP status 为 `401` 且错误恰好为 `reauth-required` 时，才能用新的匿名 generation 替换持久 credential。普通 resource `401`、其它 status、非 JSON、未知未来错误 Envelope、网络失败或解码失败都不能被猜成 `reauth-required`，并且必须保留 grant。

`invalid-dpop-proof` 的自动恢复只允许重新读取当前 generation、生成全新 `jti` 和 proof，并立即重试原 exchange 一次；第二次失败即停止。`invalid-request` 与 `consumer-not-authorized` 不自动重试，`rate-limited` 与 `service-unavailable` 不建立后台任务。所有重试都受当前受保护操作的生命周期约束。

resource API 的 `401` 也不能直接删除持久 grant/key。客户端必须采用固定、无循环的恢复序列：

1. 丢弃该 `consumerPolicyId` 对应的内存 access token；
2. 最多静默调用一次 grant exchange；
3. exchange 成功时，为原 resource 请求生成新的 DPoP proof，并最多重试原请求一次；
4. exchange 明确返回 `reauth-required` 时，按既定流程废弃 bundle；
5. 新 token 对应的单次重试仍返回 `401` 时立即停止，保留持久 grant/key，并向上层返回稳定的 resource authorization failure。

客户端不得在 resource `401` 后循环换取 token、反复重放业务请求、猜测 credential 已失效或自动启动 OAuth。这里的单次重试只处理服务端明确返回、尚未执行业务操作的 `401`；网络中断或响应丢失后的 mutation 重试不属于本规则。

## 7. 模块所有权

DPoP v2 扩展现有认证组件，不建立第二套认证框架：

- `@daoyuan/auth/contracts`：拥有 attempt/result、token exchange success/error 与 `ConsumerPolicyId` 的 browser-safe Zod codec；所有 HTTP/Redis 边界从 `unknown` 解码。
- `@daoyuan/auth/browser`：在现有 facade/coordinator 下拥有 DPoP persistent-state codec、credential lifecycle、窄 storage port、IndexedDB default adapter、Web Crypto proof adapter、内存 access-token cache 和既有 session broadcast 集成。浏览器存储同样从 `unknown` 解码；不得建立第二个 auth coordinator 或 React 持久状态机。
- `@daoyuan/auth/server/dpop-consumer`：在 Wiki 与 Workshop 成为两个真实服务端
  消费者时，拥有 server-only 的 policy definition schema、共享 policy 的唯一
  规范定义、grant/access-token codec、key derivation、token/proof verifier
  primitive 与窄 replay/clock port；不读取环境变量、Redis、Registry、Blob 或
  任一 app source。
- `apps/wiki`：独占 Discord callback、grant mint/verify、attempt relay、
  `POST /api/auth/dpop/token`、access-token mint 和面向 OAuth/grant 的全局
  consumer registry composition。Wiki 从共享 server export 注册
  `workshop.artifact-download.v1`，不能复制或改写其 claims；服务端 secret、
  签发 route 与 provider 状态不得进入 browser package。
- `apps/scripts`：只打包和交付共享 browser client、Widget integration 与既有 external-auth host adapter；host bridge 仍只打开受约束 URL，不接收 credential。
- `apps/workshop`：拥有 artifact endpoint 的 route composition、共享
  `workshop.artifact-download.v1` resource verifier 的装配、resource replay /
  limiter / 计数 repository、current Registry authority、private object fact
  与 Blob 签发，以及 Workshop Project 的 exact-route Firewall manifest、
  dry-run/sync/readback 工具。它只把验证后的普通 consumer subject 交给下载
  service，不创建 `WorkshopActor`，也不拥有 OAuth、grant 或 access-token
  签发；Firewall 规则不进入共享 Auth policy。

不新增 auth service、token service package、storage package、grant manager、设备 UI 或跨 app source import。持久 store 的 compare-and-swap 与版本迁移收敛在一个 browser-owned repository abstraction；UI 只消费 facade 的类型化状态和动作。

## 8. 发布与回滚门禁

Wiki Auth、Workshop 与 Scripts CDN 是独立交付单元。DPoP v2 与 Workshop
artifact policy 必须分阶段启用：

1. 先部署 Wiki server，使 grant 签发、attempt relay、
   `POST /api/auth/dpop/token`、`wiki.applause.v1` 与稳定错误 Envelope 同时可用；
2. 在目标 Workshop edge provider 先 dry-run 并经独立远端授权装配 exact method、
   provider-specific `50/10s` network limit 与两条环境隔离 emergency stop，回读并确认其它规则、draft
   与优先级未漂移；再部署包含共享 verifier 与 artifact route composition 的
   Workshop，但在 Wiki grant registry 和客户端 policy 中保持
   `workshop.artifact-download.v1` 不可达；Cookie 下载路径可独立验收；
3. 确认目标环境 Workshop route、shared policy definition、Registry/Blob
   signer、replay/limiter/计数 authority 均就绪后，再由 Wiki 与 browser policy
   的同一发布批次启用 Workshop policy；旧 grant 按冻结 allowlist 触发一次
   明确重登录；
4. 在尚未改变 Production Scripts `latest` 前验证 Wiki + Workshop deployment
   的全部 v2 contract；
5. 显式发布 Preview Scripts，并在真实目标 Android WebView/TauriTavern 中完成
   持久 key、重启恢复、登录、退出、`reauth-required`、点赞与 private artifact
   下载闭环；
6. Preview 门禁通过后，才允许显式执行 Production Scripts release。

Production v2 Scripts 一旦发布，首个完整支持 DPoP v2 的 Wiki deployment 就成为服务端 rollback floor。Wiki 只能回滚到仍完整支持本规格的 deployment，或通过向前修复恢复；不得回滚到缺少 v2 attempt grant、token exchange 或稳定错误语义的 pre-v2 deployment。

pre-v2 server 对 v2 客户端可能只返回 `404`、旧 success shape 或无法解码的通用错误，重新登录也不能恢复，因此属于被发布门禁禁止的部署组合。客户端面对这种组合仍必须保留 IndexedDB credential 并显示服务暂不可用，不能自行清站点数据或降级到 v1。

该 rollback floor 不要求旧 grant 跨后续服务端版本继续有效。rollback target 可以通过准确的 `reauth-required` 废弃旧 grant，只要当前客户端完成一次新 OAuth 后能够取得该 target 接受的新 grant。

v2 不增加 v1 fallback、客户端/服务端协议协商、双 writer 或覆盖 30 天 grant 生命周期的完整兼容窗口。Scripts Preview/Production 发布继续只允许现有显式 release command，Vercel build/deploy 不得自动修改 CDN。

## 9. 验收门禁

### 9.1 Codec、crypto 与服务端

实施至少覆盖：

- persistent state 的匿名/credential v1 round-trip、未知值、未知未来版本、损坏 CryptoKey、public JWK 含 `d`、key/JWK/grant `jkt` 失配及专用 database 重建；
- generation compare-and-swap：退出、`reauth-required`、Cookie session、两个并发登录和迟到 OAuth result 都不能被旧 generation 覆盖；
- grant header/claims、固定 30 天期限、HKDF salt/info、环境 issuer、固定 audience、排序去重 allowlist 和 `cnf.jkt`；
- attempt result v1 只返回 grant，单次消费、过期、poll-secret/attempt/jkt 错配和响应丢失均失败关闭；
- token exchange 的 canonical public `htu`、`htm`、freshness、至少 96 位随机 `jti`、无 `ath`、key binding、replay claim、policy registry 与全部 success/error Envelope；
- 只有 `401 + reauth-required` 改变持久 credential；其它错误、非 JSON、未知 Envelope、网络失败和 resource `401` 保留 grant；
- resource `401` 最多一次 exchange 与一次原请求重试，重试生成新 proof；迟到 `401` 不得使更新后的内存 token 失效；
- request/response no-store，日志和遥测不含 grant、proof、access token、private/public key、Discord ID 或完整敏感 URL。

### 9.2 浏览器集成

真实浏览器集成必须覆盖：

- 不可导出 P-256 private `CryptoKey` 写入 IndexedDB、关闭所有页面后重新读取并成功签名；
- 页面刷新和 facade 重建只恢复 key/grant，不预取 access token；
- 登录 transaction 未提交不产生 authenticated UI、业务重放或广播；
- 退出、有效 Cookie session 与 `reauth-required` 写入匿名 generation；BroadcastChannel 缺失时操作前和 focus/visibility 检查仍收敛；
- IndexedDB transaction/open/clone failure 返回 `storage-unavailable`，不出现内存或 Web Storage 降级；
- grant 损坏、过期或服务端不再支持时，一次明确重新登录能够原子替换并恢复，无需清除浏览器存储；
- 新 policy 不在旧 allowlist 时保留旧 bundle直到新登录提交，server-side `consumer-not-authorized` 不触发重复登录。
- `workshop.artifact-download.v1` 的共享 policy definition 被 Wiki token mint
  与 Workshop resource verifier 同时消费；任一侧不能覆盖 method、audience、
  scope、TTL 或 route。
- DPoP 可以为 current Registry 中可安装的已发布 private-store `.dymod` 请求
  服务端签发能力，但不能读取未发布 private object、选择
  pathname/operation/TTL、创建 `WorkshopActor` 或把 token 用于其它 Workshop
  route。
- artifact `GET` 成功返回 `200` 专用能力 Envelope 而非跨源 `3xx`；浏览器
  从 `unknown` 解码并核对固定 artifact identity，Blob 第二跳使用
  `credentials: "omit"`、`no-referrer` 且没有 Cookie/Auth/DPoP headers。
- artifact `HEAD` 仍验证 `HEAD` proof、canonical resource、共享 limiter 与
  current Registry，但不调用 signer/计数、不返回 `Location`，也不产生
  `artifact_url_issued`；只有 `GET` 签发和计数。
- 同一稳定 subject 以 Cookie/DPoP 混用或在 `GET`/`HEAD` 间切换时仍合计受
  Workshop policy `120/60s` 限制；edge `50/10s` 以 provider-specific network
  characteristics 独立生效，不能成为
  subject/quota authority。Preview/Production emergency stop 默认为关闭，
  显式启停只影响目标环境且不会使客户端销毁持久 grant。
- 旧 grant 缺少 Workshop policy 时只要求一次明确重登录；新 transaction 成功
  后原下载意图最多继续一次，旧 applause 能力在提交前保持可用。

### 9.3 目标 WebView 与发布证据

Production Scripts release 前，必须在实际支持范围内的 Android WebView 114 与 TauriTavern 宿主完成并记录：

1. 首次 external OAuth、grant 原子安装和 applause 成功；
2. 完全退出并重启 TauriTavern 后，无 OAuth 弹窗即可在首次受保护操作中静默 exchange 并点赞；
3. 主动退出并重启后不会恢复旧 credential，下一次操作要求明确登录；
4. 模拟服务端拒绝旧 grant 后出现一次明确重新登录，且新登录后原点赞意图只继续一次；
5. BroadcastChannel 不可用、网络中断、exchange `5xx/429`、resource `401` 和损坏本地记录均符合本规格；
6. Preview Wiki/Scripts 的 deployment、commit、Scripts release ID、WebView/TauriTavern 版本和验收时间被记录，但记录中不含任何 credential。

任一目标 WebView 无法跨进程持久化并重新使用不可导出 CryptoKey，或重新登录仍被旧记录阻断，均为 Production 发布阻断；不得以可导出私钥、`localStorage` 或要求用户清站点数据绕过。

## 10. 明确留待未来

`workshop.artifact-download.v1` 已由 Patch 1 提供具体 endpoint、风险、限流、
幂等、恢复和最大损失，因此属于与 DPoP v2 并行实现、分阶段启用的已登记目标，
但仍不代表当前运行时可达。未来其它 Workshop consumer 仍须逐项登记；风险或
用户授权含义明显不同的能力再另行决定是否拆 grant，当前不预建多凭据抽象。
