---
feature: workshop-daoyuan-character-pool-integration
status: delivered
updated: 2026-08-17
branch: preview-cf
commits: faa3efea1
---

# Workshop DaoYuan Character Pool Integration

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**2026-10-12 词条开关联动更新** — Workshop 角色池中的原版候选现在按当前主世界书
词条的 `enabled` 过滤。Content runtime 直接复用 applause 永久角色身份查询，将启用 UID
转成规范角色名后与各版本静态候选求交；使用包含 retired 身份的 `getApplauseCharacterById`，
不依赖当前点赞资格。5.2 的 `柳青螭,顾清清` 保留为一个明确的复合候选，两个词条都启用才参与。
Controller 在同一次 read scope 中读取主世界书启用 UID 与已验证的 Mod 角色；主世界书或
受管世界书保存、角色／聊天切换以及 apply 终态均刷新现有内容快照。抽取等待当前快照完成，
刷新重叠时只返回最新快照的结果，相关书名之外的保存事件不触发读取。apply 期间沿用现有
终态刷新合并中间写入，候选按 core 缓存，无轮询、逐次抽取 I/O 或新增 npm 依赖。

本轮收敛删除了重复的 `CHARACTER_ENTRY_IDS` 生成表及生成逻辑、四个构建导出及其依赖登记，
并去掉候选签名、重复 UID 去重和候选的重复缓存副本。原版静态随机宏组件、
历史 CardManifest、ReleaseDocument、Tavern ledger 和跨应用消息 bytes 均不变。
新增世界书保存订阅是可选 owner bridge capability，历史 chat-only bridge 仍可接入；
手动开关联动需要当前 bootstrap。真实 Tavern Prompt Inspector 验收仍属于下述发布前证据。

本轮收敛验证：Scripts 全量 980 项、Catalog Data 396 项通过；类型／lint／模块边界阶段
39/39 tasks 通过，模块边界覆盖 4083 个 production sources。身份与新版本接入回归、
Scripts 资产构建、Cloudflare 与 Vercel 根构建、Manifest 生成一致性检查及独立复杂度审查通过。
`pnpm check` 仍因既有时区敏感断言失败：`authoring/ui/dashboard/format.test.ts` 固定要求
日期为 19 日，洛杉矶时区实际为 18 日；Workshop 其余 5415 项通过。该未修改的测试文件此前
以 `TZ=UTC` 独立复核 6/6 通过；根检查被中断后的 Wiki 1743 项、Workshop 工作流 9 项及
Cloudflare 工作流 51 项已在前轮独立验证，本轮未重复补跑。本次没有修改日期功能，没有
发布、部署、push 或远程写入。

**What was built** — Workshop 与 Tavern 的角色池链路已经闭合：

- CardManifest V2 直接使用 source-backed / build-generated provenance 最终态。v5.2、v5.3
  各生成原版与 Workshop 两个普通互斥组件；八条 source Regex 与八条 `.workshop`
  generated Regex 一一对应，UUID、名称及行为字段保持一致，只有 replacement 不同。
- dependency-neutral 的 `WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT` 唯一登记受支持 core、
  两个组件、八个 slot 与八对 entryId；CardManifest catalog、Workshop binder/plan 和 shared
  decoder 分层执行 exact-eight closure，不会退化成通用内建 Regex override 框架。
- LocalSnapshot 可以忽略每条 `enabled` 识别完整 legacy/workshop 实现；mixed/custom 在八个
  locator 唯一且内容可观测时允许用户显式 repair，missing/duplicate/错误 owner 等状态失败关闭。
  统一差异只显示一个组件替换，可展开八条正文变化，并保留八个运行开关。
- session plan 新增不进入 package ledger 的 `builtinRegexReplacements`。Controller prepare、fresh
  preflight、单次整表写入和 readback 共同保证：只允许目标八条 `enabled` 漂移，内容、顺序、
  无关 Regex、角色、ownership 或 ledger 漂移均在首次写入前阻断；写入基于 fresh 完整列表，
  保留最新开关及所有无关 Regex。
- Scripts 安装冻结的 `window.workshop.characters`，提供 async `rand()` / `randLegacy()`。
  静态池来自 catalog-data browser-safe 生成出口，已启用 Character 名称从当前角色有效
  Workshop managed Worldbook/ledger 投影；同 `coreVersion + chatId + turn + 候选快照` 确定，
  八 slot 使用确定性唯一匹配，失败返回 `null`。
- Character `displayName` 重新绑定到签名 ReleaseDocument。changed release 必须由 artifact verifier
  精确比较名称；same-hash release 只有既有 ledger 名称一致时才可免传，旧 ledger 缺名或旧名
  必须重新传输并验签。ReleaseDocument、plan、ledger 与 runtime 共用同一名称 schema。
- Workshop administration 的 CardManifest DTO/UI 也按 provenance union 展示 generated entry，
  使用 `derivedFromEntryId` 与 target identity，不伪造 source binding。

**Verification** —

- `pnpm check`：43/43 tasks 通过。关键计数包括 catalog 27 files / 166 tests、catalog-data
  31 passed + 1 skipped files / 308 passed + 1 skipped tests、Scripts 45 files / 402 tests、Wiki
  231 passed + 5 skipped files / 1561 passed + 34 skipped tests、Workshop 472 files / 3611 tests，
  以及 Workshop workflow 8/8、Workers 15/15。
- `pnpm build:cloudflare`：5/5 build tasks 通过；`pnpm --filter @daoyuan/scripts build:script`
  通过；CardManifest generator `--check` 通过；module boundaries 对 3398 个 production sources
  通过；`git diff --check` 通过。
- generated EJS fixture 实际执行 v5.2/v5.3 published Manifest 的八条 replacement，验证同楼层
  seed、固定八 slot、姓名唯一及 runtime 缺失时 reject；没有用字符串包含断言代替执行。
- 两轮独立审查完成。首轮发现 EJS fixture、exact-eight closure、displayName trust chain 和名称
  schema 四项问题；全部按共享契约根因修复。第二轮确认四项 CLOSED，未发现新的
  critical/high/medium finding。

**Journey log** —

- mixed/custom repair 最初仍会被同组另一虚拟组件上的 blocking diagnostic 阻断；修复为用户
  显式选择任一 applicable target 后整体 supersede 同一 actual group，而 non-applicable 状态仍拒绝。
- `displayName` 最初只由 Workshop plan 提供，未进入 Scripts 的签名内容校验；最终由 Worker 与
  Controller 双重判定是否必须 transfer，并由 artifact verifier 把名称绑定到 ReleaseDocument。
- canonical 八对关系先放在共享 Tavern 协议文件中；收尾又提取为无 Zod/codec 的独立浏览器安全
  模块，避免 Scripts 角色池数据入口加载完整 Envelope 解码栈。
- 全仓检查首轮曾出现两个无关 Wiki portrait default 用例的并发波动，隔离重跑 6/6 通过；最终
  `pnpm check` 的 Wiki 全量 1561 项通过，没有修改 Wiki 源码来规避波动。

**Remaining release evidence** — 本地实现、fixture、全仓检查与 Cloudflare 构建均已完成；尚未在
真实 SillyTavern + JS-Slash-Runner + ST-Prompt-Template 的 Prompt Inspector 中回读同一 prompt
八个 slot，也未验证 regenerate/swipe、realm helper 与无关 Regex 的目标宿主行为。该项仍是
Scripts 发布前运行验收，不能由本地 fixture 替代。本次未发布 Scripts、未部署 Workshop、未写
Registry/数据库、未 push。

## [S1] Problem

Workshop 已能把 MOD/DLC 的 Character 作为受 Registry 与 ReleaseDocument 约束的
package 内容安装到 Tavern，也已具备 CardManifest、统一配置预览、声明式 apply plan、
Controller preflight/CAS、整组 Regex 写入和回读。但当前四段能力尚未闭环：

- v5.2/v5.3 的八条随机人物 Regex 仍全部属于 `daoyuan.regex.core`，CardManifest 不能
  表达“同一个 source-backed Regex 的原版实现与 build-generated Workshop 实现”；
- LocalSnapshot 只会把一个 Manifest entry 与一个 Tavern 条目做内容匹配，不能把八条
  Regex 识别为互斥的 legacy/workshop 实现组，也不能展示或应用内容替换；
- Tavern apply plan 只允许 package Regex 写入和内建 Worldbook enable switch，明确拒绝
  内建 Regex；
- Scripts Controller 的 package ledger 不保留 Character `displayName`，父窗口也没有
  `window.parent.workshop.characters`，所以已安装且启用的 Character 无法参与角色卡随机池。

结果是发布者即使为 Character package 手动声明 Workshop inject component 依赖，resolver
也无法把该选择物化到角色卡；配置助手的八条 realm 开关、原版静态名单与 Workshop
Character 仍是三套彼此断开的状态。

本功能在不改变既有 URL、Registry 信任链、ReleaseDocument、package ownership 和配置助手
职责的前提下闭合该链路。CardManifest 只为这八条受评审 Regex 增加一种窄的构建生成成员，
不发展任意内建内容 patch/override 框架。

## [S2] Design

### [S2.1] CardManifest 的原版/Workshop 最终态

- 将 Workshop 尚未上线的 CardManifest writer rebaseline 为一个直接最终态：Regex entry
  明确区分 `source-backed` 与 `build-generated`。source-backed entry 保留当前 SourceBinding；
  build-generated entry 拥有独立稳定 `entryId`、显式 `derivedFromEntryId`，并携带可由 Tavern
  writer 直接物化的完整规范 Regex 内容。reader 不按名称、正文相似或数组位置推断关系。
- `derivedFromEntryId` 只能指向同一 Manifest 中的 source-backed Regex；禁止链式派生、循环、
  多个 source owner 和未拥有组件的 entry。构建生成成员仍参与唯一 entry owner、依赖图、
  canonical JSON 与 Manifest hash 校验。
- 受评审 registry 以现有 UUID + `scriptName` 精确锁定八条 source Regex。builder 仅在八条
  全部唯一存在、占位符一一对应、`{{random...}}` 名单可无损解析、其它行为字段可投影时，
  为该 core 生成两套成员；任一条件不满足即使整个 Manifest 构建失败。
- v5.2 与 v5.3 是当前实际包含完整八条 Regex 的受支持 core。两版新增普通组件：
  `daoyuan.regex.legacy_character_injection` 与
  `daoyuan.regex.workshop_character_injection`。两者继承各自 coreVersion，使用相同
  `daoyuan.core` 依赖范围并双向冲突。八条现有 entryId 从 `daoyuan.regex.core` 移入 legacy
  组件；Workshop 成员使用对应的独立稳定 entryId。v4.9-v5.1 不凭空生成缺失功能。
- 两套规范内容的 UUID、`scriptName`、`findRegex`、scope、placement、`runOnEdit`、depth 和
  其它行为完全相同；只有 `replaceString` 不同。builder 同时生成每个 core 的八个 legacy
  静态名单数据，Scripts runtime 与 Manifest generator 通过一个显式 package export 共享，
  不在两个 app 中复制名单或解析逻辑。
- Workshop `replaceString` 使用 Prompt Template EJS，并把固定 coreVersion 与其生成期全局
  常量 `chatId`、`lastMessageId` 传给：

  ```ts
  await window.parent.workshop.characters.randLegacy({
    coreVersion: '<exact core version>',
    chatId,
    turn: lastMessageId,
  })
  ```

  八条 Regex 分别读取返回 tuple 的固定 slot。`chatId + turn` 是同楼层种子，因此普通生成、
  regenerate 与 swipe 在同一楼层复用同一批角色；不同聊天或楼层重新抽取。不使用 wall
  clock、调用顺序或 generation event 作为隐式批次边界。

### [S2.2] 普通 resolver 关系与统一本地状态

- Character package 是否依赖 Workshop inject component 继续由发布者手动声明。package
  schema、resolver 和 UI 不扫描 Character 内容、不自动补依赖，也不建议自动切换；resolver
  只处理已有节点、版本范围和双向 conflict。
- LocalSnapshot 仍先用 source-backed entry 的 UUID + `scriptName` 唯一定位八个物理 Regex，
  再忽略 `enabled` 比较 legacy/workshop 两套规范内容。八条全匹配 legacy 或全匹配 workshop
  才形成一个已识别的 selected component；另一套是同一物理实现组的未选替代项，不产生八个
  missing diagnostics。
- 任一物理 Regex 缺失、重复、定位矛盾、内容自定义或八条混合时，该实现组状态为
  `unrecognized` 并产生 blocking diagnostic。实际 Regex 内容和 enable 状态仍保留给用户查看，
  但不得静默猜测当前组件。
- 对这两个实现组件，component selection 来自整组内容身份，而不是八条运行开关；即使八条
  全被配置助手关闭，仍能识别当前是 legacy 或 workshop。selection 只表达实现身份，不强制
  组件总开关为开；selected 的实际参与状态由条目摘要决定，alternative 保持不参与，不能因
  共享物理 Regex 的开关而同时启用两个实现。每条 `enabled` 继续表示运行配置，realm helper
  仍按原 UUID/名称管理玄天/仙界四开四关。
- Proposal/resolver 选中另一实现时，统一差异模型产生一个 component replacement，并可展开
  八条 Regex 的 observable content diff；不把它拆成八个 package install，也不创建字段级
  override 状态。未识别组只有在目标 Manifest、八个物理 locator 和目标内容都精确时才可形成
  可应用替换方案。

### [S2.3] 声明式 apply 与最新状态保护

- 在 Workshop/Scripts 共享的 session-scoped Tavern plan 中增加独立的
  `builtinRegexReplacements` intent。它声明可空的来源 component、目标 component、八个唯一
  source identity、初始 observable content 和八个目标规范内容；不得出现在 package
  inventory、artifact transfer 或 durable package ledger 中。来源为 `null` 明确表示八个物理
  locator 均唯一、但当前内容为 mixed/custom，不能伪称属于 legacy 或 Workshop component。
- Worker 只从当前精确 CardManifest、已解析 proposal、完整 LocalSnapshot 和固定 Registry
  generation 生成该 intent。plan closure 要求恰好八个互不重复的 source；已识别来源必须与
  目标是精确相反的 legacy/workshop component，未识别来源必须由用户显式目标选择或 repair
  产生，并以八条实际初始内容作为 CAS 权威。混合 target、额外 member、缺失/重复/定位歧义或
  与 package Regex ID 冲突均失败。
- Controller prepare 继续验证 snapshot 与 plan closure。apply 前重新 capture：Regex UUID、
  名称、列表顺序、无关 Regex、八条当前内容、角色身份、Registry/ledger revision 任一漂移都在
  首次写入前使整案 stale；唯独目标八条的 `enabled` 允许变化，因为它属于配置助手并发更新。
- writer 从 fresh preflight 的完整角色 Regex 列表生成 target，只替换八条的规范内容并保留每条
  最新 `enabled`，所有无关 Regex 原样保留。底层仍执行一次整组 `replaceCharacterRegexes`，随后
  整组回读并验证八条内容、最新开关和无关 Regex；失败按既有 partial-apply 语义报告。
- 选择 legacy component 使用 Manifest 中 source-backed 的完整规范内容恢复，不保存额外 restore
  snapshot。配置助手在 prepare 与 apply 之间改变 realm 时不会被旧 snapshot 覆盖；内容或列表
  的并发编辑则阻断。

### [S2.4] Scripts 角色池与 Character 生命周期

- `window.parent.workshop.characters` 由 `daoyuan-workshop-controller` 的 page singleton 安装，
  与现有 `window.DaoYuanWorkshop` host API 并存。namespace 只暴露冻结的最小 API：

  ```ts
  type RuntimeCharacterSeed = Readonly<{
    coreVersion: string;
    chatId: string;
    turn: number;
  }>;

  interface WorkshopCharacters {
    rand(seed: RuntimeCharacterSeed): Promise<string | null>;
    randLegacy(seed: RuntimeCharacterSeed): Promise<readonly [
      string, string, string, string, string, string, string, string,
    ] | null>;
  }
  ```

- apply plan 的 Character inventory 从已验证 ReleaseDocument 保留 `displayName`；durable ledger
  对 Character entry 增加可选 `displayName` 并保持现有 Envelope 单向兼容。旧 ledger 可继续被
  新 Controller 读取，但缺少 displayName 的历史 Character 不进入 runtime，直到一次成功 apply
  用当前 ReleaseDocument 重写 ledger；Regex/Worldbook 不携带该字段。
- Controller bootstrap、current character/chat 切换、相关世界书保存和 apply 终态都通过同一 ownership reader
  刷新 runtime。reader 只接受当前角色精确绑定、有效 ledger marker 和当前 managed Worldbook
  中已安装且 `enabled` 的 Character；同一 read scope 读取当前主世界书启用 UID，由 content
  runtime 用 applause 永久身份投影规范角色名后过滤原版候选，不扫描任意 Tavern Worldbook，
  也不根据词条标题或关键词猜测身份。
  读取失败、ownership ambiguous 或 controller uninstall 时原子清空候选，避免沿用上一角色状态。
- 每个 core 的八个 legacy pools 来自构建生成的共享只读数据，并按主世界书启用 UID 过滤；当前启用 Workshop Character 的
  displayName 去重后加入每个 slot。`rand()` 在该 core 的全部静态与动态候选 union 中选择；
  `randLegacy()` 对八个 slot 做确定性、无重试的唯一匹配。若无法为八个 slot 找到八个不同姓名，
  整体返回 `null`，不循环重抽、不返回部分 tuple。
- 选择由稳定种子、coreVersion 和排序后的候选快照共同决定。同一输入即使调用顺序不同也得到
  同一结果；实现可做有界 memoization 以避免八条 EJS 重复计算，但缓存不定义语义。未知 core、
  非法 seed 或候选不足均失败关闭；没有已启用 Workshop Character 时仍使用静态 legacy pools，
  且未过滤的静态名单本身在生成时验证至少存在一个完整唯一
  matching。

### [S2.5] 验证与发布边界

- 单元/契约测试只覆盖可观察不变量：八条 source 定位与名单解析、Manifest 关系约束、v52/v53
  生成稳定性、互斥 resolver 结果、整组识别/阻断、统一 diff、fresh-disabled apply、无关 Regex
  保留、ledger Character 投影、角色切换清空、同种子确定性和八 slot 唯一性。
- 用浏览器可执行 fixture 模拟 Prompt Template 的 `chatId`/`lastMessageId` EJS context，证明八条
  generated replacement 在同楼层得到同一 tuple，并验证缺少 runtime 时失败而不是回退到 legacy
  随机宏。运行相关 workspace typecheck/lint/tests、CardManifest regeneration check、Scripts asset
  build，以及跨 package/module boundary 检查。
- 目标 SillyTavern + JS-Slash-Runner + ST-Prompt-Template 的真实 Prompt Inspector 回读仍是发布前
  验收：同一 prompt 八个占位符必须来自同一 tuple、姓名不重复、同楼层 regenerate/swipe 固定，
  realm helper 开关和无关 Regex 不变。若当前本地环境没有该真实组合，feature 报告必须明确记录
  未完成的 release evidence，不能把源码或 fixture 结果冒充目标运行时结论。

## [S3] Out of Scope

- 不给 Character 增加 realm、tier、beauty 等 eligibility metadata；原版人物复用既有永久角色
  身份 registry，并按当前主世界书开关控制参与资格，不建立第二套身份表或通用人物识别系统。
- 不自动发现包含 Character 的 package、不补依赖、不弹自动切换建议，也不改变 resolver 的
  内容无关性。
- 不建立任意 built-in entry override、通用 patch、字段级 merge 或多实现框架；build-generated
  entry 当前仅服务这八条受评审随机人物 Regex。
- 不同时安装两组竞争相同占位符的 Regex，不改变配置助手 UUID/名称契约，不把内建 Regex 写入
  package ledger。
- 不保证随机人物姓名会在同一轮重新触发 `prevent_recursion` 的 Character Worldbook；该问题仍
  属于 Tavern World Info/Prompt Template 执行顺序，不由角色池选择解决。
- 不发布 Scripts 资产、不部署 Workshop、不写 Preview/Production Registry 或数据库、不 push。

## Tasks

- [x] T1: Rebaseline CardManifest 的窄 build-generated Regex contract 与 v52/v53 source builder — acceptance: 八条 reviewed locator/placeholder/legacy pool/行为投影任一异常都 fail closed；两版生成唯一 legacy/workshop components、完整规范内容、共享 legacy pool 数据与稳定 hash；v49-v51 不生成该功能（covers: S2.1）
- [x] T2: 接通 resolver、LocalSnapshot 识别、actual/proposal 与统一 diff — acceptance: 全 legacy、全 workshop、混合/缺失/重复/自定义分别得到正确 selected/unrecognized 状态；disabled 不参与实现身份且 realm 开关仍作为每条运行配置显示；发布者依赖只走普通 resolver 关系（covers: S2.2; depends: T1）
- [x] T3: 扩展 session apply plan 与 Controller 的内建 Regex 原子替换 — acceptance: plan 精确声明一个八成员 component replacement，已识别来源写真实 component、mixed/custom 来源写 null 且只能显式修复；fresh preflight 只容许八条 enabled 漂移，使用最新完整 Regex 列表一次写入并完整回读；内容/列表/角色/ledger 漂移在首次写入前阻断且无 package ownership（covers: S2.3; depends: T2）
- [x] T4: 实现 `window.parent.workshop.characters` 与 durable Character displayName 投影 — acceptance: bootstrap/角色切换/apply 成功后只发布当前有效 ledger 中已启用 Character；旧 ledger 可读但缺 displayName 的 entry 被忽略；同 `coreVersion + chatId + turn + candidates` 的 async rand/randLegacy 确定，八 slot 唯一，候选不足返回 null，卸载或读取失败清空（covers: S2.4; depends: T1, T3）
- [x] T5: 更新架构决策、生成产物与最窄可观察回归 — acceptance: 主设计把 DYI-010 收敛为同楼层种子并同步 API；CardManifest check、相关 package/app typecheck/lint/tests、Scripts asset build、模块边界和 EJS fixture 全部通过；未执行远程写入（covers: S2.5; depends: T1, T2, T3, T4）
- [x] T6: 完成独立审查与交付记录 — acceptance: reviewer 分别检查规格符合性、正确性/数据完整性、代码库一致性和测试缺口；无未解决 critical/high finding，feature Report 记录最终 commit、验证和真实 Tavern release-evidence 边界（covers: S1, S2; depends: T5）
