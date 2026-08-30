---
feature: workshop-tavern-character-write-identity
status: delivered
updated: 2026-08-23
branch: dev-cf
commits: d11e2d586c55f81a1e5f48d5f82f55c4ab6e6668..19701644dff4effe6c15dc43fc6732e68e09ebf6
---

# Workshop Tavern 角色写入身份闭合

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built** — Workshop 的 Character Regex capture 现在把当前会话位置、精确 avatar 文件名和
完整 raw Regex 集合作为一个私有写入前置条件保留。Controller 只把 normalized Regex 投影到现有
snapshot；精确 host capture 留在当前会话内，没有进入公开 Envelope、跨窗口协议或持久化合同。

owner bridge 在持久化前重新核对三层前置条件，然后直接用 captured avatar 调用
`/api/characters/merge-attributes`，再用同一个 avatar 调用 `/api/characters/get` 严格回读。它不再依赖
会从显示名称推导文件名的 `writeExtensionField`；角色切换、目标文件替换、capture 后内容漂移、HTTP
失败、畸形 JSON 和回读不匹配都失败关闭，只有同目标持久化确认后才 reload。

**Verification** —

- 回归先行：owner 精确 avatar/三层竞争用例在实现前按预期失败，原因是缺少新的原子 capture 合同。
- `pnpm --filter @daoyuan/scripts exec vitest run src/modules/workshop/tavern/entrypoint/owner-bridge.test.ts src/modules/workshop/tavern/adapters/silly-tavern.test.ts src/modules/workshop/tavern/controller/controller.test.ts src/modules/workshop/tavern/runtime/host.test.ts --reporter=dot` — PASS，4 files / 94 tests。
- `pnpm --filter @daoyuan/scripts exec vitest run src/modules/workshop/tavern/entrypoint/owner-bridge.test.ts --reporter=dot` — PASS，1 file / 19 tests；包含 HTTP 2xx 但 JSON 解析抛出 `SyntaxError` 的失败关闭回归。
- `pnpm --filter @daoyuan/scripts test` — PASS，47 files / 461 tests；最终测试补强后的提交钩子再次 PASS，47 files / 462 tests。
- `pnpm --filter @daoyuan/scripts typecheck`、`pnpm --filter @daoyuan/scripts lint`、`pnpm validate:module-boundaries` — PASS；边界校验覆盖 3458 个 production sources。
- `pnpm --filter @daoyuan/scripts build:script` — FAIL（本地配置为 Preview trust domain，而默认命令要求 production trust domain，按渠道边界失败关闭）；`pnpm --filter @daoyuan/scripts build:script --channel preview` — PASS。
- Preview 构建产物检查 — PASS：包含 `merge-attributes` 与 `captureWorkshopCharacterRegexes`，Workshop/controller bundle 不含 `writeExtensionField`。
- 最终实现提交钩子 — PASS，19/19 affected tasks；fresh reviewer 对 `d11e2d586c55f81a1e5f48d5f82f55c4ab6e6668..19701644dff4effe6c15dc43fc6732e68e09ebf6` 复核 PASS，无未解决 critical finding。

**Journey log** —

1. 现场失败不是严格回读误报：iframe writer 用显示名称拼接文件名，实际写入了错误角色卡，而 readback 正确读取了精确 avatar。
2. 会话索引、持久化文件名和内容 CAS 是三个不同职责；把它们收敛为私有 capture 可闭合目标身份，又无需扩大公开 Tavern 协议。
3. 直接由唯一 owner bridge 负责 merge/get，移除了旧 writer 的目标推导和 fallback 分叉，同时保留既有 raw merge/replace 与受管顺序规则。
4. 本地默认 production 构建失败来自渠道 trust-domain 配置；显式 Preview 构建才是当前工作区的有效验证目标。
5. 首轮独立审查发现畸形 JSON 解析缺少直接回归；补齐真实 `SyntaxError` 路径后，最终范围复核通过。

## [S1] Problem

Workshop 已在角色 Regex 写入后使用精确 `character.avatar` 回读并严格确认持久化结果，但写入仍把
SillyTavern 角色数组索引交给 iframe 中被 JS-Slash-Runner 覆盖的
`writeExtensionField`。该实现会从角色卡显示名称重新拼接文件名；当显示名称与真实 avatar 文件名
不同（例如显示名称 `《道渊》v5.3`、avatar `《道渊》v5.31.png`）时，写入落到错误文件，严格回读
正确目标后只能报告部分应用。

当前 owner 边界虽然在写入时重新读取当前 avatar，并逐项校验将被修改的 Regex，却没有把 capture
时的角色数组索引和完整 raw Regex 集合作为同一持久化目标的前置条件保留下来。因此它不能在写入前
统一证明“仍是同一会话位置、同一精确文件、同一份原始内容”，也把最终文件选择委托给了不可靠的
显示名称推导。

## [S2] Design

### [S2.1] 三层角色身份与私有 capture 前置条件

- owner bridge 从同一次 `SillyTavern.getContext()` 读取中捕获角色目标：
  `sessionIndex = context.characterId`、`avatar = context.characters[sessionIndex].avatar`，以及该角色的
  完整 raw `regex_scripts`。三者作为一个不可分割的 Character Regex capture 返回。
- Scripts adapter 严格解码该 host capture，并同时保留：供 Workshop snapshot 投影的 normalized
  Regex、只供当前 Controller 会话写前比较的精确 `sessionIndex + avatar + rawRegexes`。
- Controller 的私有 `CaptureRecord` 持有该前置条件，prepared apply 的 mutation 使用原始 capture 的
  前置条件。该数据不写入 Workshop snapshot bytes、不跨 MessagePort、不持久化，因此不修改当前
  Tavern Envelope 或公开 snapshot schema。
- `avatar` 继续是 Workshop snapshot 中的角色持久身份；`sessionIndex` 只证明用户未切换会话位置，
  不能代替 avatar；raw 集合只证明 capture 后目标内容未变化，不能代替两层目标身份。

### [S2.2] 精确 avatar 写入与同目标回读

- 写入前 owner bridge 重新读取一次当前 SillyTavern context，并依次要求：
  `context.characterId` 与 captured `sessionIndex` 类型和值都相同；该位置的 `character.avatar` 与
  captured `avatar` 完全相同；当前完整 raw Regex 集合与 captured `rawRegexes` 深度相同。任一条件
  失配都作为写前 mutation conflict 失败关闭，不发送持久化请求。
- owner bridge 继续基于 fresh raw 集合执行既有唯一定位、merge/replace、移除与受管顺序规则；
  每项安全检查不因增加完整集合 CAS 而放松。
- 写入不再调用 iframe context 中的 `writeExtensionField`。owner bridge 直接向
  `/api/characters/merge-attributes` 发送 JSON，唯一目标为 captured `avatar`，更新字段仅为
  `data.extensions.regex_scripts`，并要求 HTTP 成功。没有旧 writer fallback、双写或显示名称推导。
- 写后向 `/api/characters/get` 发送同一个 captured `avatar`（字段名 `avatar_url`），把预期值先按
  JSON 持久化语义归一化后与回读的完整 Regex 集合严格比较。只有写入和回读都确认后才调用可用的
  `reloadCurrentChat` 同步页面内存。
- host capture/write 接口是未发布 Workshop Tavern owner bridge 的 current-only 合同：producer、
  adapter、Controller 与测试原子更新，不保留旧函数别名或兼容 reader。

### [S2.3] Regression and verification boundary

- owner-boundary 回归必须使用 `avatar !== name + '.png'` 的角色，证明 merge 与 get 请求使用同一个
  精确 avatar，且旧 `writeExtensionField` 不再是可调用依赖。
- 写前竞争回归分别覆盖：用户切换角色数组位置、同一位置被另一 avatar 替换、完整 raw Regex 在
  capture 后发生本地修改；三种情况都必须在任何 `/merge-attributes` 请求前以 mutation conflict
  结束。
- 持久化回归覆盖 merge 非 2xx、get 非 2xx/无效响应和严格 readback mismatch；不得把未知写入结果
  或错误目标写入报告为成功。
- 运行 owner bridge、SillyTavern adapter 与 Controller 的聚焦回归，以及 Scripts typecheck、lint、
  module-boundary validation 和相关构建。全部验证结束后再由 fresh reviewer 独立检查规格符合性、
  正确性和代码库一致性。

## [S3] Out of Scope

- 不修改外部 SillyTavern 或 JS-Slash-Runner checkout，不删除或修复现场误创建的角色卡文件。
- 不放松严格持久化回读、部分应用分类、Controller 会话失效或 Worldbook 的既有 CAS/写入合同。
- 不把 sessionIndex 或 raw host 对象加入 Workshop 公共 snapshot、跨窗口协议、数据库、Registry 或
  任何 durable ledger。
- 不部署、不发布 Scripts 资产、不写 Preview/Production，不修改 R2、数据库、Registry 或 Git 远端。

## Tasks

- [x] T1: 建立精确 avatar 写入失败回归 — acceptance: 显示名称与 avatar 不同时，测试要求 merge/get 仅使用 captured avatar，并证明旧 writer 不被调用；现有实现因仍委托索引 writer 而失败 (covers: S2.2, S2.3)
- [x] T2: 建立三层身份写前竞争回归 — acceptance: sessionIndex 改变、目标位置 avatar 改变或完整 raw Regex 漂移都在零持久化请求下返回 mutation conflict (covers: S2.1, S2.2, S2.3)
- [x] T3: 收敛 Character Regex capture 与 owner 写入合同 — acceptance: adapter/Controller 私有 capture 同时保留 sessionIndex、avatar、rawRegexes，prepared mutation 携带原 capture 前置条件，owner 直接对同一 avatar merge 并严格回读，不保留旧 writer 路径 (covers: S2.1, S2.2; depends: T1, T2)
- [x] T4: 完成失败与真实链路回归 — acceptance: 非 2xx、无效 get 与 readback mismatch 均失败关闭，owner/adapter/Controller 测试证明成功与 stale 分支仍保持既有可观察语义 (covers: S2.2, S2.3; depends: T3)
- [x] T5: 完成工程验证 — acceptance: 聚焦回归、Scripts typecheck/lint、module boundaries 与相关构建在最终实现上通过，失败均有明确分类 (covers: S2.3; depends: T4)
- [x] T6: 完成独立审查与交付记录 — acceptance: reviewer 对全部 acceptance criteria、正确性和代码库一致性无未解决 critical finding；spec 记录 reviewed range、最终验证和 journey evidence (covers: S1, S2; depends: T5)
