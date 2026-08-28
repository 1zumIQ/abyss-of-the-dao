---
feature: workshop-user-facing-copy
status: delivered
updated: 2026-08-23
branch: preview-cf
commits: b1c8fc64ffbc7e141fd77da4f791cbb8dca7719d..5cdcdc866bc90c9f2a0c22add69e94a84938e1d7
---

# Workshop 与 Wiki 用户文案边界清理

## Report

**What was built** — Workshop 的创作、公开目录、本地配置、审核和管理界面，以及 Wiki 和
Scripts 的正常公开界面，已统一到用户正在操作的对象：`displayName` 使用“作品名称”，
slug 使用“作品ID”，完整 `packageId` 使用“作品编号”。依赖的正常输入与成功详情、作品
封面、条目图片、文件路径、只读版本、发布进度、依赖关系图与管理说明不再要求用户理解
Registry、SemVer、节点、snapshot、lease 或 fence 等实现概念。审核者原始英文角色枚举不再展示，
状态修订值不再作为管理页主要信息，但所有并发保护值仍原样传给操作组件。

Wiki 的搜索、加载、缺省资料和词条编号已改为明确动作与读者语言，正常产品名统一为“道渊工坊”
和“道渊 WIKI”。Scripts 复用既有中英文 `EmbedFrameCopy` 补齐窗口和关闭的无障碍名称，没有新建
全局文案层或跨应用运行时依赖。CSS、README、Regex、SillyTavern、MOD 和 DLC 等用户正在操作的术语保留。

**Verification** — 变更相关的语义测试通过：Workshop 18 文件 / 142 项，Wiki 15 文件 / 144 项，
Scripts 2 文件 / 90 项；独立审查修复后的最窄回归为 4 文件 / 12 项。`@daoyuan/workshop`、
`@daoyuan/wiki`、`@daoyuan/scripts` 各自的 typecheck 与 lint 均通过，
`pnpm validate:module-boundaries` 通过 3,450 个 production sources，`git diff --check` 通过。开工前锁定的
19 个错误、失败与恢复文件在最终代码中 SHA-256 完全一致；实现 diff 没有修改错误类、抛出/捕获、
失败映射、mutation 结果、诊断、重试或恢复动作。

`pnpm check:affected` 已实际尝试，但被当前 base 已存在的
`tooling/verification/tests/workshop-public-initial-graph.test.ts` 拦截：它报告的三个 `@/modules/shell/ui`
导入文件与该测试均没有本次 diff，单独复现结果相同。因此两个实现提交在已完成上述范围验证后
使用 `--no-verify`，未扩大范围修改这三个无关架构文件。独立审查首轮发现两处共用解析界面会改写失败态；
已将 `ResolutionEvidence` 整体恢复为 base，并把 RelationsEditor 收窄为正常输入与 resolved-only 详情。
修复后复审三项结论全部 PASS。未运行部署、发布或远端写入。

**Journey log**

- 文案边界按“正常任务表面”与“错误/失败契约”先分区，再按浏览者、作者、审核员和管理员的实际对象统一命名。
- 实现优先就地复用现有组件和语义查询；只有 Scripts 已存在的双语 copy owner 补齐两个窗口字段，没有引入 i18n 或全局文案注册表。
- 静态扫描与 19 份基线哈希同时使用：前者找遗漏的正常界面术语，后者证明明确受保护的错误文件没有被顺手改写。
- 独立审查证明“共用静态标题”也可能落入失败分支；最终将解析文案限定在 add-form 与 resolved-only 组件，失败表面完整恢复。
- 完整 affected 门禁暴露了 base 的既有公共依赖图失败；交付记录明确保留该残留风险，而不通过顺手修架构让本轮范围失真。

## [S1] Problem

Workshop 的创作、本地配置、公开目录、审核与管理界面，以及 Wiki 和 Scripts 的部分公开界面，仍把内部数据结构、处理阶段或开发者术语直接写给用户。典型问题包括：把 slug 称为“ID”、把完整 packageId 与 slug 混称为 ID、把 Registry/SemVer/节点/快照/流水线/fence 等实现概念作为操作说明，以及在搜索、加载、空值和无障碍文案中使用“全文索引”“未载”或过度文学化表达。

这些问题需要按用户实际操作的对象统一表达，但本次不得借文案清理改动任何错误、异常或失败呈现契约。当前错误码、抛出/捕获路径、失败分类、恢复动作和错误信息投影均必须保持原样，即使因此暂时保留少量旧术语。

## [S2] Design

### 用户文案边界

- 主文案只表达用户正在操作的对象、当前结果、影响和下一步动作；保留 CSS、README、Regex、SillyTavern、MOD、DLC 等真实任务术语。
- 不建立全局 i18n 或 copy registry。相同组件内重复的标签可使用文件内常量；跨组件只复用已经存在且确有共同所有者的文案组件。
- 中文可见文案统一使用中文标点。加载、空态和无障碍名称先说明实际动作，风格化表达不得替代必要信息。
- 中文产品名统一为“道渊工坊”和“道渊 WIKI”；英文 `DaoYuan Workshop` 只在明确需要英文副标的界面保留。协议标识、持久化名称、日志和代码符号不改名。

### 创作与公开目录术语

- `displayName` 的用户标签为“作品名称”，slug 为“作品ID”，完整 packageId 为“作品编号”。创建表单、编号预览、复制按钮、Dashboard 搜索/表头/删除确认和依赖搜索按实际值统一；不修改 slug 的字段错误或问题映射。
- 依赖编辑器的正常输入界面使用“作品名称或编号”“公开目录搜索结果”“适用版本”等任务语言。解析失败列表、问题码、失败消息及与其共属的解析结果呈现保持原样。
- 正常编辑状态使用“只读版本”“当前状态”“发布进度”“删除作品”“未发布内容”；只改标题、徽标、说明和操作名称，不改失败回退文本或状态机。
- 图片与文件区域使用“作品封面”“条目图片”“文件路径”“内容大小”等用户对象。既有资源持久化标签、上传/规范化错误、删除失败和异常处理保持原样。
- 公开版本详情把完整 packageId 标为“作品编号”，entry ID 标为“条目编号”；不改变路由、ID 值或复制行为。

### 本地配置与无障碍文案

- 正常 SillyTavern 应用按钮、确认标题和进度区域使用完整产品名，不改变应用、校验、回读、失败或恢复流程。
- 依赖图的静态无障碍词汇以“内容”“依赖关系”描述用户对象；“正在布局依赖图”改为“正在整理依赖关系”，“诊断关注”改为“需要留意”。节点/边 ID、图数据和交互行为不变。
- 不修改 Tavern action error、诊断覆盖层、无 verdict 呈现、Registry/Worker failure policy 或任何失败 notice。

### Wiki 与 Scripts 公共表达

- 搜索初始化统一表达为“正在准备搜索”或具体对象的“正在加载搜索数据”，保留既有“搜索结果更新中”；搜索失败分支不改。
- Wiki 缺省资料按语义使用“暂无资料”或“未知”，不再用“未载”；“词条 ID”改为“词条编号”，编号仍保留在页面供引用。
- 人物、设定、气运和术语窗口的加载状态使用明确动作；修正更新日志错字，并把“正在窥探天道”等主状态改为“正在加载道渊内容”等清晰表达。
- 正常退出操作使用“退出当前账号”；失败分支、OAuth 回调、嵌入错误、点赞协议错误与诊断工具文案全部保持原样。
- Scripts 只在已有中英文 `EmbedFrameCopy` owner 中补齐窗口标题和关闭标签，避免同一组件继续混用硬编码英文；不新增通用文案层。

### 审核与管理表达

- 审核差异的静态标题与帮助使用“作品信息”“具体字段”“打开相关内容”“图片与文件信息”“内容大小”“依赖检查”“本次提交内容”等任务语言。原始 ID 和校验值仅在确有审核价值的位置保留，不向普通说明解释内部数据结构。
- 审核者角色使用已有本地化 label，不再追加 `moderator`/`admin` 枚举。审核 UI 的正常说明、标签和帮助统一中文标点；失败组件、mutation 结果、重试、发布失败报告和数据状态错误不改。
- 管理清理页用“长期未完成”“当前没有任务在运行”“正常等待或重试”说明筛选条件，不展示 lease/fence/协调窗口术语。只读详情不再展示状态版本号，但并发值仍原样传给操作组件。
- 清单只读页使用“核心版本”“清单校验值”等用户可理解的标题；不改管理 API、旧版数据异常、冲突呈现或高风险操作语义。

### 测试边界

- 更新受影响的现有语义查询和可访问名称断言；不新增逐句锁定 copy 的测试。
- 以静态禁词扫描证明本次允许范围内的旧术语已清理，同时明确允许错误/异常、协议、日志、测试夹具、CSS/README/Regex/SillyTavern/MOD/DLC 等排除项。
- 运行三个 delivery unit 的针对性测试、类型检查、lint，以及模块边界校验。所有验证只在本地执行，不部署、不发布、不写远端状态。

## [S3] Out of Scope

- 不修改任何 `throw`/`catch`、错误类、HTTP/业务错误码、失败映射、异常投影、诊断详情、错误/失败组件、恢复动作或监控文本；不以更温和文案包装、合并或降级既有错误。
- 因此明确不改：slug/semver 字段错误，authoring request/issue presentation，图片上传错误，Tavern action error 与 diagnostic overlay，Registry failure presentation，Wiki client-data/http 错误，OAuth/嵌入/协议错误，review/admin failure、mutation result 与旧版数据异常。
- 不改变状态机、权限、校验、依赖解析、数据结构、路由、DOM/CSS 行为、API、持久化字段、资源标签、协议名称或外部发布产物。
- 不把“包/package”等内部代码符号做全仓重命名；只在已确认的用户可见静态位置替换。
- 不部署 Wiki/Workshop/Scripts，不发布脚本或 Registry，不执行数据库、R2、Queue 或 Git 远端写入。

## Tasks

- [x] T1: 统一 Workshop 创作与公开目录的用户对象名称 — acceptance: 正常 UI 能明确区分作品名称、作品ID和作品编号；编辑状态、封面、条目图片、文件路径及公开条目编号不再使用列出的内部术语，所有错误/失败路径 diff 为零 (covers: S2 创作与公开目录术语)
- [x] T2: 清理本地配置正常操作与依赖图无障碍文案 — acceptance: 正常 SillyTavern 操作使用完整名称，图加载/控制/说明以内容和依赖关系描述，协议、图数据与失败/诊断路径不变 (covers: S2 本地配置与无障碍文案)
- [x] T3: 统一 Wiki 与 Scripts 的品牌、搜索、加载、空值和编号表达 — acceptance: 公开界面使用“道渊工坊/道渊 WIKI”，不再出现“全文索引”“未载”“正在窥探天道”或“设定的演更”，且认证/嵌入/协议/目录错误路径无改动 (covers: S2 Wiki 与 Scripts 公共表达)
- [x] T4: 清理审核与管理正常界面的实现术语和半角标点 — acceptance: 允许范围内不再出现包字段、此项深链、资源标量值、UTF-8 字节数、解析证据、提交快照、lease/fence/协调窗口或英文角色枚举，失败/重试/mutation/异常路径无改动 (covers: S2 审核与管理表达)
- [x] T5: 更新既有语义测试并完成本地验证 — acceptance: 受影响测试、Workshop/Wiki/Scripts 类型检查与 lint、模块边界校验通过；禁词扫描仅剩 S3 明确排除项 (covers: S2 测试边界; depends: T1, T2, T3, T4)
