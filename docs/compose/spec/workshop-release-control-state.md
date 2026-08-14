---
feature: workshop-release-control-state
status: delivered
updated: 2026-08-14
branch: dev-cf
commits: 9966eaebc..d5ca82c48
---

# Workshop Release Control State

## Report

**What was built** — 重构了 `c-release__main` 的状态管理 UI 逻辑，面板布局保持不动：

- `c-release-validation__controls` 成为校验/提交操作的状态区：校验状态徽标 + 常驻消息槽（`role="alert"`，预留一行高度）。操作结果通知改为 `{ tone: 'error' | 'success'; text }` 状态模型，成功消息（“已提交审核；当前草稿已冻结为只读。”）用 success 色调，失败/冲突消息用 error 色调；消息出现/消失不再推动下方 findings 区域。
- “开始校验 / 提交审核”按钮的禁用条件加入 `editor.draft.frozen`（随 release section 快照在提交后从服务器重载），提交审核后两个按钮立即禁用，不再可点击。
- `c-release-validation__findings` 仅在承载信息时渲染：有 findings 列表、有载入错误、还有分页，或校验报告已完成且无问题时显示“没有可展示的问题。”；首屏载入中不闪现空文案；无报告/排队/执行中/失败时不渲染，不占用文档流。

**Verification** —

- `npx vitest run --config vitest.config.ts`（workshop 全量单测）：458 文件 / 3502 用例全部通过，含新增组件回归 10 例（冻结初始禁用、提交后禁用、成功/失败通知色调、预留槽、findings 条件渲染、载入错误排除空文案）。
- `pnpm typecheck`（4 个 tsconfig）通过；`pnpm lint`（`--max-warnings=0`）通过；`pnpm build:cloudflare` 通过。
- 独立审查：无 critical 发现；按审查建议补齐 success 色调样式与错误色调、loadError 并存两个回归用例后复验通过。

**Journey log** —

- 提交后按钮仍可点击的根因是 `editor.permissions` 来自初始 RSC 载荷且从不刷新，而冻结信号其实已经随 release section 快照重载到位——修复只是让按钮检查 `editor.draft.frozen`，不需要引入新状态。
- 测试中把 `getEditorShell` 的 mock 返回形状误写成 adapter 的 `{ revision, value }`，导致 `loaded.draft` 为 undefined 触发协调器冲突并吞掉断言；实际该 API 返回原始 read model，adapter 内部才做包装。
- 空文案的条件必须同时排除载入错误与首屏载入中，否则会与错误行并存或闪现。

## [S1] Problem

`c-release__main` 的状态管理存在三处用户可见的问题:

1. **提交后按钮仍可点击**。草稿提交审核后（服务端冻结草稿），“开始校验 / 提交审核”两个按钮依然可点击。根因：按钮的 `disabled` 只检查静态权限（`editor.permissions` 来自初始 RSC 载荷，提交后不会刷新）与进行中标记；而冻结信号（`draft.frozen`）虽然会随 release section 快照在提交后从服务器重载，按钮却从未检查它。
2. **操作消息占用额外文档流**。“已提交审核；当前草稿已冻结为只读。”“服务器状态已经变化，请重新读取后再试。”等 `c-release-error` 以全宽行渲染在校验面板 body 内，出现与消失都会推动下方 findings 区域，造成桌面端布局跳动。
3. **空状态占用文档流**。`c-release-validation__findings` 容器与 `c-release-validation__empty` 文案在没有可展示信息时（未校验、排队、执行中、失败）依然渲染，占用空间与文档流。

## [S2] Design

面板布局（网格区域排列、断点、间距）保持不变，仅重构状态展示逻辑。

### 状态区（controls）

- `c-release-validation__controls` 成为校验/提交操作的状态区：既有校验状态徽标 + 新增预留消息槽。
- 消息槽位于两个按钮上方，恒定渲染并预留一行高度（`min-height` 一行），消息出现/消失不改变其余布局。
- 状态模型：`notice: { tone: 'error' | 'success'; text: string } | null`，替换原 `message: string | null`。成功消息（“已提交审核；当前草稿已冻结为只读。”）用 `--success` 色调；失败/冲突消息用 `--error` 色调。删除 package、创建下一版本的失败消息也沿用该槽位（保持单一通知状态）。
- 网格：移动端 `message` 行位于 meta 与 actions 之间；≥30rem 容器查询下 `message` 行置于首行并右对齐（两个按钮正上方）。
- 无障碍：消息槽常驻 `role="alert"`。

### 按钮禁用

- 两个按钮的 `disabled` 条件加入 `editor.draft.frozen`（release section 快照跟踪的冻结信号；服务端不变式：`workflowStatus !== 'draft'` ⇔ 草稿冻结）。派生单一 `releaseLocked = editor.draft.frozen || pending !== null` 供两个按钮共用。

### Findings 条件渲染

- `c-release-validation__findings` 仅在承载信息时渲染：
  - 有 findings 列表；
  - 有载入错误（`loadError`）；
  - 还有更多分页（`nextOffset !== null`）；
  - 校验报告已完成且无 findings（此时显示“没有可展示的问题。”；首屏仍在载入时——`loadingMore`——不显示，避免空文案闪现；`loadError` 并存时也不显示）。
- 其余情况（无校验报告、排队、执行中、校验失败）不渲染，不占用文档流。
- “报告已过期”提示与轮询失败提示仍留在 body（与 findings 上下文相关），位置不变。

## [S3] Out of Scope

- 不修改面板布局结构、断点、间距与既有文案。
- 不改变轮询、版本差异、驳回反馈、危险操作的数据流与展示位置。
- 不改变服务端行为、API 契约、权限语义。
- 不引入新的依赖或全局状态。

## Tasks

- [x] T1: controls 状态区重构（notice 状态 + 预留消息槽 + CSS 网格） — acceptance: 操作成功/失败消息显示在两个按钮上方的预留槽内，布局不跳动，成功与错误色调区分（covers: S2）
- [x] T2: 按钮禁用修复 — acceptance: 冻结草稿（初始已提交或提交成功后）两个按钮均禁用，操作进行中仍禁用（covers: S2）
- [x] T3: findings/empty 条件渲染 — acceptance: 无校验报告时 findings 区与空文案不渲染；报告完成且无问题时显示空文案；首屏载入中不闪现（covers: S2）
- [x] T4: 组件回归测试 — acceptance: jsdom 组件测试覆盖提交后按钮禁用、冻结初始禁用、findings 条件渲染与消息槽（covers: S2; depends: T1, T2, T3）
- [x] T5: 验证与文档定稿 — acceptance: workshop 单测/typecheck/lint 通过，feature 文档标记 delivered（covers: S2; depends: T4）
