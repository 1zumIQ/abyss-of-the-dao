# 《道渊》Root Modal 版本切换修复设计

## 背景

当前人物详情 modal 中的版本选择器会触发路由变化，但 modal 内容仍停留在原版本。触发按钮和选择事件本身大概率已经工作，因为浏览器路径会变化；问题更像是 App Router parallel slot 的 active state 没有切到新 route。

当前路由树同时存在：

- 根级 `src/app/@modal/(.)[version]/characters/[name]/page.tsx`
- 普通 Gallery 下的 `src/app/[version]/@modal/...`
- Changelog 下的 `src/app/changelog/@modal/...`

Next.js Parallel Routes 会在软导航时保留未匹配 slot 的 active subpage。多个普通人物 modal slot 同时承接同一 canonical URL，会让 URL 和当前可见 modal slot 分离，表现为路径已经改变但 modal 内容未替换。

## 目标

1. 保持背景 Gallery 不变，只轻量替换当前 modal 的人物版本内容。
2. 尽可能保留 SSG：人物详情 route 和 intercepted modal route 继续使用 `generateStaticParams()`。
3. 普通 Gallery modal 只由 root-level `@modal` 承接，避免多个 slot 竞争同一个人物详情 URL。
4. 保留 hard open/refresh `/[version]/characters/[name]` 时的独立详情页语义。
5. 保留分享、direct share、changelog modal、alias canonical redirect、无效版本拒绝等既有契约。
6. 不引入客户端 dataset loader、`public/data`、`/api/datasets` 或运行时 `latest` 兼容路径。

## 非目标

- 不改变 Gallery 顶部/筛选面板版本选择器的行为；它仍切换背景 Gallery 版本并更新用户默认版本。
- 不把筛选状态编码进人物详情 URL。
- 不让 modal 版本切换写入 `defaultVersion` 或 localStorage。
- 不把 modal 内容改成客户端 fetch 或客户端数据缓存。
- 不改动 OG、share 存储、图片同步或数据生成 pipeline。

## Next.js 路由依据

本设计依据本仓库当前 `node_modules/next/dist/docs/` 中的 App Router 文档：

- Intercepting Routes 支持软导航时在当前 layout 中展示目标 route，hard navigation 时展示目标页面。
- Parallel Routes 的 slot 不是 URL segment，但每个 slot 会保留自己的 active subpage。
- 从一个不再匹配某 slot 的 route 软导航走开时，该 slot 可能继续显示旧内容；因此需要 `default.tsx` / catch-all 返回 `null`，并避免多个普通 modal slot 同时匹配同一资源 URL。
- `generateStaticParams()` 可用于动态 route 的 build-time prerender；`dynamicParams = false` 只应在不破坏 alias/缺失版本处理时考虑。

## 路由结构

普通 Gallery modal 只保留根级 slot：

```text
src/app/layout.tsx
src/app/@modal/default.tsx
src/app/@modal/[...catchAll]/page.tsx
src/app/@modal/(.)[version]/characters/[name]/page.tsx
src/app/@modal/(.)[version]/characters/[name]/loading.tsx

src/app/[version]/page.tsx
src/app/[version]/characters/[name]/page.tsx
src/app/[version]/characters/[name]/loading.tsx
src/app/[version]/characters/[name]/not-found.tsx
```

普通 Gallery 下的 `src/app/[version]/@modal` slot 不再承接人物详情 modal。`src/app/[version]/layout.tsx` 不需要接收或渲染 `modal` prop，除非后续有新的 version-scoped parallel route 需求。

Changelog 保留独立 slot：

```text
src/app/changelog/layout.tsx
src/app/changelog/@modal/default.tsx
src/app/changelog/@modal/[...catchAll]/page.tsx
src/app/changelog/@modal/(..)[version]/characters/[name]/page.tsx
```

Changelog 是不同背景上下文，继续使用 scoped internal href 加 canonical display path 的策略。

## Modal 版本切换

`ModalVersionSelect` 继续只负责选择版本并调用 `onVersionChange(nextVersion)`。

`CharacterModalShell.changeVersion(nextVersion, characterName)` 的普通 Gallery 行为：

1. 如果 `nextVersion === version`，不做事。
2. 如果 `availableVersions` 存在且不包含目标版本，不做事。
3. 清理分享高亮上下文。
4. 清理 modal 内返回深度，不把版本切换当作“返回上一角色”的历史层级。
5. `router.replace(characterPath(nextVersion, characterName), { scroll: false })`。

因为普通 Gallery 只剩 root `@modal` 匹配 canonical character URL，Next 会替换 root modal route 的服务端 payload。背景 Gallery route 仍停留在打开 modal 前的版本，例如 `/v51`，但当前 modal 可以展示 `/v49/characters/林若悠` 的数据。

## 数据边界

数据读取保持服务端 route 边界：

- Gallery 页面继续用 `getVersionDataset(version)` 获取完整版本数据。
- Root intercepted modal route 和 standalone detail page 继续用 `getModalCharacterRouteData()` / `getCharacterDetailRouteData()` 获取单人物详情和导航索引。
- 数据源仍是 `src/gen/datasets`。
- `generateStaticParams()` 继续返回 canonical 人物参数，保持 SSG 优先。

Alias 和缺失版本语义：

- alias URL 继续 redirect 到 canonical name。
- 目标版本不存在该人物但其它版本存在时，modal route 继续渲染 `MissingCharacterModalShell`，并提供可用版本选择。
- 无效 version/name 继续 `notFound()`，不回退到 latest。

## 关闭与返回

关闭 modal 回到原背景 Gallery：

- 普通从 Gallery 打开 modal：关闭使用浏览器历史返回到原 Gallery，如 `/v51`。
- share modal/direct share：继续使用现有 `closeToPath` / clean background path 规则，关闭回到清理后的 Gallery。
- modal 内版本切换使用 `replace`，不新增 modal 返回深度。
- modal 内人物名称链接使用 `push`，仍可产生“返回上一角色”层级。
- 上一/下一角色按钮按 `ModalInteractionProvider.navigationEntries` 的背景序列导航；角色链接和版本切换继承当前 modal 资源版本。

## 分享与 Changelog

分享行为不变：

- `/share/:id` 和 direct share 仍 Gallery-first landing。
- 分享高亮、message、fragment、`rev` 和 `+` 保真保持不变。
- modal 内切换版本后清理分享上下文，避免旧版本 fragment 误高亮新版本内容。
- 分享入口不写 `defaultVersion` 或 localStorage。

Changelog 行为不变：

- Changelog 页面继续通过自己的 `@modal` slot 保持 changelog 背景。
- Changelog 内部 href 继续使用 `/changelog/(..)${version}/characters/${name}`，外显路径保持 canonical `/[version]/characters/[name]`。
- `CharacterModalShell` 中 changelog scoped navigation 继续使用现有 `resolveScopedModalRoute()` 逻辑。

## 测试计划

需要更新或新增这些测试：

- `src/app/modal-routing.test.ts`
  - 断言普通 Gallery 只有 root `@modal` 承接人物详情 modal。
  - 断言 `src/app/[version]/@modal` 普通 slot 不再存在或不再承接 character modal。
  - 保留 changelog scoped modal slot 的断言。
- `src/components/CharacterModalShell.test.tsx`
  - 版本切换继续 `router.replace(characterPath(nextVersion, currentName), { scroll: false })`。
  - 版本切换不写 localStorage，不保留 share query，不保留 modal return depth。
  - changelog scoped version change 继续走 changelog internal href。
  - 版本切换后上一/下一和人物链接语义保持当前既有契约。
- `src/app/@modal/(.)[version]/characters/[name]/page.test.tsx`
  - 保留 generateStaticParams、canonical redirect、invalid version、missing-in-version 覆盖。

验证命令：

```bash
pnpm test --runInBand
pnpm exec tsc -b --pretty false
pnpm lint
pnpm build
```

部署相关 route 行为改变时，再跑：

```bash
pnpm exec vercel build --yes --no-color
```

浏览器烟测：

1. 打开 `/v51`。
2. 点击人物卡片打开 modal。
3. 在 modal 内把版本切到 `v49`。
4. 确认背景 Gallery 仍是 `v51`。
5. 确认 modal 版本 tag、文本、图片切到 `v49`。
6. 关闭 modal，确认回到 `/v51`。
7. 抽查 direct share 和 changelog modal 没有回退。

## 风险与处理

- 风险：删除 `[version]/@modal` 后，某些从 version layout 内部发起的 soft navigation 不再拦截。
  - 处理：以浏览器烟测确认普通 Gallery card click 仍命中 root `@modal`；如果需要，只调整 link/navigation 目标，不恢复重复 slot。
- 风险：`dynamicParams = false` 会破坏 alias redirect 或 missing-in-version modal。
  - 处理：本轮不默认加入；只有确认不会误伤兼容路径时再收紧。
- 风险：changelog 与普通 Gallery 的 scoped navigation 相互影响。
  - 处理：保留 `modalRouteScope === 'changelog'` 的分支和测试，不把 changelog 迁到 root slot。
