---
feature: workshop-directory-reorder-animation
status: in-progress
updated: 2026-09-18
branch: dev-cf
---

# Workshop 目录重排动画与切换开销

## [S1] Problem

公开目录切换筛选或排序时,卡片直接跳到新位置(没有任何过渡),移动端上这次跳变还伴随一次明显的卡顿。

用真实组件 + 4× CPU 降速 + 390×844 视口的测量夹具(`tooling/browser-fixtures/directory-interaction` + `e2e/workshop-directory-reorder.spec.ts`)拿到基线:

| 交互 | 重排动画帧 | 最长长任务 | React 提交合计 | DOM 变更 | 最大帧间隔 |
| --- | --- | --- | --- | --- | --- |
| 切到按时间排序 | 0 | 88ms | 59.1ms | 108 | 34ms |
| 切到随机排序 | 0 | 52ms | 34.7ms | 76 | 14.6ms |
| 切到下载量排序 | 0 | 55ms | 31.7ms | 94 | 13ms |
| 随机排序下切筛选 | 0 | 0 | 24.1ms | 64 | 13.9ms |

两个独立问题:

1. **没有重排动画**:`VirtualizedPackageMasonry` 只把 FLIP 用在"侧栏宽度变化"这一种重排上(`observeGridResize` → `measure(true)`),顺序变化(排序/筛选)走的是普通重排,卡片直接落到新坐标。
2. **卡片 memo 失效**:`MasonryPackageCard` 是 `memo` 的(注释写明"布局更新移动包装节点,不得重渲染图片、菜单与操作槽"),但两个页面把 `renderAction`/`renderStatus` 以**每次渲染新建的箭头函数**传入,`memo` 的比较永远不通过,于是任何一次页面渲染(集合续读、计数到达、搜索状态翻转)都会重渲染整个网格。

## [S2] Design

### 重排动画:复用既有 FLIP 原语

`VirtualizedPackageMasonry` 增加一条与侧栏重排并列的路径,复用 `captureGridFrames` / `animateGridFrames`(不引入新的动画机制):

- **触发信号必须来自条目顺序,而不是挂载窗口**。滚动会让窗口内的 key 序列变化,那是窗口在移动;`items` 引用变化 **且** 可见序列变化才是列表被重排。首帧(服务端顺序)不参与。
- **跳过与既有路径重叠或冲突的时机**:列数/列宽变化是侧栏重排(由 `observeGridResize` 的 FLIP 负责,两条路径同时驱动同一批元素会互相改写目标位置);揭示窗口内卡片正被 `c-pub-rise` 持有;任一卡片已有动画在跑。
- `prefers-reduced-motion: no-preference` 才启动;进入视口的卡片按既有的 `!from` 分支淡入,离开的自然卸载,`motions` 与侧栏路径共用同一张表(重定向语义一致)。
- 每次提交缓存当前帧(`captureGridFrames`)作为下一次重排的"起始位置"。

### 让既有 memo 真正生效

两个页面(`ConsumerDirectoryPage` / `ConsumerPublisherPage`)把渲染槽改为 `useCallback`,依赖 `[DirectoryPackageAction|Status, pinned.interactive]`;槽组件来自 props(稳定)、`interactive` 是布尔量,因此引用跨渲染稳定,memo 的卡片不再被无关渲染拖下水。

### 明确不做的取舍

- **不引入 view transition 重排**:`animateGridReflow` 要求更新在 `startViewTransition` 回调里同步提交(`flushSync`),而排序/筛选状态由 nuqs 以 transition 方式更新,无法保证同一提交;强行接会在快照后才落地更新,等于没有动画。
- **不做下载量计数的跨集合累积**(曾尝试并回滚):服务端 `readPackages` 会**省略零下载量的包**,因此"当前集合的计数是否齐全"无法用"每个 id 都存在"判定,按它门控会让下载量排序在目录含零下载包时永久不可用;而实测收益只有个位数 DOM 变更。计数语义保持"当前查询成功即非空,失败即撤回"。
- **不按 key 固定 DOM 顺序来省掉节点移动**:绝对定位下那样确实能让重排只改内联样式,但屏幕阅读器的阅读顺序会脱离可见排序,属于可访问性回归。

## [S3] Out of Scope

- 下载量排序下切换筛选仍走"等待态 → 网格"(计数是全目录排名,必须先拿到完整集合)。该行为属于揭示交付的时间线设计,本次仅用用例钉住它,不改。
- 页面级网络路径(客户端游标续读、Registry 首次投影)与 URL 状态协议不变。
- 侧栏重排(列宽变化)的动画保持原样,只确保两条路径互不干扰。
- 不改卡片内部结构、图片加载策略与虚拟化阈值。

## Tasks

- [ ] T1: 夹具与测量规格 — 真实组件 + 生成的条目 + 本地计数端点(可设 RTT),在 390×844 + 4× CPU 降速下采样帧、长任务、React 提交、DOM 变更与作用在卡片上的动画数;报告落地为可读输出 (`e2e/workshop-directory-reorder.spec.ts`) — acceptance:基线测量可重复,切排序/筛选记录到"动画帧 0、长任务与 DOM 变更数"
- [ ] T2: 重排 FLIP — 顺序信号取自 `items` 引用变化 + 可见序列变化;跳过揭示窗口、侧栏重排、已有动画;`prefers-reduced-motion` 尊重;复用 `captureGridFrames`/`animateGridFrames` — acceptance:排序与筛选切换出现作用于 `.c-directory-masonry__item` 的动画帧,重排结束后静止(无残留动画、无重叠、滚动位置不变、单次交互长任务 < 200ms);滚动帧间隔不因新增的帧捕获退化;既有 `workshop-sidebar-reflow` 用例保持通过
- [ ] T3: 渲染槽稳定化 — 两个页面的 `renderAction`/`renderStatus` 改为 `useCallback` — acceptance:排序切换的 DOM 变更与 React 提交合计不高于基线;既有目录页面测试全过
- [ ] T4: 验证与独立审查 — acceptance:聚焦单测/typecheck/lint/module boundaries、`public-production` 与 `workshop-directory-reorder` 两个 e2e 套件通过;独立审查含复杂度合理性审计且无 critical finding
