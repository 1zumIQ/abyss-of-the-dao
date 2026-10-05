# Workshop Preview / Production 访问准入规格

> 状态：Stable；Cloudflare 生产已全量放行，保留 session + flag 准入机制
>
> 创建日期：2026-07-25
>
> 最近更新：2026-09-11
>
> 历史 ADR：[`../decisions/2026-07-25-workshop-production-access-gate.md`](../decisions/2026-07-25-workshop-production-access-gate.md)
>
> 本次修订：[`../compose/spec/workshop-cloudflare-flagship-access.md`](../compose/spec/workshop-cloudflare-flagship-access.md)
>
> 部署边界：[`project-structure.md`](./project-structure.md)
>
> 认证事实源：[`discord-auth-spec.md`](./discord-auth-spec.md)

文件名保留历史兼容；当前门禁同时覆盖 Preview 与 Production。它是临时产品准入，
不替代 Discord authentication、Workshop profile/RBAC、资源 ownership、DPoP、
Registry 或 private artifact authorization。

## 0. 当前线上状态与核验依据

2026-09-11 通过 Cloudflare API 只读核验：

- 生产 Worker `daoyuan-workshop` 的 `DAOYUAN_ENVIRONMENT` 为 `production`，
  `WORKSHOP_ACCESS_FLAGS` 绑定 app `8e5d3f69-8436-4373-8fe5-d87c714ee576`；
- 该 app 的 `workshop-production-access` 为 `enabled=true`，
  `default_variation=on`，variations 为 `on=true`、`off=false`，`rules=[]`；
- flag 的 `updated_at` 为 `2026-08-29T12:59:03.177Z`。这是控制面返回的最后更新时间，
  本次没有通过变更历史推断更早的配置；
- 核验来源为 Workers script settings GET 与 Flagship flag GET；本次没有完成
  受影响用户的浏览器登录复现或 Worker binding 端到端评估。

因此，当前生产控制面不限制 Discord 账户名单，所有通过会话验证的 Discord 账户均可
通过此 flag 准入。Discord OAuth 只申请 `identify`，不检查服务器成员资格或 Discord
身份组。公开页面/接口仍按第 6 节匿名放行；受保护用户面仍要求有效 session，具体操作
继续执行 Workshop 自身的 RBAC、账号状态与 ownership 检查。

仓库中的 Preview 与 Production 配置共用上述 app，因此共享这一控制面配置；本次只读
核验确认了生产 Worker 的实际 binding，没有单独核验线上 Preview Worker。线上配置可能
独立于代码变更，后续诊断应重新读取对应 Worker binding 与 flag，不能把本节快照当作
永久配置，也不能把历史内测描述或代码中的 `false` fallback 当作线上默认值。

## 1. 目标与边界

- Preview 与 Production 的受保护用户面要求经 flags 控制面获准的 verified Discord ID；公开 consumer 页面/读接口和已登记 artifact consumer 按第 6 节各自的边界准入；
- 未登录页面保留 Workshop shell、设置入口和 preparing 主体；
- 已登录但未获准页面显示 denied 主体，并可退出或切换账户；
- flag 配置变更不要求重新构建或部署，下一次新的受保护服务端请求重新评估；
- 准入与 profile、role、status、ownership、CAS 和 audit 完全独立；
- Development 与未设置部署环境的本地运行保持开放，且不读取 session 或 flag；
- 不建立数据库 entitlement、通用 feature framework、双写或跨 Provider fallback。

## 2. 环境策略

构建通过现有 conditional imports 选择平台 adapter。Vercel 读取 `VERCEL_ENV`，
Cloudflare 读取 `DAOYUAN_ENVIRONMENT`，两者都归一化为同一策略：

| 环境 | 准入行为 |
| --- | --- |
| 未设置 / `development` | 立即放行，不读取 session，不调用 provider |
| `preview` | verified Discord session + access flag |
| `production` | verified Discord session + access flag |
| 其它非空值 | 配置故障，失败关闭 |

集中 Proxy 在准入判断前仍要求
`DAOYUAN_WORKSHOP_ZONE_ENABLED === "true"`。zone 关闭时所有 Workshop surface
直接返回 `404`，且不得执行 Auth、flag 或其它 provider I/O。

## 3. Provider contract

业务层只依赖窄端口：

```ts
type WorkshopAccessFlagProvider = Readonly<{
  evaluate(
    verifiedDiscordId: string,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<boolean>;
}>;
```

共享 flag key 固定为 `workshop-production-access`。名称为历史兼容值，不表示
Preview 绕过门禁。`#workshop/provider/production-access` 条件导入名同样暂时保留，
但业务 policy 与端口使用 provider-neutral access 命名。

### 3.1 Cloudflare Flagship

Cloudflare adapter 只读取 Wrangler 注入的
`WORKSHOP_ACCESS_FLAGS: Flagship` binding，并执行：

```ts
flags.getBooleanDetails(
  'workshop-production-access',
  false,
  { userId: verifiedDiscordId },
);
```

- Preview、Production 与 top-level development 配置显式绑定同一个
  `daoyuan-workshop-access` Flagship app；named environments 不依赖 binding 继承；
- 当前已核验的 boolean flag 启用，默认 variation 为 `on=true`，无 targeting rule；
  历史内测配置为默认 `off=false`，按 `userId` 精确匹配放行；
- 调用参数 `false` 是代码侧安全 fallback，与控制面正常评估的默认 `on=true` 不同。
  details 包含任意 `errorCode` 时 adapter 必须抛错，
  让 policy 把 provider failure 映射为 `unavailable`，而不是普通 denied；
- 不记录 evaluation details、Discord ID、rule 或 variant；
- Cloudflare artifact 不包含 Vercel Flags runtime。

旧 `WORKSHOP_ACCESS` KV binding、SHA-256 key derivation 和 versioned allowlist value
已经删除。原 KV 为空，因此不迁移、双写或读取；远端旧 namespace 也不在本次迁移中
删除。

### 3.2 Vercel Flags

Vercel adapter 保持既有安全边界：

- Preview 与 Production 都要求非空、无首尾空白的 `FLAGS` SDK key；
- flag declaration 不设置 `defaultValue`，provider/config error 必须抛出；
- evaluation entity 只含 `{ user: { id: verifiedDiscordId } }`；
- 传给 SDK 的 `Request` 不含 Cookie、query、header 或 flag override；
- `reportValue=false`，不开放客户端 discovery；
- Vercel artifact 不包含 `cloudflare:workers` 或 Flagship adapter。

Vercel 历史配置要求 Preview 与 Production 使用同一个兼容 key，boolean 默认拒绝。
Vercel 已不承接正式域名流量；2026-09-11 核验没有查询或修改其控制面，不能由
Cloudflare 全量放行推断 Vercel 的当前值。仓库不拥有 target 列表。

## 4. 身份与隐私

准入 identity 只能来自 `readVerifiedAuthSession()` 验证后的 Discord principal。
session source 顺序保持 `primary → embed fallback`；body、query、header、profile、
公开 `publisherId` 或客户端 storage 都不能提供或覆盖 ID。

raw Discord ID 的临时例外只覆盖：

- Vercel Flags / Cloudflare Flagship 的 server-side targeting 配置；
- 单次 server-side evaluation context。

它不得进入 Git、`.env*`、HTML/RSC、client DTO、URL、BroadcastChannel、应用日志、
Analytics、PostgreSQL、Redis/KV、公开 artifact、测试 fixture 或错误响应。本仓库只提交
flag key、binding/app identity 与 adapter contract，不提交真实 target ID。

只有 DPoP credential、没有可验证 Cookie session 的 Preview/Production 高风险用户请求无法
提供 raw Discord ID，因此在用户准入层按未认证失败关闭。已登记的已发布 artifact
GET/HEAD 是独立 consumer class：不要求此 Cookie/flag 前置条件，由原下载 handler
验证 Cookie 或 DPoP。其伪名化 subject 不还原 raw Discord ID，也不授予 WorkshopActor。
Development 绕过临时用户门禁，资源验证边界保持不变。

## 5. 状态机与 HTTP 行为

| 环境 / 会话 / flag | 页面 | 用户 API |
| --- | --- | --- |
| Development / 本地未设置环境 | 正常 Workshop | 既有行为 |
| Preview/Production，无有效 session | preparing | `401 private, no-store` |
| Preview/Production，flag `false` | denied | `403 private, no-store` |
| Preview/Production，flag `true` | 正常 route | 继续既有鉴权 |
| Preview/Production，环境/session/provider 故障 | preparing | `503 private, no-store` |

页面拒绝使用内部 rewrite 并保留原浏览器 URL。普通 Workshop document 继续使用根 layout、header、
设置弹窗与既有 browser auth facade。`/workshop/embed/**` 是唯一展示例外：拒绝的 exact embed document
改写到同 route group 的专用门禁，复用共享 `EmbedModalBridge` 先向宿主发送 ready/route-change。
该门禁精确区分 unauthenticated、denied 与 provider unavailable：前两者复用 Workshop browser auth
facade 提供登录或切换账户，认证终态变化通过同一个 refresh bridge 重新判断原 URL；unavailable
只展示诚实的暂不可用说明与同 URL 重试，不误导用户重新登录。该展示分支不改变 session/flag 判定、
cookie、sandbox 或 postMessage origin，不创建第二套登录或
modal 协议。

获准的 Preview/Production 响应和所有拒绝响应都带 provider 对应的 CDN no-store header、
`X-Daoyuan-Zone: workshop` 与
`X-Robots-Tag: noindex, nofollow, noarchive`。拒绝响应额外带
`Cache-Control: private, no-store`；`503` 固定带 `Retry-After: 60`。响应不得泄露
provider error、target、rule 或 identity。

## 6. 路由范围

2026-09-07 起，公开目录 `/workshop`、`/workshop/packages/{packageId}`、
`/workshop/packages/{packageId}/releases/{version}` 和 `/workshop/publishers/{publisherId}`
的 GET/HEAD 在 zone enable 检查后匿名放行，并提供可共享缓存的已发布投影。它们不读取
session/访问名单，不向页面注入用户专属数据。2026-09-09 起，精确路径
`/workshop/configurations`（含尾斜线）的 GET/HEAD 同样匿名放行，提供一年 ISR 的共享页面外壳；
个人配置和 Tavern 状态在浏览器中读取，artifact 下载继续执行既有授权。
exact entry embed `/workshop/embed/packages/{packageId}/releases/{version}/entries/{entryId}`
和 `/workshop/embed/opening-presets` 的 GET/HEAD 提供一年 ISR 的无内容与凭据外壳，
不在 SSR 中读取投影或 session。2026-10-05 起，Production 通过下面的精确公开消费者 API
获取当前 available 的已发布内容；Preview/Development 仍使用统一 Cookie/DPoP 消费者鉴权。
公开客户端省略凭据，下载和写操作的授权独立保留。其它方法、配置子路径、未登记 API/embed、创作及审核
仍按下述准入规则处理。页面 CDN 准入与失效见
[`workshop-cloudflare-runtime.md §8`](./workshop-cloudflare-runtime.md#8-cache-与-background-plane)。

集中 `src/proxy.ts` 保护：

- `/workshop` 与 `/workshop/**` 中的用户 document 和用户 API；
- 相同 pathname 的 direct Workshop upstream 请求。

公开创作参考 `/workshop/authoring-guide.md` 与 `/workshop/mvu-fields.md` 的精确 GET/HEAD
分类为 `public-reference-read`。它们在 zone enable 检查后匿名放行，不读取 session 或
访问名单，继续由静态资源层提供原始 `text/markdown` 和既有 no-store 响应头。Cloudflare
保留这两个路径的 `run_worker_first`，确保 zone 关闭时仍返回 404；不能将公开文档排除
出 Proxy matcher，也不能使用整个 `.md` 后缀或 `/workshop/**` 前缀旁路。其它方法、未知
文档路径、额外后缀和草稿/审核内容继续遵循原有访问边界，避免 agent 得到伪装成文档的
200 HTML 登录门禁。

以下 route class 显式旁路临时准入，但继续执行各自 credential 与业务边界：

- 普通 preparing / denied 与 embed unauthenticated / denied / unavailable 内部门禁页面；
- provider-specific Workflow machine routes；
- `/workshop/api/healthz` 与 `/workshop/api/readyz/**`；
- `/workshop/api/internal/maintenance/**`；
- `/workshop/api/registry/dymod-keys` 的 `OPTIONS`；
- 精确 `/workshop/api/registry/packages/:packageId/releases/:version/artifact` 的 `GET/HEAD`，
  分类为 `registry-artifact-consumer`，保留 Proxy matcher 与 zone 检查后交给下载 handler；
- 精确 `/workshop/api/registry/packages/:packageId/releases/:version/entries/:entryId/preview`
  与 `/workshop/api/registry/opening-directory` 的无 query GET/HEAD，分类为
  `registry-preview-consumer`；Production 仅返回当前已发布公共投影，成功响应使用已有
  Registry 公共标签和长期 CDN 策略；其它环境仍鉴权并响应 `private, no-store`；
- 精确上述 preview/embed 空外壳，分类为 `consumer-preview-shell`，保留 Proxy 的 public 放行与
  zone 检查，关闭时 ISR 命中仍 404；空壳构建不依赖运行时 binding，不在 prerender 时判断 zone；
- framework/static assets 与 Workshop 之外的路径。

已发布 Registry 的目录、package 最新/精确版本/历史、README（含 raw）、条目、资源、关系、
发布者及其作品、targets，以及下载排行/批量与单包下载量，明确为匿名 GET/HEAD。
这些已有 API 路由形状及上述精确 preview API 被静态 matcher 排除，以保留其显式 CDN 策略；各 handler 仍自行检查
zone 开关，非法输入、未找到与失败响应不缓存，未实现的方法由框架拒绝。未知路径和额外
后缀默认继续匹配门禁。`dymod-keys` GET/HEAD、私有 artifact 下载、
草稿、审核和管理接口不在公开集合中。规则由 Next 与 vinext 两个实际 matcher 及最终响应测试
共同验证，不能用整个 `/workshop/api/registry/**` 前缀旁路代替精确分类。
artifact 的独立 consumer class 不属于上述匿名集合：匿名、无效 token/proof、replay
仍在下载验证器被拒绝；有效 Cookie/DPoP 都继续执行 current Registry、限流及下载能力
签发。其它 method、尾斜线、额外后缀和相邻 private 路径不进入该 class，未知请求默认
保留用户门禁。不得以 Authorization header 存在作为放行依据，也不在 Proxy 复制
DPoP verifier 或修改 flag targeting。
非 Production 预览资源是已授权 artifact 内容的只读表示：复用现有 `workshop.artifact-download.v1`
policy/audience/scope、Cookie/DPoP verifier、replay 与同一 subject limiter，未新增 actor、
角色或写权限。Cookie reader 保留原 access flag 的 allowed/denied/unavailable 决策；被拒绝
Cookie 不得以附加 DPoP 绕过。无 Cookie 的 DPoP consumer 仅获得精确资源读取权限，
不会生成 `WorkshopActor` 或还原 raw Discord identity。HEAD 同样鉴权、限流与验证内容存在性，
但不返回正文，预览不签发 Blob URL、不计下载次数。

所有环境的词条 preview 在同一个已验证 snapshot 上先验证 descriptor freshness，再执行
`projectMaterializedArtifactAdmission`，仅接受当前 available package/release 后读取并验证
ReleaseDocument、投影 exact entry；读取完成再次验证 freshness。旧 SSR 能展示的 yanked
条目不能因此成为 DPoP 新权限。开局目录保持其当前 available source set、hash/length、
canonical bytes 及每次读取 freshness 校验。Production 客户端使用 `credentials: 'omit'` 与
默认缓存策略获取公共内容；其它环境通过统一 browser facade 的 `fetchConsumer` 获取内容。
两者都解码 ModalAsset v4 并核对 route identity；OAuth token/key 不进入 URL 或 Scripts host。
非 Production 成功登录在原 iframe 重试，登出/会话变更取消旧请求并撤销旧展示。
公共预览不读取草稿、审核、付费或用户专属数据，不签发下载能力；撤回/恢复等内容事件
继续清理既有环境隔离的 Registry 标签。

完整分类与失效契约见 [Registry API 缓存规格](../compose/spec/workshop-registry-api-cache.md)。

`/workshop-static/registry/v1/current.json` 是公开 discovery endpoint，不进入 Proxy matcher。
其 Route Handler 自行检查 zone 开关，关闭或缺失时返回不可缓存的 `404`，读取失败返回
不可缓存的 `503`；成功响应沿用 CDN 60 秒与浏览器重验证策略，保留强 ETag 和
`no-transform`。这与仍匹配 Proxy 的受保护用户 API 不同；不能为了统一路径匹配再次
让它进入 vinext 的 middleware 缓存否决分支。

public R2 objects、private presigned object URL 和 Wiki-owned `/api/auth/**` 不由此
临时门禁授权。新增 Workshop route 必须在 route classification tests 中显式归类，不能
依赖 matcher 偶然旁路。

## 7. 与 RBAC 的关系

```text
verified Discord session
  → provider access flag
    → Workshop profile（只在既有边界惰性创建）
      → status / ownership / moderator / admin / CAS
```

flag `true` 只允许请求抵达既有 owning service；它不创建 profile、不增加 role、
不绕过 banned/ownership，也不写 Workshop audit。flag `false` 不修改现有 profile 或
role。Proxy 与高风险 Route Handler 各自验证 session，不通过内部 header 共享 principal
或 access result。

## 8. 配置与运维

### Cloudflare

- `wrangler.jsonc` 的 top-level、`env.preview` 与 `env.production` 都声明
  `WORKSHOP_ACCESS_FLAGS` Flagship binding；
- 三处 binding 指向同一个真实 app ID，并生成必需的 `Flagship` Worker 类型；
- app `daoyuan-workshop-access` 中存在启用的 boolean
  `workshop-production-access`；当前全量放行配置为默认 `on=true`、无 targeting rule，
  核验时间与证据见第 0 节；
- 若经授权重新启用账户定向，targeting ID 只能在 Cloudflare Dashboard 或受控 Wrangler
  操作中维护，不经过仓库、日志或对话；
- Flagship binding 是 Wrangler resource binding，不是 secret 或 environment variable。

### Vercel（历史部署要求，本次未核验控制面）

- Preview 与 Production deployment 都必须注入有效 `FLAGS`；
- 两环境都必须存在同 key、默认拒绝的 boolean flag；
- target 维护不修改代码、profile 或 RBAC。

应用不缓存某个用户的准入 boolean。控制面的传播与 provider 内部缓存遵循平台语义；
需要紧急全局停服时使用现有 zone/WAF 边界，不能把 target 删除描述成同步 kill switch。

### 登录后“无权限”的排查

- 先确认用户访问的域名、路径和完整提示，区分入口准入与具体业务操作的权限拒绝；
- 普通入口的“当前账户暂无访问权限 / 尚未加入测试名单”是现存 `denied` 分支文案，
  表示该请求的会话已验证、flag 返回 `false`，不能据此认定生产仍按测试名单开放；
- 当前全量放行配置下若出现该入口提示，应核对请求实际部署、Worker binding 与当时
  flag 的值及规则，再检查运行时评估；不要直接要求用户补 Discord 身份组或添加名单；
- 用户准入 API 的 `401` 表示没有有效 session，`403` 表示 flag 拒绝，`503` 表示
  环境/session/provider 故障。业务 handler 也可能返回 `403`，必须结合具体入口定位；

## 9. 验证要求

- Development / 未设置环境在 session/provider I/O 前放行；
- Preview 与 Production 覆盖无 session、false、true、environment/session/provider error；
- Cloudflare evaluation 使用固定 key、`false` fallback 与 raw ID `userId`，details error
  进入 `unavailable`；
- Vercel evaluation 保持 raw ID `user.id`、sanitized request、无 `defaultValue`；
- 普通用户 Proxy 状态码、rewrite、headers 与 zone-disabled 404 保持；
- 精确 artifact GET/HEAD 经过实际 matcher、Proxy 与 handler 的组合验证：有效 Cookie/
  DPoP 可到达下载能力，匿名/无效/错误 policy/replay 被资源验证器拒绝，zone 关闭不执行
  资源 I/O；相同 Cookie 的 authoring 请求仍受 flag 拒绝；
- generated Worker env 包含 `WORKSHOP_ACCESS_FLAGS: Flagship`，不含 access KV binding；
- Cloudflare/Vercel build artifact 只包含各自 adapter；
- 主域合成检查分别覆盖未登录、获准、未获准与 provider unavailable，不打印 target ID。

## 10. 后续门禁清理（尚未实施）

Workshop 已公开发布，当前通过控制面全量放行；集中 access policy、preparing/denied
主体、refresh bridge 与两端 flags adapters 仍在代码中。公开发布不代表这些机制已被删除。
后续如决定退役临时门禁，应单独确认各路由的登录要求与 indexing policy，再整体清理
对应实现和控制面 flag/targets；不能因 flag 全量放行就绕过既有认证。不得为清理迁移 Workshop
profile、role、Registry、R2 或数据库数据；这些事实从未属于临时准入模型。
