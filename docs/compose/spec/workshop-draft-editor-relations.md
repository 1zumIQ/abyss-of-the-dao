---
feature: workshop-draft-editor-relations
status: delivered
updated: 2026-09-06
branch: preview-cf
commits: 22ca445b4984d5f30dacd6bba1c00d970d81bc48..e6779e0f689e44eefba8a0491978ed2f0874e894
---

# Workshop 草稿编辑体验与角色依赖规则

## Report

**What was built** — 依赖与冲突页提供道渊核心、Workshop 角色池注入、自带 MVU 状态栏
三个快捷按钮；版本从公开目录读取，关系编辑共用 coordinator、自动保存与焦点交接。
完整作者 ruleset `2026-09-05.v2` 要求启用角色直接声明注入组件依赖。首次交付的审查范围
为 `b7307150758075bf2d9a5654b0147a9b6c6ef1c6..df67daa5fe42567069cf85ab71fa64d49df6007d`。

2026-09-06 修订角色编辑提示：只在可编辑、已启用且确认缺少声明时显示依赖提醒。
当前 coordinator 的关系值优先，包括未保存的增删；否则按 draftId/revision 读取已有
relations 接口。加载时不推断缺失，读取失败或 revision 不一致显示独立的无法确认状态。
禁用和只读条目不挂载该提示，已声明依赖后提示消失。

字段问题和缺少依赖统一使用既有 `WorkshopNotice`，删除各自的容器样式；字段说明明确
指导点击问题定位、修正后到「版本与提交」运行完整校验。姓名格式说明移入已有
`WorkshopHelpHint`，默认收起并支持键盘开关。没有新增草稿状态、同步 effect、API 或
持久化字段；服务端规则、V1 报告、冻结 submission 和历史安装语义均未更改。

**Verification** —

- PASS 本轮实现提交的 pre-commit `pnpm check:affected`：30/30 tasks，24 cache hits；
  Workshop 四个 tsconfig typecheck 与 lint 通过，unit 528 files / 4278 tests，Workflow
  9 tests，Cloudflare Workflow 38 tests 通过。
- PASS `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/authoring/ui/editor/entries/EntryWorkspace.test.tsx src/modules/authoring/ui/editor/entries/CharacterDependencyNotice.test.tsx`：2 files / 42 tests。四个目标回归先在旧实现失败；最终覆盖已声明/未声明、加载未知、禁用/只读、未保存关系优先、读取失败重试、revision 不一致、具体提示文案和 HelpHint 键盘行为。
- PASS 变更 TS/TSX 文件的 `eslint --max-warnings=0`；上述完整门禁再次验证 app lint。
- PASS `pnpm validate:module-boundaries`：3544 production sources。
- PASS `pnpm --filter @daoyuan/verification exec vitest run --config vitest.config.ts tests/workshop-public-initial-graph.test.ts`：19 tests。
- PASS `node /tmp/daoyuan-entry-notices-qa/verify.mjs`：390/1440 两种宽度，覆盖已有/缺少依赖、
  读取错误、revision 不一致、禁用和只读共 12 个场景。已有依赖无缺失提示，两类问题
  使用统一 Notice；HelpHint 支持 Enter/Escape/焦点返回，点击字段问题能准确定位。
  无横向溢出、console/pageerror 或外部请求。初轮错误重试记录只证明进入 pending，
  重试终态以下一条补充证据为准。
- PASS `QA_CASES=error,stale node /tmp/daoyuan-entry-notices-qa/verify.mjs`：两种宽度共 4 个
  补充场景。先等待真实本地 fetch 响应返回，再核对稳定终态：读取失败在重试取得当前
  revision 与已声明依赖的合法响应后，失败提示和 pending 均消失；持续 revision 不一致
  在重试结束后仍明确无法确认、无 pending，且不显示缺少依赖，不把该状态描述为恢复。
- PASS `git diff 22ca445b4984d5f30dacd6bba1c00d970d81bc48..e6779e0f689e44eefba8a0491978ed2f0874e894 --check`。
- PASS 独立审查：规格符合性、正确性、代码库一致性、复杂度四项通过，无产品缺陷或
  验收阻塞项；补充浏览器证据口径复核通过。所有验证与临时服务退出后才进入审查。
- 浏览器使用真实 Shell、EntryWorkspace、coordinator、样式、前端请求与 Zod 解码，Next
  环境和 API backend 为本地 fixture。未验证真实登录/RSC/远端服务，未运行完整 Production
  build、push、部署或远端写入。新截图与临时验证文件位于 `/tmp/daoyuan-entry-notices-qa/`。

**Journey log** —

- 最新版本使用公开 Registry 目标投影，组件身份复用已有契约，不硬编码版本或导入完整
  生成 CardManifest。
- 完整作者快照拥有跨条目依赖门禁。初版角色说明未读取依赖而常驻；本次只增加现有
  relations 切片的按需读取，并优先使用当前编辑值，不扩大完整 Draft 或接口契约。
- 首次浏览器实测删除了无法触发的双列分支，声明区保留完整编辑宽度和已有行容器查询。
- 提示结构、颜色与间距由既有 `WorkshopNotice` 统一拥有；稳定姓名说明放入 HelpHint，
  字段问题保留直接修复动作，不额外建立提示框架。
- 加载和读取失败不能当作业务缺失。浏览器重试必须等响应返回及稳定终态；按钮因 pending
  改名而消失不代表成功，持续 revision 不一致也不能用伪造版本回退证明恢复。

## [S1] Problem

草稿作者为常用内置组件声明关系时，需要反复搜索技术编号和选择版本；声明区在桌面上
被详细解析预览挤压，缺少直接说明依赖与冲突用途的文案。启用角色条目后，作者也没有
明确的角色池依赖提示，完整校验尚未要求声明 Workshop 角色池注入组件。

## [S2] Design

### [S2.1] 常用关系与页面组织

- 在现有依赖、冲突分区中提供真正的 button 形态快捷 TAG：依赖「道渊核心」「Workshop
  角色池注入」，冲突「自带 MVU 状态栏」。常用项与手动搜索共用 Draft coordinator 的声明
  更新、自动保存与焦点交接，不引入第二份草稿状态、依赖选择框架或新接口。
- 内置组件身份分别为 `daoyuan.core`、现有 character Regex contract 的 workshop component、
  `daoyuan.regex.core.mvu.statusbar`。复用公开 Registry targets 搜索，以 kind 与完整 ID 确认
  目标；依赖按钮展示并写入 `availableVersions[0]` 的精确版本，绝不写入字面量 latest 或
  硬编码当前版本。状态栏冲突默认写入 `*`，表示该组件全部版本。
- 已在同组声明的快捷项显示已添加，点击不得覆盖作者范围；在另一组已声明时禁用并解释，
  不静默移动或删除声明。只读、加载、不可用与请求失败状态都有可理解反馈；失败支持重试。
- 保留手动搜索和固定/兼容/自定义版本输入。常用组件行显示人类可读名称，技术 ID 作为
  次要信息；用清楚的添加入口、空态和分组说明减少猜测。声明区使用完整编辑宽度，依赖
  检查位于其下方；收起低频技术细节，预览加载/失败不能误报为依赖错误。
- 保留原导航、自动保存、只读限制、问题定位、键盘操作与历史 API。移动端自然换行，
  不横向溢出；不引入新的样式系统或重构无关编辑分区。

### [S2.2] 角色依赖门禁与修复路径

- 完整作者 ruleset 新增独立 error 规则：若任何 `type: character` 条目的
  `content.worldbook.enabled === true`，草稿 dependencies 必须直接声明
  `daoyuan.regex.workshop_character_injection`。普通 worldbook/Regex、仅禁用角色不触发。
  传递依赖、仅依赖核心或传统角色池、只在 conflicts 声明均不能满足要求。
- 继续允许现有合法稳定 SemVer 固定版本或范围；格式、预发布限制、目标存在与完整图
  可解析性由已有 relations.graph 拥有。本规则只负责角色所需的显式声明，不重复实现解析器。
- 一份草稿输出一条清晰中文错误，说明缺少哪个组件、为何需要、到「依赖与冲突」如何
  修复。主要定位到依赖列表，角色编辑处只在可编辑、已启用且确认尚未声明该组件依赖时提示。
  优先读取 coordinator 当前关系值，否则按 draftId/revision 从现有 relations 分区接口读取；
  加载期间不猜测缺失，读取失败或 revision 不一致提供读取失败提示和重试。已声明依赖后
  隐藏提示；不扩大分区数据契约、不加载全部条目、不自动添加依赖。
- 字段问题与缺少依赖使用既有 `WorkshopNotice` 统一结构与风格，保留问题定位动作。
  字段说明明确告知点击问题定位、修正后到「版本与提交」运行完整校验；角色名称的稳定
  格式说明放进既有 `WorkshopHelpHint`，默认收起并支持键盘开关。
- 升级 active rulesetVersion，使旧校验结果按现有机制过期。保持 V1 报告、草稿、数据库、
  signed artifacts 与历史安装 reader，不重写旧报告、不为新政策阻断存量包安装。

### [S2.3] 验证与复杂度

- 行为测试证明快捷项读取最新数据、准确目标过滤、添加/不覆盖/反向冲突/只读/失败重试、
  自动保存与焦点；已有手动关系编辑继续可用。
- 新规则先写失败回归，再验证启用/禁用、多角色合并、直接与传递声明、固定/范围、
  缺失和不可解析目标，以及完整报告 error/submission gate、问题修复定位。
- 运行相关 Workshop tests、typecheck、lint、module boundaries 和 authoring 静态闭包检查；
  在本地 fixture 上用真实组件与样式验证桌面、移动端和键盘交互，并保留截图。
- 验证全部退出后独立审查规格、正确性、代码库一致性，以及组件/状态/抽象复杂度是否必要。

## [S3] Out of Scope

- 不增加依赖、不改数据库或 wire schema、不更换规则引擎或编辑器状态管理、不增加自动依赖。
- 不改变已发布 CardManifest 与安装语义，不执行远端写入、push、部署或 CDN 发布。

## Tasks

- [x] T1: 优化关系编辑页与常用快捷操作 — acceptance: 常用项按目录真实版本添加，重复及
  反向声明受到保护，手动输入/保存/焦点/只读及响应式行为保持 (covers: S2.1, S2.3)
- [x] T2: 新增角色依赖门禁 — acceptance: 所有启用角色都受同一规则约束，错误阻止提交并
  可定位修复，已有范围解析与历史报告/安装行为保持 (covers: S2.2, S2.3)
- [x] T3: 完善角色编辑指引和问题导航 — acceptance: 已声明依赖时不再提示缺失，未读取成功
  不误报；字段与依赖提示复用统一组件，姓名说明按需展开，修复动作指向准确区域
  (covers: S2.2; depends: T2)
- [x] T4: 完成集成验证和独立复杂度审查 — acceptance: 检查有最终结果，桌面/移动端有
  渲染证据，独立审查无阻塞项且无不必要架构 (covers: S2.3; depends: T1, T2, T3)
