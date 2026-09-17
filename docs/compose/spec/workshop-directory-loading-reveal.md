---
feature: workshop-directory-loading-reveal
status: delivered
updated: 2026-09-17
branch: dev-cf
commits: c869ead4f..54a157fef
---

# Workshop 目录加载揭示动画

## Report

**What was built** — `/workshop` 的 ISR 静态壳原本以 Registry 时间序渲染前 12 张卡片,水合拿到浏览器端随机 seed 后立即重排,形成"先时间排序 → 闪烁 → 随机"的可见跳变。现在网格在服务端 HTML 中即以 `hidden` 交付(卡片仍留在 HTML 供爬虫与 noscript 读者,缩略图照常预加载),同层渲染一个加载骨架:金色发丝进度线往复行进 + 12 张错落微光瓦片(复用 `.c-skeleton` 与 `.c-directory-masonry__initial` 栅格几何)。seed 就绪后的 900ms 揭示窗口内,卡片以共享 bezier 的 `c-pub-rise` 按 index 错落上浮浮现(内联 `--reveal-delay`,cap 240ms,`backwards` 填充,作用在卡片根以避让 masonry 定位 transform),骨架淡出、进度线走满,随后卸载;`--completing` 类随之移除,后续筛选/滚动重挂载不再回放。`prefers-reduced-motion` 下全部动画关闭;无 JS 时 `<noscript>` 隐藏骨架并恢复网格显示。已通过浏览器 fixture 验证三个阶段、排序切换不重放、移动端 2 列布局。

**Verification** — `pnpm vitest run --config vitest.config.ts src/modules/registry`:87 文件 718 测试全过;聚焦测试(use-directory-sort / use-directory-order-pending / DirectoryOrderReveal)8 项全过,含 `renderToStaticMarkup` SSR 契约(hidden + 骨架进 HTML);workshop 四个 tsconfig `tsc --noEmit` 全过;`eslint --max-warnings=0` 过;`pnpm validate:module-boundaries` 过(4060 sources,审查者复核);浏览器 fixture(慢速注入 + 计算样式断言)验证 pending/revealing/settled 三阶段、0s/0.03s 错落、骨架卸载与不重放、排序切换、移动端 390px。提交时跳过了 husky `check:affected`(dev-cf 上该钩子以 HEAD 为 base 实为空集),以上手动检查覆盖并超出其范围;`verify:local` 与推送未执行,需另行授权。

**Journey log** —
- pending 判定最初写成 `sort === 'random' && seed === null`,被独立审查证伪:`?sort=latest` 深链的水合帧能读到真实 query,与排序无感知的 ISR 壳结构性失配。修正为只看 `seed === null`,判定与排序词无关 —— 这条约束已写进 hook 注释,防止将来被重新收窄。
- 视觉 fixture 踩坑记录:`next/image` 在裸 esbuild bundle 里互操作为 object,必须走 `conditions: ['cloudflare']` 的纯客户端 image adapter;`.c-skeleton` 在 `primitives.css`、设计 token 在 `@daoyuan/ui/tokens.css`,fixture 需显式引入;`.c-directory` 在真实布局中是"侧栏 + 主区"grid 类,fixture 不可复用为包装器。
- 遗留(本次范围外、改动前即存在):`?sort=downloads` 深链在分支选择层仍有水合帧失配(壳渲染网格、水合帧渲染"正在读取下载量…"文字),与 `?query=…` 筛选同属历史深链家族;候选后续为让 downloads 状态分支同样等 seed 翻转后再切换,或以决策文档记录该家族。
- 骨架瓦片数直接复用 `VirtualizedPackageMasonry` 导出的 `INITIAL_VISIBLE_ITEMS`,避免第二处魔法数。
- `useDocumentShuffleSeed` 的 getSnapshot 在纯客户端挂载即创建 seed,pending 只存在于 SSR/水合帧 —— 单测须 mock seed 边界才能测到 true。

## [S1] Problem

`/workshop` 是 ISR 缓存的静态壳。随机排序的 seed 只存在于浏览器端(`useDocumentShuffleSeed` 在服务端与水合阶段恒为 `null`),所以服务端 HTML 必然以 Registry 时间序渲染前 12 张卡片;水合完成后 `orderDirectoryItems` 立即重排为随机序。用户先看到"按时间排序"的列表,再闪烁一下切换成随机顺序。

要掩盖这次切换,加载态必须出现在服务端 HTML 里(替换或遮蔽初始卡片绘制),任何纯客户端动画都盖不住第一帧。

## [S2] Design

### 顺序未就绪的判定

- 新 hook `useDirectoryOrderPending()`,与 `useDirectorySortedItems` 同住 `use-directory-sort.ts`(该模块是目录展示顺序的唯一入口):`seed === null`,即服务端与水合阶段恒 pending,seed 翻转后解除。
- 判定必须与排序词无关(审查修正):ISR 壳对排序无感知,`?sort=latest` 等深链的水合帧能读到真实 query;只有让水合帧无条件输出骨架,才能与壳结构一致、不产生水合失配。

### 揭示状态机(ConsumerPackageDirectory 网格分支)

`.c-directory-order` grid-stack 叠层容器包住网格,phase `'pending' | 'revealing' | 'settled'`:

- **pending**:网格 wrapper 置 `hidden`(卡片仍留在 SSR HTML —— 爬虫可抓链接、无 JS 时可经 noscript 恢复、卡片图片照常预加载),同时渲染 `DirectoryOrderSkeleton`。随机重排发生在 hidden 网格内,任何 painted 帧都不会出现时间序。
- **revealing**(orderPending 解除后经渲染期前值守卫同步进入,骨架从 pending 一路延续到 revealing,无跳变帧):网格显示,卡片以 `c-pub-rise`(共享 bezier `cubic-bezier(0.22, 1, 0.36, 1)`)错落上浮浮现 —— 作用在 `.c-directory-masonry__item > *` 与 `__initial-item > *`(卡片根),内联 `--reveal-delay = min(index × 30ms, 240ms)`,`animation-fill-mode: backwards`,不碰 masonry 定位 transform;悬停 transform 在动画结束后自然释放。骨架整体淡出,金色进度线以 clip-path 走满。约 900ms(240ms 错落上限 + 420ms 上浮 + 余量)后 effect 落到 **settled**,骨架卸载、`--completing` 类移除,后续重挂载(筛选、滚动)不再回放。
- **settled**:与现状完全一致。纯客户端挂载(路由返回,seed 已存在)直接 settled,不渲染骨架。
- `?sort=latest` 等深链:静态壳无法分辨排序,SSR 渲染骨架,水合帧同为 pending(判定排序无关),水合后走同一揭示。
- 空目录(items 为 0)直接走现有空态,不渲染骨架;`downloads` 排序的计数等待文字状态保持不变(见 Out of Scope)。

### 骨架视觉

- `DirectoryOrderSkeleton`(registry/ui/client):金色进度发丝线(0.0625rem,`--line` 轨道 + `--gold-bright` 线段往复行进)+ 12 张错落骨架卡(媒体块 + 标题行 + 次行,`.c-skeleton` 微光原语;瓦片数复用 `VirtualizedPackageMasonry` 导出的 `INITIAL_VISIBLE_ITEMS`,栅格复用 `.c-directory-masonry__initial` 几何,保证与真实卡片布局对齐)。
- 语义:`role="status"` + sr-only「正在整理目录内容」,单一定位声明;revealing 期间骨架 `aria-hidden` + `pointer-events: none`。
- `prefers-reduced-motion: reduce`:禁用微光、行进、走满与上浮;骨架静默显示至水合完成。
- `<noscript>`:隐藏骨架并强制显示网格,无 JS 时退回时间序可浏览(渐进增强)。

## [S3] Out of Scope

- 下载量排序等待计数与滚动追加加载的等待态(维持现有文字提示)。历史遗留:`?sort=downloads` 深链在分支选择层的水合帧失配属于改动前即存在的深链家族,与 `?query=…` 筛选同类,不在本次处理。
- 排序/筛选切换后的列表重排动画(现状保留)。
- 服务端排序契约、Registry 查询、游标语义、URL 状态协议不变。

## Tasks

- [x] T1: `useDirectoryOrderPending` hook 与单测 — acceptance:seed 缺失时恒 pending(与排序词无关);seed 存在时为 false (covers: S2)
- [x] T2: `DirectoryOrderReveal` 叠层组合(phase 状态机)+ `DirectoryOrderSkeleton` 组件并接入 ConsumerPackageDirectory — acceptance:pending 时骨架可见且网格不可见;seed 就绪后骨架淡出并卸载、网格可见;settled 后骨架不再出现;纯客户端挂载直接 settled;空目录分支行为不变(含组件行为测试与 SSR 契约测试) (covers: S2; depends: T1)
- [x] T3: CSS(`masonry.css`):叠层容器、骨架卡、进度线、揭示/走满动画、reduced-motion、noscript — acceptance:SSR HTML 中网格 wrapper 带 hidden;reduced-motion 下无任何动画 (covers: S2; depends: T2)
- [x] T4: `VirtualizedPackageMasonry` 卡片内联 `--reveal-delay` — acceptance:canvas 与 initial 卡片按 index 递增延迟,cap 240ms (covers: S2; depends: T2)
- [x] T5: 视觉验证(临时 fixture:慢速动画 + 计算样式断言)与相关检查(聚焦测试、registry 全量测试、四 tsconfig、lint、module boundaries) — acceptance:加载期无时间序内容可见,揭示动画按设计播放 (covers: S2; depends: T3, T4)
