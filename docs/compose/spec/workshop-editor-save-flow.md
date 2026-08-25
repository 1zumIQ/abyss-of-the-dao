---
feature: workshop-editor-save-flow
status: delivered
updated: 2026-08-25
branch: dev-cf
commits: 8f03b868a8fe997919321ac9fba039382ce9f636..55e246bd883273d99e84cf5f5206153dcd415256
---

# Workshop 编辑器保存流程

## Report

**What was built** — Workshop Draft 的基本信息、关系、entry 内容与顺序、README、CSS 内容与顺序
现在共享一个 `10_000ms` trailing debounce。手动保存、结构操作、受保护导航和卸载兜底仍然立即
flush，不等待自动保存计时器。

`DraftEditorProvider` 现在拥有保存全部 pending/error/in-flight section 的单一操作。dirty 保存状态
本身就是“立即保存更改”按钮，error 继续在原位重试；平板 select、移动菜单、桌面链接与浏览器历史
都在保存成功后才导航，普通失败或 revision conflict 会保留本地输入并停留在当前分区。

**Verification** —

- `pnpm exec vitest run src/modules/authoring/ui/editor src/modules/authoring/ui/state` — PASS，28 个文件、173 项测试。
- `pnpm --filter @daoyuan/workshop typecheck` — PASS。
- `pnpm --filter @daoyuan/workshop lint` — PASS；补充验收测试另经 focused ESLint 与提交钩子全量 lint 验证。
- `pnpm validate:module-boundaries` — PASS，3458 个生产源文件。
- `pnpm --filter @daoyuan/workshop test:e2e:navigation` — PASS，Chromium 5/5。
- `pnpm --filter @daoyuan/workshop build:cloudflare` — PASS；只有既有的大 chunk 提示。
- 两次提交钩子 affected gate — PASS：实现提交 24/24 tasks、104 项 affected tests；补充测试提交 23/23 tasks、12 项 affected tests。
- 独立 reviewer 审查 `8f03b868a8fe997919321ac9fba039382ce9f636..55e246bd883273d99e84cf5f5206153dcd415256` — spec compliance、correctness、codebase consistency 均无未解决 Critical finding。

**Journey log** —

- 自动保存延迟原本分散为 800ms、900ms、1100ms，并有一条 CSS 顺序私有计时器；收敛产品级常量即可覆盖完整写入面，无需改变 API、数据库或 coordinator。
- 桌面链接与历史遍历已经受保护，真正绕过 owner 的是平板 select 与移动菜单；两者改为复用现有 protected-navigation，而不是新增导航状态机。
- 手动保存复用同一 pending-section 选择与 coordinator FIFO；ordinary error 会继续尝试其它 pending section，并在同一状态位置重试。
- 首轮独立审查发现 CSS 独立 scheduler 和 ordinary-error 用户旅程缺少直接验收证据；补充最窄行为测试后复审关闭，两处都没有演变成生产代码特例。

## [S1] Problem

Workshop 草稿编辑器的自动保存延迟分散为 `800ms`、`900ms` 与 `1100ms`。短防抖会让停顿频繁的
编辑产生较多完整 Draft materialize/hash 事务，且没有一个产品级常量阻止不同分区继续漂移。

桌面侧栏链接和浏览器历史导航会先保存再跳转，但平板分区下拉框与移动端分区菜单直接调用
`router.push`，先卸载当前编辑分区，再依赖卸载 cleanup 在后台保存。共享 coordinator 通常能够保留
本地值，但保存失败时作者已经离开原分区，行为与其它导航入口不一致。保存状态只在失败或冲突时
可点击，作者不能在十秒等待期内主动确认持久化。

## [S2] Design

### [S2.1] 单一十秒自动保存防抖

- 所有 Workshop Draft 普通自动保存使用同一个 `10_000ms` trailing debounce 常量；基本信息、关系、
  单个 entry、entry 顺序、README、单个 CSS 与 CSS 顺序不保留调用点覆盖值或私有延迟常量。
- 十秒只约束无交互的自动保存。手动保存、分区导航、离开编辑器、结构 mutation 前置 flush 和组件
  卸载兜底继续立即保存，不等待计时器。
- 搜索输入、ValidationRun polling、复制反馈及其它非 Draft 持久化计时器不属于自动保存，不随本次
  调整。

### [S2.2] 保存状态拥有手动保存

- `DraftEditorProvider` 提供一个保存全部 pending section 的操作，按现有全局 revision FIFO 顺序复用
  coordinator `flush`；它不建立第二套保存 API、队列或状态机。导航保护与手动保存共同复用该操作。
- 保存状态为 dirty 时，当前状态文字本身成为可点击按钮，并提供明确的“立即保存更改”可访问名称；
  点击后立即保存所有未确认分区。error 状态继续通过同一位置重试全部未确认分区，conflict 状态继续
  打开现有重新载入确认框。
- clean、saving 与 reconciling 状态保持非交互状态反馈；不新增工具栏按钮、图标、菜单项、弹窗或
  额外布局。桌面、平板与移动端现有 `AutosaveStatus` 实例共享同一行为。

### [S2.3] 所有编辑分区先保存再导航

- 桌面链接、平板 select、移动端菜单、返回创作中心和浏览器历史导航统一使用
  `DraftEditorProvider` 的 protected-navigation owner。存在 dirty、saving 或 reconciling section 时，
  导航停留在当前目的地来源，立即保存全部 pending section，成功后才 prefetch/push 或重放原目标。
- 保存失败或 revision conflict 时不得调用目标导航；本地输入和现有错误/冲突恢复入口保持可见。
  重复导航继续由现有 `navigationPending` fence 合并或拒绝，不产生并行 mutation。
- 分区程序化导航不再依赖组件卸载 flush 作为正常路径；卸载 flush 仍保留为防御性兜底。

### [S2.4] 验证边界

- 计时测试以可见保存结果证明最后一次修改后不足十秒不写、满十秒只保存最新值，不断言计时器内部
  实现。
- 交互测试证明 dirty 状态可在原位置手动保存全部 pending section，并在完成后恢复“已保存”；不对
  内部调用次数或私有 DOM 结构做无业务意义断言。
- 平板 select 与移动菜单分别覆盖 delayed save：服务端确认前不导航，成功后进入精确目标，失败或
  冲突时留在原处。既有桌面链接与历史导航测试继续覆盖相同 owner 的其它入口。

## [S3] Out of Scope

- 不改变 Draft API、数据库 schema、base + slices、完整 materialize/hash、revision CAS、quota、冲突
  或不确定响应协调语义。
- 不新增离线草稿、localStorage、Service Worker、`sendBeacon`、实时协作或跨标签页自动合并。
- 不改变搜索、校验轮询、上传、复制反馈等非自动保存 debounce，也不重新设计编辑器 chrome 或保存
  状态视觉。
- 不部署、不 push，不写 Preview/Production 数据，也不执行数据库、R2 或 Registry 远端操作。

## Tasks

- [x] T1: 建立十秒 trailing debounce 与全部自动保存入口的失败回归 — acceptance: 最后一次修改后 `9999ms` 不持久化、`10000ms` 保存最新值，entry/CSS 排序与所有 `useAutosave` 消费者没有其它保存延迟 (covers: S2.1, S2.4)
- [x] T2: 让保存状态复用 provider pending-save owner 执行手动保存 — acceptance: dirty 状态原位可点击且立即保存全部 pending section，成功回到已保存，error/conflict 恢复语义不退化且没有新增 UI (covers: S2.2, S2.4; depends: T1)
- [x] T3: 收敛平板与移动端分区导航到现有 protected-navigation owner — acceptance: 两种程序化分区导航都在 pending 保存成功前不 prefetch/push，失败或冲突不跳转，桌面链接、历史与卸载兜底保持不变 (covers: S2.3, S2.4; depends: T2)
- [x] T4: 完成定向与工作区验证 — acceptance: 相关 UI/state tests、Workshop typecheck/lint、module boundaries 与适用 build gate 全部通过，或失败有可复现的明确分类 (covers: S2.4; depends: T1, T2, T3)
- [x] T5: 完成独立审查与交付记录 — acceptance: reviewer 对 spec compliance、correctness 与 codebase consistency 无未解决 critical finding，spec 记录 reviewed range、验证与关键 journey evidence (covers: S1, S2; depends: T4)
