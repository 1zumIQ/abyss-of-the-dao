---
feature: workshop-structured-error-reporting
status: delivered
updated: 2026-08-22
branch: dev-cf
commits: 85e66d324..1b6fe8238
---

# Workshop Error Observability

> 本规格记录初版安全投影和默认关闭的远程上报；后续用户主动开启原始异常报告的浏览器/Tavern
> 边界由 [workshop-consented-error-reporting.md](./workshop-consented-error-reporting.md) 规定。

## Report

- `POST /workshop/api/assets/uploads` 的 `503` 已收敛到 Blob V1 grant 的 callback 二次校验：
  request service 允许本地 loopback HTTP callback，但 upload protocol 又按 HTTPS-only URL
  重新解析同一字段，最终抛出 `policy` 类型的协议错误。现统一复用 callback schema：生产仍只
  允许 HTTPS，本地仅允许 `localhost`、`127.0.0.1`、`[::1]` 上固定
  `/workshop/api/internal/blob/upload-completed` path，且拒绝 auth、query、fragment 与非 canonical
  URL；upload/stable URL 继续保持 HTTPS-only。
- 端口释放后的认证浏览器 E2E 已证明上述修复生效：upload intent 返回 `201`，grant endpoint
  返回 `200`。链路随后在 R2 S3 presigned `PUT` 前停止；浏览器捕获到 private Preview bucket
  的 `OPTIONS` 为 `403` / `PreflightMissingAllowOriginHeader`，真正的 PUT 与 completion 尚未发生。
  这暴露出 private bucket 缺少仓库拥有、可精确 readback 的 CORS 配置，而不是应用回调再次失败。
- Workshop 已建立 runtime-neutral 的严格失败 contract、共享 sanitizer、owner-owned 错误 projector、
  全局同对象去重和 fail-closed Sentry privacy gate。Next Node 与 Cloudflare 通过同一 LogTape
  server pipeline 写安全单行 JSON；`warning` 只落本地，actionable `error` 才进入注入当前
  provider SDK namespace 的 `@logtape/sentry` sink。浏览器、Next、Cloudflare 和 Workflow 分别
  在各自生命周期初始化，不产生反向 runtime 依赖。
- HTTP、readiness、maintenance、scheduled、Cloudflare/Vercel Workflow、Next uncaught 和 React
  error boundary 的最终 owner 已迁移到同一报告 port；公开响应、retry、持久化和 UI/DOM/CSS
  契约保持不变。RSC digest 由 server owner 上报，浏览器 boundary 跳过，避免跨 runtime 重复。
- `GET / 404` 经隔离 Wrangler 与连接进程核对，来源是 ZCode 内嵌 headless Chromium 的宿主
  liveness poll，不是 Workshop/Vite 业务请求；因此没有新增 `/` route 来掩盖它。
- 已与并行的 Preview/Cloudflare worktree 会话划分边界并合入其隔离提交
  `396de0c87`：该提交只负责远程 Images、artifact 校验和配套文档；upload protocol 与 observability
  仍由本 feature 独占，合并无实现重叠。
- 验证通过：定向 contract/owner/provider tests、Workshop typecheck 与 lint、monitoring tests、
  3336-source module-boundary 检查、root `pnpm check`（43/43 tasks）、pre-commit affected checks
  （42/42 tasks）、`pnpm build:cloudflare`、`pnpm build:vercel`，以及 client/server artifact
  marker audit。client 产物不含 LogTape 或
  Cloudflare SDK，Vercel server 不含 Cloudflare SDK，Cloudflare server 不含 Next server SDK；
  默认构建未联系 Sentry、未上传 source map，公开产物中没有 source-bearing map。
- 独立 reviewer 分别复核 spec compliance、correctness/security/privacy 与 runtime/codebase
  consistency；最终结论为无 critical、high 或 medium finding。复审中发现的 WDK `errorName`
  兼容问题和 Proxy prototype spoof 均已用契约回归关闭。
- 未强占另一个 worktree 已占用的固定 3000/3001 preview 进程，因此没有在本 worktree 再跑浏览器
  upload E2E；失败前后的只读存储证据和针对原始 grant parse 路径的安全回归测试覆盖了本次根因。
  未部署、未修改远程 Sentry 项目，也未执行任何 source-map publishing。
- S2.1 amendment 已由 `ab7cd4529`、`b227bdade`、`7b211af7f` 与 `1b6fe8238`
  完成本地交付：Scripts Controller/host、Local Preview Worker、Workshop bridge/UI 与 React boundary
  在最终 caught owner 以固定 operation label 加原始 thrown value 的独立 Console 参数报告；对象保留
  类型、stack、`cause` 和自定义字段，`throw undefined` 也原样可见。UI、Worker/MessagePort 协议、
  Sentry/LogTape 和网络仍只接触既有安全投影。
- 内容 runtime 刷新已拆为可抛核心与明确后台 owner：普通刷新失败由 host 报告，verified apply 后刷新
  拒绝交给 Controller 报告，但均保持已验证应用成功。Tavern action 通过穷尽式 disposition 只报告
  host/input/verification/write/integrity 等 actionable failure；`busy`、`cancelled`、`stale`、
  `session-invalid`、ownership ambiguity、teardown 与 superseded lifecycle 保持静默。
- S2.1 验证通过：聚焦红/绿回归，Scripts 45 files / 416 tests，Workshop 498 files / 3834 tests、
  Workflow 8/8、Workers 18/18，Scripts/Workshop typecheck 与 lint，42/42 affected tasks，3433-source
  module boundaries，Preview channel Scripts 实际 bundle 与 `pnpm build:cloudflare` 5/5。Production
  channel Scripts build 在 Preview trust material 下按设计 fail closed，显式 `--channel preview` 构建
  通过；构建生成的无关 Orama catalog drift 已按构建前快照撤回。
- S2.1 独立 reviewer 首轮发现真实 post-apply refresh 吞错、host/bridge transport catch 漏报与预期
  Tavern outcome 噪音，修复后复审又发现 in-flight character read 在 teardown 后误报；全部增加行为
  回归并关闭。最终复审 `330de08be..1b6fe8238` 无 actionable finding。未部署、未发布 Scripts、未
  修改远程数据，也未把本地 bundle/fixture 结果表述为真实 SillyTavern host acceptance。

## [S1] Problem

Workshop 已经能把多数失败转换成稳定、脱敏的 HTTP 或持久化契约，但缺少统一的异常观测
边界：

- assets、authoring、review、registry、validation、administration 等 handler 捕获异常后只返回
  安全响应，原始失败被吞掉。当前 `POST /workshop/api/assets/uploads` 因而只有通用 `503`，无法
  区分运行时配置、Blob provider、数据库或协议边界失败。
- maintenance、Registry readiness 与 workflow 各自使用零散或缺失的 `console` 日志；Next
  render、Route Handler、Server Action 以及浏览器 React 边界也没有一致的异常上报。
- 直接把 `Error`、Request、URL、headers 或任意 metadata 交给通用 logger/Sentry 会泄露
  Cookie、Authorization、provider URL、凭据、用户输入、包内容或数据库细节。
- Workshop 同时运行于浏览器、Next.js Node/Vercel 和 Cloudflare Worker/Workflow；异常策略
  可以共用，但 provider SDK、应用启动和异步生命周期必须按 runtime 正确初始化。
- Local Preview 与 Tavern 动作虽然向 UI 和跨 realm 协议提供了稳定安全错误，但最终 catch owner
  没有把其实际观察到的原始异常对象留在本地 Console。特别是 Scripts Controller 会先把 Regex
  投影的 Zod cause 压缩成安全阶段/字段，Workshop iframe 随后只能看到
  `WorkshopTavernBridgeActionError`，导致开发阶段无法从 Console 确认具体失败条目与 cause chain。

目标是在不改变既有 URL、HTTP status/body/headers、认证、缓存、数据库、Blob、Registry、
Workflow 和持久化契约的前提下，让所有被拥有边界捕获或终止的异常进入同一套安全报告 API，
并用可复用的结构化信号定位当前 upload `503`。

## [S2] Design

### Shared core, LogTape routing, provider Sentry SDKs

Workshop app 内建立 runtime-neutral observability core，业务边界只调用一个 never-throw 的
`reportWorkshopFailure(error: unknown, context)` port，不直接调用 `console`、LogTape sink 或
Sentry。浏览器只复用 sanitizer；Node 与 Worker 通过 LogTape category/sink routing 分发同一份
严格校验后的安全事件：

| Runtime | 未捕获异常 | 已捕获服务端异常 | 本地结构化日志 |
| --- | --- | --- | --- |
| Browser | `@sentry/nextjs` | React boundary 直接交给 `@sentry/nextjs` | 无 |
| Next.js Node / Vercel | `@sentry/nextjs` | LogTape → `@logtape/sentry`，注入 `@sentry/nextjs` namespace | LogTape safe console sink |
| Cloudflare Worker / Workflow | `@sentry/cloudflare` | LogTape → `@logtape/sentry`，注入 `@sentry/cloudflare` namespace | LogTape safe console sink |

LogTape 只存在于 server/Worker graph，不进入 browser bundle。Next instrumentation 和
Cloudflare worker entry 各自执行一次幂等的应用级 LogTape 配置；shared core 不自行全局配置，
provider 条件导出只注入对应 Sentry namespace 和 runtime lifecycle。该能力只服务 Workshop；
不会为了复用假设提前提取到 `packages/*`。

### Shared sanitized failure contract

client、Node 与 Worker 共用一个 sanitizer、严格 Zod schema 和当前版本 writer。边界输入始终
视为 `unknown`；LogTape local/Sentry sink 的 primary gate 只接受通过 schema 的
`SanitizedWorkshopFailure`：

- `schemaVersion`、固定 `event`、`failureId`、`level`、`runtime`；
- 由代码所有者提供的固定 `boundary`、`subsystem`、`operation`；
- 可用时的最终 public HTTP status/code、workflow phase/failure code、`retryable`；
- 通过严格格式校验的 provider request ID，以及枚举化 method、route type/template；
- 由 owner 显式提供、并在需要读取错误字段时由构造方私有 WeakSet identity 验证的稳定 error
  kind/code 和有界 cause chain。

未知 Error、非 Error throw 或未由 owner 投影的错误类型只投影成 `unknown`，不读取任意
enumerable 属性。
只有 owner projector 可以暴露 `variableName`、`invalidVariables`、`environment`、`trustDomain`
等已审计 operational label；每个字段、cause 深度、数组长度和总事件大小都有硬上限。循环
cause、Proxy/getter、symbol、BigInt、超长字符串及 serializer/schema failure 均安全降级，且
sanitizer 自身不得改变业务控制流。

所有 sink 共同禁止原始 `message`、未经处理的 `stack`、URL/origin/path/query、headers、
Cookie、Authorization、request/response body、Zod issues、数据库文本、Blob pathname、业务
实体 ID、用户身份、任意 extras/contexts 和 provider payload。固定上下文采用白名单；敏感词
redaction 只作为纵深防御，不作为“先收集、再涂抹”的主要安全机制。

若安全事件无法构造或校验，远程事件直接丢弃；本地 sink 最多写一条不含原始异常的固定
`workshop.failure.sanitization_failed` 事件，避免递归报告。

### Capture ownership and severity

每个失败只有一个 owner：把异常转换成响应/fallback、终止后台任务、确定不再重试，或最终交给
framework error boundary 的位置负责报告。仅 cleanup、retry handoff 或 rethrow 的中间 catch
不报告；reporter 对同一 Error 对象在同一 runtime 内做幂等去重。

- 服务端每个被 owner 捕获的异常都写结构化日志；预期的 4xx/domain failure 为 `warning`，5xx、
  未捕获异常、安全/完整性失败和终止后台任务为 `error`。
- Sentry 只接收可行动的异常：浏览器/服务端未捕获异常、React error boundary、HTTP 5xx、
  安全/完整性失败和后台终态失败。预期 validation/not-found/conflict、正常 fallback 和可重试中间
  attempt 不发送，避免把业务结果变成告警噪声。
- 未抛异常而直接返回的 4xx、普通 404、健康检查成功和正常 start/completed 日志不进入本事件
  contract。

### [S2.1] Local raw diagnostics at caught browser owners

浏览器本地 Console 是开发者直接检查当前 Tavern/Workshop 会话的诊断表面，与远程
Sentry、server LogTape 和跨 realm wire contract 分离。每个最终拥有失败的浏览器边界必须在
完成安全 UI/协议投影的同时，使用固定、非敏感的 operation label，并把**原始 thrown value 作为
独立参数**交给 `console.error`；不得 stringify、clone、重建或只打印 `message`，以保留浏览器
DevTools 可展开的类型、stack、`cause` 与自定义字段。非 `Error` throw（包括 `undefined`）也必须
原样可见。客户端共享 reporter 负责同一对象的幂等、本地输出与既有可行动 Sentry capture，调用
owner 显式决定是否远程 capture；原始 Console 参数绝不进入 sanitizer、Sentry context、LogTape
或网络。

跨 realm 的最终 owner 在丢失信息之前报告：Scripts Tavern Controller 在把 adapter/artifact/apply
异常投影成安全 host failure 前输出原始异常；Local Preview Worker 在把执行、Tavern plan 或详情
异常编码成安全 Worker failure 前输出原始异常。Workshop 主线程仍输出它实际收到的标准化错误，
并在同 realm 包装异常时使用标准 `Error.cause` 保留完整 cause chain。不得把原始异常、Zod issues、
角色内容或 provider payload 加入 MessagePort/Worker protocol，也不得放宽既有 fail-closed schema。

只报告真实终态失败：action superseded、session teardown、用户取消、可继续 retry handoff、cleanup
以及已经由后续 owner 接管的 rethrow catch 不输出；同一 realm 的一个最终 owner 最多输出一次。
已验证 Tavern apply 后的可选 runtime refresh 若失败，由该 background owner 输出原始异常，但仍不
得把成功 apply 降级为 partial。所有既有 UI 文案、状态、恢复动作、协议 code/diagnostic、Sentry
隐私策略和业务控制流保持不变。

每个 owner 生成随机 `failureId`；handled failure 同时写入 LogTape console 记录和 Sentry
tag/context，framework-uncaught 则由当前 request/isolation scope 把同一 ID 交给 provider SDK，
用于跨 sink 关联。Sentry fingerprint 只由固定 subsystem、operation 和安全 error kind/code
组成，不使用原始 message。

### LogTape record and sink contract

`reportWorkshopFailure` 先构造安全事件，再以固定 template、稳定
`["daoyuan", "workshop", "failure", subsystem]` category 发出一条 LogTape record。结构化
properties 只允许：

- `failure`: 已验证的 `SanitizedWorkshopFailure`；
- `exception`: 仅 `error/fatal` 且需要 Sentry stack 的记录可在进程内暂存原始 `Error`；非 Error
  throw 不伪造成 Error，Sentry 退化为安全的 message event。

`exception` 是 sink-internal 字段，不属于日志 contract。safe console sink 不使用 LogTape 默认
console/JSON Lines formatter，因为它会序列化 Error 的 message/stack；该 sink 只读取并再次验证
`properties.failure`，输出一行 canonical JSON，完全忽略其它 LogRecord 字段。`warning` 记录只
进入 local sink；`error/fatal` 的 handled failure 同时进入 local 与 Sentry sink。

`@logtape/sentry` 必须：

- 使用 `sentry` option 注入当前应用已经初始化的 `@sentry/nextjs` 或 `@sentry/cloudflare`
  namespace，不自行初始化另一份 Sentry core；
- 只接收 Workshop handled-failure category 的 `error/fatal`，配置
  `errorPropertyNames: ["exception"]`，关闭 Sentry Logs 与 breadcrumbs；
- 在 LogTape `beforeSend` 中丢弃 schema 不合法的 record，并把通过记录重建成固定 template、
  safe failure 和可选 exception，拒绝任意额外 property/context。

Next `onRequestError` 与 Cloudflare `withSentry` 拥有 framework-uncaught 的远程 capture；它们只把
安全副本写入 LogTape local sink，不再经过 LogTape Sentry sink。handled owner 则通过 LogTape
Sentry sink capture。两条路径互斥，避免同一异常创建两个 Sentry Issue。

LogTape meta logger 使用单独的最小 safe sink；sink/configuration 内部错误只输出固定
`workshop.observability.internal_failure`，不传播原始 LogRecord、Error 或 message，也不能递归
进入 Sentry。热更新、测试重置和重复 instrumentation 不得注册重复 sink/hook。

### Sentry adapters and final privacy gate

`@sentry/nextjs` 负责浏览器与 Next.js Node：

- `instrumentation-client` 初始化浏览器 SDK；共享 Workshop error UI 在 React error boundary
  中显式 capture，SDK 自动覆盖未处理 exception/rejection。
- Next `instrumentation.ts` 初始化 server SDK 并实现 `onRequestError`，覆盖未捕获的 render、
  Route Handler 和 Server Action 异常；已由 Workshop HTTP owner 处理的异常不会重复上报。
- 不自行注册 `process` 级 handler；交给 Next/Sentry integration 管理生命周期。

`@sentry/cloudflare` 负责 Cloudflare：worker fetch/scheduled 入口使用 `withSentry`，Workflow 的
终态/分类边界继续显式调用同一 reporter，保证被业务代码吞掉的异常仍会上报。现有
`nodejs_compat` 保持不变。

LogTape Sentry sink 或 framework adapter 可在当前进程内把原始异常交给 SDK 提取 stack，但只
附加上述安全 context，绝不把原始异常交给 local console。所有 Sentry 初始化共用一个
`beforeSend`/`beforeBreadcrumb` sanitizer，作为任何序列化或网络发送前的最终 fail-closed
出口：

- `sendDefaultPii=false`，不设置 user/IP；删除 request、headers、cookies、query、body、extras
  与任意非白名单 contexts；禁用 attachments，`beforeBreadcrumb` 始终返回 `null`。
- exception value 替换为稳定安全分类；frame 只保留 source-map 所需的 function、artifact-relative
  filename、line/column，并移除 frame variables、context lines、origin、query、fragment 和本机
  绝对路径。无法证明安全的 event 返回 `null`。
- 初始版本关闭 tracing、profiling、Session Replay、Sentry Logs 和 user feedback，只上报错误
  event；LogTape warning/info 不成为 Sentry event、log 或 breadcrumb。

远程上报默认关闭。只有 `DAOYUAN_WORKSHOP_SENTRY_ENABLED=true` 且 `SENTRY_DSN` 有效时启用
server/Worker；浏览器要求 `NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED=true` 且
`NEXT_PUBLIC_SENTRY_DSN` 有效。缺失、拼写错误或非法配置必须 fail closed，但 LogTape local
结构化日志仍工作。DSN 不写日志；`SENTRY_AUTH_TOKEN` 只允许出现在显式发布构建环境，
绝不进入 runtime 或 client。

初始交付不接入 source-map publishing pipeline，也不把 `SENTRY_AUTH_TOKEN` 带入普通
dev/test/check/build。final privacy gate 保留经过审计的 artifact-relative frame 与 debug metadata，
供未来在获得明确发布授权后接入 provider 官方上传能力；上传插件、发布凭据、release 管理和
远程写入均不属于本次实现。默认构建不得联系 Sentry，产物也不得公开包含源码映射的 source map。

### Structured server logs and lifecycle

Next Node 与 Cloudflare 使用相同的 LogTape categories、levels 和 safe console sink；固定字段标识
Workshop service、runtime、environment 和 schema version。生产输出为单行 JSON，开发环境也不
切换到会展开原始 Error/property 的 pretty/default formatter。implicit context 只允许绑定
`failureId` 和经过校验的 provider request ID，不绑定 Request、session 或业务实体。

LogTape 配置与 Sentry 初始化由 runtime entrypoint 拥有；domain/module code 只获取 logger，不调用
`configure()`。Cloudflare 如启用异步/可释放 sink，必须通过 execution context `waitUntil` 安全
flush；初始 console/Sentry sink 保持无额外缓冲，避免请求结束时丢失错误。logger、Sentry、sink
或 serializer 自身失败不得替换 HTTP 响应、再次抛错、取消 retry 或中断 workflow。

### Boundary integration

- HTTP：现有领域 mapper 仍独占公开 status/body/headers；统一 reporter 在 mapper 确定最终
  outcome 后报告。覆盖 assets、authoring、draft assets、review/publication review、registry、
  validation、publisher admin、moderation 和 session。upload `generate_upload_token` 的日志至少
  能安全区分 public `SERVICE_UNAVAILABLE`、稳定内部 kind/code 和已审计配置变量名。
- Next/browser：`onRequestError` 覆盖 server uncaught；现有 Workshop 嵌套 error boundary 通过
  一个共享 hook/component capture 一次并保持当前 UI/DOM/CSS；补充 root/global boundary 以覆盖
  未被嵌套页面接住的渲染错误。
- Readiness/maintenance：`@daoyuan/monitoring` 增加向后兼容的可选 probe-failure callback；
  Workshop readiness 注入 reporter。maintenance 与 Registry 删除自定义 error console/projector，
  迁移到 shared core。
- Workflow/scheduled：Cloudflare Workflow、Vercel WDK 和 scheduled owner 在 terminal failure
  报告；可重试 attempt 只写 `warning` 本地事件，不发 Sentry；持久化输入和业务实体内容不进入
  observability context。

### Private R2 browser-transfer CORS

浏览器 upload 与 private artifact download 共用 private R2 bucket 的短期 exact-object capability。
仓库必须像 public bucket 一样拥有显式 `preview|production` CORS desired policy、默认只读 plan、
显式 `--apply` 和写后精确 readback；Wrangler 调用、输出解码、临时 policy 文件与凭据隔离复用同一
storage tooling core，不复制两套命令实现。

- Preview 只允许 canonical Preview origin 与既有 loopback Workshop/Wiki 开发 origins；Production
  只允许 canonical Production origin，不使用 wildcard。
- private policy 只允许 `GET` 与 `PUT`；PUT 只允许 signed `Content-Type`、`If-None-Match` 请求头，
  并只暴露客户端完成协议所需的 `ETag` response header。
- 普通 build/dev/check 不修改远程 bucket。Preview apply 属于独立、显式授权的外部写入；Production
  policy 不在本轮 E2E 中修改。

该配置补齐浏览器到 provider 的 delivery contract，不改变 upload grant、callback、数据库、Blob
pathname、认证或公开 HTTP response。

### Compatibility and verification boundaries

所有既有 browser/API error envelope、status、headers、`Retry-After`、HEAD 语义、认证、
enablement、缓存及 fail-closed 行为保持不变。测试只覆盖有意义的边界：shared sanitizer 的
隐私/有界/never-throw 性质、sink 选择与去重、Sentry final gate、关键 owner 的响应兼容性，以及
bundle/runtime 隔离；不为每个同构 handler 重复测试 logger mock 调用次数。

验证包括定向测试、Workshop/monitoring typecheck 与 lint、module boundaries、Next/Vercel 与
Cloudflare/vinext builds，以及可行的 `preview:workshop:vinext-auth` upload 运行态复现。若外部
服务仍失败，交付报告只能引用安全事件字段说明根因，不能复制 secret、payload 或原始异常。

## [S3] Out of Scope

- 不重构 Wiki、Scripts 或其它 app 的错误观测；`@daoyuan/monitoring` 只增加 Workshop 所需的
  callback seam，不引入跨 app logger。
- 不引入 tracing/APM、Session Replay、profiling、Sentry Logs、日志存储、告警规则、dashboard、
  tunnel route 或 user identity。
- 本次不引入 `@logtape/drizzle-orm`。其职责是 query logging，并会提供 `formattedQuery`、原始
  SQL 和原始 params，不是数据库异常捕获器；数据库异常继续由现有 owner 通过 shared sanitizer
  报告。
- 不把预期 browser 网络/表单校验失败、普通 4xx/404、成功 fallback 或 cleanup failure 发送到
  Sentry；“覆盖所有异常”不等于把所有业务结果远程告警。
- 不把浏览器原始异常复制到服务端日志、远程 Sentry、跨 realm 消息或持久化状态；服务端 safe
  console contract 继续脱敏。也不为 action superseded、取消、teardown、retry handoff 或 cleanup
  等预期控制流制造 Console error。
- 除已定位的 upload-completed callback V1 信任契约与 E2E 证明缺失的 private bucket CORS desired
  policy 外，不修改 Blob/R2 provider、数据库、Registry、auth/session、Workflow 或其它持久化
  JSON schema；生产 callback 仍只允许 HTTPS，本地仅放行固定 path 的 loopback HTTP。
- 不新增 `/` route 来掩盖本地宿主工具产生的轮询 404，也不承诺改写 Next、vinext、Wrangler、
  Cloudflare 或 Vercel 平台自身日志；只保证 Workshop 主动产生的事件默认脱敏。
- 本次不接入或执行 source-map publishing pipeline，不部署，也不创建远程项目或告警。

## Tasks

- [x] T1: 建立 runtime-neutral event contract、shared sanitizer 与 owner-owned 错误 projector —
  acceptance: client/Node/Worker 使用同一 strict schema；unknown/cyclic/proxy/getter/cause 输入
  never-throw；未知错误只得到 `unknown`；敏感字段、原始 message/stack/URL/request/metadata
  无法通过 sink schema；失败时只生成固定最小事件 (covers: S2)
- [x] T2: 建立 LogTape application bootstrap、safe console/meta sinks 与 provider port，登记兼容
  的 `@logtape/logtape`、`@logtape/sentry`、`@sentry/nextjs`、`@sentry/cloudflare` catalog
  dependencies 和显式环境配置 — acceptance: Node/Worker 使用相同 category/event schema；
  handled `error/fatal` 经注入当前 SDK namespace 的 Sentry sink 上报，`warning` 只本地输出；
  browser bundle 不含 LogTape；远程默认关闭且配置非法 fail closed；任何 sink failure 不影响
  业务控制流 (covers: S2; depends: T1)
- [x] T3: 接入 Sentry initialization、final privacy gate、Next `onRequestError`、Cloudflare
  `withSentry` 与共享 React error-boundary capture — acceptance: 各 runtime 的 uncaught/boundary
  异常最多产生一个 Sentry Issue，服务端同时保留一条关联 local record；expected UI/API failure
  不发送；PII/request/extras/breadcrumbs 被删除且 frame 只保留安全 source-map 字段；当前 UI
  行为不变 (covers: S2; depends: T1, T2)
- [x] T4: 统一 Workshop HTTP caught-exception owners — acceptance: assets、authoring、draft
  assets、review/publication review、registry、validation、publisher admin、moderation、session
  的 owner 均通过同一 port 写一次含固定 operation 和最终 code/status 的事件；4xx/5xx sink
  策略正确；所有既有响应逐项不变；upload `503` 暴露足够的安全分类信号 (covers: S1, S2;
  depends: T1, T2)
- [x] T5: 迁移 readiness、maintenance、scheduled 与 Cloudflare/Vercel Workflow failure owners —
  acceptance: 删除重复临时 projector/error console；probe、terminal failure 和 retryable attempt
  使用统一 contract 与正确 sink；成功执行、持久化契约和重试语义不变 (covers: S2; depends:
  T1, T2)
- [x] T6: 完成隐私、契约、运行时隔离与回归验证 — acceptance: 定向测试、Workshop/monitoring
  typecheck/lint、module boundaries、Next/Vercel build、Cloudflare/vinext build 全部通过；client
  chunks 不含 LogTape/Cloudflare SDK，Vercel server entry 不含 Cloudflare SDK，Cloudflare server
  entry 不加载 Next server SDK；default/JSON Lines formatter 无法接触 raw failure record；默认
  构建不联系 Sentry；可行时复现 upload 并从安全字段收敛 root cause，或准确记录外部阻塞
  (covers: S1, S2, S3; depends: T3, T4, T5)
- [x] T7: 独立 review — acceptance: reviewer 分别确认 spec compliance、correctness 与 codebase
  consistency，且无 critical finding (covers: S1, S2, S3; depends: T6)
- [ ] T8: 补齐 private R2 browser-transfer CORS 与运行态上传验证 — acceptance: public/private bucket
  命令复用同一 dry-run/apply/readback core；Preview private policy 精确允许 canonical/loopback origins、
  `GET|PUT`、`Content-Type|If-None-Match` 并暴露 `ETag`，Production 只生成只读计划；经单独远程写入
  授权后 Preview readback 为精确匹配，真实浏览器 upload 依次完成 intent、grant、R2 PUT、completion
  且 UI 显示新封面 (covers: S1, S2; depends: T6)
- [x] T9: 建立 browser caught-failure reporter 并接入 Local Preview/Tavern 最终 UI owner —
  acceptance: 原始 `Error` 或非 Error thrown value 以同一对象进入一次 `console.error`，UI 继续显示
  既有标准化反馈；actionable failure 的 Sentry 安全投影与去重不变，expected/superseded/cleanup 不
  输出且不远程 capture (covers: S2.1)
- [x] T10: 补齐跨 realm 最终 owner 与同 realm cause chain — acceptance: Scripts Controller 和
  Local Preview Worker 在安全协议投影前输出原始异常；宿主连接终止与 apply 后 runtime refresh 的
  原始失败可见；主线程包装异常保留 `cause`；所有 host/Worker 消息、应用成功/partial 语义及严格
  解码保持逐项不变 (covers: S2.1)
- [x] T11: 完成原始 Console 诊断回归与独立 review — acceptance: 测试从用户可观察行为证明 Regex
  capture、prepare/apply、Worker action、非 Error throw、去重与预期控制流边界；聚焦测试、Scripts
  与 Workshop typecheck/lint、受影响完整 gate 通过，reviewer 分别确认 spec compliance、correctness
  和 codebase consistency 且无 critical finding (covers: S2.1; depends: T9, T10)

## [S4] S2.1 Delivery Journey

1. 先在 Scripts Controller、Local Preview Worker 与 Workshop Picker 的用户可观察边界加入回归，
   证明 UI/协议虽然得到安全错误，但 `console.error` 调用为零，原始 Regex projection cause 已丢失。
2. 建立 Workshop runtime-neutral browser reporter 与 Scripts Tavern reporter：固定 code-owned label 与
   原始 thrown value 分参输出，对对象/function 做 identity 去重，primitive（包括 `undefined`）每次按
   owner 输出；reporter 自身 never-throw。
3. 第一版 Worker owner 对所有 domain result 报告，聚焦测试暴露预期控制流噪音；实现随即收敛到
   resolver/internal final failure，Picker 进一步用穷尽式 Tavern disposition 区分 actionable failure
   与 stable lifecycle/domain outcome，没有引入通用策略框架。
4. 为同 realm 包装增加标准 `Error.cause`，并把 Scripts host、Workshop bridge、Worker 与 UI owner
   补齐到信息丢失前；module-boundary 配置显式登记现有 observability owner，raw value 不进入跨 realm
   codec、Sentry、LogTape、UI 或持久化状态。
5. 独立 review 发现真实 host wiring 中 `refreshContentRuntime` 先吞异常，故将其重构为可抛核心加
   background owner：on-apply callback 由 Controller 拥有，普通刷新由 host 拥有，generation stale
   仍静默。同期补齐 modal/theme/result/offer、handshake/dismissal 等同步传输终止边界。
6. 复审发现 teardown race：延迟角色读取在 Controller invalidation 后 rejection 会误报。catch 复用与
   成功路径相同的 `#closed`/pinned identity fence；`pin`/`change` 参数化回归证明无 Console、无协议
   invalidation。最终独立复审无 actionable finding。
7. 验证按聚焦测试、package gate、affected gate、Preview bundle、Cloudflare full build 顺序完成。
   默认 Production Scripts build 的 trust-domain 拒绝被保留为正确的 fail-closed 证据；只有显式
   Preview channel build 计为当前本地配置的成功构建。整体 spec 继续保持 `in-progress`，因为无关且
   需要单独远程写入授权的 T8 private R2 CORS 尚未完成。
