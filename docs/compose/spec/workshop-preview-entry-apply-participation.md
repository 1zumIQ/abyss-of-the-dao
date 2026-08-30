---
feature: workshop-preview-entry-apply-participation
status: delivered
updated: 2026-08-18
branch: dev-cf
commits: 36a27a242c352d2265b1e48262b6a93087859242..e67858ff9
---

# Workshop 条目应用参与状态

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的未发布/pre-launch/first-release/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

## Report

**What was built**

条目编辑、单条默认重置与整组默认重置现在只更新 entries，不再反向改变 CardComponent、
DLC 或 MOD 的 owner 总开关。全关条目但尚未应用的启用节点继续留在主依赖图，并以虚线警示
card、可见 Badge 和可访问摘要统一标记“应用后移除”。

只有 Tavern apply 成功并通过既有 session/currentness 校验后，acceptance 才按已应用条目汇总
participation：普通 owner 与 selected implementation 按条目汇总，alternative 保持不参与，
unrecognized 保持不确定。该规则复用 implementation metadata，不包含角色池组件 ID 特判；
全关组件此时进入已有未启用组件区，package 此时才退出活动图。

**Verification**

- `pnpm vitest run --config vitest.config.ts src/modules/local-preview/domain/actual-state.test.ts src/modules/local-preview/domain/proposal.test.ts`：2 个文件、35 项测试通过。
- `pnpm vitest run --config vitest.config.ts src/modules/local-preview`：51 个文件、480 项测试通过。
- Workshop typecheck 与 lint 通过；`git diff --check` 通过。
- fresh Workshop Cloudflare build 通过，包括同 build Worker/client artifact 断言；仅保留既有 chunk-size warning。
- 提交钩子 `pnpm check:root && turbo run typecheck lint test --affected && pnpm validate:module-boundaries`：42/42 tasks 通过；Workshop unit 477 个文件、3667 项测试，workflow 8/8，Workers 15/15，module boundaries 3398 个 production sources。
- 独立复审范围 `36a27a242c352d2265b1e48262b6a93087859242..e67858ff9`：T1–T4、correctness 与 codebase consistency 全部 PASS，无 findings。

**Journey log**

- 根因定位到 proposal 的 entry replacement 同时重算 owner `enabled`，把未应用草稿误作已应用 participation。
- 将条目替换收敛为保留 owner 总开关的单一 domain helper，并在图 view-model 增加只读 `applicationEffect`。
- 将 participation 汇总移动到成功 acceptance 边界，使失败、取消与过期 apply 保留原 proposal。
- 首轮独立评审发现实现别名 entries 会误启用 alternative；补充失败回归后改为通用 selected/alternative/unrecognized metadata 规则。
- focused、模块级、全量受影响门禁与 fresh Cloudflare build 通过后，复审确认修复完整且无组件 ID 特判。

## [S1] Problem

本地配置预览把条目开关与 owner 总开关错误地合并成同一状态：用户关闭普通
CardComponent、DLC 或 MOD 的最后一个启用条目时，proposal 会立刻把 owner 的
`enabled` 改为 `false`，resolver 与 proposed-selected 依赖图随即移除该节点。条目重置也会
反向重算总开关。这样，尚未应用到 Tavern 的条目草稿被误当成已经生效的组件/package
参与状态，用户也看不到“这项调整应用后会让节点退出角色卡依赖图”的明确预告。

同一问题不能通过角色池组件 ID 特判解决。“原版 / Workshop 角色池注入”的内容身份仍由
规范正文识别，但其条目开关、总开关与应用时机必须服从相同的通用规则。

## [S2] Design

### [S2.1] 条目编辑与 owner 总开关分离

`set-entry-enabled`、单条默认重置与整组条目默认重置只替换目标 entries，保留当前 owner
的 `enabled`。只有显式的 owner 总开关 action 可以在编辑阶段改变 `enabled`；关闭总开关
仍统一关闭全部成员，重新开启仍按 manifest/release 默认恢复成员。resolver、历史关系、diff
与主图继续消费 proposal 中显式的 owner `enabled`，因此关闭最后一个条目不会让节点在应用前
退出 proposed-selected 闭包。

该规则统一适用于 CardComponent、DLC 与 MOD，也适用于原版/Workshop 角色池注入组件；
实现身份的 selected/alternative 只描述正文实现，不由条目编辑反向改写。实现组仍通过通用
implementation metadata 保证最多一个实现参与：selected owner 使用条目摘要，alternative
保持不参与，unrecognized 保持不确定；判断不依赖组件 ID。

### [S2.2] 应用效果投影与 card 呈现

图 view-model 从 owner 的 proposal entries 派生一个只读应用效果：当前 owner 仍启用、拥有
可观测成员且所有拟议条目均关闭时，标记为 `remove`；其它状态为 `none`。这不是第二个总开关，
也不进入 resolver、持久化或 Tavern plan。

带 `remove` 效果的节点在主图中继续参与原有布局、关系和诊断，同时以统一 card 样式与
“应用后移除”状态标识说明结果。组件 ID、package 类型和条目种类不参与判断；语义文本同时
进入可访问摘要，不能只靠颜色表达。

### [S2.3] 成功应用后的统一参与状态

只有 Tavern apply 已成功且现有 session 身份/currentness 校验通过后，接受当前状态的原子
Worker action 才按与新快照导入相同的通用条目汇总重建 owner `enabled`，并清空撤销历史。
全关 owner 此时才退出主图：CardComponent 进入已有“未启用组件”折叠区，DLC/MOD 不再进入
有效依赖闭包。应用失败、取消、过期或 baseline acceptance 失败均保持应用前 proposal 与历史。

实际状态导入也复用相同规则：普通 owner 和 selected 实现从成员条目汇总 `enabled`，
alternative 保持不参与，unrecognized 保持不确定；selected 身份不再强制 owner 为启用。
零成员 required 结构组件继续通过既有 participation 投影参与，不伪造条目状态。

### [S2.4] Contract and verification boundary

Workshop 尚未发布，图投影由同一 Workshop build 的 Worker 与 React 客户端原子消费。本次只在
当前 view-model contract 增加有界 enum 应用效果，不增加历史 reader、兼容层、持久化字段或
新的 Envelope 版本。

回归在最窄层证明：条目编辑/重置不改变 owner 总开关；resolver 在应用前仍收到启用 owner；
图节点保持可见并显示可访问的“应用后移除”；成功 acceptance 后普通组件、selected 实现与
package 统一按条目汇总，alternative 不被共享物理条目的运行开关误启用；显式总开关行为、
失败 apply、undo 与结构 core 语义保持不变。

## [S3] Out of Scope

- 不改变组件/package 的显式总开关交互、依赖声明、冲突规则、候选选择或 Tavern 写入格式。
- 不新增角色池 ID、package 类型、条目种类或浏览器/设备特判。
- 不持久化独立组件总开关，不新增迁移、历史协议 reader、第二张图或新的未启用 package 区域。
- 不部署 Workshop，不发布 Registry，不修改数据库、R2 或任何远端对象。

## Tasks

- [x] T1: 锁定条目编辑与总开关分离 — acceptance: CardComponent、角色池实现组件与 package
  关闭最后一个条目或重置条目默认时保留原 `enabled`，resolver 在应用前仍按显式总开关求解；
  显式关闭/开启 owner 的既有成员重置行为不变 (covers: S2.1, S2.4)
- [x] T2: 增加通用应用效果投影与 card 呈现 — acceptance: 全关条目的启用节点继续出现在主图，
  card 以非纯颜色方式显示“应用后移除”，可访问摘要包含同一语义；非全关与已停用节点不误标
  (covers: S2.2, S2.4; depends: T1)
- [x] T3: 在成功 acceptance 边界统一汇总参与状态 — acceptance: 成功应用后全关普通组件与
  角色池实现组件进入未启用组件区，package 退出活动图；失败/过期 apply 不提交该变化，结构 core
  继续参与 (covers: S2.3, S2.4; depends: T1)
- [x] T4: 同步架构语义并完成验证 — acceptance: 架构文档不再把实现 identity 等同于启用态；
  聚焦 domain/view-model/UI/provider 测试、Workshop typecheck、改动文件 lint、diff check 与相关
  仓库门禁通过 (covers: S2.1, S2.2, S2.3, S2.4; depends: T1, T2, T3)
