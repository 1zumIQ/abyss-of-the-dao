---
feature: schema-compat-frozen-fixtures
status: in-progress
updated: 2026-09-17
branch: ui
---

# Schema 兼容：closure 修复、冻结字节夹具与登记门禁

## Report

## [S1] Problem

1. **已发布的字节被本分支拒绝**：`c3849ae03` 把 `projection.closure` 从 `.nullable().default(null)` 改为 `.nullable()`。Preview Worker 协议的 v1/v2 reader 的 state 半边复用当前 view-state schema，而 codec 的 `decode` 是两步解析（先历史分支、再无条件用当前 `dataSchema` 复验，`packages/schema/src/versioned-envelope.ts:61-75`），发布版 worker（revision `e693288`）写出的投影消息缺 `closure` 键 → 新 reader 硬失败（`checkEngineFailed` + Sentry `WORKSHOP_PREVIEW_WORKER_PROTOCOL_INVALID`）。违反 `schema-evolution.md` 的"新 reader 接受旧字节"与 §3 已登记的 Local Preview 行。
2. **同类潜在点**：多版本 reader 的历史分支直接引用/派生自当前 schema 的写法在报告核对的 8 处存在（账本、请求 lineage、快照 envelope、applause wire、browser-flow legacy、opening ownership、draft slice value、Tavern host 消息共享成员）。今天全部安全（发布 floor 下逐字对照），但下一个新增必填键会静默咬住已发布字节。
3. **规范声称的门禁不存在**：`schema-evolution.md` §7 声称"架构测试扫描生产源码、跟踪 JSON/storage 别名"，历史夹具要求"固定在旧字节上的冻结字节，不得由当前 schema 现场生成"（§7.2）——实际上快照历史夹具全部经 live schema 的 encode helper 生成，schema 漂移时测试仍然绿。

## [S2] Design

### D1 closure 修复（问题 1）

- `localPreviewClosureUsageSchemaV1` 恢复 `.nullable().default(null)`。机制依据：两步解析下"冻结历史分支"救不了兼容，**新键带默认值**是规范指定的兼容机制；`.default(null)` 只放宽 `z.input`，`z.infer` 输出类型不变，因此 `c3849ae03` 想要的"投影构造必须携带 closure"写侧编译期约束自动保留，无需额外构造层。
- 回归夹具用**冻结字节**：发布版形状的 v1 state 消息（无 `closure`、节点无 `availableUpdateVersion`）→ decode 成功且 `state.projection.closure === null`；显式 `closure: null` 同样可解。当前 encode→decode 往返不变。
- 已核查非问题：发布版 worker 从不输出 `preset-only-package` reason（release blob 0 次命中）；该字面量只存在于派生 V1 failure 基座，供当前 action 失败使用，两步解析安全。

### D2 冻结字节夹具（问题 2 的 8 个潜在点 + 问题 1）

统一机制：新增 test-only helper `@daoyuan/schema/versioned-envelope-testing`（`decodeFrozenBytes` / `safeDecodeFrozenBytes`，参数是 `string`，内部 `JSON.parse` 后走 codec）——string 签名让"经 live schema 构造对象"成为类型错误，同时 helper import 是门禁可扫描的夹具标记。夹具是测试文件内的内联 JSON 字面量，历史字节形状以发布 revision `e693288` 的 writer 为准逐字段核对；断言 decode 成功 + 关键归一化结果，不复制整棵生产字面量（§7.2）。扩展既有测试文件，不新建重复断言。

覆盖（对应报告编号）：

| # | lineage | 冻结夹具 |
|---|---|---|
| 1 | Tavern ledger v1/v2 + component selection v1 | `durable-state.test.ts`：shipped v1 ledger envelope（含 displayName/installationOwnership）与 selection v1 字面量 |
| 2 | Preview Worker 请求 lineage | `protocol.test.ts` 已有 v1 request 字面量；随 D1 夹具一起纳入 helper 标记 |
| 3 | Tavern 快照 envelope | `workshop-tavern.test.ts`：现有 `encodeWorkshopTavernSnapshotBytesV*` 生成式夹具改为 canonical JSON 字面量（raw v1、envelope v2/v3、v4 ownership evidence） |
| 4 | applause wire 六条 legacy/v2 | `wire-codecs.test.ts`：weekly legacy/v2、ranking legacy、postResponse legacy、error legacy 字面量（postRequest legacy 已有字面量） |
| 5 | browser-flow 无版本 legacy | `browser-flow.test.ts`：current 形状 popup 消息经 legacy 扁平路径、legacy channel 内 current 形状成员（pending redirect / embed bootstrap 已有字面量） |
| 6 | opening ownership（current-only v1） | shipped `entry.extra.daoyuanOpening` v1 字面量 + 未知版本拒绝 |
| 7 | draft slice v1 envelope + slice value | 新建 `draft-slices.test.ts`：v1 envelope 字面量 + basic/relations slice value 解析 |
| 8 | Tavern host 消息共享成员 | v1 failure（带 V1 diagnostic）与非 failure 消息字面量，钉住 v1-v5 共享成员经当前 V2 再解析仍可读 |

### D3 门禁（落实 §7 声称的门禁，增量推进）

`tooling/verification/tests/schema-frozen-fixtures.test.ts`：

- 机械扫描生产源码（`apps/*/{src,tooling,app}`、`packages/*/src`；排除 `*.test.ts(x)` 与 `packages/schema/src/versioned-envelope.ts` 工厂定义自身）中调用 `createVersionedEnvelopeCodec(` 的文件（当前 71 个）。
- 每个文件必须在测试内登记表注册：`fixture`（有冻结字节夹具；校验其同目录 `*.test.ts` 导入 helper 作为机器标记）或 `grandfathered`（一行理由：指向 §3 登记行、字节可达性或既有覆盖）。未登记的新文件即失败 → 新 codec 必须补夹具或显式登记。
- 本次 `fixture`：D2 表格中的 7 个文件。其余 60+ 文件 `grandfathered`，按 §3 登记行给出理由；后续按需增量补齐。

### D4 文档（`schema-evolution.md`）

- §3 的 Local Preview Worker 行补充"历史缺失的 `closure` 归一为 null"。
- 新增日期增量节（2026-09-17）：closure 修复、冻结字节夹具落地范围、门禁落地（工厂扫描 + 登记表）、增量推进约定（新 codec 必须夹具；grandfathered 按需补齐）。
- §7 门禁段落注明实现位置（`tooling/verification/tests/schema-frozen-fixtures.test.ts`）与当前推进状态，使声称与实现一致。

## [S3] Out of Scope

- 不把历史分支重构为冻结副本：两步解析下无兼容收益（规范指定的机制是新键默认值 / migrate 显式补齐），重构只会增加复杂度。
- "旧 reader 读新 writer"（发布版 v1-only reader 读 v2 字节）不在规范承诺内（§5 失败策略前的部署承诺边界）；v2 writer 保持现状。
- 不为全部 60+ grandfathered codec 本次补齐夹具（多数字节不跨发布边界，逐个从发布 writer 推导历史字节风险大）；由登记表驱动增量推进。
- 不实现 §7 声称的完整 JSON/storage 别名 AST 门禁；本次落地可机械执行的工厂扫描 + 登记表子集，并在文档如实登记推进状态。
- 发布 floor 之后已核验安全的放宽（`.optional()`、上限放宽、transform 归一化）不回改。

## Tasks

- [ ] T1: `closure` 恢复 `.default(null)` — acceptance: 冻结字节夹具解出 `closure === null`；`pnpm --filter @daoyuan/workshop test:unit`（local-preview 相关）通过 (covers: S2.D1)
- [ ] T2: `@daoyuan/schema/versioned-envelope-testing` helper 与导出 — acceptance: helper 拒绝非 string 输入路径、包导出可被多 workspace 消费 (covers: S2.D2)
- [ ] T3: D2 表格 8 条 lineage 的冻结字节夹具（含快照生成式夹具转冻结） — acceptance: 每条 lineage 至少一条字面量夹具解码为断言的归一化结果 (covers: S2.D2; depends: T2)
- [ ] T4: 门禁测试 + 登记表 — acceptance: 扫描到的全部文件已登记；移除任一登记行测试失败；fixture 行的 helper 标记可检测 (covers: S2.D3; depends: T2, T3)
- [ ] T5: `schema-evolution.md` 更新 — acceptance: §3 行、增量节、§7 门禁位置与实现一致 (covers: S2.D4)
