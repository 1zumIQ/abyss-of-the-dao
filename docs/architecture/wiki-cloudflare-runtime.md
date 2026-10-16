# Wiki Cloudflare 目标运行时架构

> 状态：Production 已切换；Workers Builds Preview project 已连接，Production project 与 `main-cf` trigger 尚未配置
>
> 创建日期：2026-07-29
>
> 最近更新：2026-10-12
>
> ADR：[`2026-07-29-wiki-vinext-cloudflare.md`](../decisions/2026-07-29-wiki-vinext-cloudflare.md)
>
> Git 部署架构：
> [`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md)
>
> 迁移规格：[`wiki-vinext-cloudflare-migration-spec.md`](./wiki-vinext-cloudflare-migration-spec.md)

本文维护 Wiki 已实现的组件、依赖与运行时边界。Production Worker 已通过
`daoyuan.mayuworld.com` 承接正式流量；线上稳定架构以
[`project-structure.md`](./project-structure.md) 为准。

## 1. 目标拓扑

```mermaid
flowchart LR
  Browser["Browser / SillyTavern"] --> Edge["Cloudflare DNS / WAF / Cache"]
  Edge --> Wiki["Wiki Worker<br/>vinext + App Router"]

  Wiki --> Static["Worker Static Assets"]
  Wiki --> State["V1: Upstash Redis REST<br/>后续 CF state: 另立 ADR"]
  Wiki --> Cache["Cloudflare cache adapter"]
  Wiki --> Images["Images binding<br/>responsive WebP variants"]
  Wiki --> AssetOrigin["Configured asset origin<br/>immutable Catalog images"]
  Wiki --> Discord["Discord OAuth / API"]
  Wiki --> Analytics["Cloudflare Web Analytics"]
```

Wiki Worker 是独立 Wiki runtime，不是 Workshop/Scripts 的源码宿主或数据库代理。除可选的
Scripts 匿名静态 proxy（见第 4 节）外不代理其它 zone；Workshop、Scripts 及其现有
Vercel/CDN deployment 不在该 runtime graph 中。

Cloudflare public entry 使用 Custom Domains：

| environment | Worker | public origin |
| :--- | :--- | :--- |
| Preview | `daoyuan-wiki-preview` | `https://preview.daoyuan.mayuworld.com` |
| Production | `daoyuan-wiki` | `https://daoyuan.mayuworld.com` |

## 2. Ownership

### 2.1 `apps/wiki`

拥有：

- vinext、Vite、Cloudflare plugin 与 Wrangler 配置；
- `apps/wiki/wrangler.jsonc` 中唯一的 Cloudflare IaC declaration；
- Worker entry/runtime composition；
- Cloudflare bindings 的运行时解码；
- Wiki static assets、routes 与 headers；
- Auth、Sharing、Applause、cache、analytics 和 monitoring 的 Cloudflare adapters；
- 构建期 Image Provider、Cloudflare 图片转换 endpoint 与缓存策略；
- Wiki provider migration、readiness 与回滚 tooling。

不拥有：

- Workshop/Scripts source 或 build；
- Neon schema/migrations；
- Scripts CDN release；
- 通用 Cloudflare framework package。

#### vinext 版本基线

当前基线（2026-10-12）为 npm `vinext@1.1.0`、`@vinext/cloudflare@1.1.0`，版本
由根 catalog/lockfile 固定。下述 2026-07-31 的 pkg.pr.new 选择是历史迁移记录；当前
补丁范围、退出条件与回归证据见 [patches/README.md](../../patches/README.md)。

`vinext` 与 `@vinext/cloudflare` 在根 pnpm catalog 中 pin 到 pkg.pr.new 的
`cloudflare/vinext@main` 构建（commit `dc054592`，2026-07-31），而不是最新 release
`1.0.0-beta.4`（2026-07-24）。beta.4 缺少两个与本 runtime 直接相关的上游修复：

- `cloudflare/vinext#2070`：bfcache segment identity 改从 route graph 派生（20+ 源文件
  的架构调整）。beta.4 下并行 slot（modal 打开时的 gallery/changelog 背景）在导航提交时
  identity 翻转，React 被迫拆换背景 `main.l-app-shell` 节点——文档瞬间塌缩、浏览器把滚动
  钳到顶部附近，表现为打开 modal 背景闪烁置顶、关闭后滚动动画重播。该修复无法小补丁化：
  曾按 beta.4 dist 回植 3 处 hunk，Chromium 实测背景拆换与滚动钳位仍然存在；
- `cloudflare/vinext#2709`：导航具备复用 `router.prefetch` payload 的能力。beta.4 下 full
  prefetch 永远不被导航消费；main 已可缓存，但缓存是否保持可重放仍取决于客户端 history
  提交身份。

Wiki 将 `experimental.staleTimes.dynamic` 设为 30 秒，使访问过的动态 modal RSC 在
Next/vinext 的 Router Cache 中拥有同一短期复用窗口。Gallery 直接提交 canonical `(.)`
intercepted route，因此 router URL 与地址栏相同，不再执行 cosmetic URL 投影；Changelog
的隐藏 `/modal/**` transport 仍由 `scheduleModalDisplayPath` 通过原生
`History.prototype.replaceState` 投影 canonical URL，避免框架 history 补丁令 payload reuse
proof 过期。浏览器回归必须同时证明同一 modal 二次打开不请求目标 RSC，且不显示 loading
skeleton。

Gallery 的 canonical intercepted leaves 与隐藏 `/modal/**` leaves 均不声明 route-level
`loading.tsx`。首次从 Gallery 或 Changelog 打开时由 route-modal surface 的
`RouteModalCoordinator` 统一提供
单一 optimistic surface：backdrop 立即稳定背景，skeleton 内容延迟显示；已打开 modal 内的链接
导航则保留当前 modal，直到下一目标就绪后原子替换。这样不会把完整 modal 先替换成不同尺寸的
loading modal 再替换为目标内容，避免 vinext 在移动端产生整层闪烁。

Cloudflare Worker 将 `/modal/**` 视为仅供 RSC 导航使用的内部 transport：document 请求返回
不可缓存的 `404`，RSC 请求继续交给 vinext；已删除的 `/{backgroundVersion}/modal/**` 无论
请求类型都返回 `404`。局部 parallel slot 的 `[...catchAll]` 会被 vinext 合成为可匹配路由，
因此这层入口约束同时防止隐藏 URL 硬加载落入空 children、空 modal 的 `200` shell。

Changelog linked modal push 前必须同样绕过框架补丁，把当前 history entry 从 canonical 投影恢复为
其真实 `/modal/**` router URL，再新增下一层 entry。否则 vinext 的 Back/popstate 会按前一项
的 canonical URL 渲染独立详情页，而不是恢复 route-modal surface 的 parallel modal；新一层提交后仍投影自己的
canonical URL，因此当前地址栏、分享与刷新语义不变。Gallery、Changelog 与 Embed 继续复用
同一 modal route session；Gallery 使用 canonical 详情 URL 作为 router identity，Embed 使用不带客户端
`portrait` 查询的 `/embed/**` pathname 作为 RSC identity，并通过同一 `displayPath` 机制把
完整公开 URL 投影到地址栏。当 pathname 未变时，router history 恢复操作仍为 no-op。

即使在 `dc054592` 上，隐藏 `/modal/**` transport 提交仍会瞬时拆换背景节点（文档塌缩约一帧，滚动被钳位）；
且 popstate 的滚动恢复（`retryScrollTo`）在全局 `scroll-behavior: smooth` CSS 下会以平滑
动画从钳位位置滚回。Wiki 侧的 modal 滚动锁（`src/modules/catalog/modal/client/
modal-page-scroll-lock.ts`）在打开意图时同步捕获滚动偏移，锁定期间给 `body` 设置
`min-height` 使塌缩的文档始终能容纳锁定偏移（浏览器不再钳位）、把根元素
`scroll-behavior` 临时置为 `auto`（恢复与重钉永不播放动画），并在 scroll 事件与逐帧
双重重钉；根页面以 `scrollbar-gutter: stable` 保留滚动条槽，锁定时使用不会创建滚动容器的
`overflow: clip`，因此背景宽度与 sticky 导航/目录的参照系保持不变。modal presence 在
背景完整绘制后释放，滚动锁再覆盖随后一轮 router scroll restore paint，覆盖关闭提交时的
slot 重排且不依赖固定延时。
根元素默认使用即时滚动，只在 changelog 页面为锚点导航启用 smooth，避免普通路由加载
继承旧页面滚动位置并把 skeleton 平滑扫过视口。该残留差异适合向上游报 issue；上游
根治后滚动锁可作为冗余防线保留。

Gallery loading shell 的桌面 filter panel 使用 viewport-fixed 定位；其祖先不得应用 CSS
`filter`，因为 filtered ancestor 会成为 fixed descendant 的 containing block，令左侧
skeleton 被约束到内容列并产生细长错位。Loading 视觉弱化只调整 opacity，不改变定位参照系。

changelog modal 已从 `app/changelog/@modal/(..)` 拦截路由迁到 `/modal/` 隐藏路由契约：
`(..)` 拦截内容在所有实测 vinext 版本（beta.4 dev/prod、main、线上
preview.cf）都不渲染，modal 永远停在 skeleton，而 Vercel/Next 正常。迁移后 Wiki 不再
使用 `(..)` interception；Gallery 在 `(route-modal)` group 中的 `(.)` canonical interception 在同一基线上保持背景
DOM identity，继续作为标准路径。

另一个实测差异：导航到 `/modal/**` 时，vinext client router 保留背景 slot 的 page
叶子，但会丢弃其上方的 segment layout。因此使用该 transport 的 Changelog page 必须自己
渲染完整 shell：`app/(route-modal)/changelog/page.tsx`
已合并原 `changelog/layout.tsx` 的 header/app-shell/版本目录结构（layout 与遗留的
`default.tsx` 一并删除），否则桌面端打开 modal 时背景会丢layout、宽度占满全屏。

pkg.pr.new tarball 以 URL 形式引用 sibling 依赖 `@vinext/types`，会被 pnpm 11 默认开启的
`blockExoticSubdeps` 拒绝；该包只有类型声明，因此在根 overrides 中解析到 registry
`1.0.0-beta.2`，而不是全局关闭该防护。

退出条件：`vinext > 1.0.0-beta.4` 的 release 包含上述两个 PR 后，catalog 回到 registry
版本并删除 `@vinext/types` override。

### 2.2 `packages/*`

共享 packages 继续只公开 provider-neutral domain、protocol、UI 与 server primitives。
它们不能导入 `cloudflare:workers`、Wrangler generated types、vinext runtime、
`@cloudflare/vite-plugin` 或 Wiki adapter。

只有第二个 delivery unit 出现真实相同消费者时，稳定 Cloudflare-neutral port 才可提取；
本迁移不预建 `packages/cloudflare`。

## 3. Runtime composition

```text
App Router route / server composition
              ↓
      provider-neutral port
              ↓
apps/wiki Cloudflare adapter
              ↓
 decoded Worker binding / request context
```

- route adapter 不直接读取 raw binding。
- composition root 对 binding 是否存在、环境 identity、namespace/database identity 与
  credential/HMAC/key shape 失败关闭。
- Wiki Worker 只从
  `DAOYUAN_ENVIRONMENT=development|preview|production` 解码环境身份，不配置或兼容
  `VERCEL_ENV` alias。共享 policy/config 接收规范化 environment，而不是 raw platform env。
- Vercel-owned Workshop/Scripts 继续由其 app adapter 解码真实 `VERCEL_ENV`；Cloudflare
  迁移不改变它们的运行配置，CF Wiki 不消费 Workshop adapter。
- Preview/Production 使用相同 binding 名称和不同 resource ID；业务代码不按 resource ID
  分支。
- 环境可变 origin 由单一类型化配置对象提供。decoder 拒绝 credentials、path、query、
  fragment 和 Production/Preview 非 HTTPS 值；运行时代码不内置 DaoYuan/Vercel/Workers
  host fallback。
- 固定第三方协议端点不是部署 origin，继续作为受审计代码常量；`.invalid`/`.example`
  parser/test base 保持无网络语义 fixture；文档中的 public URL 是架构事实，不是 runtime
  fallback。
- server rendering 把必要 public origin 显式传给 client boundary，或只读取经同一 schema
  约束的 public build variable；canonical origin 不能在 server/client 两侧独立推断。
- 本地测试通过内存/fixture adapter 验证 contract；真实 provider test 显式执行且不进入
  普通 `pnpm test`。

## 4. 路由

Wiki Worker 只交付 Wiki-owned routes。目标路由表：

| 用户路径 | owner | Worker 行为 |
| :--- | :--- | :--- |
| `/workshop`, `/workshop/**` | Workshop（生产不集成） | 启用且配置 loopback origin 时 next.config rewrites 外站代理（vinext 原生），否则 `proxy.ts` 透传后 app router 404 |
| `/workshop-static/**` | Workshop（生产不集成） | 同上 |
| `/scripts/**` | Scripts（不集成，Vercel-only） | 启用且配置 origin 时仅匿名 proxy `GET`/`HEAD`，否则 `proxy.ts` 明确 404 |
| `/scripts-static/**` | Scripts（不集成，Vercel-only） | 启用且配置 origin 时仅匿名 proxy `GET`/`HEAD`，否则 `proxy.ts` 明确 404 |
| 其它 Wiki/API 路径 | Wiki | vinext App Router 处理 |

CF Wiki 的 bindings、vars、readiness 与 verification 不包含 `WORKSHOP_ZONE_ORIGIN`、
对应 enable flag、service binding 或 health dependency（loopback dev 的 rewrite 组合
只读取进程 env，不进入部署配置）。Workshop 生产不集成：`/workshop*` 由 edge route
patterns 直接分流到 Workshop Worker，Wiki Worker 生产构建不注册 workshop rewrites
（仅 loopback http origin 会注册），`proxy.ts` 对 workshop path 透传后由 app router
处理（未配置时 404）。Scripts 保持 Vercel-only，不部署
CF Worker：只有当 `DAOYUAN_SCRIPTS_ZONE_ENABLED=true` 且 `SCRIPTS_ZONE_ORIGIN` 是合法
bare origin（本地 loopback 可用 http，其余必须 https）时，Wiki Worker 才把 `/scripts/**`
与 `/scripts-static/**` 的 `GET`/`HEAD` 匿名转发到该 origin，保留 query、安全匿名
headers 与上游响应，但不转发 request body，并剥离凭据、转发链、hop-by-hop headers
和 `Set-Cookie`；其它 method 失败关闭 404。上游不可达时返回
`Cache-Control: no-store` 的 502。flag 未启用、origin 缺失或非法时同样失败关闭 404。
上游 Scripts zone 只服务匿名静态 fixture，无 cookie/auth/route handler；Scripts
不进入 CF Wiki readiness/health graph。
请求不得被 307/308 到现有 Vercel Wiki，也不得通过任意 header/HTML rewrite 代理到
Workshop/Scripts。该失败关闭是用户明确接受的 CF-only route 差异，不修改现有 Vercel
或 CDN 行为。

## 5. 数据平面

### 5.1 状态分类

| 分类 | 当前实现 | 一致性要求 | V1 | 后续目标 |
| :--- | :--- | :--- | :--- | :--- |
| Share | Redis `SET NX EX` + `GET` | 唯一创建、TTL、read-after-create | Upstash | 独立 ADR |
| Embed grant | Redis `SET NX` + `GETDEL` | 一次消费、短 TTL | Upstash | 独立 ADR |
| External attempt | Redis + Lua state transition | claim/complete/result 原子状态机 | Upstash | 独立 ADR |
| DPoP attempt | Redis + Lua state transition | policy/jkt 绑定、一次结果读取 | Upstash | 独立 ADR |
| DPoP replay | Redis create-if-absent | 全球唯一首次写、短 TTL | Upstash | 独立 ADR |
| DPoP limiter | Redis Lua | 窗口内原子计数 | Upstash | 独立 ADR |
| Applause counts/quota/limiter | Redis Hash + Lua | 多 key/field 整批事务、权威时间 | Upstash | 独立 ADR |
| Rankings materialization | Vercel Runtime Cache | revision/tag、single-flight、stale fallback | `#wiki/provider/ranking-cache` 单选：Vercel 继续 Runtime Cache；Cloudflare 无缓存直读 | 独立 ADR |

### 5.2 约束

- V1 继续使用现有 Upstash Redis REST authority。Worker adapter 保留 provider-neutral
  repository 边界，只调整 Workers-compatible client/config/deadline composition。
- V1 不复制 Redis 数据模型，不翻译 Lua，也不引入双写。
- V1 不声明 KV、D1 或 Durable Objects state binding，不增加其 schema、adapter、
  migration command 或占位实现。
- Cloudflare Preview/Production 与保持不变的 Vercel deployments 分别共用现有 Preview/Production
  database 和 namespace；development 独立，不能跨环境 fallback。
- 共用 Upstash 不执行数据迁移或双写；Cloudflare writer 必须保持当前线上 Vercel writer 的
  key、Lua、TTL、schema 与兼容读取范围。
- 后续 Workers KV 只用于允许最终一致、读多写少的状态或 cache projection，不参与一次
  消费、quota、replay、limiter、ID collision 或掌声事务的 authority。
- 后续 SQLite-backed Durable Objects 与 D1 是强一致状态候选；选择必须从现有原子域和
  访问热点推导，不以“一个 provider 管全部”作为目标。
- Cloudflare Cache API 只保存可重建公开响应；不成为永久计数、Auth 或 Share authority。
- 每个持久边界保留 schema decoder、数据上限、TTL/expiry、环境 namespace 和未来版本
  失败关闭。

### 5.3 后续数据迁移

Cloudflare-native 数据迁移不属于 V1。当前实现不预建 migration tooling、目标 binding
或双写 hook。未来若立项，必须先用独立 ADR 从现有原子域、热点、TTL、备份、验证和回滚
需求推导拓扑与 cutover 协议。

### 5.4 Catalog 搜索资源交付

`packages/catalog-data/generated/catalog/*/search` 是提交 Git 的生成事实，但 workerd 的
`node:fs` 只能看到 Worker 虚拟文件系统，不能按仓库绝对路径读取这些文件。Wiki 搜索 API
因此通过 `#wiki/provider/catalog-search` 在构建期单选交付 adapter：

- Vercel adapter 继续使用 `@daoyuan/catalog-data/server` 的 Node loader；
- Cloudflare dev/build 在启动或构建前把全部注册版本的搜索目录同步到 Wiki ignored 的
  `/_daoyuan/catalog-search` ASSETS 投影，route handler 通过 `env.ASSETS.fetch` 读取字节；
- 两个 adapter 都复用 `@daoyuan/catalog/search` 的 Web Crypto 字节预算、UTF-8/JSON、Zod、
  revision 与 payload SHA-256 校验，不复制边界规则；
- custom Worker 对该内部 namespace 执行 worker-first 并直接返回 `404 no-store`，浏览器只能
  通过带 revision 的 `/api/v1/catalog/**/search/**` 契约读取已验证响应；
- Vercel 同步会先清理该 ASSETS 投影而不物化它，避免把 Cloudflare 私有交付副本打入历史
  Next deployment。

manifest、artifact、API URL、ETag 与 immutable cache 契约保持不变；ASSETS 只是
Cloudflare delivery adapter，不是新的搜索 authority 或公开 URL。

### 5.5 公开人物登记表交付

`/applause-character-registry.json` 是公开静态资源，但 Workers Static Assets
直接投递 `dist/client` 文件，`next.config.mjs` 的 `headers()` 不会作用于静态文件。
因此该路径被加入 `run_worker_first`，custom Worker entry 经 `env.ASSETS.fetch`
回源并补齐 Vercel provider 相同的 `Access-Control-Allow-Origin: *`、
`Cache-Control`、`X-Content-Type-Options` 与 `X-Daoyuan-Zone` headers；Worker
只处理 `GET|HEAD`，其它方法与路径继续交回 vinext。

## 6. Cache plane

Cache 分三层且 authority 不混淆：

1. 浏览器/SWR cache：保留现有 URL + content revision identity。
2. Cloudflare HTTP cache：缓存明确公开、可共享、可重建的 GET/HEAD 响应。
3. 应用 materialization：`#wiki/provider/ranking-cache` 按构建期 Provider 单选。
   Upstash 是 rankings 数据 authority 而不是缓存层；在 Redis 之上再建 Redis 快照
   只增加请求成本。因此 Vercel 继续使用 Runtime Cache 降低 Upstash 请求数，
   Cloudflare 不做应用层缓存，每次直读共用 Upstash repository。

vinext 1.1.0 与 `@vinext/cloudflare` 1.1.0 使用官方
`responseStoreAdapter({ mode: 'self-contained' })`。同一 Worker 的默认入口逐次执行
现有 Proxy、内容协商、鉴权与 route dispatch；`ResponseStoreBinding` 对页面与数据启用
Workers Cache，缓存命中不重新渲染页面，也不访问 R2/metadata Durable Object。
公开不可变图片通过独立的 `WikiImageBinding` 命名入口使用 Workers Cache，复用既有
图片校验与转换；默认入口仍不缓存，不扩大页面或鉴权接口的缓存范围。
边缘 miss 从 `CACHE_BODIES` 读取持久响应，SQLite `CACHE_METADATA` 协调 revision、
失效与重生成。官方 adapter 同时负责页面和 Next Data Cache，复用现有 tag/path
失效操作；不新增业务 cache service、分片、双写或手工 cache-key 层。

普通完整导航与完整预取继续使用 canonical RSC；HTML/RSC、interception 与上下文
变体由官方 adapter 分别建立身份，静态页面可复用与内容无关的查询参数变体。
响应流完整结束后才可写入共享存储；带凭据的冷读取、动态页面、私有策略、Set-Cookie
与失败响应仍按阶段边界拒绝共享。已准入的静态公共内容可以在请求路由/门禁执行后命中，
不把无关 Cookie 当作静态内容的新身份。显式声明 provider TTL/tag 的公共 Route Handler
允许读取已键控的 URL/query，保留 Vary、凭据、Set-Cookie 与最终 no-store 否决。首次响应可流式传输，后续请求复用已准入的响应。
公开浏览器策略与内部共享缓存策略由 adapter 分别处理；最终 gateway 隐藏内部存储头，
使用 `X-Vinext-Cache` / `X-Nextjs-Cache` 观察 MISS/HIT/BYPASS。
保留原 Proxy、q-aware Markdown 协商、`Vary: Accept` 与公共 URL。条件请求和 Range
在 Response Store lookup 前绕过存储，交回 origin；206/304 不作为完整响应写入共享 key。

Preview/Production 各有专用 R2 bucket 与 Worker-local metadata namespace；开发使用
本地模拟，缓存 bucket 不设置 `remote: true`。缓存按官方 Worker version ID 隔离，
新版本冷启动，旧版本数据保留供回滚；不复用业务 Registry bucket，也不清空已有数据。
框架拥有内部缓存格式，本仓库不实现第二套 codec 或历史数据迁移。只有确认版本已永久
退出流量与回滚窗口后，才可按对应 version prefix 显式清理；不使用盲目的按年龄删除规则。

保持现有 Wrangler 发布流程；不引入 `cf` CLI、Vite plugin v2、独立缓存 Worker 或
两阶段预热发布。2026-10-12 经授权创建 `daoyuan-wiki-response-cache` 与
`daoyuan-wiki-preview-response-cache`；声明式 `CacheMetadata` export 不再额外配置 DO
migration。部署前需验证环境资源隔离，部署后需验证真实 HIT、失效和访问控制。
本地 Miniflare/HTTP 测试证明本地行为，不代表全球边缘缓存性能或真实线上 HIT。

2026-10-12 本地迁移验收：`pnpm check`、Cloudflare/Vercel 全仓构建、Wiki Preview
和 Check IP Wrangler dry run 均通过；Wiki 生产预取预算 4/4、Workshop 真实产物
浏览器验收 9/9 通过。Wiki 模态导航 9/10 通过，唯一未通过项依赖真实排行榜数据，
隔离本地环境显示榜单不可用；未以空数据假装通过。实际 Wiki Worker 的公共 HTML/RSC
均观测到 MISS → HIT，查询变体复用与私有 API BYPASS 已验证。依赖补丁与缓存边界经过
独立审查，未发现未解决的正确性或复杂度问题。

同日经用户授权完成 Preview 上线。Wiki 活动版本为
`44fe01a8-0a88-4cac-a29f-2cfd3d93cf61`，构建源码为合并提交 `e697504a1`。
真实 NRT 请求验证公共 HTML/RSC 命中、静态页面查询变体复用，以及授权 Cron
`204` 后 `/v54` 的 HIT → MISS → HIT；未授权 Cron 返回 403。
Cron/重填证据 CF-Ray 分别为 `a494a9606af7d487-NRT`、
`a494a9876d4d2644-NRT`、`a494a9a08b6bd794-NRT`。
Production Wiki 保持 `ce447ee8-2aee-4de1-86da-aadb6e63e76f`；Production 缓存
bucket 仅创建，本次未部署 Production，也未推送 Git。

Vercel Provider 继续执行从 snapshot `asOf` 起算的 15 秒端到端传播预算：materialization
与 CDN 最多使用剩余 11 秒，最后 4 秒留给 cache miss 与前台请求。Cloudflare 无
materialization 层，传播路径只有 CDN 短缓存与直读；自然周期结束时间可以进一步缩短
TTL。

`Cache-Control` 是公开浏览器契约；`Vercel-CDN-Cache-Control` 映射为 Cloudflare
专用 CDN header，`Vercel-Cache-Tag` 映射为 `Cache-Tag`。客户端继续合并
`X-Daoyuan-Applause-Origin-Age + Age`。Auth、quota、POST、Cookie-varying 与失败响应
默认 bypass。

V1 不使用 KV、D1、Durable Objects 或 data-center-local Cache API 保存 rankings
materialization。写入不主动 purge；短 TTL、period/key fingerprint 与 deployment
version 是正常失效路径，tag 只用于显式运维 purge。

### 6.1 图片交付

Character UI 只依赖 `@/platform/image/client`，由 `#wiki/provider/image` 在构建期选择
平台 adapter。中性的 props、请求生成与 decode 后加载交接由 Wiki、Workshop 共同消费的
`@daoyuan/ui/image` 提供；Wiki adapter 只注入下述私有资源与优化策略：

- Vercel adapter 继续把同一 props contract 委托给 `next/image`，保留现有
  `/_next/image`、remote pattern、responsive sizes、placeholder 与 original
  `unoptimized` 行为；
- Cloudflare adapter 使用 `@unpic/react` 生成响应式 `srcset`，但 source 只投影为
  `/_daoyuan/image/characters/images/v1/<immutable-file>` 私有 namespace，不把任意远程 URL
  暴露给 Worker。不符合该不可变 Catalog 契约的 legacy/local source 安全直出，不进入
  优化 endpoint；original/handoff 同样直接使用已配置的 asset URL。

Cloudflare custom Worker entry 先于 vinext handler 识别上述私有 `/_next/image` 请求：

1. Unpic adapter 先把请求宽度上取整到与 Next 配置一致的有限断点并生成 canonical
   `url`、`w`、`q=75` 顺序；Worker 再精确验证该完整 URL 与 hash-versioned WebP 文件名，
   非 canonical 宽度、参数或编码均失败关闭；
2. 默认入口先完成现有方法与规范 URL 校验，再以不携带客户端 header 的 `GET` 调用
   启用 Workers Cache 的 `WikiImageBinding`。非 GET（包括 HEAD）仍返回 405，非法
   参数仍返回 400，均不进入缓存；图片内容不依赖 Cookie、Authorization 或条件 header。
3. 图片入口缓存 miss 时，复用现有转换 handler，只向 `DAOYUAN_ASSET_ORIGIN` 对应 path 发匿名 `GET`，禁用 redirect，不转发 Cookie、
   Authorization 或客户端 header，并要求成功的 image content type；
4. 经 `IMAGES` binding 以 `scale-down`、WebP、quality 75、禁动画输出；
5. 成功响应使用一年 `immutable` 的浏览器与 Cloudflare CDN cache policy；
   `WikiImageBinding` 的 Workers Cache 根据完整 URL 缓存变体，命中时跳过源图读取和
   图片转换。任何校验、origin 或转换失败都返回 `no-store`。

默认入口将图片内层的 `CF-Cache-Status` 透传为可选的 `X-Wiki-Image-Cache`，用于区分
图片命中与默认 gateway 自身的缓存状态；它不参与请求或缓存身份，旧版本缺省该 header
仍按原图片协议处理。本地 Miniflare 不模拟原生 Workers Cache，不能以本地重复请求或
缓存头断言代替边缘命中验收。

本地 `tooling/platform/wiki-image-worker.test.ts` 使用真实 workerd loopback 与本地 Images
实现检查 WebP 转换、错误不缓存、非 GET 拒绝及非图片请求的鉴权 header 透传。
真实边缘验收使用已部署 origin 和已有规范图片 URL，命令只读取所选部署，不上传或部署：

```sh
pnpm --filter @daoyuan/wiki exec tsx tooling/cloudflare/verify-image-cache.ts \
  --origin "$WIKI_ORIGIN" --image-url "$WIKI_IMAGE_URL"
```

验收要求同 POP 后续 GET 明确返回 `X-Wiki-Image-Cache: HIT`，同时检查响应字节一致性、带无效凭据的公开图片、
非法参数/方法，以及匿名和无效 session 的 `private, no-store`。缺少可信命中信号时
失败退出，不把外层 `CF-Cache-Status`/`Age`、页面 `X-Vinext-Cache` 或本地模拟结果当作图片命中。

Cloudflare 构建不再注册 vinext `imagesOptimizer()`，避免同一 Catalog 图片存在两套转换
与缓存 authority；非私有请求仍交回 vinext route/static handling。真实 Preview 必须验证
首个 miss、后续 hit/`Age`、内容类型、尺寸与源站失败路径。

## 7. Analytics 与 observability

V1 只使用 Cloudflare Web Analytics：

- 收集页面访问、SPA navigation 与 Core Web Vitals；
- 删除 `@vercel/analytics`、`@vercel/speed-insights` 与唯一自定义事件
  `modal_open_sampled`；
- 不增加 Analytics Engine、业务事件 ingestion route 或独立 dataset；
- 接受 modal soft navigation 作为普通 SPA pageview。

Wiki layout 手动注入 Cloudflare 官方 beacon，token 来自
`CLOUDFLARE_WEB_ANALYTICS_TOKEN` Text variable。Cloudflare Automatic Setup 必须关闭，
避免双 beacon。

Workers Logs/Observability 只负责 request error、binding failure、latency 与 readiness
诊断，不伪装成产品 analytics。任何路径都不允许把认证材料、用户正文、query、稳定个人标识
或 runtime variable 值加入 analytics/logs。

Discord OAuth 按环境复用现有 Application。用户已报告为非生产/Production Application
分别添加 `preview.cf` / `cf` callback；现有 Vercel/本地 callbacks 保留。真实 OAuth
round trip 仍是发布门禁。

## 8. Neon boundary

Neon 继续是 Workshop PostgreSQL authority。本次不修改：

- schema/migrations 与 rebaseline lineage；
- Preview/Production database 隔离；
- publication、identity、RBAC 与 audit transaction；
- scale-to-zero maintenance policy。

Wiki 当前没有 Neon consumer。V1 Wiki Worker 不配置 Neon URL、secret、driver 或 Hyperdrive
binding，也不通过默认 zone 增加 database proxy。Workshop 继续使用现有 Neon
serverless/Drizzle composition。

只有未来 Workshop 本身迁到 Workers，或 Wiki 出现经独立架构评审确认的真实数据库消费者时，
才重新讨论直连或 Hyperdrive，并验证 TLS、prepared statements、transactions、connection
budget、query cache 与环境隔离。

## 9. Build and deploy

迁移期使用临时双轨，但不修改线上 Vercel：

- 线上 Vercel 保持当前 deployment、domain、environment、canonical、redirect 与代码；
- `dev-cf` 与 `main-cf` 只产生 Cloudflare build/deployment，不能触发任何 Vercel deploy；
- 同 revision Next/vinext 对照仅在本地建立 build/route/browser 基线；
- Cloudflare Preview 验收完成后，本分支公开命令一次切换到 vinext，不保留永久双构建；
- 线上 Vercel 的后续生命周期、迁移或下线不属于本分支。

本地命令保持用户入口稳定：

```text
pnpm dev:wiki
pnpm build
pnpm preview
pnpm check
pnpm test:e2e
```

内部脚本可以从 `next` 切换到 `vinext`/Vite/Wrangler，但根命令名称不变。普通 build 可复现、
不访问远端、不写 Provider。Deploy、variable、resource provisioning、data migration 与 route
切换使用独立显式命令，并默认 dry-run。

V1 使用 Wrangler-only IaC。`apps/wiki/wrangler.jsonc` 声明 Worker names、Custom
Domain routes、bindings、compatibility 与 Worker 配置；Wiki-owned `run-wrangler.ts`
声明 runtime variable/secret key schema、构建隔离与发布流程；不增加 Terraform/Pulumi。
Custom Domain literals 只出现在该部署声明和事实文档中，runtime 继续消费已验证环境 origin。
Preview/Production 对不继承配置显式声明相同 binding shape。包括 credential、HMAC 与
token 在内的 runtime configuration 均使用 Dashboard 可见的 Text/JSON variables；不使用
Worker Secret。实际值只从被 Git 忽略且权限为 `0600` 的 dotenv 文件读取，进入临时
Wrangler config 的 `vars`，不进入 Git、构建产物或日志。

现有本地 deploy input 继续从按环境区分、被 Git 忽略的文件提供实际值。Wiki-owned deploy
tooling 验证精确 key set、类型、environment 与内容形状，生成 workspace 外的临时 Wrangler
config，调用 Wrangler 后删除临时文件；stdout/stderr、命令摘要、build metadata 与审计日志
都不得包含值。

Workers Builds 实施后，云端 build 不能读取开发机文件。Preview/Production Worker projects
分别保存 provider-owned build variables、runtime Text/JSON variables 与 bindings；仓库保存允许的 key
schema、Worker identity、artifact manifest 与可 readback 的期望配置，不保存 runtime value。
具体控制面只见
[`cloudflare-workers-builds-runtime.md`](./cloudflare-workers-builds-runtime.md)。

`dev-cf` 与 `main-cf` 的成功 build 分别自动更新 Preview 与 Production 活动 deployment；
其它 branch/PR 只上传 Preview version。所有环境保持单版本活动 deployment，不做 gradual
rollout、traffic split 或 version affinity。

Rollback 把目标 Worker 恢复为指定单版本 100% deployment。它只覆盖 Worker version 中的
代码、静态资产与 versioned 配置，不回滚共享 Upstash、vars、routes/triggers 或其它
外部资源；所有 data/config 变更必须跨相邻版本兼容。

Preview 与 Production 分别绑定
`preview.daoyuan.mayuworld.com`、`daoyuan.mayuworld.com` Custom Domain。
Wrangler 顶层配置部署 `daoyuan-wiki`，`env.preview` 部署独立的
`daoyuan-wiki-preview`；二者不共享 deployment history 或使用 traffic split。
Cloudflare 把 legacy origins 留空，不主动展示旧域名迁移入口；`/migrate`、migration
codecs、`DomainMigrationBanner` 与环境变量契约仍保留，供其它分支复用。route ownership
已经固定；V1 不声明 Cloudflare-native state binding。
Custom Domain route 是部署配置事实；应用、构建和发布 tooling 只能消费对应环境的已验证
origin 配置，不得以这些 host literals 作为 fallback。

实际命令入口：

```text
pnpm --filter @daoyuan/wiki cf:build:preview
pnpm deploy:wiki:check:preview
pnpm --filter @daoyuan/wiki cf:upload:preview
pnpm --filter @daoyuan/wiki cf:deploy:preview -- <VERSION_UUID>
pnpm --filter @daoyuan/wiki cf:rollback:preview -- <VERSION_UUID>

pnpm --filter @daoyuan/wiki cf:build:production
pnpm deploy:wiki:check:production
pnpm --filter @daoyuan/wiki cf:upload:production
pnpm --filter @daoyuan/wiki cf:deploy:production -- <VERSION_UUID>
pnpm --filter @daoyuan/wiki cf:rollback:production -- <VERSION_UUID>
```

每个环境从被 Git 忽略的 `apps/wiki/.env.cloudflare.<environment>` 读取值（键位见
`apps/wiki/.env.cloudflare.example`）。vinext 先生成 `dist/server/wrangler.json`；deploy
tooling 再把其入口和 assets path 绝对化、注入 account ID 与全部 runtime Text/JSON vars，
并在系统临时目录生成 mode `0600` 的 Wrangler config。tooling 只允许 target 白名单中的
键，且将 Wrangler 日志限制为 error，避免值进入 stdout/stderr。

## 10. Verification

- unit：provider-neutral policy、codec 与 adapter contract。
- typecheck：`tsconfig.json` 覆盖 default（Vercel）条件，`tsconfig.cloudflare.json`
  以 `customConditions: ["cloudflare"]` 覆盖 Cloudflare 叶子与 `proxy.ts` 接线；两个
  Provider 的实现都被 tsc 失败关闭。
- local integration：vinext production server、Miniflare/Workers runtime 与本地 bindings。
- provider integration：真实 Upstash REST contract，显式运行且不可缓存。
- browser：Wiki route/modal/Auth/Sharing/Applause/analytics consent 与 headers。
- route isolation：Workshop prefixes 404 且无 Vercel egress；Scripts prefixes 未配置 proxy
  时 404，配置后只向已配置的 Scripts origin egress，无其它 Vercel/CDN egress。

Next build 与 vinext build 的 route、headers、static assets、RSC navigation 与关键 HTML
差异必须有可审计报告。不得用源代码文本测试替代 runtime/build/browser 证据。

2026-07-29 的本地证据：

- `vinext check` 96%，0 blocker；`next/font/google` 与 `images` config 两项 partial 已评审；
- Preview production build 成功，生成独立 `daoyuan-wiki-preview` Worker 配置；
- Wrangler dry-run 成功，产物约 10.4 MiB、1740 Worker modules、145 static assets，
  bindings 仅包含 `IMAGES` 与 `ASSETS`；
- 本地 Workers runtime 中 `/v52` 为 200，Wiki healthz 为 204 且只使用
  `Cloudflare-CDN-Cache-Control: no-store`；
- `/workshop`、`/workshop/**`、`/workshop-static/**`、`/scripts`、`/scripts/**`、
  `/scripts-static/**` 的代表请求均为 404；
- HTML 包含一份 Cloudflare Web Analytics beacon，不包含 Vercel Analytics 或
  Speed Insights。

2026-07-30 的后续本地 contract tests 已取代上述 Scripts 404 边界：未启用或配置非法
时仍为 404；启用后只把 `GET`/`HEAD` 向严格验证的 Scripts origin 转发，非只读 method
不产生上游请求，并剥离 Wiki 凭证、边缘身份、hop-by-hop 与 `Set-Cookie` headers。
Workshop 404 边界不变。

2026-07-31 的 Image Provider 本地证据：

- Cloudflare 与 Vercel 根级 production build 均成功；Vercel 客户端只包含
  `next/image` adapter，Cloudflare 客户端包含 Unpic adapter；
- Cloudflare Worker 产物先处理私有 image namespace，再委托 vinext；物化 Wrangler
  配置保留 `IMAGES` binding 与 `cache.enabled`，产物不包含 vinext `imagesOptimizer()`；
- Wiki 1388 项 tests、双目标 typecheck、lint 与全仓模块边界通过；image contract tests
  覆盖响应式 URL、固定 origin 匿名读取、宽度规范化、WebP 转换、immutable cache header
  以及非法请求/任意远程代理失败关闭。

真实 Upstash、Discord OAuth、Cloudflare Images/Cache、Custom Domain 和浏览器 E2E 尚未
验证；未执行任何 Cloudflare 或 Vercel 远端写入。

## 11. 决策日志

| 日期 | 决策 | 状态 |
| :--- | :--- | :--- |
| 2026-07-29 | Wiki 目标 runtime 为 vinext + Cloudflare Workers | Accepted |
| 2026-07-29 | Vercel Cache/Analytics/env/deploy 迁出；Upstash 迁出是长期目标 | Accepted |
| 2026-07-29 | Neon 保持现有 provider 与数据 authority | Accepted |
| 2026-07-29 | 临时双轨仅新增 Cloudflare；`dev-cf` 不部署或修改线上 Vercel | Accepted |
| 2026-08-01 | Workers Builds 连接 GitHub；`dev-cf` 自动 Preview，`main-cf` 自动 Production | Accepted；Preview project 已连接，Production project 与 trigger 待配置 |
| 2026-07-29 | V1 继续使用 Upstash Redis REST，Cloudflare-native state 后置 | Accepted |
| 2026-07-29 | Cloudflare 与保持不变的 Vercel 按环境共用现有 Upstash authority | Accepted |
| 2026-07-29 | Rankings 使用 Upstash materialization + Cloudflare CDN 短缓存 | Superseded |
| 2026-07-29 | V1 只使用 Web Analytics，删除自定义 modal 采样事件 | Accepted |
| 2026-07-29 | Wiki 不连接 Neon/Hyperdrive；Workshop Neon 保持不变 | Accepted |
| 2026-07-29 | Preview/Production Custom Domains 分别使用 `preview.cf` / `cf` | Superseded |
| 2026-08-03 | Production Custom Domain 切换为 `daoyuan.mayuworld.com` | Accepted |
| 2026-07-29 | Worker 使用 `daoyuan-wiki` 与独立 `daoyuan-wiki-preview` | Accepted |
| 2026-07-29 | 环境相关 origin 通过类型化配置提供，不保留业务 host fallback | Accepted |
| 2026-07-29 | 第三方固定端点、synthetic fixture 与文档 URL 不做环境变量化 | Accepted |
| 2026-07-29 | Workshop/Scripts upstream 保持 Vercel 并严格按环境配对 | Superseded |
| 2026-07-29 | CF 只交付 Wiki；Workshop prefixes 404，不 proxy 或 redirect | Accepted |
| 2026-07-29 | CF 不集成 Scripts；Scripts prefixes 404，不 proxy 或 redirect | Superseded |
| 2026-07-30 | CF Wiki 可选匿名 proxy Scripts prefixes 到 Vercel Scripts zone，未启用或未配置时失败关闭 404；Scripts 保持 Vercel-only，不部署 CF Worker | Accepted |
| 2026-07-29 | 保留迁移实现但 Cloudflare 不激活 legacy origin；Vercel 不变 | Accepted |
| 2026-07-29 | V1 使用 `apps/wiki/wrangler.jsonc` 作为唯一 Cloudflare IaC | Accepted |
| 2026-07-29 | 禁止 Cloudflare Git 自动部署；所有远端变更使用显式 Wrangler 命令 | Accepted |
| 2026-07-29 | Preview/Production 统一 100% 发布，不使用 gradual rollout | Accepted |
| 2026-07-29 | Wiki Worker 使用 `DAOYUAN_ENVIRONMENT`，不伪造 `VERCEL_ENV` | Accepted |
| 2026-07-29 | Discord Application 按环境复用；用户已添加两个 CF callbacks | Accepted |
| 2026-07-29 | 全部 runtime config 使用非 sensitive Text/JSON variables，不使用 CF Secret | Superseded |
| 2026-07-29 | 同环境共用 Discord/Upstash/Applause identity；session/readiness 独立 | Accepted |
| 2026-07-29 | credential/HMAC/key values 不进 Git，由忽略的 deploy input 注入 | Accepted |
| 2026-07-29 | V1 不声明 KV/D1/DO state binding；Redis migration 留给独立 ADR | Accepted |
| 2026-07-30 | credential/HMAC/token 经 `--secrets-file` 上传为 Secrets；vars 只保留非敏感配置 | Superseded |
| 2026-08-03 | 全部 runtime 值经 dotenv 读取并上传为 Dashboard 可见 Text/JSON vars | Accepted |
| 2026-07-30 | Rankings 缓存按 Provider 单选：Vercel 恢复 Runtime Cache；Cloudflare 无缓存直读 | Accepted |
| 2026-07-30 | 请求身份、vercel.com origin 适配与 VERCEL\_\* origins 由 `#wiki/provider/request-identity` 构建期烧入 | Accepted |
| 2026-07-31 | 图片按 Provider 单选：Vercel 保留 `next/image`；Cloudflare 使用 Unpic + 私有 Worker endpoint + Images binding/Workers Cache | Accepted |
