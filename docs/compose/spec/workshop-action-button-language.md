---
feature: workshop-action-button-language
status: in-progress
updated: 2026-08-23
branch: codex/workshop-action-button-language
commits: 3795891b2..<head>
---

# Workshop 操作按钮图标语言

## Report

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

- [ ] T1: 建立共享刷新按钮、Authoring 载入更多与返回按钮组件 — acceptance: 同类按钮复用
  窄职责组件，icon-only 按钮均有可访问名称和 title，两个校验问题入口不再渲染长计数句
  (covers: S2.1, S2.2, S2.4)
- [ ] T2: 提取并改造 Local Preview package 动作 — acceptance: 未固定显示 Pin + 版本号，
  已固定显示 Unlink +“解锁”，已安装移除显示 Trash 图标，取消添加与恢复移除使用各自正确
  图标且所有既有 intent/disabled 行为不变 (covers: S2.1, S2.2, S2.3)
- [ ] T3: 收敛 Local Preview/Tavern 长动作 — acceptance: 公开目录重试为刷新图标按钮，自动
  处理与 Tavern 读取/验证/应用使用图标 + 精简文字且既有 action 状态机不变
  (covers: S2.1, S2.4; depends: T1)
- [ ] T4: 收敛 Authoring 长动作 — acceptance: 返回、问题载入、类型转换与 package 删除使用
  设计中的图标语言，破坏性/转换语义保留短文字和原有确认流程 (covers: S2.1, S2.4;
  depends: T1)
- [ ] T5: 收敛 Review/Registry/Shell 长动作 — acceptance: 刷新家族复用共享组件，差异展开、
  定位问题、批准/驳回/发布重试等按设计使用纯图标或图标 + 短文字，业务状态与结果不变
  (covers: S2.1, S2.4; depends: T1)
- [ ] T6: 增加并更新最窄行为测试 — acceptance: 可访问名称、disabled 与 package 动作状态
  映射有回归证据，不断言 SVG/CSS/私有 DOM (covers: S2.3, S2.5; depends: T1-T5)
- [ ] T7: 完成 Workshop 验证与独立审查 — acceptance: 定向测试、Workshop typecheck/lint 和
  适用完整检查通过，独立 reviewer 对 spec compliance、correctness、codebase consistency
  均无 critical finding (covers: S2.5; depends: T6)
