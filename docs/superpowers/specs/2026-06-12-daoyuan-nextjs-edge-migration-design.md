# 《道渊》Next.js Edge 迁移设计

## 背景

当前项目是 Vite + React + TypeScript SPA。前端运行时从 `public/data.json` 和 `public/data/v*.json` 加载人物数据，`api/share.ts` 与 `api/og.tsx` 作为 Vercel Serverless Functions 提供短链、分享落地页和 OG 图片。

为了让这套结构在 Vercel 上可用，项目累积了若干历史适配层：

- `api/package.json` 和 `shared/package.json` 强制 CommonJS，绕开根包 `"type": "module"` 对 Vercel Functions 的影响。
- `api/tsconfig.json` 将 API 单独编译为 CommonJS。
- `api/og.tsx` 通过 `require.resolve("@vercel/og")`、`new Function("return import(...)")` 和 `pathToFileURL` 绕开 ESM/CJS 加载问题。
- OG fallback icon 通过 `node:fs` 读取 `public/icon-192.png` 并转成 data URL，因为当前 Vite/Vercel Function 形态无法可靠静态 import 本地图片。
- `vercel.json` 声明 Vite framework、`dist` 输出目录、`/share` rewrites 和 `api/og.tsx` 的 `includeFiles`。
- `public/data.json` 与 `latest` 运行时版本键保留了旧的 latest 兼容语义，和当前“分享链接必须固定具体版本”的需求不一致。

迁移目标是切到 Next.js App Router，同时清掉这些运行时、模块格式和数据路径历史债。前端交互仍保持当前客户端 SPA 状态模型，不在本次迁移中改成 Server Components 数据首屏渲染。

## 目标

1. 使用 Next.js App Router 替代 Vite 应用外壳和 Vercel 独立 Functions。
2. 保持当前前端仍主要是客户端 SPA：搜索、筛选、收藏、版本切换、详情弹窗、分享落地弹窗和 localStorage 状态机尽量不重写。
3. 所有分享和 OG 入口使用 Next Route Handlers，并声明 `runtime = 'edge'`。
4. API、分享落地页和 OG 的依赖树必须 Edge-safe：不使用 Node-only API、CommonJS 包边界、动态 `require` 或 `new Function`。
5. 用标准 ESM 和共享 TS 模块统一前端、API、分享页、OG、构建脚本的版本、分享、人物查找和展示逻辑。
6. 移除运行时 `latest` 版本键。SPA、API、分享 URL、KV payload 和 OG 都只接受具体版本 `v49 | v50 | v51`。
7. 不再生成 `public/data.json`，SPA 默认直接加载当前默认具体版本，例如 `public/data/v51.json`。
8. 构建期生成 Edge 查询工件，避免 Edge route 静态 import 或每次 fetch 全量人物数据。
9. OG fallback icon 使用静态图片 import，例如 `import wikiIcon from '@/assets/icon-192.png'`，替代 `node:fs` 文件读取。若 `ImageResponse` 实测不能稳定消费静态 import URL，则由构建期生成可 import 的 data URL 模块，但 route 内仍不得使用 `node:fs`。
10. 保留现有分享短链、长链接、过期分享 fallback、fragment share、rev1/rev2、preview origin 选择、严格非法输入处理和移动端 modal 布局要求。

## 非目标

- 不把当前 SPA 改造成 Server Components 首屏数据读取。
- 不扩大人物小全展示范围，仍只展示人物/角色条目。
- 不迁移或清理已有 Upstash KV 数据；历史 payload 缺少版本时仍用 `LEGACY_SHARE_VERSION_KEY` 兼容。
- 不引入跨版本人物搜索或 fallback。分享和 OG 只在指定具体版本中查找人物。
- 不继续支持 `latest` 作为 URL、API body、KV payload、localStorage 或数据文件路径。

## 版本模型

运行时只承认具体版本：

```ts
export const VERSION_KEYS = ['v49', 'v50', 'v51'] as const;
export type VersionKey = (typeof VERSION_KEYS)[number];

export const LATEST_CONCRETE_VERSION: VersionKey = 'v51';
export const DEFAULT_VERSION_KEY: VersionKey = LATEST_CONCRETE_VERSION;
export const LEGACY_SHARE_VERSION_KEY: VersionKey = 'v51';
export const VERSION_SELECTOR_ORDER = ['v51', 'v50', 'v49'] as const;
```

显示文案为：

```ts
{
  v51: '5.1',
  v50: '5.0',
  v49: '4.9'
}
```

要求：

- `latest` 不再是合法 `VersionKey`。
- 页面版本选择器不显示独立“最新”选项。
- 默认版本由 `DEFAULT_VERSION_KEY` 指向当前最新具体版本。
- 旧 localStorage 中的 `latest` 启动时规整为 `DEFAULT_VERSION_KEY`，并写回具体版本。
- URL、API body 或短链 payload 中出现 `version=latest` 时按非法版本处理，不静默降级。
- 历史 KV payload 缺少 `version` 时使用 `LEGACY_SHARE_VERSION_KEY`，当前为 `v51`。
- `dataPathForVersion(version)` 只返回 `data/${version}.json`。

未来新增版本时，只更新 `VERSION_KEYS`、`VERSION_SELECTOR_ORDER`、`LATEST_CONCRETE_VERSION`、源 JSON 映射和必要测试。

## 数据产物

`pnpm build:data` 继续作为数据源到展示数据的唯一生成入口，但不再输出 `public/data.json`。

输出文件：

```txt
public/data/v49.json
public/data/v50.json
public/data/v51.json

public/edge-data/v49/index.json
public/edge-data/v49/characters/<id>.json
public/edge-data/v50/index.json
public/edge-data/v50/characters/<id>.json
public/edge-data/v51/index.json
public/edge-data/v51/characters/<id>.json
```

不生成：

```txt
public/data.json
public/edge-data/latest/index.json
public/edge-data/latest/characters/<id>.json
```

`public/data/<version>.json` 保持当前 `CharacterData` 结构，供 SPA 加载完整列表。

`public/edge-data/<version>/index.json` 是轻量索引，用于 Edge route 按姓名或别名定位人物文件。建议结构：

```json
{
  "schemaVersion": 1,
  "sourceVersion": "v51",
  "generatedAt": "ISO-8601 timestamp",
  "characters": [
    {
      "id": 1,
      "name": "林若悠",
      "aliases": ["玉灵宫圣女", "空明幻体"]
    }
  ]
}
```

`public/edge-data/<version>/characters/<id>.json` 存单个人物完整记录，建议结构：

```json
{
  "schemaVersion": 1,
  "sourceVersion": "v51",
  "character": {
    "id": 1,
    "name": "林若悠"
  }
}
```

Edge 数据读取流程：

1. 校验 `version` 必须是具体版本。
2. fetch `/edge-data/<version>/index.json`。
3. 用 `name` 或 `aliases` 精确匹配目标人物，得到 `id`。
4. fetch `/edge-data/<version>/characters/<id>.json`。
5. 校验单人物文件的 `sourceVersion`、`schemaVersion` 和 `character.id`。

缓存要求：

- 数据工件是构建期产物，可以由 CDN 缓存。
- API/OG 业务响应仍按当前语义保守处理；分享 JSON 和分享 HTML 使用 `no-store`，OG 可沿用 `ImageResponse` 默认缓存行为或显式设置与现有行为一致的 header。

## Next.js 应用结构

新增 App Router 文件：

```txt
src/app/layout.tsx
src/app/page.tsx
src/app/api/share/route.ts
src/app/api/og/route.tsx
src/app/share/route.ts
src/app/share/[id]/route.ts
```

前端 SPA 可以保留 `src/App.tsx`，但需要明确 client boundary：

```tsx
'use client';
```

`src/app/page.tsx` 只渲染客户端 `App` 和 Vercel Analytics/Speed Insights 等客户端组件。它不读取人物数据，不负责服务端预取列表。

`src/app/layout.tsx` 接管当前 `index.html` 中的 `<html>`、`<head>`、metadata、favicon、viewport 和全局样式职责。`src/main.tsx` 和 `index.html` 的 Vite 入口职责删除。

推荐服务端模块边界：

```txt
src/server/edge-data.ts
src/server/share-store.ts
src/server/request-url.ts
src/server/share-page.ts
src/server/og-render.tsx
src/server/og-assets.ts
```

这些模块中只有 Edge route 直接或间接使用的部分需要 Edge-safe。构建脚本和测试脚本仍可使用 Node API。

## Edge-safe 约束

这些文件及其依赖必须 Edge-safe：

```txt
src/app/api/share/route.ts
src/app/api/og/route.tsx
src/app/share/route.ts
src/app/share/[id]/route.ts
src/server/edge-data.ts
src/server/share-store.ts
src/server/request-url.ts
src/server/share-page.ts
src/server/og-render.tsx
src/server/og-assets.ts
```

禁止：

- `node:*` imports，例如 `node:fs`、`node:path`、`node:crypto`。
- `require(...)`。
- `new Function(...)` 或 eval-like 动态执行。
- 直接 import `@vercel/og`。
- 静态 import `public/data*.json` 或 `public/data/v*.json`。
- 静态 import 全量 `public/edge-data/*/characters/*.json`。
- 依赖只能在 Node runtime 工作的 SDK。

允许：

- Web APIs：`Request`、`Response`、`URL`、`URLSearchParams`、`Headers`、`fetch`、`crypto.getRandomValues`。
- `next/og` 的 `ImageResponse`。
- `@upstash/redis` REST SDK，且必须懒初始化，避免 `next build` 静态评估时要求环境变量。
- 纯 ESM TypeScript 共享模块。

## ESM 与共享逻辑

迁移后根包继续使用 ESM，不再通过子目录 `package.json` 将 API 或 shared 降级到 CommonJS。

要求：

- 删除 `api/package.json`、`shared/package.json` 和 `api/tsconfig.json`。
- 删除 CommonJS module-format regression test，替换为 Edge-safe regression test。
- `shared/version.ts`、`shared/share.ts`、`shared/character.ts` 或迁移后的同等共享模块必须以 ESM 被前端、构建脚本、API、分享页和 OG 复用。
- 分享参数解析、版本校验、rev 解析、message/fragment 规整、人物图片选择、境界展示、人物查找等逻辑优先抽成纯共享函数。
- 客户端专属逻辑不得被 Edge route 误 import，例如 React hooks、DOM、localStorage、`document`。
- Edge 专属存储、Request origin、HTML 响应、OG JSX 等逻辑不得被客户端组件 import。

## 静态资源与 OG icon

`public/icon-192.png` 当前通过 `node:fs` 转成 data URL，是旧 Vite/Vercel Function 适配层。迁移后优先改为 Next 静态图片 import：

```tsx
import wikiIcon from '@/assets/icon-192.png';
```

要求：

- 将 `icon-192.png` 移到可静态 import 的源码资产路径，例如 `src/assets/icon-192.png`。
- `og-assets.ts` 对外暴露 `wikiIcon.src` 或等价可被 `ImageResponse` 使用的字符串。
- OG JSX 中的 fallback avatar `<img>` 继续显式设置 `width` 和 `height`。
- 禁止在 Edge route 或 `og-assets.ts` 中使用 `node:fs` 读取 icon。
- 如果 Vercel Preview 实测 `ImageResponse` 不能稳定使用静态 import URL，则在构建期生成一个 ESM data URL 模块，例如 `src/generated/wiki-icon-data-url.ts`，由 `og-assets.ts` import；生成脚本可以使用 Node API，但 Edge runtime 代码不能。

## 分享 API

`POST /api/share`：

- 声明 `runtime = 'edge'`。
- 读取 JSON body。
- `version` 必须显式提供具体版本；缺失或非法版本返回 400。
- 不接受 `latest`。
- 用 Edge 数据工件按版本查找人物，不跨版本搜索。
- 短链 payload 永远保存具体版本。
- 短链 id 用 Web Crypto 生成，例如 `crypto.getRandomValues` 加 base64url/hex 编码。
- Upstash store 使用 REST SDK 懒初始化。

`GET /api/share?id=<id>&format=json`：

- 声明 `runtime = 'edge'`。
- 从 Upstash 读取 payload。
- payload 不存在时返回 410。
- 历史 payload 缺版本时补 `LEGACY_SHARE_VERSION_KEY`。
- 返回具体版本、规范化人物名、rev、message、fragment。

`/share/:id`：

- 由 `src/app/share/[id]/route.ts` 接管，不再依赖 `vercel.json` rewrites。
- 从 Upstash 读取 payload。
- 使用 payload 版本对应 Edge 数据工件生成分享落地 HTML。
- 跳转仍使用 `/?share=<id>`，不把 fragment 暴露到 URL。
- 过期短链返回当前过期分享 HTML，并指向过期 OG。

直接长链接：

- `src/app/share/route.ts` 处理 `/share?name=...&version=v51&...`。
- `version` 必须是具体版本；缺失或非法返回当前约定的错误或重定向行为，但不得降级到默认版本。
- 查找只在指定版本内进行。
- 生成 OG meta 时保留具体版本参数。

## OG Route

`src/app/api/og/route.tsx`：

- 声明 `runtime = 'edge'`。
- `import { ImageResponse } from 'next/og'`。
- 不直接 import `@vercel/og`。
- 不 import 全量人物数据。
- 通过 Edge 数据工件读取目标人物。

入口规则：

- `/api/og?share=<id>` 从 Upstash 读 payload；payload 缺版本时用 `LEGACY_SHARE_VERSION_KEY`。
- `/api/og?name=...&version=v51` 按具体版本直接渲染。
- `/api/og?expired=1` 渲染过期分享 fallback。
- 缺少 name 返回 400。
- 非法 version 返回 400。
- 找不到人物返回 404。
- 不接受 `version=latest`。

布局逻辑保留现有 Discord 风格 OG、fragment context layout、rev1/rev2、默认 message、过期分享 fallback。现有 `scripts/og-layout.test.ts` 的布局类断言应迁移到新的 `og-render.tsx` 或测试辅助导出。

## 前端 SPA 调整

`App` 仍在浏览器运行。

调整点：

- `DEFAULT_VERSION_KEY` 为具体版本，当前 `v51`。
- 页面版本选择器只显示 `5.1 / 5.0 / 4.9`。
- 默认加载 `data/v51.json`。
- `loadCharacterData(version)` 只请求 `data/<version>.json`。
- localStorage 中的 `latest`、空值或非法版本启动时规整为 `DEFAULT_VERSION_KEY`。
- 分享 landing payload 只接受具体版本；`latest` payload 视为非法并忽略或提示失败。
- 页面切换版本、弹窗版本切换、收藏、筛选、modal 状态保持现有行为。
- 移动端 CSS 继续遵守 `AGENTS.md` 的响应式单位约束，不因迁移引入硬编码移动端 `px` 布局控制。

## Vercel 与构建配置

`package.json`：

- `dev` 改为 `next dev --hostname 127.0.0.1` 或等价命令。
- `build` 改为 `pnpm build:data && next build`。
- `preview` 改为 `next start --hostname 127.0.0.1` 或使用合适的 Next 本地启动命令。
- 移除 Vite 相关依赖。
- 添加 `next`，并确认 React/React DOM 版本满足当前 Next 要求。
- 如果 App Router 内置 `next/og` 覆盖需求，移除直接 `@vercel/og` 依赖。

`next.config.*`：

- 使用 App Router 默认 SSR/Edge 能力，不设置 `output: 'export'`，因为项目需要 API route 和 Edge route。
- 配置必要的图片静态 import 支持，保持默认 `disableStaticImages` 为 false。
- 配置现有路径别名 `@/*` 指向 `src/*`。

`vercel.json`：

- 删除 Vite framework、install/build/outputDirectory、functions.includeFiles 和 rewrites。
- 如无其他必要配置，可以删除整个 `vercel.json`。
- `/share` 和 `/share/:id` 由 Next 文件路由接管。

## 清债清单

迁移完成后删除或废弃：

- `vite.config.ts`
- `src/main.tsx`
- `index.html`
- 顶层 `api/` Vercel Function 入口目录
- `api/package.json`
- `api/tsconfig.json`
- `shared/package.json`
- `scripts/api-module-format.test.ts` 中 CommonJS/Vercel Function 兼容断言
- `@vercel/og` 动态导入绕法
- `node:fs` 读取 OG icon 的代码
- `public/data.json`
- `latest` 运行时版本键与页面“最新”选项
- `vercel.json` 中 Vite 和旧 Function 适配配置

保留：

- `pnpm build:data`
- `public/data/v49.json`、`v50.json`、`v51.json`
- 人物数据解析、overrides、版本切换、分享、OG 的现有行为语义
- 当前测试覆盖能表达的回归约束

## 测试计划

版本测试：

- `normalizeVersionKey` 接受 `v49`、`v50`、`v51`，拒绝 `latest`。
- `versionKeyOrDefault(undefined)` 返回 `DEFAULT_VERSION_KEY`，当前 `v51`。
- `dataPathForVersion('v51')` 返回 `data/v51.json`。
- `VERSION_SELECTOR_ORDER` 不包含 `latest`。

数据构建测试：

- `pnpm build:data` 生成三份 `public/data/v*.json`。
- `pnpm build:data` 不生成 `public/data.json`。
- `pnpm build:data` 生成三套 `public/edge-data/v*/index.json` 和 `characters/<id>.json`。
- Edge index 能通过姓名和别名定位人物 id。
- 单人物文件内容和对应完整数据中的人物一致。
- 仍只生成人物/角色条目，不引入地点、势力、物品、灵宠、秘境等非人物。

前端测试：

- 默认加载 `data/v51.json`。
- localStorage `v49` 会加载 `data/v49.json`。
- localStorage `latest` 会规整为 `v51`。
- 版本选择器不显示“最新”。
- 分享 landing payload 中具体版本会打开对应版本弹窗，不改变页面默认版本。
- 分享 landing payload 中 `latest` 不被当作合法版本。

API 和分享页测试：

- `POST /api/share` 缺版本或非法版本返回 400。
- `POST /api/share` 保存具体版本。
- `GET /api/share?id=...&format=json` 返回具体版本。
- 历史 KV payload 缺版本时返回 `LEGACY_SHARE_VERSION_KEY`。
- `/share?name=...&version=v51` 生成包含具体版本 OG URL 的 HTML。
- `/share?name=...&version=latest` 不按 latest 渲染。

OG 测试：

- `/api/og?name=林若悠&version=v51` 使用 Edge 数据工件渲染。
- `/api/og?name=林若悠&version=latest` 返回 400。
- `/api/og?share=<id>` 使用 payload 具体版本。
- 历史 share payload 缺版本时使用 `LEGACY_SHARE_VERSION_KEY`。
- 过期分享 fallback 仍渲染。
- fallback avatar 来源来自静态 import 或构建期 data URL 模块，不来自 `https://<origin>/icon-192.png` 自请求，也不来自 route 内 `node:fs`。

Edge 安全测试：

- Edge route 和 Edge server 模块源码不包含 `node:`、`require(`、`new Function`、`@vercel/og`。
- Edge route 不静态 import `public/data` 或 `public/data/v*.json`。
- 每个 API/share route 明确声明 `export const runtime = 'edge'`。

验证命令：

```sh
pnpm build:data
pnpm test
pnpm build
```

本地 smoke：

- `/` 返回 Next 页面并渲染人物小全。
- `/data/v51.json` 返回 200。
- `/edge-data/v51/index.json` 返回 200。
- `/api/share` 的 JSON 接口可用。
- `/share?name=林若悠&version=v51` 返回分享落地 HTML。
- `/api/og?name=林若悠&version=v51` 返回 PNG。

## 交付标准

- 项目可用 Next.js App Router 构建和运行。
- 所有分享和 OG 入口都运行在 Edge runtime。
- 没有旧 CommonJS/Vercel Function 适配层。
- 没有运行时 `latest` 数据路径或版本协议。
- 前端 SPA 行为与迁移前保持一致，除“最新”选项被具体版本替代外。
- OG fallback icon 通过静态 import 或构建期生成模块接入，不再由 route 读取文件系统。
- 验证命令通过，新增 Edge safety 和数据工件测试覆盖核心回归。
