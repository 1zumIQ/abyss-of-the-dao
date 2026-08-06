# ADR：Gallery Modal 使用 Canonical Intercepted Route

> 状态：Implemented
>
> 日期：2026-08-06
>
> 取代：[`2026-07-17-single-layer-gallery-modal-routes.md`](./2026-07-17-single-layer-gallery-modal-routes.md) 中 Gallery 使用 `/modal/**` transport 的部分；Changelog 继续使用该单层隐藏路由

## Context

Gallery 曾把根级 `/modal/{targetVersion}/**` 作为内部 RSC transport，再把地址栏投影为
canonical 详情 URL。当前 vinext 基线会在该导航完成及关闭时重建保留的 `children` slot：
已水合的 `main.l-app-shell`、结果面板和虚拟列表被卸载并重新挂载，造成背景在 loading
handoff 后闪烁，关闭时也可能短暂出现 Gallery loading。

根级 `app/@modal/(.)[version]/**` canonical interception 在同一 vinext 基线上不会重建
Gallery 背景，并且正是 Next.js parallel modal 的公开路由模型。Changelog 的 `(..)`
interception 仍不能在 vinext 下工作，因此不能一并迁移。

## Decision

1. Gallery 的人物和 Lore modal 直接导航 canonical 详情 URL，由根级 `(.)` intercepted
   routes 渲染；router href 与 display path 相同，不再经过 `/modal/**` 或原生 History URL
   投影。
2. Gallery 的 `backgroundPath`、`backgroundSearch`、人物序列和关闭语义继续由当前
   document 的 parallel-slot 与 modal interaction state 持有。筛选参数不进入 modal RSC
   URL；关闭或后退恢复原 Gallery history entry。
3. Gallery intercepted leaves 不声明 route-level `loading.tsx`。首次打开统一由
   `RouteModalCoordinator` 提供一个 optimistic surface；modal 内目标导航保留当前 modal
   直到新目标就绪。Backdrop 立即稳定背景，skeleton 内容仍延迟显示以避免 cache hit 闪烁。
4. Changelog 继续使用根级 `/modal/[version]/**` 单层隐藏 transport；其 document 404、
   SSG、History 投影和 linked-modal 恢复契约不变。

## Behavior invariants

- Gallery 背景 DOM、筛选、排序、滚动位置和冻结人物序列在打开、内容 handoff 与关闭期间保持。
- 地址栏、分享与刷新继续使用 canonical 详情 URL；硬加载仍进入独立详情页。
- 人物 portrait query 只属于人物详情 URL；Gallery 筛选只属于背景 history/context。
- 版本切换、人物/Lore linked navigation、取消、前进/后退和二次打开 cache 语义保持。

## Consequences

- Gallery 不再依赖 vinext `/modal/**` children-slot identity，也无需 cosmetic URL projection。
- Gallery modal 的 RSC cache key 不再按背景筛选 query 分裂；背景筛选本来不参与 modal 内容。
- `/modal/**` 仍是 Changelog 的内部 transport，不能删除其 route pages、Worker boundary 或
  history compatibility code。
