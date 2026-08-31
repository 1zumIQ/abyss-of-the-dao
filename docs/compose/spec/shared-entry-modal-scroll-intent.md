---
feature: shared-entry-modal-scroll-intent
status: delivered
updated: 2026-08-31
branch: dev-cf
commits: 70224c434a6f7bb05456eb9735a615b15155b6b5..60b5261dbc2a9ffb14ec5d2b5a7470523b3d8ccd
---

# 共享 Entry Modal 滚动意图

## Report

### What shipped

- 将紧凑阅读态的封面恢复判定收敛到共享 `useModalVerticalCover`：普通滚动、锚点和布局校正到顶
  不再展开封面，触摸必须从顶部开始新的 pull。
- 将连续 wheel 输入建模为带方向的短 burst；单调惯性滚动或方向反转从正文中部回顶时都保持正文，
  只有 idle 后从顶部开始的新负向输入才恢复封面。
- Wiki lore/character 与 Workshop worldbook/character 继续复用唯一共享 owner，没有 app-local 分支、
  新 provider、React 手势状态或第二套 modal 生命周期。

### Verification

- PASS — 共享回归分别在旧实现、单事件 wheel 修复和无方向 burst 修复上稳定暴露预期缺口；最终
  Catalog focused 15/15，Catalog 全量 42 files / 258 tests，typecheck 与 lint 通过。
- PASS — Wiki character + lore focused 2 files / 91 tests；Workshop modal focused 1 file / 5 tests。
- PASS — 最终 pre-commit `check:affected` 40/40 tasks；Workshop 524 files / 4098 tests。
- PASS — 390x844 Chromium 原生触摸：正文可滚到底，从正文中部回到顶部仍保持正文，顶部开始的
  下一次 pull 才展开。
- PASS — Chromium 原生 wheel：58ms 单调负向 burst 从中部跨顶后尾随事件保持正文；108ms 内
  `0 -> 120 -> 0` 的方向反转与尾随事件也保持正文；idle 180ms 后的新顶部输入才展开。
- PASS — in-app Browser：Wiki lore 可到 `scrollTop 834.5 / max 835`，一次大幅回滚到顶部仍保持
  正文，页面 console warning/error 为空。
- PRE-EXISTING/FLAKY — 一次中间 pre-commit 在 `ConsumerReleaseShowcase` teardown 捕获既有
  `act(...)` warning；该文件隔离重跑 12/12，未改无关代码，随后普通 hook 与最终 hook 均全量通过。
- PASS — 独立审查最终无 findings；规格、正确性、共享所有权和复杂度均通过，确认没有过度设计。

### Journey log

1. 首个失败测试证明根因是把“位置到顶”误当成“用户要求展开”，而不是 Markdown 渲染或图片预览。
2. 原生触摸验证关闭了长 pull 跨顶路径；独立审查随后发现 wheel 是连续事件流，单事件修复不足。
3. 多事件回归与 Chromium wheel 验证建立 120ms idle 边界；复审进一步发现同一 burst 的方向反转
   必须重新采样输入起点。
4. 最终实现只保留一个带方向/起点的 wheel ref 和一个 idle timer，模式、条目、viewport 与卸载沿用
   现有生命周期统一清理。
5. Workshop 无需独立 workaround：共享消费路径、focused tests 与完整 affected gate 共同证明覆盖。

## [S1] Problem

带图片的 Wiki lore 与 Workshop entry 共用 `ModalEntryLayout` 和
`useModalVerticalCover`。正文进入紧凑阅读态后，当前 hook 只要观察到正文滚动容器到达顶部，
就立即切回封面展开态；一次从正文中部开始、跨过顶部的长触摸或滚轮输入也会在同一输入内触发
展开。滚动位置可能由原生滚动、Markdown 片段锚点、异步内容布局或浏览器校正产生，因此“位置在
顶部”并不等于用户明确要求展开大图。这会把正常阅读/锚点滚动误判成封面展开意图，并把正文
滚动位置重置到顶部。

Wiki lore 图片和 Workshop worldbook 都使用顶部媒体布局；Workshop character 与 Wiki character
在移动端也进入同一 cover 生命周期，因此缺陷属于共享 owner，不应分别在各个 modal 内修补。

## [S2] Design

- 紧凑阅读态只在用户从已经位于正文顶部的边界继续向下拉动或向上滚轮输入时展开封面；到达顶部
  的普通 `scroll` 事件本身不得改变 modal phase。
- 一次从正文中部开始的长输入即使跨过顶部，也只负责把正文滚到顶部；必须在顶部发起下一次明确
  的反向输入才展开封面。触摸判断复用现有 gesture ref，并记录输入起点的 `scrollTop`，不新增状态机、
  provider 或 app 侧分支。
- 展开态到紧凑态的渐进滚动、summary anchor、transition guard、水平切图让行、reduced-motion、
  焦点与可访问性行为保持不变。Wiki 与 Workshop 继续消费唯一共享实现。

## [S3] Out of Scope

- 不改变图片预览、切图、Markdown 渲染/片段 ID、modal 视觉、动画时长、路由或持久化契约。
- 不重做 `ModalEntryLayout`、不引入第二套手势/滚动状态，也不为 Wiki 或 Workshop 添加专用 workaround。

## Tasks

- [x] T1: 为共享 cover 添加“到顶不展开、顶部新输入才展开”的失败回归测试 — acceptance: 正文中部开始的滚轮/触摸跨顶以及无意图的顶部 `scroll` 都保持紧凑态，而从顶部开始的后续输入仍展开封面 (covers: S2)
- [x] T2: 收敛共享滚动边界判定并保留既有交互 — acceptance: Wiki lore 与 Workshop image-bearing entry 通过同一个 `ModalEntryLayout` owner 获得修复，既有 focused tests、类型检查和 lint 通过 (covers: S2; depends: T1)
- [x] T3: 验证 Wiki/Workshop 消费路径与渲染行为 — acceptance: Wiki lore 可滚到正文底部且不回顶展开，Wiki character 与 Workshop worldbook/character 的共享路径无 app-local 旁路，相关 app tests 与可执行的浏览器检查通过 (covers: S2; depends: T2)
