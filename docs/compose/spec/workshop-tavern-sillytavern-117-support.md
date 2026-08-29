---
feature: workshop-tavern-sillytavern-117-support
status: in-progress
updated: 2026-08-30
branch: dev-cf
commits: e69328810bc0f6bd0bbd4baa2169b0638166af9a..e69328810bc0f6bd0bbd4baa2169b0638166af9a
---

# Workshop Tavern 支持 SillyTavern 1.17

## Report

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

- [ ] T1: 建立 1.17 owner 回归 — acceptance: 缺少 bulk writer 但具备 `getOneCharacter`、`selectCharacterById` 和 `reloadCurrentChat` 时 bridge 可构造；一次 mutation 只向 captured avatar merge/get，严格回读后按真实宿主职责 refresh，merge/readback 失败均不 reload，异步角色刷新期间切换角色不会被 selection 强制切回 (covers: S2.1, S2.2, S2.3)
- [ ] T2: 收敛 Character Regex 单一写入 owner — acceptance: 生产代码删除 bulk 门禁、bulk result decoder 与调用，复用现有 HTTP/readback 和原生 refresh primitive 完成 merge → exact readback → character refresh → fresh identity/memory guard → editor refresh → reload → final host confirmation，且不增加版本分支、手写宿主同步或第二套状态实现 (covers: S2.1, S2.2, S2.4; depends: T1)
- [ ] T3: 放宽并验证 SillyTavern 支持范围 — acceptance: 共享范围为 `>=1.17.0`，1.17 snapshot 无 runtime-version blocking diagnostic，1.16 仍以该 diagnostic 阻断，现有未知/无效版本行为不变 (covers: S2.3; depends: T2)
- [ ] T4: 完成工程验证与复杂度审查 — acceptance: 定向测试、相关 workspace typecheck/lint、module boundaries 和 Scripts Preview build 有最终结果；fresh reviewer 分别通过规格、正确性、代码库一致性与复杂度合理性审查，且无未解决 critical finding (covers: S2.3, S2.4; depends: T2, T3)
