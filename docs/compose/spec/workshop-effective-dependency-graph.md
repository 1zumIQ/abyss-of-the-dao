---
feature: workshop-effective-dependency-graph
status: delivered
updated: 2026-08-17
branch: codex/workshop-effective-dependency-graph
commits: 92d9d6df4688cb561626ad883d61ec54d7f43cec..5506768d8c629188d48f020f7f11cf4f5d6ae940
---

# Workshop 有效依赖图

## Report

### What shipped

- 默认依赖图改为按 actual/proposed 分侧计算的 package-rooted 活动 dependency 闭包，再取
  两侧节点并集。活动 package 根始终保留；无活动 package 时，节点、关系、未解析关系与统计
  全部为空，单独读取角色卡不会再展示 core、Workshop 角色池或其它无关 CardComponent。
- 依赖目标即使停用、缺失或待确认，仍能作为活动依赖证据显示，但其非活动声明不会继续扩张；
  conflict 不参与闭包扩张，仅在两个端点均已可见时进入图。完整 actual/proposed 状态、resolver、
  Registry/CardManifest、Tavern apply plan 与统一差异保持完整。
- graph 被明确收敛为完整 unified diff 的投影视图；两者复用同一个 Registry/CardManifest 标题
  解析器，因此图外但已识别的组件仍在完整差异中显示可读名称，而不会退化为内部 ID。
- 空态文案同步为 package 语义：“加入扩展后，这里会显示它与当前配置之间的依赖关系。”

### Verification

- 测试先行证明旧实现会在没有活动 package 时仍显示 CardComponent，并会显示未被 package 依赖
  的 optional component；实现后聚焦 view-model 测试 PASS，1 file / 15 tests。
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/local-preview`
  — PASS，48 files / 455 tests，覆盖无 package、零依赖 package 根、conflict-only 组件、传递
  CardComponent、待确认目标、unresolved、cycle、完整 diff 超集及图外组件展示名。
- `pnpm --filter @daoyuan/workshop typecheck`、改动文件 ESLint、`git diff --check` — PASS；
  `pnpm validate:module-boundaries` — PASS，3406 production sources。
- 两个实现提交的 affected pre-commit gate 均 PASS；最终门禁为 42/42 tasks、Workshop
  473 files / 3639 tests、Workflow 8/8、Workers 15/15、module boundaries 3406。
- 本地浏览器在 `127.0.0.1:3001/workshop/configurations` 验证未加载状态显示 0 项内容、0 条关系
  与新空态文案；角色卡文件上传需要交互确认，因此“已加载角色卡但无 package”由 view-model
  回归与完整 local-preview 套件证明，未把未执行的上传冒充为浏览器验收。
- 独立 reviewer 检查完整 reviewed range；其发现的图外 diff 展示名 Minor 已修复并复审关闭。
  最终 Spec compliance、Correctness、Codebase consistency 均 PASS，无剩余 finding。

### Journey log

1. 旧图直接枚举完整配置节点，把 CardManifest 库存误当成 package 的当前依赖；回归先锁定无
   package 为空及无关组件不可见。
2. 闭包在 actual/proposed 两侧独立求值，允许依赖目标进入图，但只有活动声明能够继续展开；
   conflict 只做可见端点间的关系投影。
3. graph schema 从“与 diff 节点全集相等”调整为“graph 变化必须存在于完整 diff”，使 diff 能
   保留图外配置变化，同时继续校验两者交集的一致性。
4. 独立审查发现 unified diff 仍借 graph 解析标题；抽出纯展示解析器后，graph 与 diff 在保持
   投影独立的同时共享相同 Registry 身份语义。
5. 本次没有部署、推送、发布 Registry 或修改任何远端数据库、R2 与 Cloudflare 状态。

## [S1] Problem

本地配置预览当前把精确 CardManifest 中的全部 CardComponent 都投影到默认依赖图。即使
没有安装或准备安装任何 package，未选择的互斥实现和与 package 无关的角色卡组件仍会
与有效依赖获得相同的视觉权重。用户因此会把 Manifest 的可用组件库存误读为 package
已经声明或解析出的依赖。

## [S2] Design

默认依赖图改为 package-rooted 的活动 dependency 闭包，而不是完整配置库存：

- actual 与 proposed 两侧分别从当前活动的 package 节点开始；活动 package 即使没有
  dependency，也作为图中的根节点保留。
- 每一侧只沿该侧活动的 dependency 声明传递展开。可达的 package 与 CardComponent
  进入该侧图；未被任何活动 package 传递依赖的 CardComponent 不进入默认图，不按组件
  ID、类型或角色卡版本设置例外。
- actual 与 proposed 的可见节点取并集，继续表达新增、移除、换版与启停变化。只在一侧
  可达的节点及关系保留对应的 added/removed 语义。
- conflict 关系不扩张 dependency 闭包；只有两个端点已因 package 根或 dependency 可达
  时才展示。由可见节点声明但目标缺失的活动 dependency 继续保留为 unresolved relation，
  以免隐藏阻断诊断。
- actual 与 proposed 两侧都没有活动 package 时，默认图的节点、边、未解析关系和计数均
  为空；读取角色卡本身不会展示 core 或其它 CardComponent。

过滤属于 UI view-model 的投影职责。完整 actual/proposed 状态、resolver 输入、统一差异、
条目正文、Tavern apply plan 与 Registry/CardManifest 契约保持不变；它们仍可保存和检查
所有已识别组件。实现使用按侧闭包的通用纯逻辑，不为 Workshop 角色池组件增加特殊判断。

## [S3] Out of Scope

- 不改变 package/CardComponent 的依赖、冲突、启停或求解规则。
- 不删除 CardManifest 中的原版/Workshop 角色池互斥实现，也不改变角色卡条目绑定。
- 不新增图筛选器、完整库存视图或 package 安装交互。
- 不部署 Workshop、发布 Registry、修改数据库或远端对象。

## Tasks

- [x] T1: 锁定 package-rooted 默认图行为 — acceptance: 无活动 package 时图为空；活动
  package 只带入其传递活动 dependency，且无关 CardComponent 和 conflict-only 节点不出现
  (covers: S2)
- [x] T2: 实现按 actual/proposed 分侧的活动依赖闭包投影 — acceptance: 默认图保留 package
  根、传递依赖、两侧 added/removed 语义及可见源节点的 unresolved dependency，完整领域状态
  不被裁剪 (covers: S2; depends: T1)
- [x] T3: 同步稳定架构语义并完成验证 — acceptance: 架构文档不再承诺默认展示完整组件库存；
  聚焦单测、Workshop typecheck、改动文件 lint 与 diff 检查通过 (covers: S2; depends: T2)
