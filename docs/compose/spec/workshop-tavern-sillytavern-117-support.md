---
feature: workshop-tavern-sillytavern-117-support
status: delivered
updated: 2026-08-30
branch: dev-cf
commits: e69328810bc0f6bd0bbd4baa2169b0638166af9a..56ce74c73807adeb2ad65a519593dd12aca03f12
---

# Workshop Tavern 支持 SillyTavern 1.17

## Report

**What was built** — Workshop Tavern bootstrap 不再要求或调用
`writeExtensionFieldBulk`。Character Regex 继续由唯一 Scripts owner 使用 captured exact avatar
直接调用 `/api/characters/merge-attributes`，再对同一 avatar 执行严格 `/api/characters/get` 回读。
持久化确认后依次调用 SillyTavern 1.17/1.18 共有的 `getOneCharacter`、
`selectCharacterById({ switchMenu: false })` 与 `reloadCurrentChat`，最后保留既有内存、
`json_data` 和编辑器字段确认。`getOneCharacter` 返回后新增一次就地 fresh identity/memory guard，
用户在网络窗口切换角色时会以 partial apply 失败关闭，不会被原生 selection 强制切回旧角色。

共享 SillyTavern 支持范围已从 `>=1.18.0` 调整为 `>=1.17.0`；`1.17.0` 通过准入，`1.16.9`、
无效版本和未观测版本继续阻断。实现没有版本分支、fallback、兼容 adapter、service/facade/strategy、
第二 writer、手写宿主同步或新状态机。

**Verification** —

- TDD 回归先证明旧实现会在 `getOneCharacter` 期间切换角色后错误 resolve；fresh guard 落地后 owner
  bridge 定向回归 PASS，1 file / 37 tests。
- Catalog 共享范围回归 PASS，1 file / 21 tests；Workshop actual-state 版本诊断回归 PASS，
  1 file / 20 tests；E2E workspace typecheck 与 lint PASS。
- Scripts typecheck、lint 与 `pnpm validate:module-boundaries` PASS，边界校验覆盖 3532 个 production
  sources。`pnpm --filter @daoyuan/scripts build:script --channel preview` PASS；本地 Preview bundle 含
  `merge-attributes`、`getOneCharacter`、`selectCharacterById`、`reloadCurrentChat`，不含
  `writeExtensionFieldBulk`。
- 初始全范围 `pnpm check:affected` 在一次无关 `ConsumerReleaseEntryModal` 隔离性瞬态失败后，目标用例
  单独通过且干净重跑 40/40 tasks PASS；最终并发 guard 后再次运行 21/21 affected tasks PASS，Scripts
  52 files / 568 tests。
- Fresh reviewer 对冻结范围
  `e69328810bc0f6bd0bbd4baa2169b0638166af9a..56ce74c73807adeb2ad65a519593dd12aca03f12`
  的规格符合性、正确性/安全/数据完整性、代码库一致性和复杂度合理性均判定 PASS，无阻断 finding。
  Reviewer 直接核对了本机 SillyTavern `1.17.0` 与 `1.18.0` tag 的 capability、merge、角色刷新、
  selection 和 chat reload 合同。
- 未在真实 SillyTavern 1.17/1.18 + JS-Slash-Runner 浏览器中执行 Character Regex Apply：可用监听器
  属于另一 worktree，当前 checkout 的标准 dev 会触碰受保护的 ignored `.dev.vars`，直接本地运行又缺少
  Hyperdrive/Postgres。现有 cross-zone fixture 只覆盖 bootstrap，不覆盖 Apply；该真实宿主验收保留为发布前
  边界。本次没有 push、deploy、release，也没有 Preview/Production、R2、数据库或 Registry 写入。

**Journey log** —

1. 初始错误来自 1.17 缺少 1.18 才有的 bulk writer；实际业务一次只写一个精确 avatar，因此写入 owner
   可以直接复用两版共有的 merge/get 合同，无需兼容层。
2. 首轮独立审查发现 `reloadCurrentChat` 只刷新聊天，不会重新载入已完整加载的角色。实现改为由
   `getOneCharacter` 刷新角色内存、`selectCharacterById` 投影编辑器，reload 只承担聊天刷新。
3. 第二轮独立审查发现 `getOneCharacter` 的网络窗口允许用户切换角色，后续 selection 会把用户切回旧
   角色并掩盖漂移。复用既有 state reader 加一条就地身份/内存 guard 后，失败发生在 select/reload 前，
   且普通错误继续由 controller 正确投影为 partial apply。
4. 最终冻结审查确认三项原生调用各有不可替代的真实职责，8 行 guard 直接对应当前并发风险；现有参数化
   失败矩阵足以证明行为，没有理由增加 helper、通用 writer/refresh abstraction 或额外测试层。

## [S1] Problem

Workshop Tavern bootstrap 把 SillyTavern 1.18 才提供的
`writeExtensionFieldBulk` 设为必需能力，因此 SillyTavern 1.17 会在 bridge
创建阶段直接失败。Workshop 对 Character Regex 实际只写一个已捕获的精确 avatar；1.17 与
1.18 都已提供 owner 可用的单角色 `/api/characters/merge-attributes`、精确
`/api/characters/get` 回读、`getOneCharacter`、`selectCharacterById` 和线程安全的
`reloadCurrentChat`，无需依赖批量 writer。

仅删除启动门禁或仅放宽版本范围都不完整：前者仍会被运行时版本诊断阻断，后者会把缺 writer 的
失败推迟到 Apply。修复必须让启动准入、唯一写入 owner、持久化确认和版本诊断同时闭合。

## [S2] Design

### [S2.1] One owner write path

- Scripts owner bridge 不再要求或调用 `writeExtensionFieldBulk`，也不调用被
  JS-Slash-Runner 覆盖的 `writeExtensionField`。
- SillyTavern 1.17 与 1.18 共用一条 Character Regex 写入路径：保留现有
  `sessionIndex + exact avatar + complete rawRegexes` 写前 CAS，随后由 owner 直接向
  `/api/characters/merge-attributes` 发送唯一 captured avatar 和完整目标
  `data.extensions.regex_scripts`。
- 不增加版本分支、fallback、compatibility adapter、通用 mutation abstraction 或第二套状态同步
  实现；现有 owner 函数继续拥有全部角色 Regex 写入语义。

### [S2.2] Durable completion and native host refresh

- `getOneCharacter`、`selectCharacterById` 与 `reloadCurrentChat` 取代 bulk writer，成为 bridge 构造时
  必需的 SillyTavern context capability；任一缺失时在任何副作用前失败关闭。
- Owner 只在 merge HTTP 成功且同一 captured avatar 的 `/api/characters/get` 完整严格回读匹配后，
  调用 `getOneCharacter(capturedAvatar)` 刷新 host-owned 角色内存。刷新返回后立即重新读取当前角色；只有
  session index、精确 avatar 与预期内存 Regex 均仍匹配，才以 captured session index 和
  `{ switchMenu: false }` 调用 `selectCharacterById` 投影编辑器，最后调用 `reloadCurrentChat` 重载聊天。
  merge 或 readback 失败不得进入任何 refresh；角色在异步刷新期间变化时不得 select 或 reload，更不得
  借原生 selection 把用户切回 captured 角色。
- `reloadCurrentChat` 在 1.17/1.18 只拥有聊天刷新，不把它模拟成角色 reader 或编辑器同步器；Owner 也不
  手写宿主内存/DOM 同步。原生刷新完成后复用现有当前角色、内存 `regex_scripts`、`json_data` 和编辑器
  隐藏字段确认；任一不一致继续拒绝 mutation completion。Controller 仍只把 owner resolve 视为该资源的
  durable commit boundary。

### [S2.3] Supported version and verification boundary

- 共享 SillyTavern 支持范围调整为 `>=1.17.0`；1.17 不再产生 runtime-version blocking
  diagnostic，1.16、无效版本和未验证版本继续失败关闭。
- 不修改 Workshop Tavern Envelope、snapshot shape、coverage shape、Worker plan、错误 taxonomy、
  Registry、安装账本或任何持久化 schema。
- Owner 回归证明精确 avatar merge/get、严格回读后按 `getOneCharacter → selectCharacterById →
  reloadCurrentChat` 使用真实宿主职责、前序失败时不 reload、最终 host state 确认，以及缺 bulk 仍可构造
  bridge。共享合同与 Workshop domain 回归证明 1.17 接受且 1.16 阻断。
- 验证覆盖聚焦测试、Scripts 与 Workshop 类型检查/lint、模块边界和 Scripts Preview 构建；真实
  SillyTavern 1.17/1.18 写入验收若当前环境不可用，必须明确记录为未验证边界。

### [S2.4] Complexity boundary

- 交付应删除 bulk-only schema、门禁和测试夹具，不保留失去生产用途的代码。
- 有限重构只能用于让单一 owner 写入顺序清晰并复用既有 HTTP/readback 与 SillyTavern 原生 refresh
  primitive；不得引入新的 service、facade、writer strategy、版本矩阵对象、手写宿主同步或跨模块抽象。
- 独立审查除规格、正确性和代码库一致性外，必须明确判断新增复杂度是否由当前风险直接要求，并把
  双路径、重复状态同步、无生产消费者抽象或不必要测试层次列为 critical finding。

## [S3] Out of Scope

- 不修改 SillyTavern 或 JS-Slash-Runner 第三方 checkout，不移植上游 bulk endpoint。
- 不新增只读/部分 Apply 模式，不按计划内容绕过版本或写入能力检查。
- 不放松精确 avatar、完整 raw Regex CAS、持久化回读、最终 host state 或 partial-apply 语义。
- 不部署、不发布 Scripts 资产、不 push，不写 Preview、Production、R2、数据库或 Registry。

## Tasks

- [x] T1: 建立 1.17 owner 回归 — acceptance: 缺少 bulk writer 但具备 `getOneCharacter`、`selectCharacterById` 和 `reloadCurrentChat` 时 bridge 可构造；一次 mutation 只向 captured avatar merge/get，严格回读后按真实宿主职责 refresh，merge/readback 失败均不 reload，异步角色刷新期间切换角色不会被 selection 强制切回 (covers: S2.1, S2.2, S2.3)
- [x] T2: 收敛 Character Regex 单一写入 owner — acceptance: 生产代码删除 bulk 门禁、bulk result decoder 与调用，复用现有 HTTP/readback 和原生 refresh primitive 完成 merge → exact readback → character refresh → fresh identity/memory guard → editor refresh → reload → final host confirmation，且不增加版本分支、手写宿主同步或第二套状态实现 (covers: S2.1, S2.2, S2.4; depends: T1)
- [x] T3: 放宽并验证 SillyTavern 支持范围 — acceptance: 共享范围为 `>=1.17.0`，1.17 snapshot 无 runtime-version blocking diagnostic，1.16 仍以该 diagnostic 阻断，现有未知/无效版本行为不变 (covers: S2.3; depends: T2)
- [x] T4: 完成工程验证与复杂度审查 — acceptance: 定向测试、相关 workspace typecheck/lint、module boundaries 和 Scripts Preview build 有最终结果；fresh reviewer 分别通过规格、正确性、代码库一致性与复杂度合理性审查，且无未解决 critical finding (covers: S2.3, S2.4; depends: T2, T3)
