---
feature: workshop-tavern-directory-media-containment
status: delivered
updated: 2026-08-23
branch: preview-cf
commits: d2dffecb1653949c2dcc66b1c0080e31c65a1ab6..429aaa6531185b1081a501852dc99435baf7f3c3
---

# Workshop Tavern 公开目录封面约束

## Report

**What was built** — `PackageCardMedia` 现在统一拥有媒体容器、远程封面和错误占位图，并在
组件提交时直接建立 `Image fill` 所需的定位上下文。`PackageCard` 只负责组合媒体组件与正文，
不再隐式承担图片实现的父元素职责；即使 Tavern 首开、RSC 切换或开发态样式刷新发生时序差，
封面也只能相对卡片媒体区域定位，不能再铺满 Workshop 内容区。

卡片最终 DOM 层级、媒体列宽、flex、裁切、背景、响应式 `sizes`、blur、装饰性空 `alt`、
无缩略图和加载失败占位语义均保持不变。视觉仍由现有 `registry.css` 统一管理，没有提升全局
样式、增加 Tavern 分支或引入新抽象。

**Verification** —

- `apps/workshop: ./node_modules/.bin/vitest run src/modules/registry/ui`：fresh PASS，20 个文件、
  106 项测试通过。
- `apps/workshop: ./node_modules/.bin/eslint src/modules/registry/ui/PackageCard.tsx
  src/modules/registry/ui/PackageCardMedia.tsx --max-warnings=0` 与 `git diff --check`：fresh PASS。
- `apps/workshop: ./node_modules/.bin/tsc --noEmit`：实现完成时 PASS；收尾重跑被并行中的
  local-preview/Tavern diagnostic 与 snapshot/provider 改动阻断。隔离 worktree 仅应用这些并行
  Workshop 改动、排除本次 3 个 Registry 文件后复现同类错误，因此标记为 `PRE-EXISTING`。
- 真实 Chrome/Tavern 在实现验收时于默认视口和 1554×905 CSS 视口完成关闭重开、配置页进入
  公开目录、公开目录与本地预览往返，封面始终位于卡片左侧媒体列，目录其余内容保持可操作。
  收尾 fresh 尝试在 Registry 渲染前被并行 controller/bridge 改动的本地控制器连接失败阻断，
  标记为 `PRE-EXISTING`；受审补丁的 stable patch-id 保持不变。
- Fresh reviewer 检查精确生产 diff、相关调用路径、fallback CSS、测试与本地 Next Image 契约，
  对规格符合性、正确性和代码库一致性均给出 `No findings`，并确认上述两个基线阻断不影响交付。
  本次不涉及路由、依赖、契约或构建配置，因此未运行 build。当前工作树的 pre-commit 会读取并行
  未完成代码；用户明确授权本次使用 `--no-verify`，实现提交仍严格限定为 3 个 Registry 文件。

**Journey log** —

- Chrome 在截图视口的稳定态与三种导航时序排除了桌面断点、Tavern iframe 尺寸和目录数据问题；
  截图中的大图被确认是卡片远程封面，浏览器 DOM 证明它由 `fill` 输出为绝对定位图片。
- Next 文档与源码把根因收敛为定位上下文跨 `PackageCard`、`PackageCardMedia` 与路由 stylesheet
  分散，无法保证图片与必要几何条件在同一次提交中成立。
- 修复没有提升 Registry CSS 或增加 Tavern 分支，而是让媒体组件原子拥有结构性边界；
  presentation CSS 继续只负责宽度、裁切与视觉。
- 仓库测试规范不把私有 DOM、BEM 类名或精确 CSS 值视为契约，因此复用现有 fallback 行为测试、
  完整 Registry UI 套件与真实 Tavern containment 验收，避免新增脆弱实现断言。

## [S1] Problem

Tavern 内从配置页进入 Workshop 公开目录时，带缩略图的内容包卡片会间歇性把封面铺满
整个 Workshop 内容区，遮住目录标题、筛选器和其它卡片。截图中的大图是「勇敢妞妞」卡片的
远程封面，不是 Tavern 背景或 Workshop 弹窗背景。

`PackageCardMedia` 使用 `Image fill`，实际图片因此绝对定位；Next Image 要求其直接父元素在
同一渲染时刻提供定位上下文。当前父元素由 `PackageCard` 生成，定位条件则只存在于路由级
`registry.css`。当 Tavern 首次打开后的 RSC 导航、开发态样式刷新或组件/样式提交时序短暂
不同步时，图片会跳过未定位的卡片媒体元素，改以 Workshop shell 的定位祖先为包含块，形成
截图中的全区覆盖。

真实 Chrome 在截图对应的 1554×905 CSS 视口下证明：稳定态、配置页到公开目录、公开目录到
本地预览再返回的最终栅格均正确，`registry.css` 最终也正常加载。因此问题不在桌面断点、目录
数据或 Tavern iframe 尺寸，而在填充图片的必要几何契约跨组件、跨样式资源分散，无法保证首帧
原子成立。

## [S2] Design

### [S2.1] Component-owned media boundary

- `PackageCardMedia` 统一拥有媒体容器、远程封面和错误占位图；`PackageCard` 只组合媒体组件与
  卡片正文，不再建立一个只为图片实现服务的匿名外壳。
- 媒体容器在组件提交时直接建立 `Image fill` 必需的定位上下文，使图片从第一帧起只能相对该
  媒体区域定位。这个结构性约束与图片同时提交，不依赖路由 stylesheet 的到达、HMR 更新顺序或
  外层卡片实现。
- 继续使用 `fill`：横向卡片的媒体高度由同一行正文决定，封面需要裁切填满该动态高度；现有
  `sizes`、延迟加载、blur placeholder、装饰性空 `alt` 和加载失败占位语义保持不变。

### [S2.2] Presentation ownership and scope

- `registry.css` 继续拥有媒体列宽、flex 行为、裁切、背景和卡片视觉，不把 Registry 整份样式
  上移到根布局，也不新增平行卡片或 Tavern 专用分支。
- 删除样式表中不再作为唯一正确性来源的定位声明；组件只固定 Next Image 所需的结构性定位，
  其它设计值仍由现有 BEM 样式统一管理。
- 无缩略图、缩略图加载失败、目录与发布者页复用的 `PackageCard` 均经过同一个媒体边界，避免
  页面级修补或未来再次分叉。

### [S2.3] Verification boundary

- 保留并运行 `PackageCardMedia` 的装饰图片与失败占位行为测试；不新增断言 BEM 类名、私有 DOM
  层级或精确 CSS 数值的低价值测试。
- 运行 Workshop 定向测试、typecheck、lint 与差异检查；若变更范围触及构建边界，再运行对应的
  Workshop/Cloudflare 构建。
- 使用用户指定的真实 Chrome 和现有 Tavern，在默认视口及截图对应的 1554×905 CSS 视口验证：
  关闭重开 Workshop、配置页进入公开目录、公开目录与本地预览往返后，封面始终局限于卡片媒体
  列，标题、筛选器、其它卡片和底部预览面板保持可见可操作。

## [S3] Out of Scope

- 不重做公开目录栅格、卡片视觉、图片优化器、Registry 数据读取或 Tavern modal 尺寸。
- 不把 Registry 全局样式移入根布局，不引入 CSS-in-JS、额外依赖或 Tavern 专用卡片组件。
- 不处理当前浏览器日志中独立的 Materialized Registry 可用性错误；它不负责封面定位。
- 不修改本工作树已有的 React Flow/ResizeObserver 修复，不部署、不发布、不写远端状态。

## Tasks

- [x] T1: 收敛卡片媒体结构所有权 — acceptance: `PackageCardMedia` 一次提交定位容器、远程封面与占位图，`PackageCard` 不再承担 fill 图片的隐式父元素职责 (covers: S2.1, S2.2)
- [x] T2: 保持媒体呈现与失败语义 — acceptance: 现有列宽、裁切、响应式 `sizes`、blur、装饰性语义和加载失败占位保持一致，目录与发布者页继续复用同一组件 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 完成工程与真实 Tavern 验证 — acceptance: 定向测试、Workshop typecheck/lint、差异检查及必要构建通过；Chrome 在两个视口和三种导航时序下均不再出现封面越界 (covers: S2.3; depends: T2)
- [x] T4: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性和代码库一致性且无未解决 critical finding，spec 记录最终验证证据 (covers: S1, S2; depends: T3)
