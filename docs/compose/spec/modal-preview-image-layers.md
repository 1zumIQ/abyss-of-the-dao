---
feature: modal-preview-image-layers
status: in-progress
updated: 2026-09-09
branch: codex/unified-game-versions
---

# Modal 大图预览图片层

## Report

## [S1] Problem

人物 Modal 第一张图片可正常查看大图，切换立绘序号或变体后，大图可能偏移、留白或无法在可见图片位置正常缩放。全屏预览必须兼容 Wiki 渐进图片 renderer 同时返回缩略图和原图的加载阶段。

## [S2] Design

- 在 Catalog 共享 ModalMedia 的预览舞台统一叠放图片层，限制舞台在视口内，并保持每层居中；原图加载前后不因兄弟图片参与排版而移动。
- 复用已有渐进加载、图片选择、缩放、拖动、关闭和焦点恢复状态；全屏图片手势合并为 Pointer Events，避免一次触摸被兼容 mouse 事件再次处理，指针捕获及取消负责拖动结束。Wiki 人物及 Lore（含嵌入入口）和 Workshop 人物及 Worldbook 共用布局；单 img renderer 保持正常。
- 浏览器回归覆盖移动与桌面、首次打开及序号/变体切换、原图延迟与加载完成、缩放和关闭重开。断言可见几何与交互结果，不以 CSS 值或内部实现名作为行为契约。

## [S3] Out of Scope

不改变图片资产、持久化协议、路由、发布配置或选择语义；不新增图片框架、状态机、组件层级或依赖。

## Tasks

- [ ] T1: 浏览器复现并补回归 — acceptance: 原图延迟时切换立绘再打开大图，测试能捕获可见图片偏离视口中心 (covers: S2)
- [ ] T2: 统一共享舞台图片层布局 — acceptance: 渐进加载与单图 renderer 均在同一视口舞台居中，加载前后稳定，缩放关闭正常 (covers: S2; depends: T1)
- [ ] T3: 定向验证及独立审查 — acceptance: 回归、相关组件测试、静态检查通过，审查单独确认复杂度合理并记录覆盖限制 (covers: S2; depends: T2)
