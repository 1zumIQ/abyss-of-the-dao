---
feature: workshop-draft-editor-relations
status: in-progress
updated: 2026-09-05
branch: preview-cf
commits:
---

# Workshop 草稿编辑体验与角色依赖规则

## Report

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
  次要信息；用清楚的添加入口、空态和分组说明减少猜测。声明区拥有主要编辑空间，宽屏
  才并排展示依赖检查；收起低频技术细节，预览加载/失败不能误报为依赖错误。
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
  修复。主要定位到依赖列表，角色编辑处提供说明与直达依赖分区的链接；不为局部即时提示
  扩大分区数据契约或加载全部条目，不自动添加依赖。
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

- [ ] T1: 优化关系编辑页与常用快捷操作 — acceptance: 常用项按目录真实版本添加，重复及
  反向声明受到保护，手动输入/保存/焦点/只读及响应式行为保持 (covers: S2.1, S2.3)
- [ ] T2: 新增角色依赖门禁 — acceptance: 所有启用角色都受同一规则约束，错误阻止提交并
  可定位修复，已有范围解析与历史报告/安装行为保持 (covers: S2.2, S2.3)
- [ ] T3: 完善角色编辑指引和问题导航 — acceptance: 作者可从角色条目说明和校验错误直达
  依赖列表，缺失声明不会指向不存在的字段 (covers: S2.2; depends: T2)
- [ ] T4: 完成集成验证和独立复杂度审查 — acceptance: 检查有最终结果，桌面/移动端有
  渲染证据，独立审查无阻塞项且无不必要架构 (covers: S2.3; depends: T1, T2, T3)
