---
feature: workshop-tavern-installability-parity
status: delivered
updated: 2026-09-01
branch: dev-cf
commits:
  - 688763e307abac6665e716ea6e197c76bf494c78
  - 2248ecd11
  - c61dc39746c8941baab65d44dae68eb308450adb
  - b8deed923
---

# Workshop Tavern 安装与发布准入对齐

## Report

### Delivered

- 在 Catalog 建立唯一的 Tavern V2 projection/installability owner；同一 projection result 同时供作者
  本地校验、Tavern JSON 导入、后端 Validation Ruleset、审核持久 finding 和 Scripts Controller
  mutation 前 fail-closed 检查使用。
- 冻结已发布 Worldbook、Regex、snapshot 与 observable hash V1；在未发布 V2 中补齐 Worldbook
  hidden fields、group/group-scoring、Outlet、匹配/trigger/ignore-budget 与 Regex
  substituteRegex，并完成 target→host raw→持久状态→readback 的完整投影。
- 修正 Tavern strategy 规范化、不可表达的 vectorized/secondary 组合、secondary logic 编辑器文案，
  以及本地 PackageRelease 的完整 V2 identity。preserve-current 的开关变化不再误报正文变化，
  restore-signed 则继续按完整 V2 identity 判断正文漂移并失败关闭无效 body intent。
- CardManifest V1 只在唯一兼容边界显式降投影；没有重建、替换或迁移任何线上 manifest、作品或
  ReleaseDocument。chongxingroup 被证明是 group 的内容值，不是另一宿主字段。

### Verification

- pnpm check：53/53 tasks；Workshop 524 files / 4108 tests；module boundaries 覆盖 3533 个
  production sources。
- pnpm build:cloudflare：5/5 delivery-unit builds。构建产生的 20 个 catalog generatedAt
  时间戳 diff 经逐项确认只含时间噪声并还原，最终工作树干净。
- focused suites：Catalog 42 files / 265 tests，Scripts 52 files / 572 tests；V1 固定 observable
  hash、V1→V2 reader、V2 hidden-field round-trip、Controller mutation 前失败关闭和完整 readback
  均有回归。
- git diff --check 688763e30^..b8deed923、Catalog/Scripts/Workshop typecheck 与 lint 均通过。

### Independent review and complexity

最终 fresh reviewer 对四个实现提交给出“无发现”。此前独立审查发现并推动修复了两个 current
identity 丢失点和一个“无效正文 + 仅改开关”误报点；最终复审确认：当前准入只有一个 projection
owner，当前内容只有一个 V2 equality owner，V1 降投影只有一个兼容边界。没有新增 raw writer、
capability negotiation、双写、第二 validator/状态机、兼容 facade、数据库 migration 或页面专用
准入层；新增复杂度与跨版本契约边界相称。

### Journey

- 从 Production 安装失败追到 JS-Slash-Runner 公开类型与实际 writer/readback 的能力差异，而非处置
  线上作品。
- 从最初 group 假阴性扩展检查到同源 hidden fields、Regex substitute mode、strategy 与本地 identity，
  避免只修单个作品。
- 用失败回归先证明 projector、导入、规则、Controller 和 PackageRelease 的真实分叉，再收敛到单一
  projection result。
- 保留已发布 V1，直接修正用户确认从未发布的 V2，并用显式 V2→V1 边界守住历史 hash。
- 完成 focused、全仓、构建和四轮独立审查；没有执行任何远端写入、部署、发布或 Production 修改。

### Remaining proof boundaries

- 未在真实 SillyTavern/TauriTavern + JS-Slash-Runner 宿主执行端到端安装，也未做真实 iframe 的
  Workshop/Scripts 混合版本浏览器验证。
- 未部署 Preview/Production，未发布 Scripts CDN，也未读写 Registry、R2、Neon、Installation Ledger
  或线上作品。因此本报告证明本地源码、契约、测试和 Cloudflare build 对齐，不把它冒充为真实宿主
  或 Production 发布读回证明。
- V2 从未发布这一生命周期前提来自用户明确确认；未来发布仍须按本规格的 Workshop reader first、
  Scripts writer second 顺序执行并做真实宿主读回。

## [S1] Problem

Production 中“人物/派系/事件扩展-欧阳灵” v1.0.5 已通过发布流程，但 Scripts Controller 在
`apply-preflight` 重建签名 ReleaseDocument 的世界书目标时拒绝安装。该版本 51 个世界书/角色条目
均使用非空 `group`，其中 50 个启用 `group_override`；现有 Tavern projector 把这些字段与真正无法
写入的字段一起判为不兼容，最终只返回通用的
`Workshop entry uses settings unavailable in the supported Tavern API`。

根因是两份能力模型分叉：Workshop 的 DYM/发布模型完整保存 group 语义，JS-Slash-Runner 的公开
`WorldbookEntry` TypeScript contract 没有声明 group 字段，但 4.8.14 的实际 reader/writer 会读取、
合并并持久化 `group`、`groupOverride`、`groupWeight` 与 `useGroupScoring`。Scripts 使用的
`workshopTavernWorldbookEntrySchemaV1` 又只描述公开 contract，导致作者本地校验、Tavern JSON
导入、后端 Validation Ruleset 与审核详情均无法在发布前复现最终安装准入；唯一的窄模型直到
Controller preflight 才执行。

Workshop、Scripts 与 Tavern 已上线且独立发布。世界书 V1、Tavern snapshot V1 和 iframe/controller
Envelope V1 均是已发布的持久化/跨进程基线，不能通过给 V1 schema 原地加字段来改变其语义。

首轮修复只把 group 四字段加入未发布的 Worldbook/Snapshot V2。后续完整字段审查证明同一分叉仍
存在于 Outlet、匹配上下文、trigger、ignore-budget 与 Regex substitute mode；数量/长度约束也只在
最终 projector 执行。另有两个投影错误：`selective=false` 的失活 secondary keys 会被写成有效选择性
条件，本地 PackageRelease 内容比较又把 group 与 substitute mode 归一化成历史默认值，可能把真实
漂移报告为 exact。

上游语义复核与独立审查又确认两处同源问题。DYM 允许组合 `constant`、`selective` 与 `vectorized`，
而 JS-Slash-Runner writer 只能写三态 strategy；现有 projector 让 vectorized 抢先于 constant，并在
“vectorized + 非空选择性过滤”时静默丢弃过滤语义。PackageRelease equality 虽已生成 V2 identity，
最后仍绕回有损 DYM 兼容体，把 `useGroupScoring: same_as_global` 与显式 `false` 合并为 exact。作者
编辑器的选择性逻辑 1/3 中文标签也与 Tavern 的 `NOT_ALL` / `AND_ALL` 枚举含义不符。

用户已经确认 Worldbook/Snapshot V2 从未离开本地分支。V2 因而仍是未发布的当前契约，可以直接补齐；
已发布 V1、CardManifest V1、ReleaseDocument V1 与线上资源仍保持原字节、原 reader 和原语义。

## [S2] Design

### [S2.1] One installability owner

- `@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector` 由
  `prepareWorkshopDymodTavernProjection` 准备 `worldbook | character | regex` 的 DYM V1 正文，
  再由同一个 `tavernInstallabilityRule` 在检查和安装 ruleset 中产出结构化 finding；每项至少
  包含稳定 code、相对 DYM path 与可直接呈现的中文 message。schema 解析失败继续抛出并由
  现有边界失败关闭，不伪装成兼容性 finding。2026-10-12 测试清理删除了没有生产调用方的
  `inspectWorkshopDymodTavernInstallability` 便利 wrapper；诊断矩阵直接验证真实检查与安装规则，
  projector 的失败仍核对相同 finding。
- 当前 installability owner 与当前 projector 共用一个 projection result，不再手写字段能力矩阵。
  Worldbook/Regex V2 body 通过严格目标 schema 时返回 target；目标 schema 的数量、单项长度或其它
  表达错误转换为稳定 code、DYM path 与中文 message。DYM schema 自身无效仍由调用边界失败关闭。
- JS-Slash-Runner 4.8.14 实际 reader/writer 已支持的 Outlet、outlet name、group、whole-word/case、
  automation、六个匹配上下文字段、trigger、ignore-budget，以及 Scripts 原始角色 Regex writer 已支持
  的 substitute mode，全部属于当前可安装集合，不再产生虚假 finding。
- projector 的 fail-closed assertion 只消费该 finding 列表，不再维护第二份布尔条件。Controller、
  作者本地校验、导入校验和后端规则只负责把相对 path 映射到各自 locator/JSON pointer；不得复制
  支持矩阵或根据错误字符串反推字段。
- strategy 也由同一个 projection result 解析：constant 按 Tavern 运行时语义优先，失活次关键词只做
  行为等价规范化；vectorized 与非空选择性过滤无法由当前 writer 同时表达时返回稳定 finding，禁止
  任一边界自行选择丢掉语义。

### [S2.2] Versioned Tavern Worldbook and snapshot contracts

- `workshopTavernWorldbookEntrySchemaV1`、`workshopTavernObservedWorldbookEntrySchemaV1`、V1 observable
  hash domain 与 V1 snapshot schema/codec 保持字节和语义不变，继续承担已发布历史读取。
- 未发布的 Worldbook V2 write/observed schema 在原 V2 上补齐 `outletName`、group 四字段、
  `matchWholeWords`、`caseSensitive`、`automationId`、六个匹配上下文布尔值、`triggers` 与
  `ignoreBudget`；Outlet position 继续由既有 `position.type` 表达。V1 归一化为 V2 时使用历史 writer
  的真实默认值，所有新增字段均采用 JS-Slash-Runner 4.8.14 的实际默认值。
- 新增 Regex V2 write schema，在冻结的 Regex V1 上增加 `substituteRegex`；当前 Controller 与 adapter
  只使用 V2 target，CardManifest V1 及其历史 Regex V1 target 保持不变。
- V2 projector 把全部 DYM 字段映射到实际 writer 的 camelCase 隐藏字段，adapter 与 owner bridge 在
  host raw shape、持久化确认和 V2 间双向映射，最终 Controller 对完整 V2 target exact readback。
  历史 V1 source CAS 只接受首发 V1 writer 真正可产生的默认隐藏字段形状。
- JS-Slash-Runner 的三态 strategy 无法直接表达 DYM 的全部布尔组合。当前 V2 采用可证明的最窄
  规范化：constant 先于 vectorized，constant 或 `selective=false` 时不投影失活的 secondary keys；
  vectorized 只有在没有有效次关键词过滤时可直接投影。这样既保持 Tavern 的实际激活行为，也不引入
  raw writer、双写或额外协议；真正不可表达的组合由同一 owner 失败关闭。
- Tavern snapshot V2 以显式 `{ schemaVersion: 2, data }` canonical Envelope 编码并包含 observed
  Worldbook V2。当前 decoder 先严格验证原始 V1 raw snapshot 或 V2 Envelope 的 canonical bytes，
  再把 V1 归一化为 V2；未知未来 Envelope 失败关闭。历史 V1 encode/decode API 保持原样供 fixture
  与仍可达 bytes 使用。
- frame→Scripts 的 apply-plan/command 数据没有变化，继续写/读 Envelope V1。只有携带 snapshot bytes
  的 host→Workshop 方向升级为 Envelope V2：当前 writer 只写 V2，兼容 reader 接受 V1/V2 并归一化
  为当前 host message。该拆分避免为未变化的方向制造协商协议。

### [S2.3] Admission and review wiring

- 作者编辑器 `localEntryIssues` 在严格发布 schema 成功后调用 installability owner，并把 finding path
  前缀为当前条目 `/content/...`；group 条目不再误报，真正不兼容设置在保存/提交前显示具体字段。
- 作者编辑器让“始终激活/语义匹配”保持 Tavern 的互斥三态，并按 Tavern 枚举准确呈现四种次关键词
  逻辑；vectorized 与非空选择性过滤仍保留原内容并由 installability finding 明确阻止，不静默清空。
- Tavern JSON importer 在完成现有字段映射与发布 schema 检查后调用同一 owner。finding 映射回来源
  JSON path，作为阻止导入的 `installation-incompatible` error；已支持 group 字段完整进入 candidate，
  不产生不兼容 warning。
- 新增 backend `tavern.installability@1` Validation Rule，遍历冻结 snapshot 中的 worldbook、character
  与 Regex，调用同一 owner，输出 entry locator 和稳定 finding code/message。规则以 error 加入 active
  ruleset，并递增 ruleset version，使旧通过报告按现有 lineage 机制变 stale；不改写历史报告。
- 审核详情继续消费持久 Validation finding 的通用 transport/UI，不增加第二种审核模型；新规则的
  message、code、entry locator 与 rule identity 必须在现有校验报告详情中完整可见。
- Scripts Controller 的 source/target materialization 通过 V2 projector 间接调用同一 owner；若任何
  未被准入覆盖的签名历史产物仍到达 Controller，preflight 在写入前失败关闭，并保留结构化 finding
  作为本地原始 error 诊断，不扩大公开跨 realm 错误 payload。

### [S2.4] Current local content identity

- 新增只在当前内存模型中使用的 Tavern observable V2：Worldbook content 包含完整 V2 行为字段，Regex
  包含 substitute mode；Tavern snapshot、PackageRelease 原始/实际内容比较和兼容 DYM body 均消费它。
- 兼容 DYM body 从 observable V2 完整反投影 group、Outlet、匹配、trigger、ignore-budget 和 substitute
  mode，不再硬编码默认值，也不再误用 entry name 作为 outlet name。
- PackageRelease equality 直接比较 signed source 与 host projection 已有的 V2 observable identity，
  明确区分 `same_as_global`、`false` 与 `true`。有损 DYM 兼容体只服务恢复/编辑 payload，不再决定
  当前内容是否 exact。
- 已发布 CardManifest V1 observable hash domain 与所有线上 manifest 保持不变。CardManifest binding 在
  唯一边界把 current observable 明确降投影为 V1 后计算历史 hash；PackageRelease 当前内容状态直接
  比较 V2，不要求重建、替换或迁移任何线上资源。

### [S2.5] Rollout, verification, and complexity budget

- 本次只修改本地源码、测试与稳定文档；不部署 Workshop/Scripts，不发布 CDN，不改 Registry、R2、
  Neon、Tavern 或任何 Production 作品/安装状态。
- 真正发布时执行 expand→migrate：先发布包含 host V1/V2 与 snapshot V1/V2 reader、但仍能消费旧
  Scripts V1 writer 的 Workshop；读回兼容后再发布写 host/snapshot V2 的 Scripts。回滚顺序相反，
  先回滚 Scripts writer，再回滚 Workshop reader。支持组合为 new Workshop + old/new Scripts；
  old Workshop + new Scripts 不属于切换窗口允许组合并由发布顺序阻止。
- 回归覆盖 projection-derived finding、256/4096 边界、完整 V2 hidden-field round-trip、strategy 互斥/
  规范化与不可表达组合、Regex substitute mode、snapshot V1→V2 migration、adapter/owner bridge/
  Controller preflight-write-readback，以及 group-scoring 三态和其它本地 V2 内容漂移。随后运行 focused
  suites、root check、module boundaries 与 Cloudflare build。
- 复杂度上限仍是一个 projection owner、未发布的 Worldbook/Snapshot V2、一个必要的 Regex V2、一个
  current observable V2 和既有 Validation rule。不新增 capability negotiation、raw Worldbook writer、
  双写、数据库 migration、第二套队列/状态机、通用 migration framework 或页面专用 validator。独立
  reviewer 必须额外判断 current/V1 降投影是否只有一个 owner，以及是否存在重复字段矩阵或可删除层。

## [S3] Out of Scope

- 不撤下、重发、改写或直接修改“人物/派系/事件扩展-欧阳灵”及其他线上作品、ReleaseDocument、
  `.dymod`、Registry generation、数据库行或 Tavern 持久状态。
- 不引入 DYM 尚未建模且 Tavern importer 已明确警告的 `characterFilter`、`extra` 或 UI-only `addMemo`；
  这些是独立产品能力，不通过任意字段透传混入本次契约。
- 不改变 DYM V1、ReleaseDocument V1、CardManifest V1 observable hash、Installation Ledger V1、apply
  plan V1、公开 URL/API、认证、依赖解析、组件选择或页面布局。
- 不通过删除 Controller preflight、放宽 Zod 为 passthrough、忽略 readback 或捕获并继续来实现安装。

## Tasks

- [x] T1: 让当前 projector 拥有准入结果并建立失败回归 — acceptance: 全部已证实支持字段无 finding，256/4096 边界通过，超一项和不可表达的 strategy 组合在 owner 处得到稳定 code/path/message，当前 projector 不再存在第二套条件 (covers: S2.1, S2.3)
- [x] T2: 补齐冻结 V1 之外的当前 V2 协议 — acceptance: V1 schema/bytes/hash 不变，Worldbook V2 包含全部隐藏字段，Regex V2 包含 substitute mode，snapshot V1 迁移为完整默认 V2，当前 V2 round-trip 且未来/非 canonical 失败关闭 (covers: S2.2, S2.5; depends: T1)
- [x] T3: 对齐 Scripts adapter、owner bridge 与 Controller — acceptance: 全部 V2 字段和 substitute mode 在 target、host raw、持久化确认和最终 readback 中一致；constant 优先、selective=false 保持实际激活语义、不可表达组合在任何 mutation 前失败关闭 (covers: S2.1, S2.2, S2.3; depends: T2)
- [x] T4: 对齐作者本地校验与 Tavern JSON 导入 — acceptance: 支持字段不再误报，超限/不可表达组合在编辑器 pointer/来源 JSON path 上由同一 owner 阻止，导入 candidate 保留完整发布字段；编辑器三态和次关键词逻辑文案准确 (covers: S2.1, S2.3; depends: T1)
- [x] T5: 对齐 Validation Ruleset 与审核详情 — acceptance: backend 与审核详情只报告 projection-derived finding，支持字段通过，超限 entry 以既有持久 finding transport 阻止发布 (covers: S2.1, S2.3; depends: T1)
- [x] T6: 修复 current 本地内容身份 — acceptance: group、group-scoring 三态、Outlet、匹配、trigger、ignore-budget 与 substitute mode 的本地变化均成为 PackageRelease modified；CardManifest V1 历史 hash fixture 保持不变且无需更新线上 manifest (covers: S2.4; depends: T2)
- [x] T7: 完成工程验证与稳定文档 — acceptance: focused suites、root check、module boundaries 与 Cloudflare build 在最终实现上有新鲜结果，schema-evolution 登记准确且无线上写入 (covers: S2.2, S2.5; depends: T3, T4, T5, T6)
- [x] T8: 完成独立规格/正确性/复杂度审查 — acceptance: fresh reviewer 对所有 acceptance 给出证据，并确认只有一个 current projection owner、一个 V1 降投影边界，没有 raw writer、重复字段矩阵或第二状态机；所有 critical finding 修复并复审 (covers: S2.1, S2.2, S2.3, S2.4, S2.5; depends: T7)
