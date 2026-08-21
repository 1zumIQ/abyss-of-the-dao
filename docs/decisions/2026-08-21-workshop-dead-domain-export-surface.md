# ADR：清理 Workshop 域层死导出面并安装 knip 死导出门禁

> 状态：Proposed
>
> 日期：2026-08-21
>
> 依据：[`../../AGENTS.md`](../../AGENTS.md) 的 Workshop pre-launch versioning 政策与
> implementation/testing quality 规则、
> [`../reports/2026-08-05-over-engineering-report.md`](../reports/2026-08-05-over-engineering-report.md)
> B8 建议（knip 门禁，至今未安装）、
> [`2026-08-19-workshop-prelaunch-historical-compat-sweep.md`](./2026-08-19-workshop-prelaunch-historical-compat-sweep.md)
> D7 的遗留观察（"留待 B8 类报告跟进"）

## Context

2026-08-19 的 D-sweep 删除了历史兼容路径，但 B8 指出的死导出问题仍在：`rg knip` 于根与
workshop `package.json` 均无命中，门禁从未安装。本次逐符号 `rg -w` 复核（生产语料 =
`apps/workshop/src` + `apps/workshop/tooling` 非测试引用）确认以下三类死面：

**1) 无任何生产引用的完整 codec/类型族**

- Registry 公共 HTTP 查询面（D7 遗留观察，仍未处理）：
  `apps/workshop/src/modules/registry/domain/contracts.ts` 中 `packageListResponseCodec`、
  `publisherDetailResponseCodec`、`registryTargetsResponseCodec`、`releaseEntriesResponseCodec`、
  `releaseAssetsResponseCodec`、`releaseReadmeResponseCodec`、`artifactDownloadResponseCodec`
  七个 codec 仅被 `contracts.test.ts` 引用，无任何生产 decode；另四个 encode-only codec
  （`packageDetailResponseCodec`、`releaseHistoryResponseCodec`、`exactReleaseDetailResponseCodec`、
  `releaseRelationsResponseCodec`）的 decode 侧同样无生产 caller（handler 只用
  `.encode`/`.currentSchema`，见 `api/registry/_lib/handlers.ts:251–495`）。
  `registry/domain/routes.ts:49–112` 的 7 个 path helper
  （`registryPackageApiPath` 等）生产引用为零——浏览器 UI 经 pinned-Index RSC projection
  （`public-index-query.ts`）与 `ReleaseContentSections.tsx` 读取，不 fetch 这些 HTTP 端点。
- content-diff 响应 envelope 族：`content-diff/domain/diff.ts` 的
  `ReviewDiffSchemaVersion`、`reviewDiffResponseSchemaV1`、`reviewTextDiffPartSchemaV1`、
  `reviewTextFileDiffSchemaV1`、`reviewEntryDiffSchemaV1`、`reviewRelationDiffSchemaV1`、
  `reviewAssetDiffSchemaV1`、`ReviewTextDiffPartV1` 零生产引用；生产 diff 路径使用
  `reviewDiffDataSchemaV1`/`reviewDiffSummarySchemaV1`。envelope 只在
  `review/server/diff-engine.test.ts:152–156` 被解析。
- 零引用 schema：`validationRunResponseSchemaV1`（路由内联编码）、
  `submitDraftResponseSchemaV1`、`cardManifestAdministrationResponseSchemaV1`、
  `consumer*PageSchemaV*` 裸 schema 等。

**2) 只需收回 `export` 的内部符号**

`beginImageUploadCommandSchemaV3`（同文件被 codec 包装）、
`workshopPackageModerationHttpResponseSchemaV2`（同文件作 `persistedSchema`）等：符号有
内部使用，但 `export` 无消费者。

**3) 聚合面**

按文件统计无生产引用的导出：`publication/domain/execution.ts` 52/106、
`resolution/domain/contracts.ts` 44/68、`registry/domain/contracts.ts` 43/124、
`assets/domain/contracts.ts` 21、`validation/domain/contracts.ts` 21、
`moderation/domain/contracts.ts` 17、`release-document-presentation.ts` 24、
`local-preview/domain/proposal.ts` 15、`public-index-query.ts` 12、
`authoring/domain/contracts.ts` 7、`snapshot-codec.ts` 5——合计约 250 个导出符号。
这些文件均为 app 内部模块（无 `@daoyuan/*` 跨 workspace 消费者），导出面只服务测试。

## Decision

1. **删除第 1 类**：七个 Registry 查询 codec 的 decode 侧（保留 encode 侧与 handler）与
   7 个 path helper；content-diff 响应 envelope 族及其测试块；零引用裸 schema。
   注意：**路由本身保留**——端点仍被 serve、受 access gate 保护，且
   `tooling/http/verify-public-route-semantics.ts` 可能将其作为语义探针；本 ADR 只删除
   无消费者的客户端解码面。若未来确认无外部客户端（Tavern 宿主页、浏览器扩展）消费这些
   端点，路由下线是另一个需要产品决策的独立提案。
2. **收回第 2 类 `export`**：逐符号确认内部使用后删除 `export` 关键字。
3. **第 3 类逐符号 triage**：区分"完全死"（删）与"仅测试消费且断言的行为非契约"
   （删符号+测试）与"仅测试消费但测试的是真实边界行为"（保留并显式标注）。不设数量目标。
4. **安装 knip**：根 pnpm catalog 注册 knip，`apps/workshop` 配置 `knip.json`
   （entry 指向 route handlers、tooling 入口、vitest 配置；ignore 用于已接受的测试 seam），
   以 `knip --workspace @daoyuan/workshop`（或等价 turbo task）进入 `pnpm check`，
   阈值从零开始，防止死导出回潮。
5. 文档：`../architecture/project-structure.md` 无需变更（这些都是 app 内部模块，
   不在公开 exports 清单上）。

### Rejected alternatives

- **只装 knip 不清理**：门禁会立刻红，等于把清理推迟为门禁豁免清单。
- **连路由一起删**：路由是已 serve 的 API 面，删除是产品决策而非死代码清理；
  `verify-public-route-semantics` 的探针用途需先排除。
- **对全部 250 符号一次性机械删除**：部分符号可能被后续功能引用（如 Patch 1 目标态），
  逐符号 triage 才能区分死代码与"尚未接线的目标态"。

## What we give up

- Registry 公共 HTTP 响应的客户端解码能力：若未来 Workshop 自身 UI 或仓内工具需要
  fetch 这些端点，需重新引入 codec（从 git 历史或重写；schema 本身仍由 handler encode
  侧定义）。
- content-diff 的 HTTP envelope 预留：若未来出现 diff HTTP 端点，需重新设计 envelope
  （届时按 schema-evolution 登记新 lineage）。
- 部分仅测试消费的导出作为"公共测试 API"的便利性；测试改为从更窄入口导入。

## Acceptance criteria

- `rg -n "packageListResponseCodec|publisherDetailResponseCodec|registryTargetsResponseCodec|releaseEntriesResponseCodec|releaseAssetsResponseCodec|releaseReadmeResponseCodec|artifactDownloadResponseCodec" apps/workshop/src` 仅剩定义删除后的零命中（或仅 encode 侧保留的四个）。
- `rg -n "reviewDiffResponseSchemaV1|ReviewDiffSchemaVersion" apps/workshop/src` 零命中。
- knip 进入 `pnpm check` 且通过；`pnpm validate:module-boundaries` 通过（导出面收缩后
  boundary 配置同步更新）；workshop unit/workflow/workers 套件全绿。

## Risks

- **误删目标态符号**：Patch 1（private artifact delivery Envelope v1 等）在
  schema-evolution 登记为"目标、尚未实施"，相关符号可能看似死代码。triage 时对照
  schema-evolution 第 3 节"目标"行与 `workshop-v2-patch-1-private-artifact-delivery.md`，
  目标态符号保留并在 knip 配置中显式 ignore（附注释）。
- **knip 误报**：动态 import、字符串路由引用可能漏检；以 `--` 逐类豁免并记录理由，
  而不是全局关闭规则。
- 外部（仓外）消费者直接 import app 内部模块不存在（app source 不导出包），风险限于
  仓内测试。
