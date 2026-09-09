---
feature: modal-preview-image-layers
status: delivered
updated: 2026-09-09
branch: codex/unified-game-versions
commits: 16f9f6ee5..73e614076ff99e9dff7fb54d968d9908dee251d8
---

# Modal 大图预览图片层

## Report

**What was built** — 在 Catalog 共享全屏预览舞台将渐进图片的缩略图与原图叠放在同一个可收缩网格单元，修复切换立绘序号/变体后，原图未加载时可见图片偏离中心、透明原图与触摸位置分离的问题。Wiki 人物与 Lore（含嵌入）共用此修复；Workshop 人物与 Worldbook 的单图 renderer 保持兼容。

全屏图片的 mouse/touch 两套手势合并为 Pointer Events，复用既有缩放、平移和选择状态，消除轻触后兼容 mouse 事件再次切换缩放的问题。指针捕获及取消沿用同一个拖动记录，没有新增依赖、状态机或组件层级。独立审查对规格符合性、正确性、代码库一致性及复杂度均判定通过。

**Verification**

- 修复前新增移动/桌面浏览器回归 2/2 在第二张原图延迟期间的居中断言失败；仅修布局后触摸缩放断言失败，事件观测确认触摸后浏览器补发 mouse 事件；统一手势后通过。
- `pnpm --filter @daoyuan/catalog test:unit src/modal`：36/36 PASS。
- `pnpm --filter @daoyuan/wiki test:unit src/modules/catalog/modal/character/ModalPortraitMedia.test.tsx src/modules/catalog/modal/character/CharacterDetailContent.test.tsx src/modules/catalog/modal/lore/LoreModalShell.test.tsx`：39/39 PASS。
- `pnpm --filter @daoyuan/workshop test:unit src/modules/registry/ui/client/WorkshopModalContent.test.tsx src/modules/registry/ui/client/ConsumerReleaseEntryModal.test.tsx`：12/12 PASS。
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:3010 pnpm test:e2e e2e/modal-portrait-switch.spec.ts --workers=1`：最终完整运行 7/8 PASS，两项新增回归均通过；既有 constrained-CPU 测试在其它工作树高负载构建时为 53.5ms（阈值 50ms）。竞争构建退出后，追加相同命令的 `--grep 'constrained CPU'` 原样复测 1/1 PASS，未放宽阈值。
- 浏览器验证：Chromium，390×844 的 CDP 触摸与 1280×900 的鼠标；实际 Wiki Cloudflare 工作树服务，首次预览、切换第二张、延迟原图、原图完成、放大/缩小、鼠标平移、variant 切换、关闭重开及焦点恢复通过，新回归没有 pageerror；已目视核对两种尺寸的 pending/loaded 截图。Browser plugin not available，使用仓库 Playwright 流程。临时服务与调试端口调整均已清理。
- `pnpm check`：56/56 tasks PASS；Workshop 全量 4535/4535 PASS，Wiki 全量 1674 PASS + 34 环境跳过。早期失败的管理权限测试属于既有固定日期令牌过期问题，用户确认另一分支已有修复后复用 `5b1bc4c10` 为前置提交 `16f9f6ee5`，没有重复修复认证逻辑。
- `pnpm build:cloudflare` 与 `pnpm build:vercel`：各 5/5 tasks PASS，进程终态成功；`git diff --check` PASS；实现提交的 `pnpm check:affected` 钩子 44/44 tasks PASS。
- 独立审查范围 `16f9f6ee5..73e614076ff99e9dff7fb54d968d9908dee251d8`，无阻塞缺陷或复杂度整改项。没有逐入口新增 Lore/Workshop 浏览器矩阵，复用关系通过源码、组件测试及已加载单层的浏览器结果验证；未在真实 iOS Safari、Android WebView 或其它浏览器运行。加载前后保证中心稳定，缩略图和原图仍按已有固有尺寸显示，不能理解为宽高完全不变。

**Journey log**

- 第一张缓存原图通常隐藏了缺陷；延迟后续原图才能稳定暴露渐进 renderer 的兄弟图片被分到不同 Grid 行。
- 修复几何后继续真实触摸验证，发现并消除 touch 与兼容 mouse 双重缩放；合并输入事件比添加屏蔽计时器或第二状态更简单。
- 桌面平移几何断言需要先等待缩放动画结束，避免把缩放中的边界变化误判为平移失败；CPU 预算需区分真实回归与其它工作树的竞争负载。

## [S1] Problem

人物 Modal 第一张图片可正常查看大图，切换立绘序号或变体后，大图可能偏移、留白或无法在可见图片位置正常缩放。全屏预览必须兼容 Wiki 渐进图片 renderer 同时返回缩略图和原图的加载阶段。

## [S2] Design

- 在 Catalog 共享 ModalMedia 的预览舞台统一叠放图片层，限制舞台在视口内，并保持每层居中；原图加载前后不因兄弟图片参与排版而移动。
- 复用已有渐进加载、图片选择、缩放、拖动、关闭和焦点恢复状态；全屏图片手势合并为 Pointer Events，避免一次触摸被兼容 mouse 事件再次处理，指针捕获及取消负责拖动结束。Wiki 人物及 Lore（含嵌入入口）和 Workshop 人物及 Worldbook 共用布局；单 img renderer 保持正常。
- 浏览器回归覆盖移动与桌面、首次打开及序号/变体切换、原图延迟与加载完成、缩放和关闭重开。断言可见几何与交互结果，不以 CSS 值或内部实现名作为行为契约。

## [S3] Out of Scope

不改变图片资产、持久化协议、路由、发布配置或选择语义；不新增图片框架、状态机、组件层级或依赖。

## Tasks

- [x] T1: 浏览器复现并补回归 — acceptance: 原图延迟时切换立绘再打开大图，测试能捕获可见图片偏离视口中心 (covers: S2)
- [x] T2: 统一共享舞台图片层布局 — acceptance: 渐进加载与单图 renderer 均在同一视口舞台居中，加载前后中心稳定，缩放关闭正常 (covers: S2; depends: T1)
- [x] T3: 定向验证及独立审查 — acceptance: 回归、相关组件测试、静态检查通过，审查单独确认复杂度合理并记录覆盖限制 (covers: S2; depends: T2)
