# ADR：收紧页面依赖，不重构共享客户端基础设施

> 状态：Frozen（决策基线已冻结；首个实施切片与回归门禁自 2026-07-28 起已落地，持续切片中）
>
> 日期：2026-07-28
>
> 冻结日期：2026-07-28
>
> 适用范围：`apps/wiki` 与 `apps/workshop` 的 App Router 页面、布局和客户端组合
>
> 稳定摘要：
> [`../architecture/project-structure.md`](../architecture/project-structure.md)

## Context

Wiki 与 Workshop 都使用 App Router，并已经由 Server Component layout 组合各自
的客户端 Provider、Shell 和交互叶子。两边共享 `@daoyuan/catalog`、
`@daoyuan/ui`、`@daoyuan/auth` 等明确 package 入口，但 Catalog/Modal/
Preferences 与 Registry/Preview/Browser Auth 的状态语义和生命周期并不相同。

当前需要区分两类成本：

1. 明显的横向页面耦合：一个 route entry、client wrapper、server resolver 或
   barrel 静态导入多个互斥页面的专属实现，使访问其中一个页面时同时携带其它
   页面代码。
2. 页面专属重依赖误入：Markdown parser/renderer、编辑器、图、Worker/WASM
   等只由特定页面使用，却经聚合入口进入无关 route 或长期根边界。

这些问题不同于共享客户端基础设施。Auth、Preferences、navigation history、
Modal coordinator 等真正跨路由的状态需要在 owning layout 长期存在；带内容
哈希的共享 chunk 在同一 deployment 内也可长期缓存。不能仅因它们位于根
layout，或仅为减少客户端导航时已经缓存的传输，就重写现有运行时组合。

本 ADR 决定依赖边界与后续实施范围，不表示代码修复已经完成。

## Decision drivers

- 页面默认保持 Server Component，并保留服务端首屏、metadata 和 route policy；
- 删除可以从 import graph 与生产构建产物证明的无关页面依赖；
- Markdown 等重 runtime 只进入真正消费它的 route；
- 保持 URL、Modal/history、Auth、缓存、DOM/CSS 与现有产品行为；
- 不抽取统一 Wiki/Workshop route-shell runtime；
- 采用最小、可回滚的 leaf import 或 route-owned 拆分，不做推测性重构。

## Decision

### 1. Route 与数据所有权

`page.tsx` 与 `layout.tsx` 默认保持 Server Component。route params、metadata、
权限/不存在分支和服务端读取由 route adapter 或页面内 Server section 负责。
只有所有子路由都需要、且语义应跨导航保持的数据，才上移到 owning layout。

跨 Server/Client 边界只传精简、可序列化的 DTO，或以 `children`/命名 slot
组合服务端渲染结果。

### 2. 全局 Provider 可以保留

优化目标是缩小长期客户端边界的依赖图，不是禁止根 layout 挂 Client Provider。
Auth、Preferences、navigation history 等真正全局的 Provider 可以保留，但应：

- 使用不带页面专属实现的 leaf entry；
- 通过 `children`/slot 保持页面主体由 Server Component 渲染；
- 不从全局 composition 静态导入编辑器、Markdown renderer 或其它页面 runtime。

Wiki 与 Workshop 继续拥有各自的 Provider/runtime 生命周期。本阶段不创建统一
session、Provider、service locator 或 route-shell package。

### 3. 删除明显的横向页面耦合

满足以下任一条件时，应使用 route-owned leaf、精确 wrapper 或精确 resolver
切断依赖：

- 一个 route 的静态 import graph 到达互斥 sibling route 的页面组件；
- 单个 client wrapper 同时静态导入多个页面实现，而每个 route 只渲染其中一个；
- 单个 server resolver 同时导入多种互斥页面 projection/query；
- 聚合 barrel 使 route entry 获得未使用页面的 client reference 或 server trace。

拆分只沿现有页面所有权进行，不引入新的插件注册表、通用工厂或配置协议。

Barrel 按边界管理，不一律禁止：

| 场景 | 做法 |
| --- | --- |
| `page.tsx`、layout、全局 Provider、Client Component | 使用 leaf import，避免横向带入 sibling page |
| 模块内部、同一运行时的轻量 primitives | 可以保留不导出页面实现或重 runtime 的窄 barrel |
| app 内部旧的宽泛 barrel | 更新调用方和测试后删除，不保留兼容 shim |
| `@daoyuan/*` 公开 package API | 使用明确的 subpath exports 保持兼容 |
| 确有外部消费者的旧入口 | 临时保留一对一 leaf re-export，并标记迁移期限 |

例如，route 不应从可能聚合 README、Markdown 和 Editor 的宽入口取页面组件：

```tsx
// 不推荐
import { RegistryPage } from '@/modules/registry/ui'

// 推荐
import { RegistryPage } from '@/modules/registry/ui/registry-page'
```

`"use client"` 文件的静态依赖会进入其客户端 module graph，因此 Client 边界尤其
必须使用 leaf import。测试不是兼容性消费者；内部入口变化时同步更新测试即可。
兼容层只服务真实的公开合同，且只能是一对一 leaf re-export，不能重新聚合 sibling
页面。不得为了管理这些入口建立 registry、service locator 或复杂分层体系。

### 4. 删除 Markdown 误入

Markdown parser/renderer 只能静态进入实际展示或编辑 Markdown 的 route。
目录、筛选、普通创建表单、非 README 编辑区和其它不渲染 Markdown 的页面，
不得经 sibling page、client wrapper 或 UI barrel 间接携带该 runtime。

隔离 Markdown runtime 不等于统一把现有渲染迁到 Server Component。每个切片
先用 route ownership 与 leaf import 消除误入；只有同时满足以下条件时，才把
对应展示迁到服务端：

- 不依赖浏览器状态、事件处理、实时输入或其它客户端交互；
- 继续使用等价的安全处理策略，不扩大受信任 HTML 或插件能力；
- 输出的 DOM、CSS、可访问性和 Markdown 渲染语义保持不变；
- 不为服务端化另建一套并行 renderer 或跨 app 抽象。

编辑器、实时预览和其它交互式 Markdown 体验继续属于其 route-owned Client
Component leaf。

轻量纯文本摘要函数不因输入格式是 Markdown 而自动归为重 renderer；是否拆分
取决于它的实际依赖图。安全校验所需的 server-only Markdown parser 继续属于
对应 server route/runtime，不与浏览器 renderer 混为一个入口。

优先使用 route segment、Server Component 和 leaf import 的自然分包。只有
浏览器专用且非首屏必需的编辑器、图、Worker/WASM 等，才按 owning route 或
首次真实交互动态加载；普通小组件不普遍增加 `dynamic import`。

### 5. 不为缓存中的共享基础设施做大规模重构

以下情况本身不构成重构理由：

- 多个 route 真实共享同一 Provider 和同一状态语义；
- 客户端导航不会重新挂载 owning root layout；
- 内容哈希 chunk 在同一 deployment 的暖缓存中复用；
- 共享组件只包含 provider-neutral UI 或轻量协调逻辑；
- 只观察到 bundle 中存在共享模块，但没有冷启动、执行、hydration 或无关
  import chain 的证据。

其它现有组合只有在 production bundle analysis 或线上指标证明冷启动、主线程
执行或 hydration 成本明显时，才建立新的独立决策。本 ADR 不授权移动 Provider、
重写状态管理或统一两个 app 的 runtime。

### 6. 实施切片

后续实施按已证明的依赖链拆成小切片：

- Wiki 与 Workshop 分开实施和验证，不在同一切片混合两个 delivery unit；
- 每个切片只处理一条由 fresh production build 证明仍然存在的 import chain；
- 在同等风险下，先处理 Markdown renderer、CodeMirror 等页面专属重 runtime
  误入，再处理不携带重 runtime 的普通 sibling page 耦合；
- 修复、静态 import graph 门禁和 build 后 manifest 门禁属于同一切片；
- fresh build 无法复现的候选不进行预防性清理，也不顺带整理邻近 barrel、
  Provider 或共享基础设施。

这里的顺序只约束未来实施方式，不构成开始修改运行时代码的授权。

## Initial implementation candidates

后续实施前应以当前源码与 fresh production build 重新确认。现有只读审计指出的
首批候选包括：

- Wiki：根 composition 经宽泛 Modal/Gallery entry 到达页面专属 UI；Lore
  目录/分类与正文页面共处一个 composition 时，Markdown renderer 可进入不展示
  正文的 route。
- Workshop：consumer wrapper 横向聚合多个公开页面；authoring 或 registry UI
  聚合入口可把 README renderer、CodeMirror 或 sibling editor 带入无关 route。

这些条目是待验证的实施候选，不是对当前产物已经修复的声明。实施只处理 fresh
build 仍能证明的链路。

## Validation

每个实施切片必须同时证明：

1. 目标 route 的 production client-reference manifest、server trace 或 bundle
   analysis 不再包含被删除的 sibling page/Markdown runtime；
2. 真正展示或编辑 Markdown 的 route 仍保留所需能力；
3. URL、metadata、Modal/history、Auth、缓存、首屏内容、DOM/CSS 与交互行为不变；
4. 运行 owning workspace 的 typecheck、相关行为测试与 production build；
5. 记录修改前后相同口径的 route bytes/import chain，不以开发模式或暖缓存观察
   替代 production 证据。

为实际实施并由 fresh production build 证明存在问题的 route 增加少量精确回归
gate：

- 源码层复用 `tooling/verification` 已有的静态 import graph，断言目标 route
  不再到达已确认的 sibling page、Markdown renderer 或无关编辑器 runtime；
- 产物层复用现有临时 Next build、client-reference manifest 与 Workshop build
  budget 读取能力，断言选定的非 Markdown route 不包含 `react-markdown`、
  `remark-*`、CodeMirror 等已确认的重依赖；
- 断言使用稳定的 route 与 package/runtime 身份，不锁定 chunk 文件名、内容哈希、
  精确字节数或打包器生成的内部模块 ID；
- 只覆盖本次实际修复且容易复发的链路，不扩展为全 route 清单、所有 barrel
  禁令或新的通用依赖图框架。

门禁按成本分层运行：

- 静态 import graph 断言属于常规架构测试，并随 `pnpm check` 运行；它不得依赖
  `.next`、缓存状态或预先执行 build；
- production manifest/chunk 断言读取已经完成的 fresh `pnpm build` 产物，只在
  `verify:local` 与 CI 的构建验证阶段运行；
- 常规 `pnpm check` 不为产物断言隐式触发 Next production build，避免把快速
  源码反馈与高成本构建重复绑定。

## Considered alternatives

### 抽取统一 Wiki/Workshop route shell

拒绝。两边状态语义不同，统一运行时会产生可选 Provider 联合、配置注册表或
service locator，扩大而不是缩小边界。

### 清空根 layout 的所有 Client Provider

拒绝。真正全局的状态需要跨路由存活；把它们下移会改变生命周期或制造重复实例。

### 对所有 Client Component 使用动态加载

拒绝。它会增加请求、loading 状态和复杂度，也不能替代正确的 route ownership。

### 完全依赖 tree shaking

拒绝。`"use client"` 聚合入口、side-effect CSS、server trace 与打包器边界不应
只靠未验证的剪枝假设。生产 route 采用精确 leaf，并以实际构建产物验收。

## Consequences

### Positive

- 无关 route 不再承担 sibling page 或 Markdown runtime；
- Server/Client 边界与页面所有权可从 import graph 直接理解；
- 保留共享 Provider 的跨路由状态和暖缓存收益；
- 可以按一条已证明的链路逐步实施和回滚。

### Costs

- route、wrapper、resolver 与测试 import 会产生少量机械调整；
- 部分聚合文件需要拆为页面 leaf，兼容入口需要明确删除条件；
- 每个切片需要 fresh production build 才能证明实际分包结果。

### Guardrails

- 不改变 URL、API、Auth、缓存、Modal/history、DOM/CSS 或可访问性行为；
- 不以本 ADR 为由重写共享状态管理；
- 不新增统一 route-shell runtime 或空共享 package；
- 不把所有 barrel 一律视为缺陷，只处理到达无关重实现的生产 import；
- 不以动态 import 掩盖错误的模块所有权；
- 未经明确实施授权，不修改运行时代码。

## Decision log

| ID | 问题 | 状态 | 结果 |
| --- | --- | --- | --- |
| D-001 | Wiki 与 Workshop 是否提取统一 route-shell runtime | Rejected | 保持 app-local composition，只共享已有中性 primitive/contract |
| D-002 | 服务端读取是否默认上移 layout | Rejected | 默认属于 page/Server section；只上移跨全部子路由的稳定语义 |
| D-003 | 根 layout 是否禁止 Client Provider | Rejected | 保留真正全局 Provider，缩小其依赖图 |
| D-004 | 是否删除横向页面耦合与 Markdown 误入 | Accepted | 以精确 leaf/route-owned 拆分处理，并用 production 产物证明 |
| D-005 | 是否重构暖缓存中的共享基础设施 | Rejected | 没有独立冷启动、执行或 hydration 证据时不动 |
| D-006 | 是否普遍使用动态 import | Rejected | 仅用于浏览器专用且非首屏必需的重 runtime |
| D-007 | 是否增加自动回归门禁 | Accepted | 复用现有 import graph 与 production build 检查，仅锁定实际修复的依赖链 |
| D-008 | 回归门禁在哪个验证阶段运行 | Accepted | import graph 随 `pnpm check`；manifest 断言只在 build 后验证 |
| D-009 | 后续实施是否按小切片推进 | Accepted | 两 app 分开；每次只处理一条已证明链，并优先处理重 runtime 误入 |
| D-010 | 是否一律禁止 barrel | Rejected | route 与 Client 边界使用 leaf；模块内允许窄 barrel；公开 API 使用明确 subpath exports |
| D-011 | Markdown 隔离是否要求统一服务端化 | Rejected | 先修依赖边界；仅将无客户端交互且可保持完整语义的展示迁到服务端 |
