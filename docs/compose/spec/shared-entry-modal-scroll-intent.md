---
feature: shared-entry-modal-scroll-intent
status: in-progress
updated: 2026-08-31
branch: dev-cf
commits:
---

# 共享 Entry Modal 滚动意图

## Report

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

- [ ] T1: 为共享 cover 添加“到顶不展开、顶部新输入才展开”的失败回归测试 — acceptance: 正文中部开始的滚轮/触摸跨顶以及无意图的顶部 `scroll` 都保持紧凑态，而从顶部开始的后续输入仍展开封面 (covers: S2)
- [ ] T2: 收敛共享滚动边界判定并保留既有交互 — acceptance: Wiki lore 与 Workshop image-bearing entry 通过同一个 `ModalEntryLayout` owner 获得修复，既有 focused tests、类型检查和 lint 通过 (covers: S2; depends: T1)
- [ ] T3: 验证 Wiki/Workshop 消费路径与渲染行为 — acceptance: Wiki lore 可滚到正文底部且不回顶展开，Wiki character 与 Workshop worldbook/character 的共享路径无 app-local 旁路，相关 app tests 与可执行的浏览器检查通过 (covers: S2; depends: T2)
