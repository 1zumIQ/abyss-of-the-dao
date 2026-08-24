# ADR：由 @daoyuan/ui 单点拥有 App Router window virtualizer 生命周期

> 状态：Implemented
>
> 日期：2026-08-24
>
> 依据：[project-structure.md](../architecture/project-structure.md) 的 package 消费者门槛
>
> 实施规格：[simplification-ownership-convergence.md](../compose/spec/simplification-ownership-convergence.md)

## Context

Wiki 的
[useWikiWindowVirtualizer.ts](../../apps/wiki/src/shared/ui/useWikiWindowVirtualizer.ts)
（103 行）与 Workshop 的
[useWorkshopWindowVirtualizer.ts](../../apps/workshop/src/modules/registry/ui/client/useWorkshopWindowVirtualizer.ts)
（102 行）除名称和注释外逐行同构。两者都：

- 在 App Router client navigation 后等待一个 microtask 再启用 TanStack virtualizer；
- observer 挂载后重读当前 window.scrollX/scrollY，避免沿用上一 route 的 offset；
- 让内部测量修正使用 instant scroll，不继承页面全局 smooth-scroll；
- 在尚无 visible virtual item 时保留静态首屏 fallback。

Wiki Gallery、Fortune、Changelog 各有一个生产消费者，Workshop Registry package grid 有
一个生产消费者。两个独立 delivery units 已经共同消费该行为，且两个 app 都已消费并
transpile @daoyuan/ui；它不再是“预建一个尚无第二消费者的共享 hook”。

当前两份 copy 会让 App Router/TanStack 生命周期修复分叉。Workshop 文件自身的注释也明确
说明它镜像 Wiki hook，而不是拥有 Workshop 特有语义。

## Decision

1. 由 packages/ui 提供显式 client-only 子路径
   @daoyuan/ui/window-virtualizer，使用不带 app 名称的 hook 和返回类型。
2. 共享实现只拥有 React/DOM/TanStack 生命周期适配。网格尺寸、overscan、estimateSize、
   业务 threshold、fallback markup 与卡片 presentation 继续由各 app 消费者拥有。
3. packages/ui 直接声明 @tanstack/react-virtual dependency；不能依赖消费 app 的传递依赖。
4. 删除两个 app-local hook，四个生产消费者改用共享入口；删除 Wiki 本地 barrel re-export
   与对应 app-local module-boundary entry。
5. 目标文件必须被 package-entry validator 识别为 client runtime。优先放在现有
   packages/ui/src/components client 分类下；若选择新的 hooks 目录，必须同步增强精确
   runtime 分类，不能把 client hook 误登记为 browser-safe 或 server-safe。

### Rejected alternatives

- **继续保留两份 copy，并靠注释要求同步**：不能防止未来只修一个 app。
- **把 hook 移到 Wiki 或 Workshop 后让另一 app 深入导入**：违反 app source 不跨 app 导入。
- **顺带共享完整 virtualized grid**：四个消费者的网格结构、测量与 presentation 不同，
  会把可复用生命周期扩大成投机组件。
- **从两个 app 删除 TanStack dependency**：Wiki Changelog 与 Workshop element
  virtualizer 仍直接消费该 package，当前不能删除。

## What we give up

- Wiki/Workshop 不再能独立修改这四项滚动生命周期语义；任何改变都影响四个消费者。
- 共享 package 增加一个真实 client dependency 和显式导出入口。

## Acceptance criteria

- 两个 app-local window virtualizer 文件删除，四个生产消费者只从显式 @daoyuan/ui 子路径导入。
- 共享实现保留 offset 实时回读、instant 修正、microtask 延迟启用和静态首屏 fallback。
- packages/ui 直接声明 TanStack dependency，package-entry 将该入口分类为显式 client-only，
  且与实际 client 代码一致。
- 不移动 app-specific grid options、DOM、CSS 或 presentation。
- packages/ui、Wiki、Workshop typecheck/lint、相关行为测试与 pnpm validate:module-boundaries 通过。
- 浏览器验证跨路由滚动归零、首屏 fallback → virtual list 切换，以及全局 smooth-scroll 下的
  内部测量校正。

## Risks

- 该 hook 处理的是浏览器布局时序，纯 jsdom 不能证明所有行为；实施必须保留浏览器验证。
- packages/ui client 入口若错误经过 server barrel re-export，可能污染 RSC graph；必须使用
  显式子路径并由 module-boundary/runtime-kind 校验。
