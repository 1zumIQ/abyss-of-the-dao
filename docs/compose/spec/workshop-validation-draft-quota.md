---
feature: workshop-validation-draft-quota
status: delivered
updated: 2026-09-10
branch: codex/workshop-validation-draft-quota
commits: 79412b35296579b787af85296ce8eb088189b707..05841b284670013ac486f1abc41e7d37b7b7c323
---

# 可编辑草稿校验快照额度

## Report

**What was built** — 应用准入、清理目标和数据库插入触发器现在仅统计未冻结且仍为 draft 工作流的校验快照。冻结审核／打回／发布历史自然退出临时额度，保留全部记录和原有清理资格。新增 expand migration 替换额度函数，既有迁移未修改；Drizzle 新快照除 identity lineage 外与前一份关系结构相同，数据库兼容指纹同步更新。

频率限制、活动任务容量和快照额度错误分开呈现；快照额度不足（含单份超限）返回 409 且不提供 Retry-After。现有 Envelope、旧错误读取及未知 code 回退保留。独立审查及定点复审在上述提交范围对规格、正确性、一致性和复杂度全部给出 PASS，无遗留阻塞。本地实现已交付；未执行远端迁移、推送、合并或部署。

**Verification** — 以下均读取到命令最终退出结果：

| 命令 | 结果 |
| --- | --- |
| `pnpm check:affected`（实现及补充测试提交的 pre-commit） | PASS，最终 30/30 tasks；Workshop 555 files / 4632 tests，9 workflow tests、41 Cloudflare workflow tests；四套 TypeScript 配置和 lint 通过，未变依赖使用 Turbo 缓存 |
| `pnpm validate:module-boundaries` | PASS，3985 production sources |
| `pnpm --filter @daoyuan/workshop db:check` | PASS，6 migrations，Drizzle metadata 和迁移契约通过 |
| `pnpm --filter @daoyuan/workshop db:verify-current-lineage` | PASS，PGlite 完整应用 6 个迁移，第二次应用 0 个；所有触发器启用 |
| `pnpm --filter @daoyuan/workshop exec tsx tooling/database/verify-current-lineage-postgres17.ts` | PASS，PostgreSQL 17.10；6 个迁移、重复应用无变更，PG17/PGlite catalog 等价，既有并发与草稿存储不变量通过 |
| `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts tooling/database/current-lineage-verifier.test.ts tooling/database/migration-contract.test.ts` | PASS，2 files / 17 tests；旧 baseline 与当前 catalog 指纹验证通过 |
| `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/validation/server/draft-snapshot-quota.integration.test.ts -t 'oversized canonical snapshot'` | PASS，真实 canonical 编码超过 16 MiB 时返回额度错误且无写入；随后完整 suite 再次通过 |

新生命周期测试在全部数据库 guards 启用下，重放旧额度函数并证明拒绝，应用新增迁移后证明新草稿与打回修订可校验，并比较迁移前后 snapshots/runs/submissions/drafts/workflows 原样不变。既有发布持久化 26 项测试继续验证发布与历史读取。本次未运行双平台 build 或浏览器 E2E；未声称生产已经恢复。

**Journey log**

1. 生产阻塞来自永久冻结历史计入临时额度；修复统计口径即可解除，不需要删除历史或增加释放流程。
2. 应用查询和数据库触发器必须同步调整；仅修改应用常量无法解除 SQL 插入拒绝。
3. Drizzle custom migration 生成器移除了 journal 末尾换行；现有 metadata 测试发现后恢复，复跑通过。
4. 独立审查发现 SQL 单份大小测试不能证明应用编码分支；补充真实大 catalog 编码测试后通过复审，生产实现无需再次修改。

## [S1] Problem

生产账号积累 32 份冻结校验快照后无法再次校验。历史记录计入临时额度但不能清理，等待不会恢复；容量不足又被显示为请求频繁。

## [S2] Design

32 份／256 MiB 限额只统计该账号当前可编辑草稿的校验快照：快照关联的草稿 `frozen_at IS NULL`，且所属工作流 `status = 'draft'`。应用准入、清理目标和数据库插入约束采用相同范围。提交冻结后自然退出统计；打回后的新修订草稿重新占用临时额度。所有冻结历史原样保留，现有清理资格、批量大小、保留期不变。

每份快照 16 MiB、账号最多两个排队／运行任务、5 分钟 12 次保护不变。真实频率限制、运行容量不足和临时快照额度不足分别提供稳定错误原因：前两者为 429 并携带 Retry-After，后者（含单快照超限）为 409 且不携带 Retry-After；临时快照额度不足不承诺等待即可恢复，不新增通用错误框架。

数据库函数通过前向 expand migration 更新，旧 SQL 和 metadata 不修改。无新增列、计数器、后台任务或数据迁移。部署先应用数据库迁移，再交付应用；旧应用在混合部署期间可能继续保守拒绝，但不会破坏历史。HTTP 错误保持现有 Envelope；确认现有浏览器按字符串读取错误 code，保留旧错误读取和未知 code 的状态回退。

应用和实际数据库行为均需证明：32 份冻结历史下可创建新校验；打回修订可校验；可编辑草稿继续受数量、字节和运行任务限制；单快照上限不变；submission 和发布历史仍可读取且不可随意删除。

## [S3] Out of Scope

不清理冻结草稿中的冗余快照，不删除／重置生产数据，不引入历史配额、归档字段、存储层或定时任务。本轮仅本地实现、验证和提交，不推送、合并、部署或执行远端迁移。

## Tasks

- [x] T1: 修复临时额度口径及新增数据库迁移 — acceptance: 冻结历史不占额度，可编辑草稿限制和清理资格保持有效 (covers: S2)
- [x] T2: 区分实际准入失败原因及前端提示 — acceptance: 频率、运行容量、快照额度返回可区分原因，快照额度不足不提示稍后重试 (covers: S2)
- [x] T3: 生命周期与数据库回归验证 — acceptance: 上述历史、修订、数量／字节、单快照、运行限制行为都有通过的测试，旧迁移未改变 (covers: S2; depends: T1, T2)
- [x] T4: 独立审查与交付记录 — acceptance: 规格、正确性、一致性及复杂度审查通过，记录真实验证结果 (covers: S2; depends: T3)

## [S4] 集成到 ui 的统一错误方案

本节记录原分支交付之后的本地合并，原 Report 与 commits 范围保留为历史验证证据。
集成基线为 `ui` 的 `18aa37064dfceb9b3aff7c64be3bcce4f53358b4`，合入分支 tip 为
`2bb28c98079b42a2c8c8f9e7fb2bdeddcd43a1e7`。用户已明确授权本地合并；远端迁移、push 和部署仍不在范围内。

采用[统一错误反馈规格](./actionable-error-feedback.md)的传递与评估标准：

- `api/request.ts` 保留统一的请求/响应解码，新增文案进入已有 `ui/failures.ts`，不恢复旧映射副本。
- 真实频率限制与活动任务容量保留各自的 429 错误码及 Retry-After；快照容量不足保持
  `409 / VALIDATION_SNAPSHOT_QUOTA_EXCEEDED`，没有 Retry-After，不解释成限流或版本冲突。
- 作者错误模型保留服务端诊断编号与重试间隔；Retry-After 不作为窗口解除倒计时，真实频率限制
  提示稍后重试，活动任务容量提示
  等待任务完成，快照容量提示处理可编辑草稿并提供诊断反馈入口，不承诺等待能恢复容量。
- 使用同一个 HTTP 报告事件的编号贯通“持久化拒绝 → handler → 作者客户端 → 校验/提交界面 →
  剪贴板”。明确拒绝保留当前输入与可操作状态，不变成结果未知；旧错误码和未知码保持状态回退。
- 应用和 SQL 的额度范围、原迁移及新迁移内容保持原分支语义。验证前向迁移、重复应用、
  PostgreSQL/PGlite catalog 与兼容指纹；部署仍需先执行新增迁移，再发布应用。
- 集成验证结束后，分别独立审查技术正确性/复杂度和面向用户的文案，再记录最终结果。

### 集成交互验收

使用真实 `VersionSubmissionWorkspace`、编辑器 providers、命令协调器与 HTTP 客户端，
在本地浏览器夹具中替换导航、后台读取和准入 HTTP 响应；未调用生产服务。
桌面 1280×1000、手机 390×844，各覆盖开始校验／提交审核的三类拒绝，共 12 个场景通过。
验证错误码和诊断编号传递、展开与复制、剪贴板不可用时的手动复制、拒绝后内容保留及继续编辑、
按钮恢复、没有结果未知／版本冲突误报，且页面无横向溢出、无非预期浏览器错误。
人工查看桌面和手机截图，额度提示及长诊断字段正常换行，没有裁剪或重叠。
这证明上述真实界面的拒绝反馈交互；不代替生产服务连通性或整站端到端验收。

本地验收脚本 `/tmp/validation-quota-merge-visual.mjs`，日志
`/tmp/validation-quota-merge-visual.log`，12 张截图位于
`/tmp/validation-quota-merge-visual/`。这些是本次运行的临时证据，不是仓库长期测试资产。

### 集成交付结果

本地合并已完成：merge commit 为 `b0d14708bed920dc8574120b6f0c4b2f5a6a1f37`，
父提交分别为上述 ui 基线和来源分支 tip；后续修正提交及最终代码审查 HEAD 为
`850e8a506b37ef0fb397305573784f723411a25b`。已确认来源 tip 是最终 HEAD 的祖先。
`request.ts` 的冲突按当前统一方案解决：保留共享解码器，在现有 `failures.ts` 内承接新错误码，
没有恢复旧映射副本或新增错误框架。

| 验证 | 最终结果与范围 |
| --- | --- |
| 准入、持久化、HTTP、客户端与界面定点回归 | 初轮 8 files / 124 tests 通过；按模块边界整理后的 handler、客户端、界面分层测试 3 files / 37 tests 通过；重试文案修正后相关 2 files / 31 tests 通过 |
| 最终代码提交 pre-commit `pnpm check:affected` | 48/48 tasks 通过，42 项缓存；本次重跑 Workshop 562 files / 4747 tests、8 files / 9 workflow tests、7 files / 41 Cloudflare workflow tests；类型检查、lint 与模块边界检查通过 |
| 最终代码 `pnpm check` | 56/56 tasks 通过，全部命中与最终代码匹配的缓存 |
| 最终代码 `pnpm build:cloudflare` / `pnpm build:vercel` | 两者均 5/5 tasks 通过，各 4 项缓存；本次重新构建 Workshop |
| `db:check` / `db:verify-current-lineage` | 6 个迁移契约通过；PGlite 首次应用 6 个，重复应用 0 个，数据库 guards 保持启用 |
| PostgreSQL 17 current-lineage verifier | 本地临时 PostgreSQL 17.10 首次应用 6 个、重复应用 0 个；与 PGlite catalog 等价，并发及草稿存储不变量通过；临时实例已清理 |
| 浏览器交互与视觉检查 | 上述 12/12 场景通过，非预期浏览器错误为 0；桌面、手机实际反馈及诊断复制通过 |
| 冲突与变更检查 | 无冲突标记，`git diff --check` 通过；迁移和数据库兼容指纹与来源分支一致 |

独立技术审查（Hegel）对合并正确性、数据完整性、兼容性、统一方案一致性及复杂度给出 PASS；
补齐真实界面交互证据后，原浏览器验收阻塞关闭。独立文案审查（Pascal）发现固定 60 秒重试提示
无法证明五分钟频率窗口已经解除；修正后复审 PASS，并逐张检查了 12 张截图。
两项最终复审均固定于上述 `850e8a506`，无遗留必须修改项。此后仅补充交付记录。

未推送、执行远端迁移或部署，不能据此声称生产已经恢复。发布时先应用新增前向迁移，
再交付应用。来源分支保留；工作区另有一份不属于本次合并的未跟踪 ADR，未纳入本次提交。
