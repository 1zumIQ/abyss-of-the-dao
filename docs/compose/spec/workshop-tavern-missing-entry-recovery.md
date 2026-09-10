---
feature: workshop-tavern-missing-entry-recovery
status: delivered
updated: 2026-09-11
branch: codex/tavern-missing-entry-recovery
commits: 498919b6726b2453bf2b3a527182570591c524db..30289ae34da1491e769440de0c18d777ee96975a
---

# Workshop Tavern 缺失普通条目恢复

## Report

**What was built** — 删除唯一合法安装中的普通世界书、角色或 Regex 条目后，actual 继续
如实表示缺失，初始 proposal 使用同版本已验证默认值生成可编辑恢复目标。现存条目的
正文与开关保留，普通应用与 unsupported-card 卸载中的保留包恢复共用同一目标包构造器。
完整保留包继续无需制品；需要补建时沿用签名 evidence、现有 source-target plan 与确认流程。

同版本 ledger 的完整成员与 kind 校验不再依赖 preserve/restore 模式，全部物理条目缺失也
不能掩盖额外或错型安装记录。恢复提示描述当前安装不完整，并说明按确认方案补齐内容或
绑定。未新增依赖、持久状态、协议版本、Controller 写入路径或恢复状态机。

**Verification** — 以下命令均已读到最终退出结果：

- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/local-preview/domain/actual-state.test.ts src/modules/local-preview/domain/proposal.test.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts src/modules/local-preview/worker/tavern-apply-plan.test.ts src/modules/local-preview/worker/runtime.test.ts src/modules/local-preview/ui/view-model/projection.test.ts`：PASS，6 files / 194 tests；后续改动由下述最终完整门禁覆盖。
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/local-preview/worker/tavern-apply-plan.test.ts src/modules/local-preview/worker/runtime.test.ts`：审查修正后 PASS，2 files / 103 tests，包含正常恢复、损坏 ledger、卸载恢复与既有升降级。
- `pnpm --filter @daoyuan/workshop typecheck`：PASS，应用、Cloudflare、测试、Workers 测试四组 TypeScript 配置。
- `pnpm --filter @daoyuan/workshop exec eslint src/modules/local-preview/domain/actual-state.test.ts src/modules/local-preview/domain/proposal.test.ts src/modules/local-preview/domain/proposal.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.test.ts src/modules/local-preview/ui/view-model/diagnostic-overlay.ts src/modules/local-preview/worker/tavern-apply-plan.test.ts src/modules/local-preview/worker/tavern-apply-plan.ts src/modules/local-preview/worker/runtime.test.ts --max-warnings=0`：PASS；最终全量 lint 同样通过。
- `pnpm --filter @daoyuan/scripts exec vitest run --config vitest.config.ts src/modules/workshop/tavern/controller/controller.test.ts`：PASS，100 tests。
- 两次实现提交的 `pre-commit` / `pnpm check:affected`：均 PASS，30/30 Turbo tasks；最终 Workshop 单测 563 files / 4,842 tests，Workflow 8 files / 9 tests，Cloudflare Worker 7 files / 41 tests，typecheck/lint 通过。
- `pnpm validate:module-boundaries`：PASS，3,991 production sources；审查修正未改变 imports。
- `git diff --check`：PASS。
- 独立审查及复审：规格符合性、正确性/数据完整性、代码库一致性和新增复杂度均 PASS，无剩余 actionable finding。
- 未执行生产构建或真实 Tavern 浏览器端到端；未直接执行 Worker 生成的恢复 bytes 到 Controller 写入/回读的完整端到端旅程。未更改构建、平台、部署边界或持久/跨进程 wire shape，未 push、合并、部署或发布。

**Journey log**

1. 先建立六个失败计划回归，覆盖世界书/Regex/全部条目缺失及卸载其他包时的保留包恢复；初始问题来自未知目标开关与整包物理完整性前提。
2. 实际观察与目标意图区分留在既有 proposal owner；目标包构造提取为两个真实调用点共用的函数，避免复制恢复物化、状态或协议。
3. Worker 回归使用真正验签的 Registry/ReleaseDocument 与 canonical snapshot，直接从 hydration 生成恢复计划；世界书 fixture 复用现有制品工具并遵循 worldbook 在 Regex 前的 ledger 顺序。
4. 独立审查发现全空库存下的 body-mode 条件可掩盖 ledger 损坏；新增额外成员/错型两个负向用例先复现失败，再删除该例外。完整门禁与复审通过。

## [S1] Problem

用户删除受管世界书中的普通条目后，capture 已确认安装可恢复，但初始 proposal 仍携带
未知开关并把缺失条目标成不可编辑。检查显示可应用，prepare 却以 `tavern-plan-invalid`
拒绝。Regex 缺失还会使整包 inventory 校验拒绝保留同包其他正文；unsupported-card 的
专用卸载路径也会被保留包中的普通缺失条目连带阻断。恢复提示错误地把手动删除描述为
“上次安装尚未完成”。

## [S2] Design

### [S2.1] 从实际缺失生成确定的恢复目标

- 仅对 Tavern capture 明确标为 `installation-recovery-required`、具有安装记录、且当前
  已验证 ReleaseDocument 可用的普通受管 worldbook/character/regex 条目生成恢复目标。
- actual 保持真实的未知开关；proposal 在 owning package projection 中使用同版本签名
  默认开关，标记现有 `release-default` 来源并允许后续编辑。现存条目的实际开关、正文、
  manual/automatic 所有权、包和条目顺序保持既有语义。普通文件导入、损坏或歧义状态不得
  借此被提升为可恢复。
- 初始载入、hydration、撤销及 apply 使用既有 proposal 生命周期；不增加第二份状态或
  后台自动恢复。现有 diff 和 Controller prepare preview 展示恢复目标，确认后才写入。

### [S2.2] 一条完整的目标物化路径

- 正常 proposal 继续以实际物理库存构造 source；target 保留完整签名库存。存在且归属
  可证的条目可以 `preserve-current`，缺失条目必须 `restore-signed`，并携带现有签名
  evidence。单个 Regex 缺失不得撤销其他现存条目的 preserve 权限；身份冲突、额外或
  错型 ledger 条目、重复物理身份及伪造 preserve 仍失败关闭。
- unsupported-card 的 remove-packages 仍只移除用户选中的包。保留包库存完整时沿用
  无制品的 preserve 路径；保留包有可证明的普通缺失时，复用正常目标构造器，按相同
  release 恢复缺失条目并保留现存正文和开关。恢复不升级版本、不提升所有权、不改变
  组件选择；签名原件不可用时仍阻断，不丢弃 ledger 缺失记录。
- Writer/reader 继续使用当前已发布 source-target、snapshot、ledger 和 Worker 协议；
  本次只修正内存 proposal/plan 构造，不变更持久或跨进程 JSON shape/版本。Workshop
  生成的恢复计划必须被现有 Scripts Controller 验签、CAS、写入和回读链路接受。

### [S2.3] 准确提示与维护成本

- 恢复提示描述“安装内容不完整”，说明确认方案后补齐缺失条目，不推断中断原因。
- 复用现有 release defaults、正文意图、签名 evidence、proposal/undo 和 target
  materialization；允许提取同一 owner 内有两个实际调用点的窄函数，不添加依赖、facade、
  策略框架、平行恢复协议或泛化库存状态机。

## [S3] Out of Scope

- 不自动修复整本世界书、binding/ledger 控制记录损坏、重复归属、主世界书原生条目或
  已撤回且不可取得签名原件的包；不恢复已经丢失且无备份的用户自定义正文。
- 不更改已发布 schema/迁移历史、Registry 或制品权限、依赖求解与版本选择规则。
- 不操作真实用户 Tavern 数据，不 push、合并、部署或发布 CDN。

## Tasks

- [x] T1: 修正初始恢复 proposal — acceptance: 删除普通世界书/角色/Regex 后，actual 仍为未知，proposal 使用可编辑签名默认值；现存内容与非恢复输入不变，undo 保持动作边界 (covers: S2.1)
- [x] T2: 收敛完整恢复 target 构造 — acceptance: 部分/全部条目缺失、混合 preserve/restore 与卸载其他包可形成有效 source-target；缺签名与身份冲突仍拒绝，原有无制品卸载不退化 (covers: S2.2; depends: T1)
- [x] T3: 修正恢复提示 — acceptance: 提示准确说明安装内容不完整及确认补齐，不声称一定是安装中断 (covers: S2.3)
- [x] T4: 验证并独立审查 — acceptance: 聚焦回归、相关 lint/typecheck 与提交门禁通过；独立审查分别确认规格、正确性、一致性与新增复杂度合理 (covers: S2.1, S2.2, S2.3; depends: T1, T2, T3)
