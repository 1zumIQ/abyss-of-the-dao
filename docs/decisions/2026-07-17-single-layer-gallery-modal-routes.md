# ADR：Gallery Modal 使用根级单层隐藏路由

> 状态：Superseded for Gallery navigation；单层 `/modal/**` transport 继续由 Changelog 使用
>
> 日期：2026-07-17
>
> 稳定规范：[`../architecture/gallery-ordering-architecture.md`](../architecture/gallery-ordering-architecture.md)
>
> 2026-08-06：Gallery 已改用 canonical `(.)` intercepted route，见
> [`2026-08-06-gallery-canonical-intercepted-modal-routes.md`](./2026-08-06-gallery-canonical-intercepted-modal-routes.md)。
> 本文保留旧路径的构建缩减背景与 Changelog 仍使用的单层 transport 决策。

## Context

Gallery modal 同时有两个彼此独立的版本概念：

- `backgroundVersion`：当前保留在 `children` parallel slot 中的 Gallery 版本。
- `targetVersion`：人物或设定词条 modal 实际展示的数据版本。

旧隐藏路由把两者都编码进路径：

```text
/{backgroundVersion}/modal/{targetVersion}/characters/{name}
/{backgroundVersion}/modal/{targetVersion}/lore/{category}/{entry}
```

Modal renderer 只消费 `targetVersion` 与目标 identity；`backgroundVersion` 只用于把导航留在对应的 `[version]` 路由上下文。`generateStaticParams()` 却对所有已发布背景版本和全部 modal 目标做笛卡尔积。

2026-07-17 的构建基线为：

- `prerender-manifest.json` 共 11,812 条静态路由。
- Gallery 背景 modal 共 4,776 条，即 4 个背景版本各 1,194 条。
- `.next/server/app/v49|v50|v51|v52/modal` 每组约 725 MB，共约 2.9 GB。
- 同一目标在不同背景版本下只有路由树中的背景版本值不同，modal 内容相同。

仅让旧路由的 `generateStaticParams()` 返回空数组可以降低单次构建体积，但会继续保留背景版本缓存维度；运行期仍可能为同一 modal 目标生成多份 ISR/CDN 条目。

## Decision

### 1. Gallery 使用根级单层隐藏路由

Gallery 内部导航改为：

```text
/modal/{targetVersion}/characters/{name}
/modal/{targetVersion}/lore/{category}/{entry}
```

路由由根级 `app/@modal/modal/[version]/**` slot 拥有。`app/[version]/@modal/**` 整体删除，`app/[version]/layout.tsx` 不再拥有嵌套 modal slot。

用户可见地址保持 canonical：

```text
/{targetVersion}/characters/{name}
/{targetVersion}/lore/{category}/{entry}
```

隐藏路由不得进入 canonical、metadata、分享链接或可复制链接。

### 2. 背景属于导航上下文，不属于 modal 内容地址

打开 modal 时，根级 parallel route 保留当前 `children` slot，因此背景 Gallery 及其版本、滚动位置和组件状态不重新渲染。

以下现有状态继续负责返回与 modal 内导航：

- `backgroundPath`
- `backgroundSearch`
- `characterSequenceVersion`
- `characterSequenceEntries`
- modal history/session state

`backgroundSearch` 只保留 Gallery 允许的筛选和排序参数。`backgroundVersion` 不再进入隐藏 href，也不再作为 Gallery modal route resolver 的输入。

刷新或复制用户可见 canonical 详情 URL 时，继续渲染独立详情页；不恢复先前的 Gallery 背景。这与现有产品行为一致。

### 3. 单层路由继续全量 SSG

单层隐藏路由在构建时全量生成目标参数：

- 人物使用 `getAllModalCharacterRouteParams()`。
- Lore 使用 `getAllLoreEntryRouteParams()`。

预期 Gallery 隐藏 modal 静态路由数量为 1,194，而不是 4,776。构建产物只按目标版本与目标 identity 生成；运行时相同目标与相同 `backgroundSearch` 复用同一 RSC prefetch/cache key，不再按背景版本复制。不同筛选 query 仍保留为不同请求键。

### 4. 其它 modal surface 保持独立

本决策不合并或修改以下入口：

- 根级 canonical interception：`app/@modal/(.)[version]/**`
- Changelog modal：2026-07-31 起改为复用 Gallery 的根级 `/modal/[version]/**`
  （`app/@modal/modal/**`）路由契约；原 `app/changelog/@modal/(..)[version]/**` 拦截
  路由已删除——vinext 的 client router 不解析 `(..)` marker URL，拦截内容在所有实测
  vinext 版本均不渲染（见 `docs/architecture/wiki-cloudflare-runtime.md` 的 vinext
  版本基线）。与 Gallery page 一样，`app/changelog/page.tsx` 自己渲染完整 shell
  （header、app-shell、版本目录），不依赖 segment layout：vinext client router 在
  `/modal/**` 导航中只保留背景 page 叶子、丢弃其上方 layout（2026-08-01 实测）；
  原 `changelog/layout.tsx` 与拦截时代遗留的 `changelog/default.tsx` 已合并/删除。
- Share modal：`app/@modal/share/**`
- Embed modal：`app/embed/[version]/**`

它们继续复用统一的 Character/Lore modal renderer、route session 与 Shell，但保留各自的 opening adapter、背景和关闭语义。

### 5. 路由构建保持结构化

Canonical modal 目标的解析、人物 display 参数清理和内部单层路径构建使用共享的 route helper。Gallery 与 Changelog 只保留来源特有的 adapter policy；不得在多个 adapter 中复制人物/Lore 正则、编码或 canonical 规则。

Next route page 保持显式、轻薄，以便 Next.js 静态分析 `generateStaticParams`。不引入隐藏静态导出的通用 page factory，也不把 Gallery、Changelog 或 Share policy 放入 modal Shell。

### 6. 不兼容旧隐藏路径

删除：

```text
/{backgroundVersion}/modal/{targetVersion}/...
```

不提供 redirect、rewrite 或运行时兼容 route。该路径从不进入地址栏，不属于公开 URL 契约；保留兼容层会延续无效维度和构建复杂度。

## Behavior invariants

迁移不得改变：

1. Gallery 打开人物或 Lore modal 时，原版本背景、筛选、排序、滚动位置和冻结人物顺序保持不变。
2. Modal 内版本切换只替换 modal 内容，不切换背景 Gallery。
3. 前后人物、滑动、Markdown 人物/Lore 链接、预取和 optimistic loading 行为保持不变。
4. 关闭、取消、浏览器前进/后退与 linked-modal history 深度保持不变。
5. 地址栏继续显示 canonical 详情 URL；刷新后进入独立详情页。
6. Share、Changelog 与 Embed 的打开、关闭和导航语义保持不变。
7. 人物 portrait query 只进入可见人物 URL；Gallery 筛选只进入隐藏 href。

## Consequences

### Positive

- Gallery modal 的静态生成和缓存从 `backgroundVersion × target` 降为 `target`。
- 新版本只线性增加 modal 目标，不再作为所有历史目标的新背景乘数。
- 相同目标与相同 `backgroundSearch` 在不同 Gallery 背景版本间共享 RSC prefetch 与 CDN/ISR 缓存键。
- 根级 `@modal` 成为普通 Gallery modal 的唯一 parallel-slot owner。
- 路由表达 modal 内容 identity，背景状态回到其真实的客户端导航所有者。

### Costs and risks

- Router 内部活动路径与地址栏 canonical 路径继续不同，必须保留并验证 display-path 同步。
- 背景不再能从隐藏 URL 恢复；它依赖当前 document 的 parallel-slot 和 modal interaction state。
- Next.js parallel route 行为对软导航顺序敏感，必须用生产构建而不是只靠单元测试验证。
- 已加载旧客户端不保证继续使用已删除的内部路径；这是本决策接受的部署边界。

## Verification

实现完成必须同时满足：

1. Route/unit/integration tests 覆盖人物、Lore、筛选参数、版本切换、prefetch 和 history。
2. `pnpm check` 与完整 `pnpm build` 通过。
3. `prerender-manifest.json` 中：
   - `/{backgroundVersion}/modal/{targetVersion}/...` 为 0 条。
   - `/modal/{targetVersion}/...` 为 1,194 条。
4. 记录 `.next`、`.next/server/app` 与新单层 modal 目录体积。
5. 使用生产模式浏览器验证 Gallery 人物/Lore modal 的主要不变量；使用 route/unit/integration tests 验证 Changelog、Share 与 Embed adapter，并确认无 console/page error 或失败请求。

### Implementation result

2026-07-17 实现与验证结果：

- `pnpm check` 通过，26 个 workspace 任务全部成功；Wiki 145 个测试套件、1,124 个测试通过。
- 完整 `pnpm build` 通过，架构基线与模块边界检查通过。
- `prerender-manifest.json` 共 8,230 条静态路由；旧背景 modal 为 0 条，新单层 modal 为 1,194 条，其中人物 664 条、Lore 530 条。
- `.next` 从约 7.8 GB 降至 6.2 GB，`.next/server/app` 从约 6.8 GB 降至 4.6 GB；新 `.next/server/app/modal` 约 698 MB。
- Gallery 实际浏览器与生产构建 Playwright 回归通过：背景版本与搜索/排序状态保持不变时，modal 目标可独立切换版本；人物到 Lore 的 linked-modal 导航、关闭/后退恢复与 canonical 详情页硬加载均保持原行为，浏览器 console 无 error。
- 旧隐藏路径与新隐藏路径均不可硬加载，返回 `404`；公开 canonical 详情 URL 继续返回独立详情页。
