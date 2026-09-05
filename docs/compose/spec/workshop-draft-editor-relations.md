---
feature: workshop-draft-editor-relations
status: in-progress
updated: 2026-09-06
branch: preview-cf
commits: b7307150758075bf2d9a5654b0147a9b6c6ef1c6..df67daa5fe42567069cf85ab71fa64d49df6007d
---

# Workshop 草稿编辑体验与角色依赖规则

## Report

**What was built** — 依赖与冲突页新增道渊核心、Workshop 角色池注入、自带 MVU 状态栏
三个快捷按钮。依赖从公开目录读取当前最新精确版本，状态栏冲突默认覆盖全部版本；
已添加和反向声明受到保护，手动固定/兼容/自定义范围仍可使用。声明区使用完整编辑宽度，
检查位于下方，低频详情按需展开；加载、失败、重试和空结果各自准确展示。

新增 `character.injection-dependency` error 规则，要求含任一启用角色的草稿直接声明
Workshop 角色池注入依赖。范围格式和可解析性继续归既有关系规则负责；规则集升至
`2026-09-05.v2`。中文错误定位到真实依赖列表，角色编辑处提供直达设置的说明。原有
草稿保存、V1 报告、冻结 submission、历史包安装与持久化格式保持。

快捷项、检查预览和完整作者规则分别由具体组件/规则拥有；复用现有搜索、coordinator、
自动保存、导航和解析器，没有新增依赖、接口、全局状态、第二份草稿或动态规则框架。

**Verification** —

- PASS 最终实现提交的 pre-commit `pnpm check:affected`：30/30 tasks，25 cache hits；
  Workshop 的四个 tsconfig typecheck 与 lint 通过，unit 527 files / 4185 tests 通过，
  Workflow 8 files / 9 tests、Cloudflare Workflow 7 files / 36 tests 通过。
- PASS `pnpm validate:module-boundaries`：3539 production sources。
- PASS `pnpm --filter @daoyuan/verification exec vitest run --config vitest.config.ts tests/workshop-public-initial-graph.test.ts`：19 tests，覆盖编辑器与公开读路径的静态依赖闭包。
- PASS 相关定向回归：角色规则/完整报告/提交门禁 104 tests，validation workflow 单元 8 tests，
  角色编辑指引与问题文案 29 tests，关系编辑 28 tests；全部纳入后续完整提交门禁。
  新角色门禁、快捷项和搜索防抖空态均先取得预期失败，再实现并通过。
- PASS `node /tmp/daoyuan-draft-relations-qa/harness-proof.mjs`：六个浏览器场景覆盖三个快捷项
  的实际自动保存、只读、目标缺失、检查重试、目录重试与保存失败；无 console/pageerror
  或外部请求。
- PASS `node /tmp/daoyuan-draft-relations-qa/responsive-qa.mjs`：最终布局在
  320/390/768/1440/1920 宽度下完成键盘添加、焦点交接、自动保存、已有范围保留；
  无横向溢出、快捷项裁切或控制台错误。
- PASS `node /tmp/daoyuan-draft-relations-qa/search-feedback-qa.mjs`：最终搜索修复在
  390/1440 宽度下以 MutationObserver 和暂缓响应证明，防抖及请求执行期均无提前空态，
  完成空响应后才显示无结果；按钮可见文字与无障碍名称一致，取消后焦点返回添加入口。
- PASS `git diff b7307150758075bf2d9a5654b0147a9b6c6ef1c6..df67daa5fe42567069cf85ab71fa64d49df6007d --check`。
- PASS 独立完整审查及增量复审：规格符合性、正确性、代码库一致性、复杂度四项全部通过，
  无剩余 actionable finding。所有验证与本地测试服务均已退出后才进行审查。
- 浏览器使用真实 Shell、组件、样式、coordinator、前端请求与 Zod 解码，Next 环境适配和
  API backend 为纯本地 fixture。没有执行真实登录/RSC/远端 Registry E2E、完整 Production
  build、push、部署或任何远端写入；依赖图正确性由真实规则/解析器单元与集成测试证明。

**Journey log** —

- 最新版本使用公开 Registry 目标投影，组件身份复用已有契约；不让浏览器导入完整生成
  CardManifest，也不硬编码当前版本。
- 跨条目依赖规则在完整作者快照边界实现，局部分区只提供说明，避免为即时提示扩大读取
  契约或加载完整草稿。
- 首轮完整门禁发现 canonical registry 测试仍固定旧版本；补入新规则的显式版本、顺序和
  定义身份断言后，完整门禁通过，原有注册约束继续保留。
- 浏览器实测编辑区最大宽度小于新增双列断点，删除无法触发的分支，保留上下布局和
  已有声明行容器查询。
- 独立审查发现防抖期间提前播报无结果；修复派生搜索状态，并以先红后绿回归和刻意延迟
  响应的浏览器验证关闭问题，没有新增计时器或状态管理。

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
- [ ] T3: 完善角色编辑指引和问题导航 — acceptance: 已声明依赖时不再提示缺失，未读取成功
  不误报；字段与依赖提示复用统一组件，姓名说明按需展开，修复动作指向准确区域
  (covers: S2.2; depends: T2)
- [ ] T4: 完成集成验证和独立复杂度审查 — acceptance: 检查有最终结果，桌面/移动端有
  渲染证据，独立审查无阻塞项且无不必要架构 (covers: S2.3; depends: T1, T2, T3)
