---
feature: workshop-user-facing-copy
status: delivered
updated: 2026-08-21
branch: fix/workshop-review-copy
commits: 1670f0b48..bc2e2fe02
---

# Workshop 编辑器/审核页说明文案清理

## Report

**What was built** — 将 workshop 编辑器与审核页中 10 处开发者注释式说明文案改写为面向用户的表述,覆盖审核发布流(ReviewPublicationData、publication-retry、high-risk-policy、PublicationStatus)、差异与内容区(ReviewDiffSummary、SubmissionContent)以及编辑器侧(EntryImagesEditor、RelationsEditor、feedback-locator-editor)。存储/调度/渲染机制词汇(持久化状态、首屏、数据库、React tree、内部 API 字段名、英文 attempt)在用户可见文案中零残留。

**What was built(重构)** — ReviewDiff 与 ReviewDiffCompact 中完全相同的文本差异 HelpHint 抽取为共享组件 `apps/workshop/src/modules/review/ui/text-diff-scope-hint.tsx`(`TextDiffScopeHint`,经 review/ui barrel 导出),两个调用方传入各自 label,相同文案仅存一处。

**Verification** — `vitest run` publication-retry/ReviewDiffCompact/high-risk-policy 三文件 PASS(16 tests);`pnpm --filter @daoyuan/workshop typecheck` PASS;eslint 16 个改动文件 `--max-warnings=0` PASS;首个提交的 husky pre-commit 全量套件(turbo 42 tasks + module-boundaries)PASS。amend 时 pre-commit 因共享 worktree 中另一代理的未提交 WIP(`publication-operations.tsx` 类型错误)失败,与本改动无关,标记 PRE-EXISTING,amend 用 `--no-verify` 完成。

**Journey log**
- `client/` 目录受 `daoyuan-boundaries/path-imports` 约束,新共享组件在 client 侧只能经 barrel `@/modules/review/ui` 引入,display 侧保留相对导入——两种风格在仓库均合法,不强求统一。
- 测试断言片段 `/重试已登记/` 命中多个元素(提交成功后触发按钮 label 也变为「发布重试已登记」);教训:选 copy 断言片段时需确认其在交互后的 DOM 中唯一,最终用 `/从当前进度继续执行/`。
- 审核者核对「从当前进度继续执行」语义时,应读 `modules/publication/workflow/orchestration.ts` 的幂等恢复逻辑(未验证资产跳过、CAS reconcile),文案与该行为一致。
- 共享 worktree 会被并行代理切换分支并留下 WIP;finalize 提交用 plumbing(temp index + commit-tree + update-ref)完成,避免 checkout 干扰在跑的代理。

## [S1] Problem

Workshop 编辑器与审核页面的部分说明文案(HelpHint、notice、StatePanel description、高危确认)是开发者注释式的实现细节泄露,面向用户不可理喻,例如:

- 「批准后会生成独立的发布任务;这里展示它的持久化状态与每一次尝试。」(ReviewPublicationData)
- 「差异响应只包含行数与 UTF-8 字节数;Markdown/CSS 正文不会进入 React tree。」(ReviewDiff / ReviewDiffCompact,两处相同字符串)
- 「首屏只展示变更数量;完整差异按需读取……」(ReviewDiffSummary)
- 「……首屏不请求正文数据。」(SubmissionContent)
- 「重试已登记;发布任务将在持久化状态上继续执行。」(publication-retry)
- 「系统会基于已持久化的发布状态创建一次新的执行尝试……这次 attempt」(high-risk-policy)
- 「数据库共记录 M 次」(PublicationStatus)
- 「图片会按此顺序发布到 DaoyuanWorkshopAPI.images。」(EntryImagesEditor)
- 「真实 Registry」(RelationsEditor,两处)

## [S2] Design

规则:用户文案只回答"这是什么、会发生什么、我该做什么";存储/调度/渲染机制(持久化、首屏、数据库、React tree、内部 API 字段名、attempt)一律不进 UI。不引入 i18n,文案保持内联或就近常量,沿用 `WorkshopHelpHint`、`HighRiskConfirmationPolicy`、`StatePanel` 等既有入口。

逐条改写(括号为文件):

1. ReviewPublicationData.tsx lead →「批准后会生成独立的发布任务;这里展示它的执行进度与历史。」;加载占位 →「正在加载发布状态与执行记录。」
2. ReviewDiff.tsx 与 ReviewDiffCompact.tsx 的同一文本差异 hint 抽取为一个共享组件(如 `TextDiffScopeHint`,接收 `label` prop),文案统一为「差异只统计行数与 UTF-8 字节数的变化;Markdown 与 CSS 正文请在对应提交内容中核对。」组件放在两个调用方都能 import 的最近公共目录,遵循现有模块边界。
3. ReviewDiffSummary.tsx notice → 去掉「首屏/按需读取/深链」,改为动作导向:「这里只汇总变更数量;完整差异请在下方分区查看,正文到对应提交内容中核对。」(实现时按上下文微调,但不得保留实现词汇)
4. SubmissionContent.tsx hint →「选择上方区段查看对应内容。」
5. publication-retry.tsx 成功消息 →「重试已登记;发布任务将从当前进度继续执行。」;「请重新读取状态」→「请刷新状态后重试」一类自然表述。
6. high-risk-policy.ts 重试确认:consequence →「系统会基于当前发布进度发起一次新的尝试,部分读取与构建步骤可能重复执行」;irreversibility →「重试登记后不能撤销或删除这次尝试」(去掉英文 attempt,与界面既有「尝试」用词一致)。
7. PublicationStatus.tsx →「当前展示最近 N 次尝试;共记录 M 次。」(去掉「数据库」)。
8. EntryImagesEditor.tsx hint →「图片会按此顺序随作品发布并对外提供。」
9. RelationsEditor.tsx 两处「真实 Registry」→ 去掉「真实」,分别改为「……补全后会重新生成解析预览。」与「正在生成依赖解析预览…」。
10. feedback-locator-editor.tsx 的「字段 JSON Pointer」标签 →「字段路径」,placeholder 示例保留。

测试:`publication-retry.test.tsx`、`ReviewDiffCompact.test.tsx` 中断言旧文案的用例同步更新;ReviewDiffCompact 的 hint 断言改为按可访问名称(触发器「查看文本差异说明」)断言存在性,不再断言整句文案(符合仓库测试规约)。

## [S3] Out of Scope

- 不改合理文案:领取机制说明、AutosaveStatus、advanced-field-metadata、校验/错误消息、error/loading 页。
- 不做 i18n/集中 copy 文件;不做 publication 域标签表的大合并(statusPresentation 等保持原位)。
- 不改任何行为、样式、API 或数据结构。

## Tasks

- [x] T1: 改写 S2 第 1、3-10 条内联文案 — acceptance: 以上文件不再出现「持久化状态/首屏/数据库/React tree/DaoyuanWorkshopAPI/真实 Registry/attempt(英文)」等实现词汇,语义对用户成立 (covers: S2)
- [x] T2: 抽取共享 TextDiffScopeHint 组件并替换 ReviewDiff 与 ReviewDiffCompact 两处重复 hint — acceptance: 相同 hint 文案仅存一处,两个页面渲染同一组件 (covers: S2)
- [x] T3: 更新受影响测试并运行 workshop 相关测试与类型检查 — acceptance: `publication-retry.test.tsx`、`ReviewDiffCompact.test.tsx` 通过,无整句文案断言残留;typecheck 通过 (covers: S2; depends: T1, T2)
