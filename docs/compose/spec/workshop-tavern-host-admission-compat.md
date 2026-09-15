---
feature: workshop-tavern-host-admission-compat
status: delivered
updated: 2026-09-15
branch: preview-cf
commits: 2da013b7bbb21574129893561e8c445304581f0d..357b60d60
---

# Workshop Tavern Host Admission Compatibility

## Report

**What was built** — owner-bridge 的角色 Regex 写入准入与写后确认不再硬依赖上游 SillyTavern 的
`characters[i].json_data` 服务端扩展。新增两个角色卡视图 helper：json_data 为字符串时保持原有
强校验与三重等值证明（解析正则集合、编辑器与记录一致、刷新后记录/编辑器/内存稳定）；缺失时退化到
解析后的 v2 `character.data` 完成等价证明，降级宿主的编辑器检查只做前后稳定性等值（避免误判从未
打开过编辑器的宿主）。写准入路径上的裸 TypeError 抛错点改为按语义抛出 WorkshopTavernHostError：
角色记录不可用/未同步 → `character-response-invalid`、内存 Regex 结构不合法 → `schema-invalid`、
刷新能力缺失 → `host-capability-unavailable`，经既有 not-submitted 包装解包与适配器构造器分类合并
进入诊断、复制块与 Sentry 指纹。outcome 代码与 reason 枚举不变。

**Verification** — apps/scripts `pnpm vitest run src/modules/workshop/tavern`：17 文件 422 测试通过
（含 4 个新增回归：无 json_data 全链路写入成功、三个分类直达断言）；`pnpm test:unit`：68 文件 942
测试通过；`pnpm typecheck`、`pnpm lint` 通过。独立审查（含测试增量复核）对规格符合性、正确性、
代码库一致性均无 critical finding，复杂度审计确认无冗余抽象。

**Journey log**
1. 现场根因经浏览器实测确认：Go-Enhanced 的 characters 记录无 json_data，准入在持久化 POST 前抛错。
2. 设计取舍：outcome 代码保持 `write-failed`（重试语义正确），分类由 reason 承载；不改
   `host-incompatible`（其 UI 文案面向读取环境，会丢失"尚未修改酒馆内容"的关键信息）。
3. 既有 it.each 矩阵钉住上游行为：确认函数重写必须以"带 json_data 时强度等价"为约束，编辑器内容
   比较仅在字符串视图下保留。
4. 分类透传机制（构造器合并 + 包装解包）来自 daf787fb3，本变更只补齐未分类抛错点，未新建机制。
5. `#character_json_data` textarea 在降级确认中仍必需（S2.3 已记录现场宿主保留该字段）。

## [S1] Problem

现场（SillyTavern Go-Enhanced，2026-09-15）：对任何包含角色 Regex 的安装包执行"应用到 Tavern"，
必然在写前准入处失败，报 `write-failed` / `apply-preflight` / 字段 `regexes` 且无 `reason`，
提示"应用前检查未完成，本次尚未修改酒馆内容"。重试无效。

根因：owner-bridge 的写入准入 `assertCurrentCharacterEditorCanMutate` 与写后确认
`confirmCurrentCharacterRegexState` 硬依赖上游 SillyTavern 的服务端契约
`characters[characterId].json_data`（`char-data.js` 文档化的非标准扩展，角色卡完整原始 JSON）。
该改版（以及任何剥离/懒加载该字段的宿主）的角色记录只有解析后的 v2 `data`，写入准入在
持久化 POST 发出前抛 `TypeError: SillyTavern character editor state is unavailable`，
被包装为 `DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED`（POST 未调用的证明），controller 据此
归为 `write-failed` 且阶段重写为 `apply-preflight`。读取路径完全不受影响（不需要 json_data），
所以"读取当前角色"成功、一写就炸；纯世界书写入不经过该准入，不受影响。

同类问题（同一排查内确认，需统一修复）：

1. `confirmCurrentCharacterRegexState` 同样依赖 `json_data`（owner-bridge.ts 1104-1147）。
   只修准入会把失败点后移到提交后的确认阶段，且那时 POST 已发出，按现有语义会报
   `partial-apply`（本地状态可能已部分改变），比现状更糟。两处必须同修。
2. 失败分类在边界丢失：`withDiagnostic` 把外来错误包装为适配器错误时不携带宿主已分类的
   `reason`（如读取超时 `WorkshopTavernHostError('host-operation-timeout')` 包装后只剩
   stage/field）；`DAOYUAN_WORKSHOP_MUTATION_NOT_SUBMITTED` 包装器本身也不携带 reason，
   `diagnoseTavernHostFailure` 无法恢复分类。结果是 Sentry 指纹聚合、复制诊断块与弹窗
   "原因"行系统性缺失（现场两截图均无 reason）。

## [S2] Design

### [S2.1] 角色卡视图：json_data 或解析 data 等价读取

- 新增单一 helper（owner-bridge 内部）：从角色记录读取"角色卡视图"做准入与确认证明——
  `json_data` 为字符串时沿用现有强校验（可解析为 record）；缺失时退化到 `character.data`
  为 record 的等价校验。上游宿主行为逐字节不变，剥离宿主获得等价强度。
- `assertCurrentCharacterEditorCanMutate`：`json_data` 存在保持现状；否则要求
  `character.data` 是 record；两者皆不可用（如 shallow 记录）时仍抛
  'SillyTavern character editor state is unavailable'（失败关闭不变）。
- `confirmCurrentCharacterRegexState`：正则集合证明改为经单一 helper 读取
  "角色卡视图"——`json_data` 字符串存在时解析其 `data.extensions.regex_scripts`
  （现有强校验）；否则读 `character.data.extensions.regex_scripts`。记录稳定性比较
  用角色卡视图（字符串 Object.is，解析视图 sameHostValue 深比较）。
  编辑器 textarea 在降级宿主上只做前后稳定性等值（两次读取不变），不再要求其内容
  与记录一致（该宿主没有可对照的原始 JSON，强行对照会把从未打开过编辑器的宿主
  误判为写后不同步）；上游带 json_data 宿主保持原有等价强度。持久化确认
  （`confirmCharacterRegexPersistence`，读 API 比对）不变，仍是 durable 证明主体。
- 不新增第二套确认状态模型；只做视图选择，删除 json_data 唯一路径假设。

### [S2.2] 失败分类补齐（写准入路径的未分类抛错点）

- 分类透传机制在 HEAD 已存在（`daf787fb3`）：适配器错误构造器合并
  `diagnoseTavernHostFailure(cause)` 的分类，not-submitted 包装器经 cause 解包恢复
  `WorkshopTavernHostError` 的精确 reason。缺口只剩写准入/确认路径上的裸 `TypeError`
  抛错点，它们被归类为 `unexpected-error`，Sentry 聚合与诊断"原因"行失真。
- 统一改为按语义抛出 `WorkshopTavernHostError`（信息文案不变，跨边界只有固定
  reason/status）：角色记录不可用/未同步 → `character-response-invalid`；
  内存原始 Regex 结构不合法 → `schema-invalid`；角色刷新能力缺失 →
  `host-capability-unavailable`。不写 reason 到 not-submitted 包装器 schema，
  不改 `diagnoseTavernHostFailure` 与 `withDiagnostic`（避免与既有解包机制重复）。
- outcome 错误代码保持不变：`write-failed`（未提交、可安全重读重试）的语义是对的，
  分类由 reason 承载；不改为 `host-incompatible`（其 UI 文案面向读取环境不兼容，
  会丢失"本次尚未修改酒馆内容"的关键信息）。不新增 reason 枚举值，复用 V2 既有 28 个。

### [S2.3] 回归与审计边界

- 回归先证明旧实现在无 `json_data` 宿主上的失败（准入抛错 / 分类缺失），修复后：
  无 `json_data` 但有 `data` 的角色记录 regex 写入全链路成功；两者皆缺仍失败关闭且
  not-submitted 包装携带 reason；读取路径超时等外来错误经 withDiagnostic 后诊断含
  reason；旧形状 not-submitted 包装器解析行为不变。
- 审计结论（本设计范围内确认）：世界书三写入路径（createOrReplaceWorldbook、
  setWorkshopWorldbookEntriesEnabled、rebindWorkshopCharacterWorldbooks）不依赖
  `json_data`；`#character_json_data` textarea 选择器在现场宿主存在（Go-Enhanced
  保留该字段），无证据表明受支持宿主缺它，行为不变。
- 运行 owner-bridge / silly-tavern adapter / shared diagnostics 聚焦回归、Scripts
  typecheck 与 lint；不写真实 Tavern 数据，不发布 CDN。

## [S3] Out of Scope

- 不修改 outcome 代码语义（write-failed / partial-apply / stale / cancelled 不变），
  不新增 reason 枚举值，不改 Workshop 前端文案与协议 schema（V2 已支持透传）。
- 不改 `#character_json_data` 缺失时的抛错行为；不处理 shallow 记录的其它读取面
  （`getCurrentCharacterRegexState` 现有容错保留）。
- 不动世界书写入路径、Sentry 接线、TauriTavern fixtures；不部署、不发布、不写远程状态。
- 不重构 owner-bridge 的其它准入步骤（cloneHostValue、CAS、merge-attributes 流程）。

## Tasks

- [x] T1: owner-bridge 角色卡准入与写后确认兼容无 json_data 宿主 — acceptance:
  去除 fixture `json_data` 后角色 Regex 写入（准入+提交+确认）全链路通过；`json_data`
  与 `data` 皆不可用时仍失败关闭；上游带 json_data 的既有回归全部不变 (covers: S2.1, S2.3)
- [x] T2: 写准入路径抛错点分类补齐 — acceptance: 角色记录不可用/未同步报
  `character-response-invalid`、Regex 结构不合法报 `schema-invalid`、刷新能力缺失报
  `host-capability-unavailable`（经 diagnoseTavernHostFailure 可观察）；既有
  not-submitted 解包与读取路径分类回归不变 (covers: S2.2, S2.3)
- [x] T3: 类似问题审计收尾与全量验证 — acceptance: 世界书路径与 editor 选择器审计结论
  记录于 S2.3；Scripts 聚焦回归、typecheck、lint 通过；独立审查对规格符合性、正确性、
  代码库一致性无 critical finding (covers: S2.3; depends: T1, T2)
