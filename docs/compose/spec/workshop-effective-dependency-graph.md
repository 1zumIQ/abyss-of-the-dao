---
feature: workshop-effective-dependency-graph
status: in-progress
updated: 2026-08-17
branch: codex/workshop-effective-dependency-graph
commits:
---

# Workshop 有效依赖图

## Report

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

- [ ] T1: 锁定 package-rooted 默认图行为 — acceptance: 无活动 package 时图为空；活动
  package 只带入其传递活动 dependency，且无关 CardComponent 和 conflict-only 节点不出现
  (covers: S2)
- [ ] T2: 实现按 actual/proposed 分侧的活动依赖闭包投影 — acceptance: 默认图保留 package
  根、传递依赖、两侧 added/removed 语义及可见源节点的 unresolved dependency，完整领域状态
  不被裁剪 (covers: S2; depends: T1)
- [ ] T3: 同步稳定架构语义并完成验证 — acceptance: 架构文档不再承诺默认展示完整组件库存；
  聚焦单测、Workshop typecheck、改动文件 lint 与 diff 检查通过 (covers: S2; depends: T2)
