# 《道渊》App Router RSC 迁移设计

## 背景

项目已从早期 Vite SPA 迁到 Next.js App Router 的基础形态：`src/app/page.tsx` 目前只是把客户端 `App` 包进 Next 页面，分享与 OG 入口已迁到 Route Handlers，版本数据也已有 `src/gen/datasets` 生成产物和 `src/server/dataset.ts` 查询层。

这次迁移的目标不是再包一层 Next，而是把项目结构升级为真正利用 Server Components、服务端数据加载、SSG 和 streaming 的 App Router 架构。除搜索、筛选、收藏、modal 操作、分享创建等必须依赖浏览器状态或用户即时交互的功能外，其余页面数据读取、版本切换、详情渲染、metadata 和分享落地都应优先使用 Server Component、SSR 或 SSG。

## 目标

1. 使用 App Router 路由承载版本列表页和人物详情页。
2. 使用 Server Components 从构建期生成数据加载首屏列表和详情内容。
3. 使用 SSG 预生成版本页和规范姓名人物详情页。
4. 让首屏和版本切换都经过服务端数据边界，不再由客户端 fetch 展示数据。
5. 为人物详情建立可直接打开、可分享、可被 metadata/OG 使用的 URL。
6. 普通分享优先落到人物详情页，带留言或片段的分享保留上下文落地体验。
7. 保持现有具体版本模型：只接受 `v49 | v50 | v51`，不恢复运行时 `latest`。
8. 保持现有分享、OG、预览域名、`+` 解码、移动端 modal 布局和 Edge-safe 约束。
9. 保证运行时展示数据的唯一项目内数据源是 `src/gen/datasets`。
10. 别名详情 URL 只作为外部兼容入口运行时重定向，不参与静态页面生成；项目内部服务端生成的人物链接必须使用规范姓名，避免把正常站内流量打到动态重定向路径。

## 非目标

- 不把搜索和复杂筛选参数迁入 URL query。
- 不把收藏变成服务端或账号状态。
- 不引入 Server Actions；短链创建继续走 Route Handler。
- 不新增跨版本人物搜索或自动 fallback。
- 不把人物详情 URL 改成 id 或 `id-name` 混合 slug。
- 不重新引入 4.9 HTML fallback。
- 不放宽 `AGENTS.md` 中的响应式 CSS 单位要求。
- 不新增给客户端消费的静态 JSON API 来替代 `public/data`；版本页本身就是数据边界。

## 路由结构

新增或调整 App Router 路由：

```txt
src/app/page.tsx
src/app/[version]/page.tsx
src/app/[version]/loading.tsx
src/app/[version]/not-found.tsx
src/app/[version]/characters/[name]/page.tsx
src/app/[version]/characters/[name]/loading.tsx
src/app/[version]/characters/[name]/not-found.tsx
```

保留现有 Route Handlers：

```txt
src/app/api/share/route.ts
src/app/api/og/route.tsx
src/app/share/route.ts
src/app/share/[id]/route.ts
```

路由语义：

- `/` 服务端重定向到 `/${DEFAULT_VERSION_KEY}`，当前是 `/v51`。
- `/${version}` 是版本列表页，`generateStaticParams` 生成 `v49`、`v50`、`v51`。
- `/${version}/characters/${name}` 是人物详情页；规范姓名 URL 参与 SSG，`name` 使用正式姓名的 URL 编码。
- 非法版本或不存在的人物进入 404，不静默降级。
- 若 URL 中的 `name` 命中别名或非规范编码，服务端在请求时解析并重定向到正式姓名 URL；这些别名路径不进入 `generateStaticParams`。

## Server 和 Client 边界

Server Components 负责：

- 版本参数校验。
- 构建期数据读取。
- 列表页首屏数据加载。
- 人物详情数据加载。
- 版本页和规范姓名详情页的 `generateStaticParams`。
- `generateMetadata`。
- canonical redirect。
- 404 和 loading 状态。
- 版本切换后的新页面数据注入。
- 普通分享落地重定向和详情页面展示。
- 站内人物链接规范化，服务端生成的详情 URL 必须以 canonical 正式姓名构造。

Client Components 负责：

- 搜索输入。
- 性别、世界、境界、宗门/势力筛选。
- 收藏与 localStorage。
- 版本选择 UI。
- 列表即时过滤。
- modal 打开、关闭、同版本跨人物切换。
- 分享弹窗和复制链接。

当前 `src/App.tsx` 应拆成接收服务端初始数据的客户端入口，例如 `GalleryClient`：

```tsx
<GalleryClient initialData={data} initialVersion={version} />
```

默认版本首屏和后续版本切换都不再在客户端 fetch 展示数据。服务器读取对应版本数据并传入客户端岛；客户端岛只消费 props 和本地交互状态。

## 数据模型

`pnpm build:data` 继续是源数据到展示数据的唯一生成入口。生成后的运行时展示数据只保存在 `src/gen/datasets`，这是页面、Route Handlers、分享和 OG 读取人物展示数据的唯一项目内数据源。

不再生成或依赖：

```txt
public/data/v49.json
public/data/v50.json
public/data/v51.json
public/data.json
```

不新增：

```txt
src/app/api/datasets/**/route.ts
```

原因是这类静态 API 仍会把数据暴露成一条客户端 fetch 数据链路。版本页和人物详情页应直接通过 Server Components 从 `src/gen/datasets` 读取并渲染。

新增 server-only 数据模块，例如：

```txt
src/server/character-data.ts
```

职责：

- `getVersionDataset(version)`：返回完整 `CharacterData`。
- `getCharacterByCanonicalName(version, name)`：按正式姓名读取人物详情。
- `resolveCharacterRouteName(version, rawName)`：把正式姓名或别名解析到 canonical 正式姓名。
- `getAllCharacterRouteParams({ includeAliases?: boolean })`：默认只返回规范姓名 `{ version, name }`，供详情页 `generateStaticParams`；只有显式传入 `includeAliases: true` 的测试或诊断代码才可枚举别名。
- `getCharacterNamesForVersion(version)` 或等价 helper：给同版本 modal 导航、人物名称链接和测试提供轻量索引。

要求：

- 版本内正式姓名必须唯一。
- 若未来出现重名，必须在数据清理或 override 层修正，不能在 URL 解析层猜测。
- `CharacterData` 仍使用 `schemaVersion: 2` 和单一 `image` 字段。
- 服务端读取生成数据不得自 HTTP fetch `public/data`。
- 客户端代码不得 import 或 fetch `src/gen/datasets`、`public/data` 或任何展示数据 JSON。
- `src/config/versions.ts` 中不再提供客户端数据文件路径 helper，例如 `dataPathForVersion`。

可新增纯函数模块：

```txt
src/domain/characterRoute.ts
```

职责：

- 构造版本页路径。
- 构造人物详情路径。
- 对姓名做 URL 编码和解码。
- 比较 raw route name 与 canonical name。

该模块必须纯净，可被 server、client、share 逻辑复用。

任何从别名解析出的人物跳转，都必须先得到 canonical 正式姓名，再调用人物详情路径 helper。列表卡片、详情页 metadata、分享落地、跨版本详情跳转和未来服务端渲染的人物文本链接，都不得把别名直接传给 URL helper。

## 版本页

`src/app/[version]/page.tsx` 是 Server Component。

流程：

1. await `params`。
2. 使用 `normalizeVersionKey` 校验版本。
3. 无效版本 `notFound()`。
4. 读取该版本完整 `CharacterData`。
5. 渲染 `GalleryClient initialData initialVersion`。

版本切换必须使用 Next navigation 到 `/${nextVersion}`。新版本数据由目标版本页的 Server Component 读取并传入客户端岛，不能在当前页面内通过客户端 fetch 切换数据。localStorage 可以继续记住上次版本，但 URL 是当前版本的 source of truth。

客户端筛选保持现状：

- 搜索和筛选不进入 URL。
- 收藏仍保存在 localStorage。
- 筛选即时发生在客户端，不触发服务器请求。
- 筛选、收藏和同版本 modal 导航只操作当前服务端注入的数据。

## 人物详情页

`src/app/[version]/characters/[name]/page.tsx` 是 Server Component。

生成策略：

- `generateStaticParams()` 只调用默认的 `getAllCharacterRouteParams()`，即只预生成规范姓名详情页。
- 不导出 `dynamicParams = false`；允许未预生成的别名 URL 进入页面组件，由服务端运行时完成解析、重定向或 404。
- 别名 URL 是外部兼容路径，不应由站内链接制造。站内所有服务端生成的人物详情链接必须使用 canonical 正式姓名。

流程：

1. await `params`。
2. 校验 `version`。
3. decode `name`。
4. 通过 `resolveCharacterRouteName` 查找 canonical 人物。
5. 如果不存在则 `notFound()`。
6. 如果命中别名或非 canonical 姓名，则 `redirect()` 到 canonical URL。
7. 渲染人物详情页面。

详情页应拆出纯展示组件，例如：

```txt
src/components/CharacterDetailView.tsx
```

要求：

- 详情页可复用现有 modal 中的展示逻辑，但不能把 `document`、portal、localStorage、drag/zoom 等浏览器状态带入 Server Component。
- 如果继续在列表里保留 modal，modal 的 CSS 类和移动端布局约束不得破坏。
- 详情页应提供返回版本列表的入口。
- 人物详情中的图片、基础信息、原始设定、分享入口应和当前 modal 语义一致。
- 人物详情页是跨版本查看某人物的服务端边界；跨版本切换应导航到目标版本对应人物详情或版本页。
- modal 内如果保留版本选择，选择其他版本也应触发路由导航，不能在当前客户端岛私下加载另一个版本数据。

## Metadata 和 OG

人物详情页应实现 `generateMetadata`：

- title 包含人物名、版本和《道渊》人物小全。
- description 来自人物摘要或基础设定。
- canonical URL 指向 `/${version}/characters/${canonicalName}`，不得沿用别名输入。
- Open Graph image 优先指向现有 `/api/og?name=...&version=...`。

本次可先保留现有 `/api/og` Route Handler，不强制迁到 `opengraph-image.tsx`。后续如果迁到 file-based OG，必须保持：

- Edge-safe。
- 不自 fetch 本部署静态 icon。
- 不接受 `latest`。
- 旧短链 payload 缺版本时仍使用 `LEGACY_SHARE_VERSION_KEY`。
- OG 读取人物数据时只使用 `src/gen/datasets` 查询层或其 Edge-safe 等价层，不能 fetch `public/data`。

## 分享行为

普通分享：

- 短链 payload 无 `message` 且无 `fragment` 时，落地页重定向到 `/${version}/characters/${name}`。
- 直接长链也应能导向对应详情页。
- URL 中使用 canonical 正式姓名；即使入口 payload 或 query 使用别名，也必须解析后重定向或生成 canonical 详情 URL。

带留言或片段分享：

- 保留专门落地体验，用于展示留言、片段和上下文。
- 不把私密留言或片段泄漏进短链 URL。
- 继续使用现有 `rev1/rev2` 语义。
- 继续保留 `URLSearchParams.get()` 已解码值的处理规则，不再次把 `+` 当空格改写。

过期分享：

- JSON 请求继续返回 410。
- HTML 落地显示过期状态或回版本页提示。

版本规则：

- 新 share POST 必须带具体版本。
- `latest`、空版本、未知版本均为无效输入。
- 历史 KV payload 缺版本时仍使用 `LEGACY_SHARE_VERSION_KEY`。
- 分享落地如果需要人物详情展示，应通过服务端数据查询和服务端 redirect/render 完成，不要求客户端先加载版本数据。

## Streaming 和 Loading

数据量较小，且数据来自构建期产物，因此列表页不拆网格来制造 streaming。

采用方式：

- `app/[version]/loading.tsx`：版本页导航 skeleton。
- `app/[version]/characters/[name]/loading.tsx`：详情页导航 skeleton。
- 详情页主体先显示姓名、图片和基础信息。
- 原始设定长文本、fragment 上下文、相邻人物推荐等可放进 `<Suspense>` 边界延后 stream。
- 分享解析涉及 KV 时，可使用 route-level loading 或局部 Suspense。

原则：

- streaming 用在可能等待的详情或分享区域。
- 列表首屏以完整 SSG HTML 为优先。
- 不为了展示技术而增加客户端状态复杂度。

## 缓存和运行时

SSG：

- 版本页和规范姓名人物详情页默认静态生成。
- 别名人物详情路径不静态生成，只在请求时解析后重定向或 404。
- 不需要 ISR；数据变更通过重新构建部署发布。

Route Handlers：

- `/api/share`、`/share`、`/share/[id]` 继续 `no-store`。
- `/api/og` 保持现有缓存语义，并继续严格校验版本。

Vercel/Next 要求：

- Redis/Upstash 继续懒初始化，避免 `next build` 静态评估环境变量。
- Edge route 依赖树不得引入 Node-only API、CommonJS、`new Function` 或自 fetch 静态数据。
- 本地 preview 优先使用 `vercel dev` 端口 3000；启动前先检查端口是否已服务当前项目。

## 错误处理

- 非法版本页面：404。
- 非法版本 API/OG：400。
- 不存在人物详情：404。
- 别名或非 canonical route：运行时重定向到正式姓名。
- 数据 schema 不匹配：构建或测试失败，不在运行时猜测恢复。
- 分享短链过期：JSON 410，HTML 显示过期或返回版本页提示。
- 版本切换数据加载失败：由 Next 路由级 error/loading 处理，不再保留客户端版本数据 fetch 的 error/toast 分支。

## 文件拆分

新增：

```txt
src/app/[version]/page.tsx
src/app/[version]/loading.tsx
src/app/[version]/not-found.tsx
src/app/[version]/characters/[name]/page.tsx
src/app/[version]/characters/[name]/loading.tsx
src/app/[version]/characters/[name]/not-found.tsx
src/components/GalleryClient.tsx
src/components/CharacterDetailView.tsx
src/domain/characterRoute.ts
src/server/character-data.ts
```

修改：

```txt
src/app/page.tsx
src/App.tsx
src/components/CharacterModal.tsx
src/components/ShareButton.tsx
src/server/share-page.ts
src/server/og-render.tsx
src/server/dataset.ts
src/server/edge-safety.test.ts
src/server/character-data.test.ts
src/app/[version]/characters/[name]/page.test.tsx
src/App.test.tsx
src/server/share-route.test.ts
src/server/og-route.test.ts
scripts/build-data.ts
src/config/versions.ts
```

删除：

```txt
src/data/loadCharacterData.ts
src/data/loadCharacterData.test.ts
src/hooks/useCharacterDataCache.ts
```

`src/App.tsx` 可以在迁移期间暂时 re-export `GalleryClient` 或作为薄兼容层存在。最终命名以实现计划为准，但首屏和版本切换数据必须由 Server Component 注入。

## 测试策略

新增或更新测试：

- server data：
  - 全版本 route params 默认只生成规范姓名。
  - 显式 `includeAliases: true` 时才枚举别名，且不能用于详情页 `generateStaticParams`。
  - 版本内姓名唯一。
  - 别名解析到 canonical 姓名。
  - 非法版本拒绝。
  - 服务端数据读取不自 fetch `public/data`。
- App Router：
  - `/` 重定向到默认版本。
  - 版本页用服务端初始数据渲染，不默认客户端 fetch。
  - 版本切换使用 Next navigation 到目标版本 URL。
  - 详情页找不到人物时 404。
  - 详情页 `generateStaticParams` 不包含别名，且不导出 `dynamicParams = false`。
  - 别名 URL redirect 到 canonical URL。
  - `generateMetadata` 使用人物和版本。
  - metadata、分享落地和服务端生成的人物详情链接都使用 canonical URL。
- 客户端：
  - `GalleryClient` 保持现有搜索、筛选、收藏、modal 行为。
  - `GalleryClient` 不 import `loadCharacterData`，不 fetch `data/v*.json`。
  - modal 同版本跨人物切换仍可用。
  - modal 跨版本选择走目标版本 URL 或目标人物详情 URL。
- 分享：
  - 普通分享重定向到人物详情页。
  - fragment/message 分享保留上下文落地。
  - 私密内容不进入短链 URL。
  - `C++`、`A+B` 等 `+` 内容不被破坏。
- OG：
  - 详情 URL metadata 指向正确 OG。
  - 直接 OG 请求必须带具体版本。
  - 旧 payload 缺版本时使用 `LEGACY_SHARE_VERSION_KEY`。
- 样式：
  - 保留现有 `src/styles.test.ts`。
  - 若拆分详情展示组件，移动端 modal 布局回归必须继续覆盖。

完整验证：

```bash
pnpm build:data
pnpm test --runInBand
pnpm exec tsc -b
pnpm build
pnpm exec vercel build --no-color
```

浏览器验证：

- 先检查端口 3000 是否已服务当前项目。
- 优先复用现有服务，否则启动 `vercel dev --listen 3000` 或项目等价命令。
- 验证 `/`、`/v51`、`/v50`、`/v49`、`/v51/characters/林若悠`。
- 验证 `/v51/characters/玉灵宫圣女` 重定向到 `/v51/characters/林若悠`，且站内人物详情链接仍指向 canonical 路径。
- 验证列表搜索筛选、收藏、版本切换、详情页、普通分享、片段分享、OG。
- 移动端用 `390x844` 检查 modal 宽度和摘要卡片要求。

## 迁移顺序

1. 新增 `characterRoute` 和 `character-data`，先用测试固定 route、canonical 和 server-only 数据读取。
2. 把当前 `App` 拆为 `GalleryClient(initialData, initialVersion)`，保持 UI 行为不变。
3. 建立 `/[version]` SSG 列表页和 `/` redirect。
4. 建立 `/[version]/characters/[name]` SSG 详情页、metadata、canonical redirect。
5. 将别名 route 从 SSG 参数中移除，改为动态解析后重定向，同时固定站内服务端生成链接只使用 canonical 姓名。
6. 调整列表人物点击、版本切换和普通分享到新 URL 模型。
7. 保留并修正 fragment/message 分享落地体验。
8. 移除客户端版本数据 fetch、`public/data` 输出和不再需要的数据路径 helper。
9. 跑完整验证和浏览器验收。

## 成功标准

- 默认首屏人物列表由 Server Component 加载并可静态生成。
- 版本切换由 Next navigation 进入目标版本 Server Component，不通过客户端 fetch 展示数据。
- 三个版本列表页和每个规范姓名人物详情页可直接打开并可静态生成。
- 别名详情 URL 可直接打开并动态重定向到 canonical URL，但不会增加构建期静态页面数量。
- 站内服务端生成的人物详情链接一律使用 canonical 姓名，不把内部流量导向别名动态重定向路径。
- 客户端筛选、收藏、modal 和分享创建体验不退化。
- 普通分享最终落到详情页，片段分享保留上下文体验。
- 不接受运行时 `latest`。
- 运行时展示数据的唯一项目内数据源是 `src/gen/datasets`。
- 项目不再生成、测试或依赖 `public/data/*.json`。
- 服务端数据读取不自 HTTP fetch 本项目静态 JSON。
- Edge route 安全约束仍有测试保护。
- `pnpm build` 和 `vercel build` 通过。
