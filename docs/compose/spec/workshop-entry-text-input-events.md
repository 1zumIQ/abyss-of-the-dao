---
feature: workshop-entry-text-input-events
status: delivered
updated: 2026-08-19
branch: preview-cf
commits: 573dddfc254e0d309ffcda39b1c724acde78ab5e..683b02d4f480dae186541202c3cd49abe45bab43
---

# Workshop Entry Text Input Events

## Report

- 真实 `user-event` 基线证明：修复前实体名称在仍处于输入焦点时就出现 touched 校验；浏览器事件追踪还证明 capture 更新会把原生刚写入的字符回写为旧值。
- Entries 的 touched 所有权已从 `input`/`change` capture 收敛到 `blur` capture；字段更新先进入既有 Draft controller，离开字段后才显示本地校验。
- 实体名称与图片 Theme、Tags、Comment 回归测试均改用逐键输入，并继续断言同一自动保存条目。
- Chromium 对当前工作树逐键输入得到角色名称 `勇敢妞妞验收`、Theme `night-test`、Comment `本地逐键验收`，随后恢复原可见值；保存请求被本地权限边界以 403 拒绝，没有写入草稿。
- 真实全选/删除序列还暴露了严格 schema 的等价重复问题；本地校验现在按字段指针与消息去重，避免重复提示和 React key 警告。
- 定向 33 个测试、变更文件 ESLint、Workshop typecheck 和 Cloudflare build 均通过。
- 提交钩子的全受影响工作区验证最终 42/42 任务通过，包括 Workshop 3,692 个 unit、8 个 workflow、15 个 Workers 测试，Wiki 1,579 个测试和生产模块边界检查。
- 独立 reviewer 未发现可操作问题或 critical/high 风险，并独立重跑 20 个直接受影响测试与 `git diff --check`。嵌套 Worldbook/Regex 字段在 `EntryWorkspace` 测试中仍由现有 mock 隔离，但它们共享同一已修复祖先边界，字段级与全套测试及真实浏览器输入路径均通过。

## [S1] Problem

Workshop 的 Entries 实体编辑器会丢弃真实键盘输入。浏览器已经把字符写入原生输入框后，实体编辑器
在 `input`/`change` 捕获阶段更新 touched 状态并提前重渲染；角色名称、图片 theme/comment、世界书
正文和 Regex 等受控字段随后被旧的条目快照回写，字段自己的 `onChange` 只能读到旧值。Basic 页面
没有这层捕获更新，因此相同的公共 Input/Textarea 组件可以正常编辑。

现有 Entries 测试使用 `fireEvent.change` 直接触发 change 路径，没有产生真实用户的
`keydown -> beforeinput -> input -> change` 序列，所以即使线上浏览器无法输入，测试仍然通过。

## [S2] Design

### [S2.1] touched 状态归属编辑完成边界

Entries 继续复用现有条目级 Draft controller、受控字段、自动保存和本地校验，不改公共
Input/Textarea，也不为实体图片或不同条目类型增加专用输入状态。

实体编辑器不再在 `input` 或 `change` 捕获阶段更新 React 状态。统一的父级字段触碰处理改到 blur
边界：只有带稳定字段 `id` 的后代编辑控件失去焦点时才把该字段加入 touched 集合。重复 blur 已记录
字段时复用现有 Set，不制造无意义重渲染。这样字段自己的 change 处理先把最新值写入 Draft
controller，离开字段后再显示本地校验提示，与 Basic 的验证时机保持一致。

### [S2.2] 真实用户输入回归契约

Entries 的组件测试使用 `@testing-library/user-event` 驱动至少一个普通受控字段和实体图片字段，覆盖
真实键盘输入、清空、逐字符输入、blur 以及可见值。测试必须先证明当前实现因捕获阶段回写而失败，
修复后证明：

- 角色/Worldbook 实体字段可以逐字符编辑并保留最新可见值；
- 图片 theme、tags 和 comment 的真实输入仍进入同一条目 controller 与自动保存；
- 字段 blur 后才进入 touched 校验展示，不会在键入阶段擦除值；
- Basic、顶部筛选/新建字段和既有排序、结构变更、自动保存行为不变。

测试断言用户可见值、校验语义和保存的最终条目，不断言 capture handler、内部 Set、私有组件结构或
精确事件调用次数。浏览器验证使用实际逐键输入，而不是 `fill` 或直接修改 DOM value。

### [S2.3] 保持单一输入与保存架构

修复留在 Entries 编辑器拥有 touched 校验的边界内。公共 Input/Textarea、Draft mutation
coordinator、API、数据 schema、URL、CSS 和发布协议保持不变；不把字段改为非受控输入，不增加延迟、
定时器、设备分支、兼容层或第二套保存路径。

## [S3] Out of Scope

- 不修改 Basic、Assets、README 等其他编辑分区的产品行为。
- 不改变实体图片、Worldbook、Character、Regex 或 Draft 的持久化契约。
- 不部署、不 push，不写 Preview/Production 数据，也不执行数据库、R2 或 Registry 操作。
- 不处理与本问题无关的视觉设计、字段文案或编辑器功能扩展。

## Tasks

- [x] T1: 用真实用户输入序列建立失败回归 — acceptance: 当前代码下测试因实体字段可见值被回写而失败，且失败原因与浏览器事件证据一致 (covers: S2.2)
- [x] T2: 把 Entries touched 所有权收敛到 blur 边界 — acceptance: 实体字段逐键输入保持最新值，blur 后仍显示本地校验，且不引入新的输入或保存状态层 (covers: S2.1, S2.3; depends: T1)
- [x] T3: 迁移代表性图片编辑测试到真实用户序列 — acceptance: theme、tags、comment 的可见编辑与最终自动保存条目由 user-event 证明 (covers: S2.2; depends: T2)
- [x] T4: 完成定向与工作区验证 — acceptance: Entries 测试、相关状态测试、typecheck、lint 和本地实际逐键浏览器复测全部通过，测试字符不写远端数据 (covers: S2.2, S2.3; depends: T2, T3)
