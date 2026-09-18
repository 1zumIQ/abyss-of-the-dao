---
feature: workshop-directory-downloads-wait-reveal
status: in-progress
updated: 2026-09-18
branch: dev-cf
---

# 下载量读取期间复用目录加载动画

## [S1] Problem

目录按下载量排序时,拿到计数之前不能展示(下载量排序是全目录排名,缺项会被当成 0),于是 `ConsumerPackageDirectory` 把整块网格换成一行等待文字:`正在读取下载量…`,或完整目录仍在续读时的 `正在准备完整目录，可切换其他排序继续浏览。`。

结果是一段"有加载动画的目录"突然变成"一行灰字",读完计数后又跳回网格——同一个页面里出现两套加载表达,而 `?sort=downloads` 深链更明显:骨架 → 等待文字 → 网格,三次形态变化。计数读取期间网格还会整块卸载再重建(卡片与缩略图重挂载)。

项目里已经有专门的加载动画:`DirectoryOrderReveal`(金色发丝进度线 + 12 张错落微光瓦片 + 就绪后的错落上浮揭示),目前只服务于"随机序 seed 未就绪"这一段。

## [S2] Design

**阻断的条件与既有揭示的语义是同一件事**:两者都表示"展示顺序还不是最终顺序,先别画网格"。因此不再新增加载 UI,而是把下载量等待也喂给同一个揭示组件。

- `ConsumerPackageDirectory` 计算 `displayPending = orderPending || (sort === 'downloads' && downloadsSortPending && !countsFailed)`,作为 `DirectoryOrderReveal` 的 `orderPending`。等待期间网格保持挂载但在 `hidden` 下(与首次揭示一致):卡片与缩略图不重挂载,顺序在隐藏状态下完成排名,解除阻断时走同一次"错落上浮 + 骨架淡出"揭示。
- **失败不是加载态**:`countsFailed` 且处于下载量排序时,仍然用可见的 `role="alert"` + `重试下载量` 按钮替换网格(保持现有可操作路径),不套骨架。
- `DirectoryOrderReveal` 的相位机改为可重入:等待信号再次变真时回到 `pending`(骨架重现、网格重新隐藏),变假时进入 `revealing` 走完窗口。原先"纯客户端挂载直接 settled、绝不回放"的性质保留(挂载时若无需等待仍是 settled;重挂载不会凭空播动画)。
- `DirectoryOrderReveal` / `DirectoryOrderSkeleton` 增加可选 `label`(默认 `正在整理目录内容`),等待下载量时传 `正在读取下载量…` / `正在准备完整目录，可切换其他排序继续浏览。`,这条文案继续作为 `role="status"` 的 sr-only 文本被朗读——阻断原因与"可切换其他排序"的提示不丢,只是不再占据版面。
- 排序控件、失败重试、`collectionPending` 的判定条件都不动。

## [S3] Out of Scope

- 不改计数接口、缓存策略与"下载量排序需要完整目录"这一产品规则;不改目录续读(游标链)的实现。
- 不改首次揭示的视觉(骨架瓦片、进度线、错落上浮的时长与曲线)与 `prefers-reduced-motion` / `noscript` 行为。
- 不新增第二套加载动画或骨架变体;不把等待文案做成可见的提示条。
- 不改 `ConsumerPackageDirectory` 的其它分支(空态、`loadStatus`、筛选结果标题)。

## Tasks

- [ ] T1: 揭示组件支持重入与自定义等待文案 — acceptance:`orderPending` 由假变真时回到 `pending`(骨架在、网格隐藏),再变假时重新走 `revealing`;`label` 缺省仍为「正在整理目录内容」;纯客户端挂载(无需等待)直接 settled、不播动画 (covers: S2)
- [ ] T2: 下载量等待接入揭示 — acceptance:下载量排序且计数未就绪(或完整目录续读中)时渲染骨架 + 隐藏网格而非等待文字,解除后同一次揭示让网格浮现;计数失败仍是可见 alert + 重试;随机/最新排序行为不变 (covers: S2; depends: T1)
- [ ] T3: 组件与 e2e 契约更新 — acceptance:分支选择用例改为断言"骨架在、网格不可见",深链时间线变为骨架 → 网格;`workshop-directory-reorder` 的下载量等待用例断言骨架(而非等待文字)并在计数到达后观察到揭示动画 (covers: S2; depends: T2)
- [ ] T4: 验证与独立审查 — acceptance:聚焦单测/typecheck/lint/module boundaries、`workshop-directory-reorder` / `workshop-sidebar-reflow` / `public-production` 三套 e2e 通过;独立审查(含复杂度审计)无 critical finding (covers: S2, S3)
