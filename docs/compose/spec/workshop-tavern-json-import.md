---
feature: workshop-tavern-json-import
status: delivered
updated: 2026-08-23
branch: dev-cf
commits: 3a100e353f0fa51959f4e9d6dd54d53d0666d94e..79fb7b7c6e778106c4411dfb4a8b3ccd13f3f8a9
---

# Workshop Tavern JSON Import

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

- Workshop 草稿条目区现已支持导入 SillyTavern 完整世界书、单个 Regex 和当前批量 Regex 导出；
  浏览器内共享纯解析器按真实字段语义转换，并在写入前展示格式、数量、目标条目类型、字段路径、
  冲突 ID、兼容转换和人工处理原因。
- 文件选择与粘贴共用同一输入和预览流程；追加默认保留现有条目，覆盖只替换条目与 ordering 并
  要求二次确认。任一步取消、解析错误或预览阻断都不会修改草稿，导入后继续复用现有编辑、排序、
  校验、autosave 和保存链。
- 服务端新增单次 revision CAS 保护的原子 import command；平台 ID、来源本地 ID、identity delta、
  ordering、Draft schema、section size 和 quota 在同一 persistence mutation 内收敛，任一失败都不会
  留下部分导入。已提交但权威列表刷新失败会进入独立 stale 状态，关闭弹窗并禁用旧条目交互。
- 第三方 JSON 防御边界收敛到共享 bounded decoder：原始输入 16 MiB、深度 32、200,000 节点、
  单字符串 4 MiB、最多 4,096 条；normalized candidate collection 为 20 MiB。HTTP reader 按实际
  body 流式解码，诊断按 error/warning 各保留 100 个样本并限制路径 segment，避免 ceiling-sized
  预分配、无界 issue 集合或无界预览 DOM。
- 定向 parser/domain/API/UI 回归 51/51 通过；Workshop 新鲜全套通过 Rust 7、unit/integration
  507 files / 3,888 tests、Workflow 8、Cloudflare Workers 18，并通过 typecheck、lint、3,457 个
  production source module-boundary 检查、`git diff --check` 和完整 `pnpm build:cloudflare`。
- 两次提交均通过未绕过的 pre-commit 全受影响工作区校验；首次仅遇到无关 Wiki `LoreCatalogShell`
  `act()` 并行波动，精确复跑 7/7、第二次全套 42/42 任务通过。独立 reviewer 复核累计实现和资源
  修复后确认上一轮 2 个 blocking 与 1 个 medium finding 均闭合，未发现新的 blocking 或
  non-blocking actionable finding。

## [S1] Problem

Workshop 的草稿条目只能逐条新建和填写。用户把 SillyTavern 中已有的完整世界书或单个
Regex 脚本迁移到 Workshop 时，需要重复复制名称、正文、关键词和大量高级字段，既慢又容易
漏项。现有单条 create/update API 也不适合作为批量导入基础：逐项请求会让中途失败留下部分
修改，无法满足预览、取消以及“错误时草稿完全不变”的产品契约。

SillyTavern `release` 分支提交 `8172dcd0ee672d3cd9a5e5f7af134f91a45cd2b8`
的真实导出路径确定了本功能的输入边界：世界书导出是含 `entries` record 的完整 world data；
Regex 单条导出是一个 camelCase script object，当前批量导出是同形对象数组。Workshop 需要把
这些第三方 `unknown` 输入显式解码为现有 Draft 条目，而不是把原始 Tavern JSON 直接持久化。

## [S2] Design

### [S2.1] 支持的输入与有界客户端解码

条目区提供“导入 Tavern JSON”入口。一个导入会话可以从本地 `.json` 文件读取文本，或让用户
直接粘贴 JSON；两条入口进入同一个纯解析器。原始 JSON 只留在当前浏览器内存，不上传、不写
storage，服务端只接收已经转换并通过 Workshop import command Schema 的条目候选。

支持三种顶层结构：

- 完整 SillyTavern 世界书：object 且 `entries` 是以 Tavern UID 为 key 的 record；每个可转换
  项生成一个 Workshop `worldbook` 条目，不把世界书内容猜成 `character`。
- 单个 SillyTavern Regex：含 `scriptName`、`findRegex` 等原生 camelCase 字段的 object；生成
  一个 Workshop `regex` 条目。
- 当前 SillyTavern 批量 Regex 导出：上述 Regex object 的非空数组；虽然产品最低要求是单条，
  接受当前原生批量导出可保持同一格式边界而不增加第二套转换器。

输入复用 Workshop 本地第三方 JSON 的统一防御预算：UTF-8 总量 16 MiB、嵌套深度 32、节点
200,000、单字符串 4 MiB，单次最多转换 4,096 个条目。超限、重复 object key、空输入、空集合、
JSON 语法错误、顶层结构不支持或所需字段类型错误均产生阻断 issue；重复 key 必须在
`JSON.parse` 静默覆盖前失败。JSON 语法错误尽量给出行列，字段错误使用 JSON Pointer 风格路径
定位。解析器不通过字符串强转修复布尔、数组或数字类型，也不在有阻断 issue 时返回可提交结果。

诊断另有独立展示预算：error 与 warning 各保留最多 100 个可定位样本，超出部分按 severity 汇总
数量并显示“另有 N 个”摘要；被省略的 error 仍然阻断导入，被省略的 warning 不会伪装成已完整
展示。单个路径 segment 超过 256 字符时使用统一的 oversized-key 占位，避免合法但恶意的字段名
把预览内存和可访问性 live region 放大到输入字节预算之外。

文本只做 Workshop 持久化必需的 LF/NFC 规范化，并把发生规范化的路径列为 warning。未知字段、
有意义但 Workshop 无对应语义的 Tavern 字段，以及确定的兼容转换也必须列为 warning；不静默
丢弃或改写。warning 不阻断导入，但预览明确说明需要用户确认或之后人工检查。

### [S2.2] 世界书与 Regex 字段映射

世界书映射复用现有 `DraftEntryV1` / `draftWorldbookEntrySchemaV1` 契约：

- `uid`（缺失时可从合法数字 record key 恢复）、`key`、`keysecondary`、`comment`、`content`、
  `constant`、`selective`、`order` 和 `disable` 分别映射为本地 ID、主/次关键词、名称、正文、
  激活策略、插入顺序和反向 `enabled`。
- Tavern `comment` 作为世界书 memo 原样保留；若它含首尾空白，Workshop 只在派生条目名称时移除
  这些空白，并在预览中明确提示该转换，避免生成无法持久化的 Draft 名称。
- Tavern `position` 的 0–7 完整保存在 `extensions.position`；0 投影为 `before_char`，其余投影为
  `after_char`，与现有发布 Schema 的一致性规则相同。`use_regex` 固定为 `true`，图片初始为空。
- probability、depth、selectiveLogic、recursion、timed effects、group、role、vector、trigger、
  scan/case/whole-word 等当前双方共有字段逐项映射；缺失字段使用 SillyTavern 当前新条目默认值。
- `addMemo` 只是 SillyTavern 编辑器展示开关，实际 memo `comment` 已完整映射，因此不生成无意义
  warning；character filter、`extra` 以及未知的非空字段没有 Workshop 条目语义时仍保留可定位
  warning，不把它们伪装成已迁移字段。

Regex 映射保留 script name、find/replace、trim strings、disabled、run-on-edit、macro substitution、
depth、display/prompt flags 和 placement。按照 SillyTavern 自己的兼容逻辑，legacy placement `0`
会设置 display/prompt flags 并展开或移除，`4` 会转成 slash-command placement；每次兼容转换都在
预览中提示。空名称、空 find expression 和发布范围外但 Draft 可承载的值作为“导入后需编辑”
warning；错误字段类型仍然阻断。

Tavern 世界书 UID 和合法 lowercase UUIDv4 Regex ID 在不冲突时保留。缺失/非法 Regex ID、来源
内部重复 ID，以及追加模式下与现有 Draft 本地 ID 冲突时，预览明确说明哪些 ID 将由 Workshop
重新分配。服务端是最终身份所有者：即使预览后 Draft 已变化，也会在同一次原子 mutation 中再次
消解冲突，绝不覆盖既有条目或产生重复平台身份。

### [S2.3] 预览、追加与覆盖交互

导入会话分成输入和预览两步。输入步显示文件选择、可粘贴 textarea，以及在草稿已有条目时明确
可选的“追加”与“覆盖现有条目”；默认是追加。解析只在用户要求预览时执行，文件和粘贴共用
同一文本状态，用户可返回输入步修正内容。

预览至少展示来源格式、可生成总数、世界书/Regex 类型数量、目标模式，以及按 severity 分组的
路径和原因。存在 error 或零个可转换条目时禁用写入；warning 必须保持可见。关闭弹窗、返回修改
或点击取消都只丢弃当前内存会话，不修改草稿。

追加从预览直接确认后提交。覆盖的范围严格限定为现有世界书、角色、Regex 条目及两类 ordering；
Draft 基本信息、relations、README、styles、assets、版本和发布状态不变。覆盖从预览继续后还需
一次 destructive 确认，文案展示将移除的现有条目数与将写入的新条目数；第二次取消仍不写入。

成功后关闭导入会话、卸载可能已经被覆盖的旧选中条目、刷新权威条目列表并显示结果。新条目继续
使用既有 Entry editor、拖拽/键盘排序、本地校验、autosave、提交校验和保存 API；不建立导入专用
编辑器或第二套长期状态。如果 mutation 已确认提交但权威列表刷新失败，导入会话仍关闭以避免重复
提交，界面明确显示“已提交但需重新载入”的状态并禁用 stale 条目交互，不把它显示成普通成功。

### [S2.4] 单次原子 Draft mutation

新增一个 Workshop-only current command，把 `draftId`、`expectedRevision`、`append | replace`
模式和已经严格解码的 import candidates 一次提交。原始输入仍受 16 MiB 限制；规范化命令另设
20 MiB candidate collection 上限；Worldbook comment 在传输中只保留一次，服务端组装最终 Draft 时
再派生 displayName 与固定空图片，避免为展示投影重复大字符串。共享 HTTP reader 按实际请求体流式
解码并在越界时立即取消，不再按 route ceiling 预分配整块内存。命令还受条目数量上限、每条现有
Authoring 1 MiB section cap、权限、草稿可编辑状态、revision CAS、Draft Schema、配额和数据库
事务共同保护。

Authoring domain reducer 在一个 `persistence.mutateDraft` 调用中分配 `entry_*` UUIDv7、消解
Worldbook/Regex 本地身份、组装条目 record 与 ordering，并返回完整 created/deleted identity delta。
追加保留当前 entries/order 并把新条目追加到各自类型末尾；覆盖先移除全部当前 entries/order，再
加入导入条目。任一 decode、权限、revision、身份、section-size、quota 或持久化失败都会使 mutation
整体失败，当前草稿保持不变；不实现逐条重试、部分成功、客户端 dual write 或补偿删除。

客户端在结构变更前通过现有 Draft coordinator 刷新选中条目和 ordering，再以 structural mutation
调用导入 API 并 reload `entries` section。revision 冲突继续使用现有冲突阻断与保留本地输入语义。

### [S2.5] 验证边界

纯 domain 测试使用来自 SillyTavern 当前源码形状的代表 fixture，证明完整世界书与单 Regex 映射、
批量 Regex、legacy placement、文本规范化、未知字段 warning、路径化错误、重复/冲突 ID 和输入
预算。mutation 测试证明 append/replace 的身份与 ordering、非条目 Draft 区域保持、冲突重分配及
失败前无部分修改。

组件测试从用户可见语义证明文件/粘贴共用预览、数量/类型/issues 展示、error 阻断、取消零请求、
诊断省略摘要、追加一次确认、覆盖二次确认、成功后列表刷新，以及“已提交但刷新失败”的区别反馈。
API/service 定向测试证明严格 command、权限/revision 边界、按实际 body 读取和一次原子 persistence
mutation。最终运行相关 Workshop unit、typecheck、lint、module-boundary 和比例适当的 Cloudflare
build；不以私有 DOM 结构、CSS 精确值或 mock 调用次数代替行为断言。

## [S3] Out of Scope

- 导入角色卡、聊天、preset、主题、Quick Reply、CSS、图片或任意通用 Tavern 配置 JSON。
- 把世界书条目自动分类为 Character，或根据正文、名称、关键词猜测 Workshop 业务类型。
- 执行或编译 Regex、在导入时模拟 Tavern 世界书匹配、自动修复用户正文或隐藏不支持字段。
- 跨多个文件合并一次导入、导入历史记录、undo snapshot、后台任务或长期保存原始 Tavern JSON。
- 改变既有 Draft/Release entry Schema、编辑器字段、排序/校验/保存语义，或保留 Workshop 未上线前
  不需要的旧 import command reader。
- 部署、push、发布 Scripts、写 Preview/Production 数据，或操作 Registry、R2、数据库和 Tavern。

## Tasks

- [x] T1: 建立 Tavern import 纯解析与预览契约 — acceptance: 当前 SillyTavern 完整世界书、单/批量
  Regex fixture 产生准确类型与字段；错误有路径且阻断，兼容/丢失风险、重复和冲突 ID 可见，输入
  预算生效 (covers: S2.1, S2.2, S2.3, S2.5)
- [x] T2: 实现原子 Draft import command 与 reducer — acceptance: append/replace 在一次受 revision
  保护的 persistence mutation 中写入全部条目或完全不写；身份/order 正确，非条目 Draft 内容保持
  不变 (covers: S2.2, S2.4, S2.5; depends: T1)
- [x] T3: 集成可访问的输入、预览和确认 UI — acceptance: 用户可选择文件或粘贴、切换模式、查看
  数量/类型/issues、在任一写入前取消；错误禁用导入，覆盖必须二次确认 (covers: S2.1, S2.3;
  depends: T1, T2)
- [x] T4: 接回现有编辑器状态与保存链 — acceptance: 成功导入刷新权威列表并卸载失效 selection；
  新条目继续支持既有编辑、排序、校验和 autosave，revision 冲突沿用 coordinator 行为
  (covers: S2.3, S2.4; depends: T3)
- [x] T5: 完成新鲜验证与独立审查 — acceptance: 定向 parser/domain/service/UI 测试、Workshop
  typecheck/lint、module-boundary 和相关 build 通过；reviewer 分别确认 spec compliance、correctness
  与 codebase consistency 且无 critical finding (covers: S2.5, S3; depends: T4)
