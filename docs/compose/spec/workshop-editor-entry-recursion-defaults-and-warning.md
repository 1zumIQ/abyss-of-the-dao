---
feature: workshop-editor-entry-recursion-defaults-and-warning
status: delivered
updated: 2026-09-15
branch: preview-cf
commits: b3ebb79c5..7e1581ea9
---

# Workshop 草稿编辑器新建条目递归默认设置与非阻断检查

## Report

**What was built** — Workshop 草稿编辑器新建世界书与角色条目时，酒馆扩展字段 `exclude_recursion` 与 `prevent_recursion` 默认 `true`（默认关闭递归激活）；编辑器专属规则 `entry.recursion_activation` 以 warning 呈现「该条目开启了递归激活，请检查并确认。」，不进入后端/导入/script 校验。后续增强：提示区文案只保留操作引导，不再向作者展示检查机制内部行为；warning 提示提供两个快捷操作——条问题旁的「关闭递归」（经自动保存关闭当前条目）与提示区级「关闭所有条目递归」（新服务端命令 `POST /entries/recursion` 在单事务内关闭草稿内全部世界书与角色条目，并热重载打开中的条目编辑器）。两个操作复用同一 domain 纯函数 `withEntryRecursionDisabled`。

**Verification** — 聚焦 vitest 5 个测试文件 PASS 96/96（后补 character 关闭用例与回调简化后复跑 61/61）；workshop 全量单测 585 文件 / 5084 测试 PASS；typecheck、ESLint（--max-warnings=0）、workflow 测试 9/9 PASS；独立子代理审查 Spec compliance / Correctness / Codebase consistency 三项 PASS、无 critical，复杂度专项总评为「最小正确实现，无过度设计」。分支基线问题（合并 b3ebb79c5 引入的 local-preview 重复声明）已在前轮 e1c0176fc2 修复。

**Journey log**
- 2026-09-15：基线分支存在 local-preview 重复声明（合并 b3ebb79c5 引入），全量单测 49 个文件 transform 失败、typecheck 报错；已核实存在于父提交，随后作为独立基线修复提交移除，全量检查恢复通过。
- 2026-09-15：审查 nit（未处理，不阻断）：后端 ruleset 隔离仅有实现层证据（跨模块测试断言会引入边界导入）；UI 聚焦路径仅实测 prevent-recursion 分支；close-all 存在与既有 import 模式同类的 flush→reload 窄竞态（窗口内编辑当前条目时 autosave 会覆盖服务端结果，无数据丢失、warning 仍可见）。
- 2026-09-15：改默认值使旧条目在新默认值下计入 `advancedModifiedCount`（高级字段「已修改」计数），属预期副作用，与 warning 引导作者确认的意图自洽。
- 2026-09-15：快捷键文案整改排查结论：「解释机制内部行为」类文案全仓仅提示区一处；release 工作区校验文案均为引导操作，Tavern 导入转换提示属于内容转换通知，均保留。
- 2026-09-15：「关闭所有条目递归」采用服务端单事务命令而非客户端逐条更新——客户端仅加载列表标签与选中条目内容，逐条更新丢失原子性且产生 N 次 revision 往返；审查确认该取舍为最小正确实现。

## [S1] Problem
1. 当作者在 Workshop 草稿编辑器中点击新建条目（世界书或角色）时，条目底层的酒馆扩展字段默认使用 `exclude_recursion: false` 与 `prevent_recursion: false`。在 SillyTavern 运行时中，这代表该条目默认开启了递归激活（既能被其他条目递归触发，也能在激活后继续递归扫描触发后续条目），容易引发提示词暴涨或递归死循环。
2. 用户希望条目默认关闭递归行为（即在酒馆中默认开启「不可递归」和「防止进一步递归」：`exclude_recursion: true` 与 `prevent_recursion: true`）。
3. 当条目开启了递归激活时，作者需要编辑器提供明确提示。编辑器现有的检查体系需要增加一个不阻断发布和保存的 warning（「该条目开启了递归激活，请检查并确认。」）。该规则仅作用于编辑器本身，不得影响后端发布校验或 script 集成安装校验。
4. 提示区文案不得向作者解释检查机制的内部行为（如「提示项不阻断保存与提交」这类系统实现说明），只保留引导作者操作的表述。排查并整改同类文案问题。
5. 对开启递归激活的条目，编辑器应提供与问题聚焦链接风格一致但更强调的快捷操作：「关闭递归」一键关闭当前条目的递归激活；「关闭所有条目递归」一键关闭当前草稿内全部世界书与角色条目的递归激活。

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
- 在 `apps/workshop/src/modules/authoring/ui/editor/local-validation.ts` 中扩展 `LocalEntryIssue`，包含 `severity: 'error' | 'warning' | 'info'`（由 `ruleResult.severity` 驱动）与 `code`（由 finding.code 驱动），供 UI 精确识别问题类别而不做 pointer 字符串匹配。
- 在 `apps/workshop/src/modules/authoring/ui/editor/entries/EntryEditor.tsx` 中：
  - `localIssues` 过滤时，对 `severity === 'warning'` 的建议型问题无需等待用户先点击并失焦高级字段控件（避免高级折叠面板中的警告永远无法被发现），使打开包含递归的条目时立即可见。
  - 当条目只存在 warning 时，`WorkshopNotice` 使用 `tone="warning"`，标题展示为「条目提示与检查」；当存在 error 时，保持 `tone="error"` 与错误标题。
  - 引导文案只保留操作引导：error 时「点击问题可跳到对应字段。修正后，请在「版本与提交」运行完整校验。」；仅 warning 时「点击问题可跳到对应字段进行确认。」不得向用户展示解释检查机制内部的句子（如「提示项不阻断保存与提交」）。
  - 点击链接依然精确定位并聚焦到对应的 `prevent-recursion` 或 `exclude-recursion` 控件。

### 4. 递归快捷操作
- domain 层在 `apps/workshop/src/modules/authoring/domain/entry-mutations.ts` 增加纯函数 `withEntryRecursionDisabled(entry)`：对世界书与角色条目将 `extensions.exclude_recursion` 与 `extensions.prevent_recursion` 置为 `true`（引用不变时原样返回），regex 条目原样返回；以及 `disableDraftEntryRecursion(current)`：对整个草稿求值，仅改变仍开启递归激活的条目，返回 `{ draft, affectedEntryIds }`。
- 「关闭递归」（当前条目）：在 EntryEditor 的 warning 提示列表中，`code === 'entry_recursion_activation_enabled'` 的问题链接旁内联渲染快捷操作按钮，样式与问题聚焦链接一致但更强调（同色金色加粗，BEM 类 `c-entries-issues__fix`）；点击后经 `controller.update(withEntryRecursionDisabled(entry))` 走既有自动保存路径。`!editable` 时不渲染。
- 「关闭所有条目递归」（整个草稿）：复用 `WorkshopNotice` 的 `action` 槽（CharacterDependencyNotice 已有先例），在仅 warning 的提示区渲染强调按钮；仅由 EntryWorkspace 注入回调。
  - 服务端新增命令 `disableEntryRecursion`：`POST /workshop/api/drafts/[draftId]/entries/recursion`，body 仅 `expectedRevision`，在单个草稿事务内对全部世界书与角色条目应用 `withEntryRecursionDisabled`，`changedSlices` 为实际受影响条目的 entry slices，`identityDelta` 为空；完全无变化时切片列表为空（持久层允许）。
  - EntryWorkspace 执行前 `flushSelected()` 保存当前条目本地修改，随后经 `listController.structural` 调用命令，并把当前选中条目的 `entry:<id>` 分区传入 reload 列表，使打开中的编辑器立即反映关闭后的内容；成功后在工作区头部反馈「已关闭所有条目的递归激活。」。
- 两处快捷操作复用同一个 domain 纯函数，保持单一行为实现；不新增持久化契约（复用既有条目切片写路径），不改动 Tavern 格式或发布校验。

## [S3] Out of Scope
- 后端发布校验（`activeWorkshopValidationRuleset`）保持原有规则，不拦截包含递归的合法条目。
- Script 集成安装规则（`tavernInstallabilityRule`）保持原有规则。
- 历史草稿数据不强制在线自动迁移，仅在作者编辑旧草稿时呈现 warning 供作者自行确认。
- 「关闭所有条目递归」仅在完整草稿条目的 EntryWorkspace 提供；QuickCharacterWorkspace（单角色速建）不接入该操作。
- 快捷操作只关闭递归激活开关，不修改其他高级字段，也不触碰 Tavern 导入与发布管线。

## Tasks
- [x] T1: 修改新建条目递归字段默认值与高级字段元数据 — acceptance: `createDraftEntry` 生成的世界书与角色默认 `exclude_recursion: true` 与 `prevent_recursion: true`，元数据及字段默认展示为开启（covers: S2.1）
- [x] T2: 在 `entry-rules.ts` 中实现 `entryRecursionActivationRule` 并接入 `editorEntryRuleset` — acceptance: 当条目任意一项递归开关放开时，`editorEntryRuleset` 产生 severity 为 warning 的 finding；完全关闭递归时不产生 finding；后端校验与导入校验无此规则（covers: S2.2; depends: T1）
- [x] T3: 在 `local-validation.ts` 与 `EntryEditor.tsx` 中透传并渲染 warning 级别提示 — acceptance: 编辑器区分 warning tone，点击问题链接正确聚焦到递归字段，不阻断草稿保存与提交（covers: S2.3; depends: T2）
- [x] T4: 自动化测试覆盖与全量验证 — acceptance: 单元测试覆盖规则求值、新建条目默认值及 UI 提示渲染；相关检查全部 PASS（covers: S2.1, S2.2, S2.3; depends: T3）
- [x] T5: 整改提示区文案并排查同类问题 — acceptance: 用户可见文案只保留操作引导，不再出现解释检查机制内部的句子；既有测试同步更新并通过（covers: S2.3）
- [x] T6: 实现「关闭递归」「关闭所有条目递归」快捷操作 — acceptance: domain 纯函数 `withEntryRecursionDisabled` 与 `disableDraftEntryRecursion` 有单元测试；编辑器 warning 提示渲染两个快捷操作，前者经自动保存关闭当前条目递归，后者经新服务端命令在单事务内关闭全部世界书与角色条目并刷新打开中的条目（covers: S2.4; depends: T2）
- [x] T7: 快捷操作端到端测试与全量验证 — acceptance: UI 测试覆盖两个快捷操作的渲染与行为、服务端 handler 测试覆盖新命令；相关检查全部 PASS（covers: S2.4; depends: T5, T6）
