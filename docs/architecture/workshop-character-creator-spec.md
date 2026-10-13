---
feature: workshop-character-creator
status: delivered
updated: 2026-09-13
branch: preview-cf
commits: dff15d75edb00d8197b2eb4a71c3583ff7785ff8..369f157df6bb1064d2527d34dd6fe913bec6651b
---

# Workshop 开局人物创建与共享预设规格

## 当前构建与发布边界（2026-09-10）

当前支持 `5.2.0`、`5.3.0`、`5.4.0`、`5.4.2`，仍仅提供玄天界开局。
生产访问使用主站 origin；构建、导入及线上回读见 [发布操作](../operations/character-creator-release.md)。
下方 v5.2／v5.3 的首版验收记录不代表新增版本已通过真机完整验收。

## Report

**What was built** — 已完成独立 Vue 开局创建器、Workshop 开局预设创作／审核／发布、单份发布目录与受保护读取。作者可分享完整开局和任意已有字段组合；原子选项只引用同一目录的正文位置。玩家可以直接浏览未安装 MOD 的完整与原子预设，填入当前草稿、混搭、处理同名冲突和撤销。创建器保留原版三种模式及随机池，并支持固定开场与情景生成。

创建器按角色卡和聊天自动保存草稿；开始时先准备首轮，再保存 pending、专用世界书和准确消息，最后独立读回确认。完整保留其它 swipe 的文本、变量、元数据以及当前分支的原生 extra 包装；重试不会重新初始化已完成的 MVU；2026-09-13 起允许用户自由修改、删除或重绑已提交的世界书。创建器自身仍沿现有普通 MOD 安装／组件冲突路径替换原版；纯预设数据不进入安装库存。

兼容演进覆盖 Draft、Manifest、ReleaseDocument、Index、持久发布外层及必要 HTTP 响应。历史 v1 先按原 wire 验证，新写入使用当前版本，历史重放保留签名和不可变身份；数据库只追加三条前向迁移，历史基线和审计参考未改写。界面、共享字段、发布投影和宿主适配各有明确所有者，没有新增路由框架、预设运行载体或第二套 Registry。

**Verification** — 以下为最终本地实现的验证记录；命令均已取得完整退出结果。

| 验证 | 观察结果 |
| --- | --- |
| `pnpm check` | PASS，56 个任务；Workshop 542 个文件／4453 个测试，Scripts 59 个文件／644 个测试；含 typecheck、lint、WASM、Workflow 和模块边界检查 |
| `pnpm build:cloudflare`、`pnpm build:vercel` | 均 PASS，各 5 个构建任务；没有发布 CDN 资产 |
| Workshop `db:check`、`db:verify-current-lineage`、`db:verify-rebaseline` | 均 PASS；当前 5 条 migration 首次应用 5 条、再次 0 条；历史 2 条基线和 856 项已审计差异仍可复现 |
| `pnpm validate:module-boundaries` | PASS，3603 个生产源文件；普通读取不引入发布执行或 Tavern 写入闭包 |
| Scripts `playwright test -c e2e/character-creator/playwright.config.ts` | PASS，6 个真实 Tavern 场景：一次目录读取、双版本固定／生成开场、503 写入失败后刷新恢复；包含双 swipe 保留、服务端消息／世界书读回及原书隔离 |
| Scripts `playwright test -c e2e/character-creator/auth-playwright.config.ts` | PASS，v5.2／v5.3 两个场景：匿名 401 → 已登录但无权限 403 → 允许读取；新 nonce／requestId，原 iframe、步骤和输入保留；选用后无新增目录请求 |
| Scripts `playwright test -c e2e/character-creator/install-native.config.ts` | PASS，v5.2／v5.3 两个场景：签名材料与 WASM resolver → 原生 Controller 安装 → 旧 CAS 拒绝 → 刷新后卸载并恢复原创建器；普通 MOD 保留，ledger revision 1 → 2 |
| Scripts `playwright test -c e2e/character-creator/visual.config.ts` | PASS，360／390／768／1440 共 8 个场景；本地搜索、原子选择、步骤回访、对话框焦点、无横向溢出 |
| Android 原生输入法检查 | PASS，只读 Pixel 10 Android 17 模拟器、Chrome 151、实际 Gboard；原生字母键和下一字段、641 字符长段落、键盘收起后内容保留、五步操作。viewport 与滚动留白修正后输入／光标和主按钮可同时显示 |
| 独立审查及复审 | PASS，分别检查规格、正确性、仓库一致性和复杂度；原两项 P1 均以回归关闭，最终代码范围见文首 `commits` |
| 提交前 `pnpm check:affected` | 两个实现提交均完整 PASS；未跳过 hook |

浏览器重现说明见 [真实开局验收](../../apps/scripts/e2e/character-creator/README.md) 和 [安装／还原验收](../../apps/scripts/e2e/character-creator/install-README.md)。本轮本机证据保存在 `/tmp/daoyuan-opening-tavern-reviewed-final/`、`/tmp/daoyuan-opening-auth-return/`、`/tmp/daoyuan-creator-install-native-20260907-final/`、`/tmp/daoyuan-opening-visual-reviewed/` 和 `/tmp/daoyuan-mobile-keyboard-20260907/`；这些是本地检查产物，不是部署资源。

交付结论是**实现与分层本地验收完成**。授权返回复用生产鉴权／门禁／订阅模块，但会话签发、访问提供者和 Next 刷新传输由本地 fixture 适配；未运行真实 Discord OAuth 或完整 Next RSC 刷新。安装覆盖真实 Controller／owner／CAS／持久化，未声称完整 Workshop UI → Worker 起草 plan 的浏览器旅程。输入法覆盖独立编译界面的 Android OS 模拟器，不代表实体设备、Tauri 或移动 Tavern iframe 的组合验收。远端数据库迁移、Cloudflare JSON 缓存资格及命中、CDN／MOD 发布、push 均未执行，仍按 S15 的外部交付边界处理。

**2026-09-07 有限简化复核** — 相对 `dev-cf` 的新增实现中，Registry 发布与读取校验
共用目录来源选择和 ReleaseDocument 计数。来源选择先取最新可见版本，再判断是否有预设，
避免新版本移除预设后旧内容重新出现。宿主操作的 preparing / committing 临时校验上下文
合为一个互斥值；持久 pending、服务端读回和完成标记的恢复职责保持独立。

数据库三步保留：expand 追加兼容约束，validate 独立扫描已有数据，contract 替换旧约束。
现有执行器按 migration 提交，提供分别的超时与失败续跑位置；将三步合成一个事务会丢失
这些边界。三份 Drizzle snapshot 除 identity 链与字段顺序外描述同一最终 schema，属于
现有一条 migration 对应一份 snapshot 的工具格式。Draft 的 immutable base 与 owning
slices 分别保存基线和修改，读取后核对 materialized hash，不是重复全量写入。以上复核
不以本功能尚未远端迁移为由改写已经发布的两条数据库基线或删除 v1 readers。

本次复核通过 Host 29 项、Registry 74 项及依赖图 19 项测试，Scripts TypeScript/Vue
类型检查、Workshop 主程序与测试类型检查、变更文件 lint、模块边界和 `db:check`。
上方完整构建、浏览器与数据库应用记录属于此前功能交付，本次有限重构未重跑这些检查。

**Journey log**

2026-09-07 UI/UX 跟进：完整与原子工坊预设改为按需进入的二级页，具体交互见 S4。
本轮通过创建器 6 文件／60 项测试、360／390／768／1440 四种宽度的 8 项视觉 E2E、
真实 Tavern 跨步骤选用 1 项，以及 v5.2／v5.3 授权返回 2 项。授权测试同时验证搜索词、
步骤、草稿和 iframe 保留，跨步骤选用不增加目录请求。TypeScript／Vue 类型检查、lint、
3604 个生产源文件的模块边界检查与独立正确性／复杂度复审均通过。复审发现的旧编辑框
回填问题已通过先退出目录再保存／导入／重载及对应回归解决。本轮仅构建创建器，未重跑
整个站点的双平台构建、真实 Discord OAuth 或开局写入的完整矩阵，也未发布任何资产。

2026-09-07 UI/UX 重构：完整与原子预设统一由二级页骨架承载（吸顶返回栏、标题旁 HelpHint
收纳说明文案），入口统一为图标＋短文字（字段旁「选预设」，区块级「功法预设／气运预设／
道侣预设」等），用户可见文案整体改写为直白表述；打开／返回／焦点恢复、冲突对话框、撤销、
目录读取等交互契约不变。创建器单测、视觉 E2E 与真实 Tavern E2E 断言同步迁移。

1. 将来源 MOD 安装与预设选用解耦；发布时生成一份含正文和字段引用的目录，减少客户端请求与重复数据。
2. 已发布 wire 必须先验证原身份再归一化；纯数据合法性需要新的 HTTP／持久版本，不能直接放宽 shipped v1。历史数据库基线与当前 forward lineage 分开验证。
3. 真实双 swipe 回归揭示 helper 更新接口会破坏原生元数据；改为完整消息投影、同步槽位更新和原生保存锁，完整读回不再忽略其它分支。
4. 完成标记负责阻止重复初始化；2026-09-13 按用户可编辑要求移除完成后的世界书全文／绑定校验，完成标记命中即清理 pending，不自动刷新覆盖用户尚未保存的编辑。
5. 原生 Gboard 暴露了桌面 viewport 测试看不到的遮挡；使用平台键盘 resize 策略和 CSS 滚动留白修正，没有引入 JavaScript 视口管理。

## [S1] 问题与交付目标

将原版开局人物创建重构为独立、精致的 Vue Regex 创建器，并让 MOD 作者可以分享完整开局、人物和任意已有开局字段的组合。玩家在同一创建器里浏览全部已发布完整预设，在每个步骤直接选用这些预设中的原子内容，再自由编辑本次开局。

**预设正文保存一次，原子是同一发布目录中的带类型字段引用。目录在发布时生成，创建器整体读取一次，之后的浏览、搜索、选用和混搭均在本地完成。** 来源 MOD 是否安装不参与数据选用；只有玩家另需其角色、世界书或 Regex 等运行功能时，才主动进入现有整包安装流程。

本文件作为完整业务实现的事实源；实施任务与验证证据在本文件持续更新，未完成项不表示已经交付。源码核对基线为 `dff15d75edb00d8197b2eb4a71c3583ff7785ff8`，首版支持原版 v5.2/v5.3。后文路径指向当前复用入口，新接口和类型是本次设计。

## [S2] 已确定的产品边界

| 范围 | 最终行为 |
| --- | --- |
| 创建器安装 | 创建器自身是普通 Regex MOD，复用替换 MVU 状态栏的组件依赖、冲突、安装预览与应用路径，替代 `daoyuan.character_creator` |
| 预设使用 | 读取可信发布数据 → 导入当前草稿 → 按模式应用；无需来源 MOD 安装、运行依赖求解、安装计划或 ledger |
| 全部内容 | 每个当前可见 MOD 的最新可用发布版本中，所有完整预设及完整／局部预设可投影的原子；不以已安装、已选用或已导入过滤 |
| 独立性 | 开局预设自包含，不引用普通角色／世界书内容，也不引用其他预设；不要求作者重复发布完整预设里的原子 |
| 应用 | 一次性填入当前草稿，可修改、拆换、混搭、撤销；没有持续生效的预设层或作者锁定字段 |
| 局部选用 | 单字段覆盖；列表追加；同类同目标同名一律冲突，玩家选择保留或整项替换；缺失字段不改变原值 |
| 完整开局 | 从预设及确定的默认值建立新草稿，替换当前配置并采用其模式；可撤销。选择其中一个原子不触发整套替换 |
| 模式 | 保留原版简单／普通／困难模式及强制限制；局部导入跳过违规字段，提示原因，应用其余内容 |
| 随机 | 只用对应角色卡版本的原版数据与算法；Workshop 内容只用于模式允许的手动配置 |
| 开场 | 支持固定开场文本和根据情景生成首轮；两种都可编辑、分享 |
| 状态写入 | 编辑、预览、切步骤只改按聊天保存的草稿；点击开始游戏后才进入宿主提交，仅支持未开始的聊天 |
| 作者与安装预览 | 草稿编辑器负责创作和发布。普通安装预览只提示预设存在，不提供开局选择、预设开关、混搭或模式 UI |
| 视觉 | 独立设计，首先追求精致、美观和高级感；复用现有能力与交互习惯，不要求复制 Workshop 页面的视觉外壳 |

取代关系：早期访谈 D1/D2 中“先安装来源 MOD 再读预设”及 D21 的“预设强制依赖新创建器”，已被 D23 的直接数据导入取代。D24 要求所有完整预设的原子直接可选；D25/D26 将交付收敛为发布时生成的单份目录和本地字段引用。早期结论的确认事实保留于此说明，不再作为实施要求。

## [S3] 架构与复用边界

```mermaid
flowchart LR
    Author[Workshop 草稿编辑器] --> Release[审核与签名发布]
    Release --> Directory[发布时生成单份目录]
    Directory --> Object[不可变对象与 Registry 引用]
    Object --> Read[受保护的只读交付]
    Read --> Vue[Vue 完整预设与步骤选择]
    Vue --> Draft[当前聊天草稿]
    Draft --> Start[开始：准备首轮再提交]
    Start --> Tavern[开局说明世界书与首轮 MVU]
    Vue -. 查看来源并另需运行功能 .-> Install[现有整包安装流程]
```

| 所有者 | 责任与具体边界 |
| --- | --- |
| `packages/catalog` 的开局具体入口 | Workshop 与 Scripts 两个交付单元共同消费的字段、Envelope、引用解析和模式无关校验；不依赖 Vue、React、宿主或发布执行代码 |
| `packages/catalog-data` | 从已登记支持版本的真实源卡提取的内置数据、模式基线及差异校验；不改写源卡 JSON 或已发布 CardManifest |
| Workshop content／authoring | 独立 `openingPresets` 集合、表单、草稿保存、预览；复用现有提交、审核、版本与资源边界 |
| Workshop registry／publication | 唯一目录投影函数、不可变对象发布、Index 引用与读取；作者预览调用同一纯投影函数 |
| Scripts 开局模块 | Vue 页面、目录消费、原子取值、应用规则、聊天草稿、宿主提交；不导入 Workshop app source |
| Scripts 宿主基础能力 | 对既有 HTTP 与世界书持久确认原语做有限提取，供安装与开局共同使用；不开出一套安装 Controller 来承载开局 |

创建器按业务分成 `CreatorShell`、`PresetGallery`、五个步骤面板、`AtomicPicker`、`NamedItemEditor`、`ConflictDialog` 和草稿／目录／启动三个 composable。姓名等普通输入直接用 Vue 表单控件，不为每个字段建组件、服务或路由。`AtomicPicker` 统一搜索、来源和选择行为；`NamedItemEditor` 只复用名称、删除、展开等共性，人物、功法、气运正文分别有明确编辑组件。

Vue 和 React 共享数据、校验及纯函数，不跨框架共享组件；两个 UI 的表单布局可以不同。首版步骤使用本地枚举状态，无独立 URL、深链或浏览器 history 需求，因此不引入 VueRouter、Pinia、动态 schema 表单框架或新的 workspace。构建期使用 Vue SFC 编译能力，详见 S13。

当前复用证据：[项目结构](./project-structure.md)、[Monorepo 决策](../decisions/2026-07-16-monorepo-turborepo-multi-zone.md)、[原组件归属](../../packages/catalog-data/src/workshop/card-manifests/build/reviewed-source-plan.ts)、[安装预览投影](../../apps/workshop/src/modules/local-preview/worker/tavern-apply-plan.ts)、[Scripts 安装公共 API](../../apps/scripts/src/modules/workshop/tavern/runtime/public-api.ts)。现有 `getEntry()` 仅覆盖已安装且启用的角色／世界书名称，不能作为未安装预设的数据源。

宿主核对还需要记录几个容易被实现细节掩盖的事实：已登记的源卡的 `[initvar]` 会先把
`世界.遭遇冷却` 写成 20，随后共享 ZOD 初始化将其限制为 15；未开局门槛接受这两种
精确源卡初始形状及重置后的 0，不接受其它冷却值或已推进数据；提交的干净初始状态使用 0。
成功的宿主刷新可能在正文后追加 `<StatusPlaceHolderImpl/>`，生成和
注入清理也可能触发宿主副作用。每个消息 iframe 最多请求一次目录，但 MVU 初始化可能
重建 iframe，因此一次开局过程中可能出现多个各自只读一次的实例。世界书正文使用原生
`saveWorldInfo(..., true)` 保存，再独立服务端读回；只有首轮、MVU 和说明书写入全部确认后才
调用 `reloadCurrentChat`。内存对象、debounce Promise 或页面刷新本身都不构成落盘证明。

## [S4] 界面与交互设计

### 视觉基准

采用“墨色底、暖白字、青玉强调”的现代书卷感。高级感由排版、留白、细线和信息秩序建立，不依赖大幅装饰图片。标题用系统宋体回退，表单和正文用系统无衬线；无需等待远端字体或图像才可操作。创建器拥有独立的样式作用域，不继承宿主按钮和输入的外观。

| 设计项 | 首版基准 |
| --- | --- |
| 色彩 | 背景 `#101917`；面板 `#17231F`；正文 `#F3EFE5`；次文字 `#B6C4BA`；主操作青玉 `#B6D8BF` 配深色字；金色 `#D1B98A` 仅用于细节和步骤编号 |
| 层次 | 一个页面底层、一个内容面板层；表单分组用间距与分隔线。避免层层卡片、满屏胶囊标签、霓虹光晕和重玻璃模糊 |
| 字号 | 正文至少 `1rem`，标题 `clamp(1.75rem, 3.5cqi, 2.75rem)`；长文本行高约 1.7，阅读区域不超过约 42 个中文字符宽 |
| 间距与边界 | 以 `0.25rem` 为步长，主要组间距 `1.5–2rem`；统一圆角 `0.75rem`，弱边框。移动端布局尺寸用容器／根相对单位 |
| 动效 | 160–220ms 的颜色、透明度和轻微位移；无逐字入场、自动轮播或持续动画；遵守 reduced-motion |
| 语义 | 主操作每个区域只有一个；“选用”“添加”“载入开局”“查看来源”区分动作。错误带说明，状态不只依赖颜色 |

这些是实现起点，最终以真实渲染下的可读性、对比度和窄屏验收为准。正文与控件文字至少满足 WCAG AA；颜色与字号不能替代视觉检查。

### 页面结构

顶部显示“重塑仙缘”、当前角色卡版本与草稿保存状态，提供“工坊预设”和“保存／导入”。
默认进入创建表单；有草稿时恢复上次步骤。主体是可回访的五步向导，只有总览步骤出现
“开始游戏”。工坊内容均从明确按钮进入二级页面，编辑页不常驻目录或搜索结果。

| 步骤 | 编辑内容 | 二级目录入口 |
| --- | --- | --- |
| 01 人物与模式 | 模式、姓名、性别、种族、容貌、身份、境界、灵根与抽取 | 字段旁“选预设”；人物资料整体选用入口 |
| 02 修行与气运 | 功法列表、气运列表与原版随机工具 | 功法／气运区的“功法预设／气运预设”入口 |
| 03 同行之人 | 道侣列表、当前人物详情；非简单模式说明限制 | “道侣预设”“道侣资料预设”、编辑框旁选用单字段 |
| 04 情景与开场 | 固定文本／情景生成、正文编辑与纯文本预览 | 正文旁“选预设” |
| 05 开局总览 | 最终配置、待修正项、开场方式 | 返回相应步骤修改 |

桌面宽于 `64rem` 时只显示步骤栏与主编辑区；窄屏使用顶部步骤条和单列编辑。
断点依据 iframe 容器。完整和原子预设页均占满内容区，隐藏步骤栏及编辑表单，
顶部和底部提供“返回编辑”，不与表单争抢横向空间，也不显示“下一步／开始游戏”。

```text
创建表单                           二级预设目录
人物与模式                         [← 返回] 姓名预设 [?]
姓名                    [选预设] → [搜索姓名或来源……]
[当前姓名                     ]    候选 · 父预设 · 来源   [选用]
种族                    [选预设]    候选 · 父预设 · 来源   [选用]
[当前种族                     ]    …
                                   底部另提供「返回编辑」；返回控件吸顶常驻。
```

二级页由共享骨架渲染：吸顶栏提供图标「返回」按钮、页标题与收纳说明的 HelpHint，
底部导航区替换为主操作「返回编辑」；说明性长文案不入文档流，统一收进 HelpHint。

打开目录后聚焦页标题，选用成功返回原编辑位置并恢复触发按钮焦点；显式返回或 Escape
不会改动输入。编辑表单在二级页期间保留组件实例，未保存的功法／道侣表单也不会丢失。
道侣编辑框的单字段预设先填入该编辑框，点击“添加／保存修改”后才进入聊天草稿；
不误写当前名录中已选中的另一位人物。保存／导入和重新载入草稿先关闭目录再执行，
避免替换草稿后继续向旧编辑框回填。页面只保留一个主要纵向滚动，底部留足安全区。

### 完整与组合预设二级页

点击顶部“工坊预设”进入完整与组合目录，返回后继续原步骤。目录卡片用标题、模式、主角／道侣摘要、功法与气运数量、来源 MOD 组成，摘要由本地已加载值渲染，不另存一份目录描述。展示完整集合总数，支持本地搜索与“完整开局／局部组合”切换。

卡片主操作是“载入开局”或“应用组合”；“详情”只展开同卡内容。“查看来源”打开精确来源 MOD 的 Workshop 详情，不自动安装或产生开关。完整载入直接生效并提示“已载入，可撤销”，已有草稿由撤销保护，不增加通用二次确认。

### 原子选择与轻量反馈

点击字段旁按钮时固定目标字段，进入该字段的二级目录；每个候选显示字段值／业务项名、必要的短说明、父预设与 MOD 来源。来自不同来源的同名候选均可辨认，不跨来源静默去重。点击单字段“选用”立即覆盖，点击功法／气运／道侣“添加”立即加入。选用成功返回编辑页，并提供撤销入口。道侣同字段合并局部道侣、完整道侣和允许通用的人物来源，用户无需理解内部字段分类。

当前模式限制仍显示在候选上，选用时给出如“普通模式的灵根须抽取，此字段已跳过”；不通过隐藏所有受限候选改变目录覆盖。单次组合如有同名冲突，只打开一个集中对话框，逐项默认“保留当前”，可选“整项替换”，确认后原子提交；取消不应用本次组合的任何部分。纯正常选用不经过这个对话框。

目录在首次打开二级页时读取，加载中和失败重试只出现在目录页，手工编辑始终可用。读取桥 iframe 保持同一实例；认证在二级页展开，完成后保留该字段目录及搜索上下文，再由用户选用或返回。空目录、搜索无结果、所有字段被跳过、保存失败分别有明确文案，不使用一个笼统空白态。

键盘可操作步骤、搜索、选项和冲突选择；对话框管理焦点，关闭后返回触发项；变更摘要用温和的 live region，不把每次输入读出来。来源链接与选用按钮分开，候选整卡不嵌套可点击控件。触控目标至少 `2.75rem`。

## [S5] 开局正文类型

预设是数据，不含 HTML、脚本、表达式、任意 JSONPath、Tavern 物理 ID 或可执行命令。以下 TypeScript 定义表达完整 v1 数据形状；实现以对应 Zod schema 推导类型，避免维护第二份手写运行时模型。`OpeningPatch` 中的可选字段保留“未提供”的语义，不能在解析局部预设时灌入默认值。

```ts
export type Mode = 'simple' | 'normal' | 'hard';

export type Fortune = {
  name: string;
  description: string;
};

export type Technique = {
  name: string;
  description: string;
  type?: string;
  realm?: string;
  proficiency?: number;
};

export type ProtagonistFields = {
  name?: string;
  gender?: string;
  race?: string;
  appearance?: string;
  identity?: string;
  realm?: string;
  spiritRoot?: string;
  techniques?: Technique[];
  fortunes?: Fortune[];
};

export type CompanionFields = {
  name?: string;
  gender?: string;
  race?: string;
  appearance?: string;
  clothing?: string;
  personality?: string;
  age?: string;
  abilities?: string;
  backstory?: string;
  realm?: string;
};

export type Companion = CompanionFields & { name: string };

export type Opening =
  | { kind: 'fixed'; text: string }
  | { kind: 'generated'; scene: string };

export type OpeningPatch = {
  protagonist?: ProtagonistFields;
  companions?: Companion[];
  opening?: Opening;
};

export type OpeningPresetData = {
  entryId: string;
  displayName: string;
} & (
  | {
      scope: 'complete';
      values: OpeningPatch & {
        mode: Mode;
        protagonist: ProtagonistFields & { name: string };
      };
    }
  | {
      scope: 'partial';
      values: OpeningPatch & { companion?: CompanionFields };
    }
);

export type OpeningPresetV1 = {
  schemaVersion: 1;
  data: OpeningPresetData;
};
```

`entryId`、包 ID、SemVer 和显示名沿用当前 Workshop 对应 schema。一个 MOD 内开局预设 ID 与普通条目 ID 不冲突，预设 ID 在该 MOD 的后续版本中可延续。目录不从作者字段接受包身份；来源必须由已验证 release 注入。

约束如下：

- 完整预设须提供模式及非空主角姓名；其余未提供字段在载入时补默认。普通／困难完整预设仍须由玩家完成本次抽取，不携带抽取证明。
- 局部预设至少包含一个实际提供的字段或非空业务项。模式是整局控制，不属于局部补丁；局部与原子不隐式切换模式。
- 名称 trim 后非空且最多 128 字符；普通单行字段最多 512 字符，段落字段最多 8192 字符，开场／情景最多 16384 字符。单份预设按目录／导出正文（包含 `entryId`，不含 `source` 与 Envelope 包装）计算 canonical UTF-8，最多 64 KiB；作者保存与提交校验使用同一口径。历史内联正文仍按原 schema 读取，超限草稿可读取并缩减，提交校验定位到具体预设；不放宽独立 Scripts reader 的既有上限。MOD 最多 64 份，仍服从现有 Manifest 2 MiB 总上限。
- 功法熟练度为有限数字 0–100。其它当前字段为文本，不为自定义种族、性别、灵根、境界建立新的全局枚举；模式对境界的限制由 S8 处理。
- 气运、功法和道侣各自按名称判定冲突。一个预设内部同类同目标重复名字在发布时拒绝；拒绝作为动态对象键不安全的名字，不靠普通对象原型执行取值。
- 缺失＝不改；显式空字符串＝清空允许为空的编辑字段；空数组＝局部追加零项。删除列表项通过当前草稿的删除动作，首版不在补丁中增加删除指令。`null` 不表示清空，直接拒绝。
- `companions` 保存有名的完整人物项；局部预设另可用 `companion` 只填当前选中道侣的字段，例如只分享衣着，无需伪造姓名。没有当前道侣时该部分提示跳过，其它部分仍可应用；完整预设不接受这个依赖编辑目标的字段。
- 固定文本和情景作为完整语义原子，不按标点或段落自动拆分；切换开场方式是一次可撤销替换，不维护隐藏的另一份正文。

完整草稿的默认值：未提供文本为空、列表为空；主角种族为“人族”；简单境界未填时落为原版“凡人（DC:0）”，普通为“未修炼”，困难固定“未修炼”；未提供开场时使用空情景的 `generated`，按人物配置生成。所有其它 MVU 默认字段由支持版本的初始化 schema 建立，不把完整 MVU 默认树写进共享预设。

姓名等字段可单独发布为 `protagonist` 的局部字段；姓名／性别／种族／容貌／境界的原子可由选择器明确应用到主角或当前选中的道侣。灵根、身份和功法属于主角；衣着、性格、年龄、能力、背景属于道侣。跨目标选择只覆盖这个显式交集，不推断不存在的 MVU 字段。

## [S6] 单份目录与原子引用

发布目录保留三块数据：`sources` 每个 MOD 版本保存一次来源，`presets` 每份正文保存一次，`atoms` 只保存按字段分组的同文件数组坐标。没有原子正文、原子独立 ID、摘要副本、跨文件引用或全局内容去重表。

```ts
export type DirectorySource = {
  packageId: string;
  version: string;
  displayName: string;
};

export type ProtagonistScalar = Exclude<
  keyof ProtagonistFields, 'fortunes' | 'techniques'
>;
export type DirectField = 'protagonist' | 'companion' | 'opening'
  | `protagonist.${ProtagonistScalar}`
  | `companion.${keyof CompanionFields}`;
export type ItemField = 'protagonist.fortunes'
  | 'protagonist.techniques' | 'companions'
  | `companions.${keyof Companion}`;
export type ItemRef = Readonly<{ presetIndex: number; itemIndex: number }>;

export type AtomicOptions =
  Partial<Record<DirectField, readonly number[]>> &
  Partial<Record<ItemField, readonly ItemRef[]>>;

export type OpeningDirectoryV1 = {
  schemaVersion: 1;
  data: {
    sources: DirectorySource[];
    presets: (OpeningPresetData & { source: number })[];
    atoms: AtomicOptions;
  };
};
```

目录内的 `OpeningPresetData` 已受目录 v1 约束，不为每份正文重复内嵌 Envelope。`.dymod` 内联集合和单文件手工导出使用 S10/S11 各自的版本边界，不能混用解码入口。

| 字段组 | 引用 | 值的唯一位置 |
| --- | --- | --- |
| `protagonist` | 预设下标 | `values.protagonist` 的人物资料字段；排除另属修行步骤的气运与功法 |
| `protagonist.<单字段>` | 预设下标 | 该预设的对应字段 |
| `companion`／`companion.<字段>` | 预设下标 | 局部预设提供的当前道侣字段组合／单字段 |
| `protagonist.fortunes`／`techniques` | `{ presetIndex, itemIndex }` | 对应列表的完整业务项 |
| `companions` | `{ presetIndex, itemIndex }` | 整个道侣，itemIndex 为道侣下标 |
| `companions.<字段>` | `{ presetIndex, itemIndex }` | 此道侣的指定字段 |
| `opening` | 预设下标 | 完整的固定文本或情景对象 |

字段 key 是此闭合类型集合，不接受任意属性链。渲染器使用显式字段 getter；`companions.realm` 的 `itemIndex` 表示第几个道侣，不是字符或属性序号。引用采用具名对象而非位置元组，遵循仓库持久协议规范；字段名的少量重复不通过复制正文来补偿。功法与气运的内部名称、效果、熟练度作为同一业务项，不机械拆成独立候选。

投影只对确实提供的非空值／业务项生成候选，不从默认值、空字符串或空数组制造候选；零熟练度等合法数值仍随业务项保留。独立多字段局部预设既作为广场中的“局部组合”可整体应用，其字段也进入对应原子组。步骤内 `protagonist` 候选仅在存在非空人物资料字段时产生，取值排除 `fortunes/techniques`，选人物不会连带改写修行步骤；整份多步骤组合仍从广场应用。作者预览和发布使用同一投影函数，客户端只解析已有引用。

所有坐标必须为非负安全整数，来源和目标数组存在，对应字段非空且类型匹配，同组无重复坐标；目录发布校验还须证明投影完整覆盖。Zod 从 `unknown` 解码 Envelope，动态 `atoms` key 白名单拒绝拼错／未知类型，普通 Envelope 未知可选字段遵循仓库归一化规则。一个坏引用拒绝整份新目录，不把部分损坏当成合法空列表。

下面是完整的最小目录示例：

```json
{
  "schemaVersion": 1,
  "data": {
    "sources": [
      {
        "packageId": "mod:pub_v1_00000000000000000000000000000000.openings",
        "version": "1.0.0",
        "displayName": "青丘开局合集"
      }
    ],
    "presets": [
      {
        "source": 0,
        "entryId": "entry_00000000-0000-7000-8000-000000000001",
        "displayName": "青丘来客",
        "scope": "complete",
        "values": {
          "mode": "simple",
          "protagonist": {
            "name": "林青",
            "race": "狐族",
            "spiritRoot": "火灵根",
            "identity": "青丘散修",
            "fortunes": [{ "name": "天生剑骨", "description": "剑道修行更为顺遂。" }],
            "techniques": [{ "name": "归元诀", "description": "凝气归元的基础功法。" }]
          },
          "opening": { "kind": "fixed", "text": "暮色渐深，你来到山门前。" }
        }
      }
    ],
    "atoms": {
      "protagonist": [0],
      "protagonist.name": [0],
      "protagonist.race": [0],
      "protagonist.spiritRoot": [0],
      "protagonist.identity": [0],
      "protagonist.fortunes": [{ "presetIndex": 0, "itemIndex": 0 }],
      "protagonist.techniques": [{ "presetIndex": 0, "itemIndex": 0 }],
      "opening": [0]
    }
  }
}
```

目录刷新时整体替换这三个表；未完成选用或冲突对话框固定原目录实例，完成后再释放，禁止拿旧坐标查询新目录。导入时复制值，草稿不保存目录坐标，也不会反向修改候选。来源提示最多保留包 ID／版本／预设 ID，来源变化不回写玩家已编辑的值。

不同父预设中相同的字段可以分别存在，这是独立编辑的正文；本设计消除的是额外原子副本和重复来源，不做全库字符串驻留或跨作者正文归并。

## [S7] 导入、覆盖、冲突与撤销

应用函数接收当前草稿、明确目标和已解析的值，不接收远程 URL 或安装计划，输出一个新草稿及 `applied / skipped / conflicts` 的展示结果。只有结果确认完整后才一次替换当前草稿。

1. 校验输入。完整预设先建立该模式默认配置；局部／原子从当前配置复制，只处理提供的字段。
2. 按 S8 过滤当前模式不允许的字段，并收集具体跳过原因。来自 Workshop 的灵根／气运不是本地随机结果，不能伪造抽取完成状态。
3. 单值覆盖，气运／功法／道侣按名称追加。同类型、同目标、trim 后完全同名一律进入冲突，即使内容完全相同；不按内容自动合并，也不做拼音、大小写或 Unicode 模糊归并。
4. 有冲突时集中选择保留／整项替换；替换列表项保持原位置，新项按来源顺序追加。取消整次操作保持原草稿。
5. 无冲突或冲突已解决后一次提交。全部被跳过或全部保留时显示无变更，不制造撤销记录；跳过摘要紧邻结果。

完整预设的列表是完整替换，`companions` 缺失即为空，不残留前一套人物；此时内部名字重复早已被 schema 拒绝，不与旧整局的同名内容弹冲突。步骤中选用其中一个原子，则始终按局部规则处理。

姓名、种族等跨主角／道侣的兼容字段在选择器中显示当前目标，绝不把“选一个种族”解释为“新建这个道侣”。道侣整项始终添加到道侣列表；步骤中的主角人物候选只填人物资料，不能连带改写修行步骤，也不能把主角专属功法／灵根隐式转换为道侣数据。

局部 `companion` 组合始终作用于当前道侣；如果它修改姓名且与另一个道侣同名，也按同名冲突处理，选择替换时保留当前编辑人物的整份最终值并移除被替代的同名项。最终列表必须名称唯一，不能让重命名绕开记录键约束。

保留最近 20 次预设应用、删除与模式切换的内存快照；连续普通输入沿控件原生撤销，避免每个键入都复制整局。撤销恢复本次操作前的配置及必要模式状态，不重新执行来源预设；随机抽取本身不提供撤销／返还次数。刷新后恢复最新草稿，不承诺跨刷新撤销历史，也不持久化预设叠加层。

## [S8] 原版模式、随机与初始化映射

### 强制规则

| 规则 | 简单 | 普通 | 困难 |
| --- | --- | --- | --- |
| 主角姓名 | 必填 | 必填 | 必填 |
| 姓名外的通用人物字段 | 手动编辑 | 手动编辑 | 手动编辑 |
| 境界 | 自由文本 | `未修炼 / 练气一层 / 筑基初期` | 固定 `未修炼` |
| 灵根 | 手动编辑 | 最多抽 10 次，开始前须有结果 | 最多抽 3 次，开始前须有结果 |
| 功法 | 可编辑多项 | 可编辑多项 | 可编辑多项 |
| 气运随机次数 | 不限 | 10 次 | 5 次 |
| 手动／Workshop 气运 | 允许 | 跳过 | 跳过 |
| 道侣 | 允许多项 | 跳过 | 跳过 |
| 气运是否必选 | 否 | 否 | 否 |
| 逆天改命／自选 | 原版可用 | 逆天可用，自选不可用 | 均不可用 |

原版只有一个功法文本框和一个道侣表单，不构成新版列表数量限制。普通／困难的手动灵根、手动气运、道侣和越界境界在应用时提示并跳过，开始前再次校验；不保留旧 DOM 中隐藏自定义气运仍泄漏到输出的行为。

显式切换模式保留通用人物文本及功法；清除新模式不允许的手动内容，列出清除项并可撤销。按原版重置灵根结果、气运候选与选中项、抽取次数及合欢／重口／自选状态；单纯切步骤不重置。载入完整预设也建立新的模式会话，不能从发布数据恢复抽取次数或结果。恢复同一聊天的本地草稿可以恢复已有抽取状态；导入共享 JSON 不恢复它。

### 随机算法边界

通用随机状态约束由 Catalog 的 `validateOpeningRandomRules` 统一实现，开始校验和抽取操作复用；Catalog Data 的 `validateOpeningRandomState` 只核对版本池成员与可达索引，不重复模式、次数或候选结构校验。

将真实原版数据和算法从巨型字符串中有限提取为可验证的纯函数，不重新设计概率。灵根品级比例保留凡／黄／玄／地／天的 `45/30/15/8/2`，属性池保留其原品级分组。

气运保留非合欢时简单／普通 10 个候选、困难 5 个候选及单项锁定；合欢时普通和合欢各 5 个，每类最多选一个。简单自选面板允许原版多选。逆天改命保留原先按普通池索引进行 5% 替换的行为，不改为从全部真气运均匀抽取。未识别性别分支的原始合欢池及重口追加行为也沿原版，不额外承诺该开关是严格的内容过滤器。

使用固定 RNG 的测试验证次数、候选、锁定和版本池选择等可观察行为。v52/v53 仅“三足金乌”“祖龙血脉”“赘婿战神”三条内置气运描述不同；不为此复制整个创建器。随机状态只由本地抽取操作产生，预设无随机池、权重或候选资格字段。

### 草稿到初始 MVU／设定

初始 MVU 以 当前 `OPENING_CORE_VERSIONS` 已核对共享的 ZOD 结构为准。以受支持的初始楼层 MVU 结构建立本次干净的 `stat_data`，保留 MVU envelope 中并非开局负责的元数据；不对旧存档执行此转换。名字作为记录的字面键，不拼进动态点路径。

| 输入 | 初始状态目标 |
| --- | --- |
| 主角姓名／性别／容貌 | `stat_data.主角.姓名 / 性别 / 容貌`；补齐旧确认按钮漏写的已有字段 |
| 主角种族／身份 | 当前聊天的开局设定正文；原 ZOD 没有对应主角字段，不把身份当作宗门 |
| 境界／灵根 | `主角.境界 / 灵根`；普通／困难灵根来自当前本地抽取结果，境界不做数值换算 |
| 功法 | `主角.功法[名称]` 的 `描述 / 类型 / 境界 / 熟练度`；后三区未提供时 `未知 / 未入门 / 0` |
| 气运 | `主角.气运[名称]` 的 `效果`，初始 `类型=被动 / 使用状态=常驻 / 压制状态=正常`；不写 ZOD 不存在的 `剩余次数` |
| 道侣 | `道侣[姓名]`，性别、种族、境界、性格、外观、神通、背景来自对应字段 |
| 道侣默认 | `状态=正常 / 亲密=100 / 生命=100 / 灵力=100 / 修为=0 / 道心=50 / 身高=未知 / 心声=无`；性别／境界／性格／外观缺省未知，种族缺省人族，神通缺省无 |
| 道侣年龄／衣着 | 开局设定正文，不扩张 ZOD |
| 世界及其它初始数据 | 保留原版初始化规则：主角资源基线、炼丹／炼器默认，世界时间／地点未知、危机无、动向空；人物、灵宠、机遇、绝色榜、玉简等从初始默认集合建立 |

境界使用 `Companion.realm` 一个字段，原版导入的 `companionClass` 归一化到它，不同时维护两份相同含义。无气运、功法、道侣分别写空记录。名称冲突在草稿解决，最终转换不静默覆盖记录。

设定正文沿原版中文模板生成，主角一条、每门功法一条、每个气运一条、每位道侣一条，写入本次专用开局说明世界书。条目名包含人物名和功法／气运名，方便玩家单独修改、停用、删除；保留多行叙事，不把内部 JSON 当作提示词。生成首轮时按顺序拼接同一批条目正文。条目使用原版常驻、角色定义前插入、禁止递归策略。说明书不自动绑定聊天、角色或全局启用；不复制原聊天世界书，也不改动原书或已有绑定。蓝灯属性仅在用户自行启用该书后参与原生扫描。完成后只转换可识别的历史 JSON 条目，保留其它用户编辑。固定开场／情景不用于自动推断 MVU 字段。

源码证据：[v52 源卡](../../packages/catalog-data/data/cards/5.2.0/source.json)、[v53 源卡](../../packages/catalog-data/data/cards/5.3.0/source.json)、[字段参考](../../apps/workshop/public/workshop/mvu-fields.md)、[原版运行机制](./daoyuan-v53-character-card-runtime.md#74-开局创造人物2)。两版 ZOD 相同，但 MVU 引擎导入不同，宿主验收不能只测其中一版。

## [S9] 发布组合、目录读取与缓存

### 集合、对象和原子发布

每个 `available` 包按现有 SemVer 排序选首个 `available` release，读取该版本所有预设；最新版本删去预设时不回退到更早的“含预设版本”。Yank 后沿普通目录规则回落上一可用版本，withdraw 移除整个包，restore 重新投影。没有可用预设时发布合法空目录。

来源按包 ID 稳定排序，预设按来源顺序与该 release 的 `openingPresetOrder` 排序，原子按预设／列表顺序投影。相同输入产生相同 canonical bytes。目录不存发布时间、最终 Index hash 或会随读取变化的字段；相同内容可跨 Registry generation／descriptor 续期复用同一对象。

RegistryIndex v2 新增 `openingDirectory: { pathname, sha256, byteLength }`，路径形状为 `workshop-static/registry/v1/opening-directories/<sha256>.json`。沿用存储命名空间的 `v1` 不代表 Index 或目录 schema 相同。目录 canonical UTF-8 上限 8 MiB；超限在 publication ready 前明确拒绝，不截断内容、不临时分片，不移动 current 指针。

发布顺序固定为：

1. 在现有 Registry frozen mutation、队列与 fence 中确定目标可见 releases。新 release 使用本次已验证发布材料，存量使用固定可信 snapshot 下的精确 ReleaseDocument。
2. 生成并校验目录，写不可变目录对象，再读回 hash／长度。
3. 将 locator 放入最终 Index，写并读回 Index；签 descriptor，最后通过既有 CAS 推进 current。
4. 发布、撤下、恢复、yank 和影响可见集合的元数据变更均走同一 owner；失败重放及 reconciliation 继续复用现有记录。

扩展当前 `RegistryPublicationObjectKind` 和 ready 闭包以包含目录，不新增队列、定时目录同步任务、第二指针或双写 Registry。只有 descriptor 续期而集合不变时直接复用 locator。普通请求、步骤切换和作者之外的消费者不得扫描所有 releases 来组装目录。

### 一次读取的精确含义

新增 `/workshop/embed/opening-presets` 轻只读桥和 `/workshop/api/registry/opening-directory` 同源 GET API，维持现有 user access gate。创建器独立创建这个数据桥，不要求已安装 Workshop host，也不建立安装会话。现有 `/workshop/embed/:path*` 的嵌入 CSP、`WorkshopBrowserAuthProvider`、登录动作和 gate 恢复路径可复用；需要授权时显示 gate，已授权时只交换数据。对 gate 的“词条”文案做必要的场景适配。

API 使用现有 get-only pointer 与 materialized reader，依次验证当前 descriptor 签名、信任根、content base、Index 路径／长度／hash、目录 locator 与完整目录。**每次交互读取都重新验证 descriptor 的完整有效期，即使命中已有 snapshot 缓存**；现有 SSR reader 允许过期 descriptor 的策略不能直接沿用到交互数据读取。

响应直接是 `OpeningDirectoryV1` 原 canonical 字节，不再套完整 Index、descriptor 或每份 ReleaseDocument。服务器完成可信来源验证；Vue 的真实性边界是受保护的 Workshop 同源 HTTPS 响应与严格绑定的桥消息，Vue 再做 schema／字段引用检查。不能把这描述成 Vue 独立验证了全部签名，也不为追求这个名称重复传输整套安装证明。

桥消息使用新的 Envelope v1，只包括 `ready / load / result / error` 四种消息。`ready` 不携带业务数据，允许父页在绑定的 iframe 上响应 `load`；`load` 带父页新生成的 nonce 和 requestId，`result` 回传这两项及 `directoryBytes`，`error` 回传这两项及有限错误 code。Vue 绑定预期 Workshop origin 与自己创建的 `contentWindow`；桥确认 `event.source === parent`，首次 load 固定父 origin，此后两端检查精确 origin/source 和 nonce，响应只发给该 origin。只接受读取／刷新，不接受 URL、路径、脚本或宿主命令。结果 UTF-8 不超过 8 MiB；未知版本、超时、重复响应、其它 iframe 消息均不进入草稿。失败使用 `unauthenticated / forbidden / unavailable / incompatible / invalid-directory` 等有限类别，不泄露服务端细节。

gate 页面被 proxy 重写后不会运行正常桥代码，因此为该入口复用一段无数据的 ready 握手：load 后回传对应访问错误，父页将同一个 iframe 展开为授权区域。授权完成后的导航重新握手，旧 requestId 作废。不能让隐藏的 gate 靠读取超时来驱动登录，也不向未经 nonce 绑定的窗口发送目录。

首次打开预设区域只触发一次数据读取，多个步骤共用同一个 promise 与已校验结果。切步骤、搜索、分页、查看候选和点击选用均为零新增预设数据请求；必要的授权页面／静态资源请求不伪称不存在。重开创建器或用户主动“刷新目录”才检查新目录，不轮询；刷新失败保留本实例已校验目录并注明未更新，不将已有草稿清空。失去访问资格后不继续显示新的远端内容；已复制到草稿的个人配置不回收。

### 缓存层的承诺与限制

| 层 | 策略 | 对玩家操作的意义 |
| --- | --- | --- |
| 不可变目录对象 | 复用对象发布的 `public, max-age=31536000`，内容 hash 为路径；Cloudflare 对该 JSON 路径必须有明确缓存 eligibility 规则 | 服务端重复读取可以命中同一长期 CDN 对象；新内容换 hash，旧对象不必全量 purge |
| 现有 current discovery | 浏览器 `max-age=0, must-revalidate`，共享边缘 60 秒，ETag；本特性不改变它 | 用于 Registry 发现；读取 API 自身走现有私有 pointer owner，不再额外从浏览器请求 current |
| 受保护 API／桥 | API `private, no-store`，provider／CDN no-store；桥受权限控制，不作为公共 ISR 数据页 | 保留访问边界；浏览器不长期缓存此 API 响应，也不按用户重建目录 |
| 已挂载 Vue | 一个目录实例及本地列表状态；无 Service Worker、IndexedDB 目录副本或定时刷新 | 首次加载后，各页面与步骤只做本地渲染／取值 |

因此这里**不是 Vue 进入每一步都请求长期 ISR 页面，也不是客户端临时从 Registry 组装信息**。长期缓存的是发布好的不可变目录；受保护的薄读取只传递它。保留现有 materialized runtime 的缓存／并发合并能力，按目录 hash 复用验证结果，不另建持久目录数据库或缓存框架。

静态缓存 header 不能证明 Cloudflare 命中；JSON 默认缓存资格及 R2 自定义域名配置必须在授权的 Preview 中核实响应。不能为减少一次只读桥而把有访问门槛的预设正文改为匿名 API，或给普通 Registry API／R2 全桶放宽任意 CORS。

复用证据：[可信发布内容读取](../../apps/workshop/src/modules/registry/server/materialized-release-document.ts)、[materialized reader](../../apps/workshop/src/modules/registry/server/materialized-registry-reader.ts)、[descriptor 有效期](../../apps/workshop/src/modules/registry/domain/snapshot-descriptor.ts)、[发布 owner](../../apps/workshop/src/modules/registry/server/publication/service.ts)、[对象发布](../../apps/workshop/src/modules/registry/server/publication/object-publisher.ts)、[访问分类](../../apps/workshop/src/modules/access/server/proxy.ts)、[Cloudflare 默认缓存规则](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)、[R2 公共对象交付](https://developers.cloudflare.com/r2/buckets/public-buckets/)。

## [S10] 作者编辑、MOD 格式与兼容演进

### 作者体验与签名内容

现有草稿编辑器新增“开局预设”分组，和角色、世界书、Regex 的运行内容分开。创建时选择“完整开局／局部组合”；完整表单提供全部字段，局部表单由作者明确勾选要提供的字段，不用空值冒充缺失。独立气运／功法等是只有一项内容的局部组合，无需增加七八个新的存储条目类型。

作者可调整预设顺序、复制、删除、编辑，在旁侧预览“完整载入效果／各步骤可选内容／模式跳过项”。原子自动生成并只读预览，不要求逐项发布开关；模式相关警告不把原本有用的跨模式局部组合判为坏包，结构错误和重复名则阻止提交。开场预览采用文本展示，不执行正文中的代码。

Manifest v2 的签名 `payload` 新增内联 `openingPresets`，按稳定 entry ID 建表，`ordering.openingPresetOrder` 必须是 key 的精确排列。ReleaseDocument v2 投影相同集合与顺序。使用同一个 `OpeningPresetData` 的内容字段，不在 map value 重复它的 entry ID；纯函数边界负责 map 与目录数组转换。

不新增 `openings/*.json` 文件体系。正文直接受已有 Ed25519 protected payload 签名覆盖；实际运行条目、README、样式仍走原有 `files` 闭包。纯预设归档可以只有 `manifest.json`，`entries={}`、运行顺序为空、`files=[]`、依赖为空；至少有一份预设。混合包的全部文件、预设正文、签名及 Manifest↔ReleaseDocument 一致性仍须验证，随后只有已知运行条目进入 Tavern projector。

发布内容合法性调整为“运行条目总数 + 预设数至少一项”。Index v2 增 `counts.openingPresets`，依赖数允许零；存在运行条目时继续遵守现有核心／角色池等真实依赖规则。纯数据无需假依赖，含预设不强制依赖新创建器。普通角色条目不能借此绕过其独立注入依赖。

纯预设包的详情主操作为“在开局中使用”，显示安装不可用的原因。resolver 候选也必须按真实运行计数排除纯数据版本，直接安装请求得到“仅含预设，无可安装内容”；不能只隐藏按钮后让底层生成空 plan／ledger。普通运行依赖如果指向仅含数据的版本，验证时明确拒绝，不伪造可安装候选。

混合包仍可主动整包安装及其依赖。安装预览仅提示“含 N 份开局预设，可在开局界面选用”，无默认选用、预设开关或单独安装状态；其它运行条目仍可按原规则调整。Tavern inventory、plan、snapshot、ledger 不为开局数据增加成员或版本。

### 持久合同登记

遵循 [schema-evolution.md](./schema-evolution.md)。当前各版本必须按原 wire 验签／验 hash 后再归一化；不改写已发布 v1 的接受集合。

| 边界 | writer／storage／reader 与本次演进 |
| --- | --- |
| 开局正文／目录／草稿／桥 | 新边界分别从 Envelope v1 起；目录与创建器独立交付、草稿持久存在，未来升级须保留仍可到达的历史 reader |
| AuthoringDraft | v1 → v2；浏览器、数据库、旧编辑页均可能带来旧值，v1 归一化为空预设集合；新写入只发 v2 |
| SubmissionContent | v1 → v2；提交和验证快照冻结独立预设集合，不只改作者 UI |
| Manifest／ReleaseDocument | strict v1 → strict v2；历史签名包、不可变 RD 与下载文件继续可读，v2 内联新集合及新计数合法性 |
| RegistryIndex | v1 → v2；增加 locator、计数和纯数据合法性。v1 归一化为无开局目录／预设，不原地改旧索引 |
| Registry package／exact release／entries HTTP | v1 → v2；支持纯预设的零运行条目、零依赖与空 entries 响应，v1 decoder 保留原非空／正数约束并归一化。其它不受影响的 Registry HTTP 仍为 v1 |
| current descriptor | 保持 v1，仍签 Index 的 hash／路径／长度；不平行新增一个目录 current 指针 |
| 内嵌内容的持久外层 | `ValidationSnapshot`、`PackageReleaseAuthoringSnapshot`、`PublicationBuild`、`PackageRelease`、`RegistrySnapshotPublicationSource` 的 v1 → v2；恢复旧任务用对应历史 decoder，不让外层旧版本悄悄接受不同内层语义 |
| 只有 ID 的命令与 runtime 安装协议 | wire 未变化的不升级；安装 reader 只增加认识新归档内容所必需的解码，运行库存语义不变 |
| 数据库与发布对象记录 | 通过现有 migration 系统前向追加 JSON schema 约束与目录 object kind，禁止修改已发布 SQL／journal 或重基线 |

保存 API 继续按分区命令合并服务端当前草稿；基本信息、普通条目等既有 v1 命令只更新自己拥有的分区，保留它们不认识的开局预设。新增开局分区使用 v2 命令，要求 `expectedRevision` 匹配；过期修改返回现有 `DRAFT_REVISION_CONFLICT`，界面保留未提交编辑并提示重新载入。不存在由旧页面提交完整旧 Draft、经 Zod 丢弃新集合后整份覆盖的路径，因此无需再引入独立的 schema 冲突协议。

部署按 expand → writer 切换进行：先交付 v1/v2 readers、相应数据库约束与明确版本错误，再交付目录生产／读取和创建器，最后启用 v2 作者与 publication writers。旧待执行任务按原输入解码；已签名或已准备的历史不可变对象原样保留，未签名的新输出使用当前格式，不复用旧版本号改变内容。

历史重放保留其内层身份：已冻结的 signed Manifest v1 仍以原 v1 验签并重建同一 ReleaseDocument v1；新的签名 build 使用 Manifest／ReleaseDocument v2。PublicationBuild v2、PackageRelease v2 可封装已验证的历史内层版本，不对不可变字节重签或重新编码。仅延长 descriptor 有效期时可复用原 Index v1/v2；产生新的目录内容时写 Index v2。

**旧 Index reader 会拒绝整个 v2 current，不只是拒绝新预设包。** 发布前须先铺设兼容 reader 和刷新／升级提示；旧缓存 Workshop 页面需要刷新，独立 Scripts host 需要更新。不能承诺旧客户端透明继续使用新 Index，也不为此保留第二套 Registry。回滚必须保留读取已写 v2 字节的能力，关闭新 writer 不等于可回到仅 v1 reader。

历史 reader 的删除另需库存、不可变引用、缓存／存储保留期和独立版本窗口的闭包证据；本次不删除。当前数据仍全部是 v1 时，不运行破坏性清库或重新签发历史包来“简化”演进。

证据：[MOD 合同](../../packages/catalog/src/embed/protocol/workshop-dymod/contracts.ts)、[作者草稿](../../apps/workshop/src/modules/content/domain/draft.ts)、[提交内容](../../apps/workshop/src/modules/validation/domain/submission-content.ts)、[Index](../../apps/workshop/src/modules/registry/domain/snapshot-index.ts)、[resolver adapter](../../apps/workshop/src/modules/local-preview/domain/resolver/adapter.ts)、[发布对象记录](../../apps/workshop/src/modules/registry/server/publication/persistence.ts)。

## [S11] 聊天草稿与旧预设

草稿存于 Tavern origin 的 localStorage，键继续使用 `daoyuan.opening.draft.v1:<encoded avatar>:<encoded chatId>`；不使用展示名、当前楼层序号或目录坐标代替聊天身份。当前写 Envelope v2，读取 v1/v2，保存规范化配置、当前步骤、本地抽取状态及可选未完成提交记录；不保存目录正文或 MOD 安装状态。

当前开发中的 v2 target 只保留 avatar、chatId、characterName、coreVersion、messageId、swipeId；`cardManifestHash` 是构建时分类结果，不验证当前用户卡内容，不再参与聊天身份。线上 v1 仍先验证历史哈希字段形状，读取时在内存移除，不能与最新分类哈希比较；旧 pending 恢复一条 JSON 设定。正常保存只写 v2，同 key 的旧 reader 会拒绝新版本并保留原文。线上 v1 尚无清理或到期证明，保留其 reader。

输入约 400ms 防抖保存，模式／预设应用后立即保存；进入授权、导出、开始前主动 flush。保存成功才显示“已保存到当前聊天”。配额不足、浏览器拒绝保存、损坏或未知版本分别显示错误；不把坏值默认为空草稿后覆盖原键。允许导出可读取原文作备份，并由用户明确重置；无可靠聊天身份时只允许内存编辑与导出，暂停自动保存和开始。

切换聊天停止当前加载／生成／提交，清除当前挂载的草稿引用，再按新键恢复。检测到同一草稿的外部 storage 更新时，未提交编辑保持原样并提示重新载入，不能静默覆盖。首版不提供多人协作、跨设备同步或多窗口同时开局；单个 Tavern window 内以聊天 ID 复用同一提交 promise，防止重复点击和多个消息 iframe 重复写入。

用户手动保存配置可导出新的开局预设文件：一份用 `OpeningPresetV1`，多份使用 `{schemaVersion:1,data:{presets:OpeningPresetData[]}}` 的独立集合 codec。导出时不含聊天身份、抽取计数／证明、宿主状态或提交记录；普通／困难模式提示导入后须重新抽取。纯文件导入和 Workshop 选用共用应用规则。

原版 `daoyuanCharacterPresets` 保留，只读解码已存在的保存集合与原版 JSON 单项／多项导出。`char*`、`companion*`、`currentMode` 等已知字段显式映射；原 `companionClass` 变成 `realm`，单个 `customFortuneName/Desc` 与 `customFortunes` 都可归一化。旧自由文本功法转换为名为“自定义功法”的单项，其全文作为描述，不猜测文本中哪一段是功法名。旧 `hardModeSpiritRootValue` 可供查看，但导入共享文件时不恢复抽取资格。

旧键不删除、不原地改写；新保存只输出当前格式。现有非空字段不能被未知旧字段覆盖，解析失败的文件不污染草稿。旧预设保存列表和按聊天自动草稿是不同生命周期，不自动将一个历史预设认作当前聊天已抽取／已开始的事实。

## [S12] 开始游戏、持久确认与失败恢复

### 开始门槛

同时满足以下条件才执行：目标为当前 `OPENING_CORE_VERSIONS` 已登记的单角色聊天；当前渲染楼层是唯一的 assistant 初始楼层，当前 swipe 原始文本为已核对的备用开局标记 `[重塑仙缘]`；没有用户消息、后续剧情或已完成开局标记；MVU 已初始化，实际写入字段经过当前宿主 Schema 接受；服务端聊天读回仍可安全替换。历史 v1/v2 pending 保留原版未开局 MVU 资格检查，当前开局不要求整份 MVU 等于原版默认模板。

源卡默认 greeting 是其它 HTML，备用 greeting 才是该标记；新 Regex 沿原方式渲染该入口，不接管所有 greeting。已经游玩的聊天、群聊、未知角色卡、旧版完成开局、被手工改造成类似标记的非初始数据或无法证明初始状态的目标，均只允许查看／导出草稿并提示新建聊天。不能通过“覆盖存档”按钮绕过此门槛。

冻结卡／聊天／楼层／swipe 身份、原消息、源世界书名称、配置和 attempt ID。开始前读回核对服务端与当前初始状态。生成期间只核对聊天目标和首楼内容，保留宿主更新的计时世界书等元数据，不维护元数据字段白名单。未完成初始化的读回还必须确认服务端只有首楼，避免覆盖另一窗口新增的消息；这些消息数量只是本次观察结果，不写入 pending。目标改变或首楼被改写时停止，不向新聊天落结果。

2026-10-13 核对边界收窄：开始、生成和恢复只检查同一目标／swipe、唯一 assistant 初始楼层、当前正文和当前 swipe 仍为 `[重塑仙缘]`、没有其它开局完成标记，不要求整个消息或聊天元数据快照相等。生成期间核对当前正文；提交时核对初始服务端记录，最终写入前再核对最新服务端记录和当前内存，不在每次世界书读写前后重复核对正文。消息以最新服务端版本为底稿，保留当前 swipe 的 EJS 已渲染标记，只替换当前正文、当前变量的 `stat_data` 和本次完成凭据。聊天元数据采用顶层合并，服务端已有值（包括 null、false、空串及整个嵌套对象）优先，补入宿主在内存中初始化的缺失顶层字段；不递归补回已删除的嵌套字段或数组项。通过原生 `saveChat({withMetadata})` 保存，独立读回与恢复统一以同次保存的 attemptId／worldbookName 完成凭据确认，允许宿主后处理正文、MVU 或 swipe 信息。错误列出真正冲突的字段路径，不输出字段值。移除生成前的额外同步保存，不添加元数据字段白名单或新的持久状态；草稿 v1/v2/v3、pending 和完成凭据格式保持原有兼容读写。

未完成尝试的说明书聊天绑定随首轮保存一并解除，读回成功后再维护世界书和其它绑定，避免旧解绑操作提前保存整份聊天。合并元数据同时更新宿主的内存对象，保留纯显示字段，后续原生保存不会回写旧值。服务端已存在本次完成凭据时只清理 pending、转换书及解除其它绑定，聊天绑定留到宿主重载后维护，避免旧 iframe 重写已完成聊天。

### 固定顺序与有限进度

2026-09-13 可编辑条目修正：聊天草稿新写 Envelope v2，pending 冻结 `settingEntries: [{comment, content}]`，不再保存或核对整本源书快照和 hash。v1 reader 从旧冻结 values 恢复一条原 JSON “开局设定”，旧尝试不强制拆分，已有书不改写。同一 localStorage key 读 v1/v2、只写 v2；旧客户端拒绝 v2 并保留原文。

新书根 `extra.daoyuanOpening` 使用独立 v1 写入凭据，仅含 attemptId、avatar、chatId，与正文无关；旧版条目上的 v1 ownership 仅保留识别 reader。新版普通条目不含 ownership 或内容 hash。完整写入凭据或当前聊天已绑定目标书，可以证明写入已完成；之后用户修改标题、正文、开关、条目数量和元数据都不做全文比对或补写。尚未绑定且没有任何写入证明的空书仍按中断处理，可换书重试，不增加持久阶段字段。

1. **准备首轮。** 校验最终草稿、模式和必要抽取。固定开场直接取得文本；生成开场用 `generate({ preset_name:'in_use', generation_id:attemptId, overrides:{chat_history:{prompts:[]}}, user_input, injects })` 返回文本，输入由冻结人物／功法／气运／道侣与情景构成，排除创建器历史。创建器此时尚未写入本次 MVU、世界书或聊天内容。
2. **保存待提交记录。** 首轮准备好后保存 `{attemptId, target, baseline, values, firstText, settingEntries, worldbookName}`。baseline 只保留原消息和源书名称。无法保存则不进入宿主写入；重试复用首轮和待写条目。
3. **写本次开局说明书。** 用包含 attempt ID 的唯一书名，仅保存本次设定，不复制原聊天世界书。创建空书、写条目及根凭据后读回写入证明，不能把空书创建当作正文成功。已存在且有本 attempt 凭据，或历史版本／用户已绑定当前聊天的目标书直接复用；仅将带历史凭据且可完整解码的 JSON 设定拆为中文条目，保留其它用户编辑。转换失败或不支持直接保留，不阻断提交。创建器不自动绑定或启用世界书；当前开局的目标书若被历史版本绑定，移除该确切书名的聊天／当前角色／全局绑定，其它绑定保留。说明书仅供查看、编辑和手动使用；首轮注入与初始 MVU 不依赖该书启用。
4. **提交同一初始楼层。** 从冻结配置生成初始 MVU，建立完整的目标消息：只改当前 swipe 的文本、variables 和 `extra` 完成标记，保留其它 swipe 的文本、variables、`swipe_info` 及当前分支的原生元数据包装。复核目标后，经已验证的 `SillyTavern.getContext().chat` 在同一同步操作中替换该消息槽位，随后使用宿主 `saveChat()` 保存锁。通过 `/api/chats/get` 绕过内存读回，核对与首轮及 MVU 同次保存的 attempt ID 和世界书完成凭据。不能将完成标记单独提前保存，也不自行调用全量 `/api/chats/save`。
5. **完成后刷新。** 服务端结果匹配才清除本地未完成记录，保留草稿供导出，再刷新该消息／聊天，使创建器由首轮替代。不能先销毁 iframe 再靠它补写唯一成功标记。

持久状态只需要“没有待提交记录／已有准备结果／服务端完成标记”；UI 可展示准备、保存、检查三个进度，不再持久化一套会与宿主数据不一致的多阶段状态机。首次世界书写入通过独立根凭据及读回判断，不增加单独日志表。

已固定酒馆助手的 `setChatMessages` 单消息重载会重建 `swipe_info`，其多 swipe 重载又会把整个分支元数据当作消息 extra；二者都不能满足原生分支数据保留。上述小型宿主适配负责同步构造并写入完整消息，持久化仍由原生保存锁完成；不修改酒馆助手，也不引入第二个聊天保存器。

恢复读回允许聊天已有后续消息；读取到首楼同 attempt/worldbookName 的完成标记时，只对该确切书名进行非阻断 JSON 迁移与解绑，再清理 pending，不自动刷新页面。该标记与首轮及初始 MVU 同消息保存，已经证明开局提交；此后用户删条目、重写正文、删除整本书或重绑世界书都不影响完成恢复，也不重置 MVU。

初始 MVU 由草稿决定，创建器不主动调用 `Mvu.parseMessage()` 覆盖玩家配置。生成首轮继续遵循当前酒馆预设和世界书规则，HTML、变量块、代码围栏及宏原样保存，仅检查非空、16384 字符上限和创建器占位标记；开始与 pending 恢复使用同一规则。固定开场预设仍保留已发布的普通文字／基础 Markdown 契约，未改变其存储或发布格式。文本不进入创建器自己的 slash 拼接、`eval` 或 Vue `v-html`；提交后的格式处理及变量更新交给酒馆既有规则。

`generate()` 会发宿主事件，清理注入也可能触发已有保存；它不等于隔离事务。冻结目标和阶段后复核必须保留。生成失败或取消时保留可编辑草稿；进入设定写入后配置冻结，重试只提交同一冻结结果，不重新生成或回到任意编辑后覆盖；无标记空书的重试仅更换 attempt 身份与目标书名。

### 失败结果

| 失败点 | 确定行为 |
| --- | --- |
| 模式／目标／文本不合法 | 不写入，定位具体问题；继续编辑或新建聊天 |
| 模型失败或用户停止生成 | 不执行本次开局写入；草稿可继续编辑／重试 |
| 本地待提交记录保存失败 | 不开始宿主写入，提供导出与重试 |
| 世界书创建／正文保存失败 | 保留待提交记录，先读回实际状态，只恢复本操作拥有的缺口；说明书始终不自动绑定，已写目标书保留用户编辑 |
| 创建空书后中断，读回无所有权 | 保持该对象未绑定，不自动覆盖、删除或据名字猜测归属；提示“换一本书重试”。再次核对原聊天消息仍符合基线后，可用新 attempt 和新书名重试同一冻结输入及首轮，无需重新生成 |
| 消息保存失败或返回不确定 | 显示“保存结果待确认”，先服务端读回；已匹配即完成，仍为基线时可重试同份结果，出现第三种状态则停止并保留记录 |
| 手动刷新／iframe 意外销毁 | 下次加载按 pending attempt 和服务端完成标记恢复；不因为本地进度缺失而重置存档 |
| 聊天切换或外部推进 | 丢弃异步写入意图；完成状态只在原目标检查，不追写当前聊天 |

世界书写入已确认而消息保存失败时，保留已拥有的设定并提示继续提交，不宣称回滚整个聊天。缺少待提交记录时不从世界书猜测恢复输入，也不接管已有书；仍可在尚未开局的聊天创建新的独立世界书。所有等待有明确超时、abort 和 `finally` 退订，不无限等待宿主事件。

复用的持久确认来自 [owner-bridge.ts](../../apps/scripts/src/modules/workshop/tavern/entrypoint/owner-bridge.ts)：宿主 fetch＋请求头＋`response.ok`、`/api/worldinfo/get` 及匹配写入事件后的读回。新增聊天读回使用冻结 `ch_name / file_name / avatar_url` 调 `/api/chats/get`，Zod 解码并核对目标；不自行 POST 全量 `/api/chats/save` 绕开宿主保存锁。

酒馆助手的世界书 mutation 和默认消息保存包含 debounce，`SillyTavern.saveChat()` 也可能吞保存异常，Promise 返回和立即内存读取均不足以证明落盘。因此上述独立服务端读回是必要的有限重构，不能用固定 sleep 代替。证据：[消息 API](../../third-party/JS-Slash-Runner/src/function/chat_message.ts)、[世界书 API](../../third-party/JS-Slash-Runner/src/function/worldbook.ts)、[生成 API](../../third-party/JS-Slash-Runner/src/function/generate/index.ts)、[SillyTavern 保存与读取](../../third-party/SillyTavern/public/script.js)。

## [S13] Regex 构建、替换与有限重构

创建器源码归 `apps/scripts` 的开局模块。复用仓库已有 Vite 能力和官方 Vue 插件完成 SFC 构建期编译，输出自足 IIFE 与标准 Regex JSON；既有 Widget 的 esbuild 构建保持其职责，不手写另一份 SFC 编译插件。Vue runtime 使用酒馆助手已有全局 `Vue`，模板预编译，不依赖运行时 compiler。Vue compiler 作为 Scripts 实际构建依赖在根 pnpm catalog 登记；共享 Zod 若与宿主大版本契约不能保证一致，则沿仓库固定版本打包，不假设宿主 `z` 永远兼容。

产物 `replaceString` 内含自足的 HTML、作用域 CSS 和编译代码；无 bare import，不加载漂移的 `latest` 创建器实现，不新增按步骤远程代码块。构建时还须安全编码脚本／HTML 边界，防止内联文字中的结束标签破坏产物。运行前检查必需 Vue／Tavern API，缺失时展示可读的更新说明，不能静默提交半套状态。

新 MOD 使用自己的 package／entry／Regex 身份，匹配原 `\[重塑仙缘\]`，保留 `placement:[2]`、`markdownOnly:true`、`promptOnly:false`、`runOnEdit:true` 等入口语义。通过现有依赖和冲突声明替代 `daoyuan.character_creator`，保留 MVU 依赖；运行时按当前注册及生成的卡身份精确校验，不把 `<6` 之类宽范围当兼容证据。既有状态栏冲突快捷入口的组织方式可复用，但不要把新创建器误声明成状态栏。

安装、卸载、切换配置与恢复原组件均交给现有 resolver、component selection、apply/CAS 和读回。源卡 JSON、内置 entry ID 及已发布 CardManifest 不变。来源预设 MOD 不自动依赖此 Regex；创建器包本身也不强制依赖所有内容来源。

只允许三类有实际复用价值的重构：共享字段／codec、发布与作者预览共用投影、安装与开局共用小型宿主持久原语。普通目录读取静态闭包不得拉入 publication 执行、编辑器或 Tavern 写操作；内部直接导入具体 owning leaf，不堆 `service → runtime → handler` 外壳。构建和本地测试不发布 CDN 或 Workshop MOD，远端迁移／Preview／Production 交付另按明确授权执行。

依据：[现有 Scripts 构建](../../apps/scripts/tooling/build-script-assets.ts)、[酒馆助手本地 Vue runtime](../../third-party/JS-Slash-Runner/src/iframe/third_party_message.html)、[内置第三方库文档](https://n0vi028.github.io/JS-Slash-Runner-Doc/guide/功能详情/内置第三方库.html)。

## [S14] 验收与验证边界

| 层 | 必须证明的可观察结果 |
| --- | --- |
| 正文／目录合同 | 完整与局部可解码；省略／空值准确；同源身份注入；所有完整及局部字段投影齐全；正文无原子副本；0 下标合法，错型、越界、重复／缺失引用、未知版本被拒绝 |
| 选用行为 | 未安装来源及运行依赖也能导入；单字段只改该字段，多项追加，同名集中冲突，取消不应用，完整替换和撤销准确；从未载入的完整预设仍提供全部原子；步骤人物候选不连带改写修行步骤 |
| 模式／随机 | 三模式矩阵、次数、锁定、选中、可选空气运及版本池均符合源码；Workshop 数据不成为随机池或抽取资格，切步骤不重置 |
| 读取与缓存 | 首次读取一份目录；加载后开广场、切步骤、搜索、分页、选用均无新数据请求；受保护 API 无公共缓存，来源对象 hash 校验、freshness、错误与刷新状态可观察 |
| 发布 | 纯数据、混合 MOD、更新删预设、yank、withdraw、restore 均正确投影；目录失败不会推进 current；旧 descriptor 可复用未变目录，无循环 hash |
| 作者／兼容 | 作者预览与发布投影一致；旧草稿／v1 归档先按旧 wire 验证；新旧读者混用明确失败／升级，不丢弃未知集合；纯数据不会进入空安装 plan |
| 宿主 | 编辑无本次 MVU／世界书写入；固定／生成路径在重载后有正确首轮、MVU、未自动启用的说明书与原有绑定；生成失败无本次初始化，重复点击不重复提交，保存结果未知先读回；旧存档和切聊天不被覆盖；A/B 共绑原书时，开局 A 单独保存说明书，A/B 的绑定与原书字节不变，说明书不复制原书条目；空书创建与正文保存之间中断时不绑定无标记对象，换新 attempt 可重试 |
| UI | 预设入口、五步回访、一步选用、真实冲突、受限提示、加载／空／错误、保存状态、键盘焦点及软键盘都能实际操作；360/390 窄屏、平板和桌面容器无横向溢出 |
| 包装与替换 | 编译 Regex 在 v5.2/v5.3 的真实酒馆助手中渲染；安装新组件与恢复原组件沿现有路径，移除创建器不移除普通 MOD 内容 |

窄层测试使用少量具有语义的 fixtures：一份完整预设含两气运、两功法、两道侣；一份单字段局部；一份跨字段组合；一份混合 MOD 和一份纯数据 MOD。针对边界变异做合同测试，不通过搜索源码或断言内部 DOM／CSS 类证明行为。发布真实 hash／签名路径用既有测试工厂，不自己写密码学假实现。

先运行受影响的 codec／投影／模式／宿主行为与组件测试，再按接线范围运行 `pnpm validate:module-boundaries` 和聚焦完整依赖图检查；实现跨交付单元后执行 `pnpm check`、`pnpm build:cloudflare`、`pnpm build:vercel`。真实 Tavern 必须覆盖两版 MVU 引擎及服务端持久失败，单靠 jsdom、JSON 可解析或 build 成功不能代替。

UI 验证使用真实编译后的 Regex 截图及操作证据，检查宽／窄容器、空列表、大量本地候选、长中文、混合包来源、认证返回和失败恢复。目录性能用实际 canonical／压缩体积和请求记录判断；只有实测长列表确有问题才引入虚拟化，不以“以后规模大”为由首版分片。

独立审查分别给出规格符合性、正确性、仓库一致性和**复杂度合理性**结论。重点拒绝：客户端全库组装、重复原子正文、双 Registry、预设安装载体、泛型补丁／工作流框架、无业务价值的 wrapper、仅为重用名称而拉入整套安装 runtime。每项新增抽象必须有当前消费者或真实失败路径作为理由。

## [S15] 不在本次范围

- 普通角色／世界书与预设的内容引用、跨 MOD 预设依赖、持续启用栈、作者字段锁或脚本化补丁。
- Workshop 随机池扩展、概率重新平衡、在旧存档覆盖开局、群聊初始化、云同步或多人协作。
- 逐项正文请求、摘要／正文分层、步骤分片、第二目录数据库、实时客户端聚合或通用插件平台。
- MVU schema 扩张、从情景文本自动抽取状态、直接执行作者开场代码、首轮模型输出覆盖玩家初始配置。
- 改写源卡、重签历史包、数据库重基线、替换应用框架或新的部署单元。
- Git push、远端迁移、MOD 发布和 CDN／Production 写入；这些外部交付另按明确授权执行。

## Tasks

- [x] T1：实现共享正文／目录 codec、固定字段 getter 与发布投影 — acceptance: S5/S6 的完整数据及示例通过合同测试，全部原子正确定位，父正文不复制，错误引用拒绝 (covers: S2, S3, S5, S6)
- [x] T2：提取原版模式与随机，并实现草稿应用函数 — acceptance: 三模式矩阵、版本差异、覆盖／追加／冲突／跳过／撤销均有行为证据，生成池无 Workshop 内容 (covers: S7, S8; depends: T1)
- [x] T3：扩展持久格式 readers 与前向迁移 — acceptance: S10 各受影响 v1/v2 lineage 可按原 wire 读取，纯数据合法，旧分区命令不会抹除新内容；新 writer 输出当前版，历史重放保留原身份 (covers: S10; depends: T1)
- [x] T4：实现作者预设分组与预览 — acceptance: 可创建、编辑、复制、排序完整／局部预设，原子自动预览与 T1 投影一致，提交中保留全部数据 (covers: S4, S5, S10; depends: T1, T3)
- [x] T5：接入既有 Registry 发布目录 — acceptance: 发布／更新／撤下／恢复／yank 正确生成单对象，目录与 Index 先验证再 CAS，失败不推进 current (covers: S6, S9, S10; depends: T1, T3)
- [x] T6：实现受保护 API 与轻读取桥 — acceptance: 原权限分类保持，freshness 与来源验证有效，Vue 一次取得全目录，认证／错误可恢复且不创建安装会话 (covers: S3, S9; depends: T1, T5)
- [x] T7：实现 Vue 页面与按聊天草稿 — acceptance: S4 五步和完整目录可操作，所有来源原子直接选用，窄屏／键盘可用，旧预设可导入，保存／刷新／切聊天不串用 (covers: S1, S2, S4, S7, S11; depends: T2, T6)
- [x] T8：实现开始流程及有限持久原语提取 — acceptance: 固定／生成先准备后提交，两版宿主服务端可读回首轮／MVU／设定；失败只恢复本次拥有的数据，旧存档和目标漂移拒绝 (covers: S3, S8, S12; depends: T2, T7)
- [x] T9：完成 Regex 打包与普通安装兼容 — acceptance: 新组件可替换／恢复原版，混合包原安装语义保持，纯数据不生成空 plan，预设无 Tavern 载体或开关 (covers: S2, S10, S13; depends: T3, T7, T8)
- [x] T10：完成集成、视觉与独立复杂度审查 — acceptance: S14 的分层本地验收与独立审查有本轮证据，Report 准确列出尚未覆盖的设备／传输组合；兼容部署顺序可执行，S15 边界未扩张，远端证据按授权后补齐，不以本地构建冒充上线 (covers: S1, S2, S3, S4, S5, S6, S7, S8, S9, S10, S11, S12, S13, S14, S15; depends: T4, T5, T6, T7, T8, T9)
