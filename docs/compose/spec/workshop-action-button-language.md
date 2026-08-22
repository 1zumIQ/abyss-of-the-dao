---
feature: workshop-action-button-language
status: delivered
updated: 2026-08-23
branch: codex/workshop-action-button-language
commits: 3795891b2029563dd25db6d9ae9010c2562a56d8..c4acb18c9e07c5e1377e98f9f9dad57c54a41cb4
---

# Workshop 操作按钮图标语言

## Report

### What built

- 新增窄职责 `RefreshActionButton`，统一 Shell、Registry、Review 与 Local Preview 的刷新/
  重试图标、pending、disabled、accessible name 与 title；主要空态使用图标 + 短文字，紧凑
  Notice 使用 icon-only。
- 新增 Authoring `LoadMoreFindingsButton` 与 `EditorBackButton`，让分页和 callback 返回入口共享
  呈现契约；分页计数保持可见，并进入普通态与 pending 态的 accessible name。
- 提取无状态 `LocalPreviewPackageIntentActions`：Pin + 版本号负责固定，Unlink +“解锁”负责
  解除固定，Trash2 icon-only 负责已安装扩展移除，X/Undo2 分别负责取消添加与恢复保留。
- 将 Tavern、Authoring、Review、Registry 的长业务按钮收敛为 Lucide 图标 + 精简文字，同时保留
  原 callback、intent、确认流程、按钮顺序、pending/disabled 条件与状态反馈。
- 24 个已确认长纯文本候选完成范围内收敛；保留的 Discord 连接文字是规格明确例外，另一个
  静态命中是 Relations 表达式字符串而非按钮文案。

### Verification

- 定向行为测试：首轮 18 文件组合中 17 文件、135 项通过；ReactFlow 组合并发产生一次
  `act` warning，受影响文件隔离复跑 13/13 通过，之后完整单元套件亦通过。reviewer 修复后
  6 文件、32 项定向测试通过。
- Workshop typecheck（4 套 TS 配置）、完整 lint 与 `git diff --check` 通过。
- 两次提交门禁均通过；最终门禁为 42/42 affected tasks，Workshop unit 501 文件/3852 项、
  workflow 8/8、Workers 18/18，模块边界 3446 个生产源码全部通过。
- 独立 reviewer 首轮发现刷新家族漏收敛与分页计数 a11y 回归；修复后对
  `dad3c7156...c4acb18c9` 复审，确认两项 critical 均关闭，无新增 critical，spec compliance、
  correctness、codebase consistency 全部通过。
- 未执行浏览器像素级视觉检查；最终图标尺寸与颜色沿用已通过 lint/test 的现有 Button 设计
  系统。本次未部署、未发布、未 push，也未写入任何远端数据。

### Journey

1. 只读审计确认 114 个高置信度纯文字按钮位置，并以其中 24 个长文案位置及同功能家族作为
   有限改造范围。
2. 先建立窄职责共享组件，再由各领域保留状态机与 callback 所有权，避免万能 ActionButton。
3. 实现后通过定向测试、Workshop 静态检查、完整单元测试与仓库 affected 门禁。
4. 独立审查指出刷新家族未完全复用及分页计数不可访问；补齐五类刷新入口并恢复完整 a11y
   进度语义。
5. 修复复审无 critical finding，以精确基线到修复提交区间封板交付。

## [S1] Problem

Workshop 生产界面有 114 个高置信度纯文字按钮渲染位置，其中 24 个存在至少一个长文案
状态。相同的返回、刷新、继续载入、固定版本和移除动作由各模块分别拼装，造成图标语言、
按钮密度、pending 状态和无障碍名称不一致。直接把所有文字机械替换成图标又会损害批准、
驳回、发布、删除整个作品、安装计划等高风险或多状态操作的可理解性。

本次以 24 个已确认长文案按钮为入口，并同步收敛与它们同功能的短按钮家族；不横扫全部
114 个位置。三个明确要求是：公开目录重试改为图标按钮；Local Preview 固定版本使用 Pin
图标和版本号、解除固定使用 Unlink 图标和“解锁”；已安装扩展的移除使用 Trash 图标按钮。

## [S2] Design

### S2.1 统一呈现与无障碍契约

- 使用仓库既有 `@daoyuan/ui/button` 和 `lucide-react`，不新增按钮库、图标库或第二套基础
  Button。图标作为组件直接传递或直接渲染，位于带文字按钮时使用
  `data-icon="inline-start|inline-end"`，不设置图标尺寸 class，由 Button size 统一控制。
- 纯图标按钮只用于已有成熟视觉语言且上下文明确的返回、刷新/重试、展开和单一移除动作；
  必须同时具有稳定的 `aria-label` 与 `title`，并使用 `size="icon-*"`。pending 时更新
  `aria-label`/状态区，但不通过替换图标导致按钮尺寸跳动。
- 高风险、不可逆、改变业务阶段或同时表达多个状态的动作保留短文字，并添加前置图标：批准
  发布、驳回、删除整个草稿与 package、应用到 Tavern、自动处理、转换类型、重试发布。
  加载态使用 Loader 图标与精简状态词，不保留包含计数、目标全名的长句。
- 用户可见行为、disabled 条件、按钮顺序、错误边界、调用参数和成功/失败状态不变。本次只
  收敛呈现与局部组件责任，不改变 Registry、Local Preview、Review 或 Authoring 领域协议。

### S2.2 组件边界

- Shell UI 提供一个窄职责的刷新/重试动作按钮组件，统一 `RefreshCw`、icon-only 尺寸、
  accessible label、title 和 pending/disabled 呈现。Registry、Review、Shell 与 Local
  Preview 的纯刷新动作复用它；不会创建接收任意 icon/任意状态的万能 ActionButton。
- Authoring editor 提供一个“载入更多问题”组件，接收 displayed/total、pending 与 onLoad，
  统一 `ChevronDown`/Loader 图标和短文案；Issues Drawer 与版本提交校验共用。计数移到邻接
  的可见状态片段或按钮内紧凑片段，不再拼接“载入更多问题（已显示 n / total）”长句。
- Local Preview 的 package 固定与 membership 动作从 Node Inspector 的大段条件 JSX 中
  提取为同域组件。组件接收投影状态和既有 callbacks，只负责由状态选择正确动作呈现；不
  持有或复制 package intent 状态机。
- 其余只出现一至两次、但语义清楚的混合按钮直接复用 Button + Lucide，不为每个图标创建
  一层包装。返回编辑器列表的两个 callback 按钮共享一个 Authoring `EditorBackButton`；
  已有链接型 `EditorBackLink` 继续负责导航链接，两者不混淆。

### S2.3 Local Preview package 动作语义

- 可固定且未固定：`Pin` + `v{version}`，accessible name 为“固定 v{version}”。不再显示
  “锁定版本”。
- 已固定：`Unlink` + “解锁”，accessible name 为“解除固定 v{version}”。这是用户明确
  指定的解除链接图标语言；底层 `add-unlocked` intent 与成功反馈语义保持不变。
- 已安装且准备移除：使用 destructive/ghost 语义的 `Trash2` 纯图标按钮，accessible name
  和 title 为“移除 {package title}”。点击仍发送现有 `remove` intent。
- 尚未安装但已准备添加：使用 `X` 纯图标按钮表达取消准备安装；已 hard-excluded 时使用
  `Undo2` + “保留”表达撤销移除。两者不得复用 Trash，以免把恢复/取消错误表现为删除。
- 公开目录安装状态失败时的“重试公开目录”使用共享刷新图标按钮；目录卡片既有
  `Pin/PinOff` 安装状态机和 split action 行为不重写。

### S2.4 长按钮家族收敛

- 返回：样式详情与条目详情使用 `ArrowLeft` + 短文字“返回”；移动端已有纯图标返回契约
  不变。
- 刷新/重试：公开目录重试、公开内容缺失重载、过期数据重读、Review 条目/发布状态/已保存
  决定重读复用刷新动作语言；空态中的主要恢复动作可保留“图标 + 短文字”，工具栏/Notice
  action 使用纯图标。
- 展开/载入：README 继续查看和完整差异使用 `ChevronDown`/`Maximize2` + 短文字；加载完整
  差异使用 Loader + “读取中”。校验问题分页复用 S2.2 组件。
- 业务动作：自动处理使用 `WandSparkles` + “自动处理”；应用 Tavern 使用 Upload/Loader +
  “应用到 Tavern/验证中”；世界书转换使用对应转换图标 +“转为世界书”；添加定位问题使用
  `MessageSquarePlus` +“添加问题”。批准、驳回、发布重试与删除 package 保留文字并添加
  Check/X/RotateCcw/Trash2 图标。
- 登录按钮的普通文案由调用方拥有、连接状态由组件拥有，本次只添加 Discord/Loader 视觉
  时才不得破坏 `children` 合同；若仓库没有现成且一致的 Discord 图标，则保持该组件文字
  呈现，不为一个品牌图标引入新依赖或手绘 SVG。

### S2.5 测试与视觉边界

- 测试仅覆盖用户可观察语义：按钮可访问名称、disabled 状态、点击后既有业务结果，以及
  package 状态对应的固定/解锁/移除/取消/保留动作。不断言 Lucide 内部 SVG 路径、DOM
  层级、class 名、精确尺寸或颜色。
- 定向验证覆盖共享刷新按钮、载入更多问题组件、Local Preview package 动作，以及受影响的
  Review/Registry/Authoring/Panel 现有测试；随后运行 Workshop typecheck、lint 和必要的
  Workshop 测试集。若改动跨越共享 UI 或构建边界，再运行根 `pnpm check`。

## [S3] Out of Scope

- 不一次性改造其余所有纯文字按钮；筛选、分页、分段选择、tab、表单取消/确认、内容行
  selector 和动态调用方文案若不属于 S2.4 家族，本次保持不变。
- 不修改 package intent、Local Preview Worker、Tavern bridge、发布/审核/删除领域语义，
  不改 URL、API、持久化数据或跨进程协议。
- 不统一 Wiki 的 `.c-icon-button`，不把 Workshop 按钮样式迁移到 Wiki，也不新增跨 app
  runtime import。
- 不部署、不发布、不 push，不触碰当前工作区已有的 Scripts/Tavern 未提交改动。

## Tasks

- [x] T1: 建立共享刷新按钮、Authoring 载入更多与返回按钮组件 — acceptance: 同类按钮复用
  窄职责组件，icon-only 按钮均有可访问名称和 title，两个校验问题入口不再渲染长计数句
  (covers: S2.1, S2.2, S2.4)
- [x] T2: 提取并改造 Local Preview package 动作 — acceptance: 未固定显示 Pin + 版本号，
  已固定显示 Unlink +“解锁”，已安装移除显示 Trash 图标，取消添加与恢复移除使用各自正确
  图标且所有既有 intent/disabled 行为不变 (covers: S2.1, S2.2, S2.3)
- [x] T3: 收敛 Local Preview/Tavern 长动作 — acceptance: 公开目录重试为刷新图标按钮，自动
  处理与 Tavern 读取/验证/应用使用图标 + 精简文字且既有 action 状态机不变
  (covers: S2.1, S2.4; depends: T1)
- [x] T4: 收敛 Authoring 长动作 — acceptance: 返回、问题载入、类型转换与 package 删除使用
  设计中的图标语言，破坏性/转换语义保留短文字和原有确认流程 (covers: S2.1, S2.4;
  depends: T1)
- [x] T5: 收敛 Review/Registry/Shell 长动作 — acceptance: 刷新家族复用共享组件，差异展开、
  定位问题、批准/驳回/发布重试等按设计使用纯图标或图标 + 短文字，业务状态与结果不变
  (covers: S2.1, S2.4; depends: T1)
- [x] T6: 增加并更新最窄行为测试 — acceptance: 可访问名称、disabled 与 package 动作状态
  映射有回归证据，不断言 SVG/CSS/私有 DOM (covers: S2.3, S2.5; depends: T1-T5)
- [x] T7: 完成 Workshop 验证与独立审查 — acceptance: 定向测试、Workshop typecheck/lint 和
  适用完整检查通过，独立 reviewer 对 spec compliance、correctness、codebase consistency
  均无 critical finding (covers: S2.5; depends: T6)
