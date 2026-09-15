---
feature: workshop-editor-entry-recursion-defaults-and-warning
status: delivered
updated: 2026-09-15
branch: preview-cf
commits: e41d25292..5825ce259
---

# Workshop 草稿编辑器新建条目递归默认设置与非阻断检查

## Report

**What was built** — Workshop 草稿编辑器新建世界书与角色条目时，酒馆扩展字段 `exclude_recursion` 与 `prevent_recursion` 默认值从 `false` 改为 `true`（默认关闭递归激活），同步更新了高级字段元数据与 `ADVANCED_DEFAULT_VALUES` 的默认展示。新增编辑器专属规则 `entry.recursion_activation`（severity: warning），当条目放开任一递归开关时在编辑器本地问题区立即呈现「该条目开启了递归激活，请检查并确认。」，点击可聚焦对应控件；无 error 时提示区使用 warning 色调与「条目提示与检查」标题，并明确文案「提示项不阻断保存与提交」。该规则仅注册于 `editorEntryRuleset`，后端发布校验、导入校验与 script 安装校验完全不受影响。

**Verification** — 聚焦 vitest（4 个特性测试文件）PASS 74/74；workshop 全量单测 5075 个测试全部通过（585 文件）；workshop typecheck PASS；ESLint（--max-warnings=0）PASS；workflow 测试 9/9 PASS；独立子代理审查 Spec compliance / Correctness / Codebase consistency 三项均 PASS，无 critical 发现。分支基线问题（父提交 e41d25292 合并 'ui' into dev-cf 引入，与本 feature 无关）：`local-preview/domain/errors.ts` 与 `local-preview/client/workshop-preview-errors.ts` 中重复声明导致 typecheck 8 个错误及 49 个测试文件 transform 失败，已在 e3b04f1b1 中作为独立基线修复移除，修复后上述全量检查全部通过。

**Journey log**
- 2026-09-15：基线分支存在 local-preview 重复声明（合并 e41d25292 引入），全量单测 49 个文件 transform 失败、typecheck 报错；已核实存在于父提交，随后作为独立基线修复提交 e3b04f1b1 移除，全量检查恢复通过。
- 2026-09-15：审查 nit（未处理，不阻断）：后端 ruleset 隔离仅有实现层证据（跨模块测试断言会引入边界导入）；UI 聚焦路径仅实测 prevent-recursion 分支；`LocalEntryIssue.severity` 声明为可选而非必填。
- 2026-09-15：改默认值使旧条目在新默认值下计入 `advancedModifiedCount`（高级字段「已修改」计数），属预期副作用，与 warning 引导作者确认的意图自洽。

## [S1] Problem
1. 当作者在 Workshop 草稿编辑器中点击新建条目（世界书或角色）时，条目底层的酒馆扩展字段默认使用 `exclude_recursion: false` 与 `prevent_recursion: false`。在 SillyTavern 运行时中，这代表该条目默认开启了递归激活（既能被其他条目递归触发，也能在激活后继续递归扫描触发后续条目），容易引发提示词暴涨或递归死循环。
2. 用户希望条目默认关闭递归行为（即在酒馆中默认开启「不可递归」和「防止进一步递归」：`exclude_recursion: true` 与 `prevent_recursion: true`）。
3. 当条目开启了递归激活时，作者需要编辑器提供明确提示。编辑器现有的检查体系需要增加一个不阻断发布和保存的 warning（「该条目开启了递归激活，请检查并确认。」）。该规则仅作用于编辑器本身，不得影响后端发布校验或 script 集成安装校验。

## [S2] Design
### 1. 新建条目默认值调整
- 在 `apps/workshop/src/modules/authoring/domain/entry-mutations.ts` 的 `blankWorldbook` 中，将新条目的 `exclude_recursion` 与 `prevent_recursion` 初始值从 `false` 改为 `true`。
- 同步更新 `apps/workshop/src/modules/authoring/ui/editor/entries/advanced-field-metadata.ts` 中的元数据：
  - `excludeRecursion.defaultValue` 改为 `'开启'`；
  - `preventRecursion.defaultValue` 改为 `'开启'`。
- 同步更新 `apps/workshop/src/modules/authoring/ui/editor/entries/EntryFields.tsx` 中的 `ADVANCED_DEFAULT_VALUES`：
  - `excludeRecursion: true`；
  - `preventRecursion: true`。

### 2. 编辑器专属非阻断检查规则
- 在 `apps/workshop/src/modules/content/domain/entry-rules.ts` 中定义 `entryRecursionActivationRule`：
  - `ruleId: 'entry.recursion_activation'`，`target: 'entries'`；
  - 对世界书与角色条目，若 `extensions.exclude_recursion !== true || extensions.prevent_recursion !== true`，返回一条 finding：
    - `code: 'entry_recursion_activation_enabled'`；
    - `message: '该条目开启了递归激活，请检查并确认。'`；
    - `path: ['content', 'worldbook', 'extensions', extensions.prevent_recursion !== true ? 'prevent_recursion' : 'exclude_recursion']`。
- 将该规则注册到 `editorEntryRuleset`，`severity: 'warning'`。
- 该规则仅注册在 `editorEntryRuleset` 中，不注册到 `tavernJsonImportEntryRuleset`、后端 `activeWorkshopValidationRuleset` 或 script 的 `tavernInstallabilityRule` 中，保持完全隔离且不阻断发布。

### 3. 编辑器本地问题模型与提示呈现
- 在 `apps/workshop/src/modules/authoring/ui/editor/local-validation.ts` 中扩展 `LocalEntryIssue`，包含 `severity: 'error' | 'warning' | 'info'`，由 `ruleResult.severity` 驱动。
- 在 `apps/workshop/src/modules/authoring/ui/editor/entries/EntryEditor.tsx` 中：
  - `localIssues` 过滤时，对 `severity === 'warning'` 的建议型问题无需等待用户先点击并失焦高级字段控件（避免高级折叠面板中的警告永远无法被发现），使打开包含递归的条目时立即可见。
  - 当条目只存在 warning 时，`WorkshopNotice` 使用 `tone="warning"`，标题展示为「条目提示与检查」，引导文案明确区分建议与阻断错误。当存在 error 时，保持 `tone="error"` 与错误标题。
  - 点击链接依然精确定位并聚焦到对应的 `prevent-recursion` 或 `exclude-recursion` 控件。

## [S3] Out of Scope
- 后端发布校验（`activeWorkshopValidationRuleset`）保持原有规则，不拦截包含递归的合法条目。
- Script 集成安装规则（`tavernInstallabilityRule`）保持原有规则。
- 历史草稿数据不强制在线自动迁移，仅在作者编辑旧草稿时呈现 warning 供作者自行确认。

## Tasks
- [x] T1: 修改新建条目递归字段默认值与高级字段元数据 — acceptance: `createDraftEntry` 生成的世界书与角色默认 `exclude_recursion: true` 与 `prevent_recursion: true`，元数据及字段默认展示为开启（covers: S2.1）
- [x] T2: 在 `entry-rules.ts` 中实现 `entryRecursionActivationRule` 并接入 `editorEntryRuleset` — acceptance: 当条目任意一项递归开关放开时，`editorEntryRuleset` 产生 severity 为 warning 的 finding；完全关闭递归时不产生 finding；后端校验与导入校验无此规则（covers: S2.2; depends: T1）
- [x] T3: 在 `local-validation.ts` 与 `EntryEditor.tsx` 中透传并渲染 warning 级别提示 — acceptance: 编辑器区分 warning tone，点击问题链接正确聚焦到递归字段，不阻断草稿保存与提交（covers: S2.3; depends: T2）
- [x] T4: 自动化测试覆盖与全量验证 — acceptance: 单元测试覆盖规则求值、新建条目默认值及 UI 提示渲染；相关检查全部 PASS（covers: S2.1, S2.2, S2.3; depends: T3）
