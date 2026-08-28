---
feature: workshop-preview-resolution-explanations
status: in-progress
updated: 2026-08-29
branch: preview-cf
commits:
---

# Workshop 依赖解析失败说明

## Report

## [S1] Problem

Local Preview 的 WASM resolver 在找不到可行版本组合时，已经返回结构化的
`presence / dependency / conflict / no-versions / dependency-cycle` 原因；领域层也把稳定节点 ID、
版本、范围和 hard pin / hard exclusion 语义保留到 proposal。当前 Worker-owned Projection 却只把这些原因
压成诊断码和图引用，React 最终只能显示“找不到兼容的版本组合，请更换版本、恢复需要的安装项或调整选择”。

这使用户知道“无解”，却不知道是哪项内容需要哪项依赖、哪些版本互斥，或自己准备的锁定/移除选择为何阻止
继续。未选中的依赖目标还会在“影响”区域被过滤；待确认版本的 Package 标题又退回很长的内部 ID，进一步
降低可读性。

## [S2] Design

### [S2.1] 复用既有结构化原因

- resolver、adapter 与 proposal 继续作为依赖事实的唯一 owner，不改变 PubGrub 求解、候选选择、诊断码、
  hard pin、hard exclusion、repair 或 apply 语义。Projection 只把已经验证的
  `LocalPreviewResolutionReasonV1` 转成用户可读说明，不解析异常正文，也不从图颜色、DOM 或标题反推原因。
- Workshop pre-launch 的 `unsatisfiable` wire/result/state 原子收敛为必须携带至少一条原因；真实 adapter
  已始终产生原因，空原因或缺失原因不再作为合法无解结果进入 Projection，也不保留可选兼容分支。
- 新增一个 Local Preview view-model 内部的纯 formatter，覆盖现有五种原因：必须保留/锁定、版本范围依赖、
  版本冲突、无可选版本和依赖环。说明使用固定 Registry Index 中的展示名称以及原因中的精确版本/范围；若
  依赖目标正被本次 hard exclusion 移除，直接说明“已准备移除”；若内容被 hard pin，直接说明锁定版本。
- 这些原因是 resolver 证明树中稳定、去重后的外部约束事实，不宣称为唯一根因或最小不可满足核心。文案使用
  “以下条件无法同时满足”，避免把扁平原因集合误述为完整推理链。

### [S2.2] 有界 current-only Projection

- `LocalPreviewDiagnosticEvidenceV1` 与每个 overlay item 原子增加必需的 `explanations` 数组；仅
  `DEPENDENCY_UNSATISFIABLE` 消费完整解析说明，其它诊断项保持现有结果与处理建议，不重复同一冲突文案。
  Workshop 尚未上线，Projection producer、Zod schema、empty/fixture 和 React consumer 同步切换当前形状，
  不增加可选字段、旧 reader、schema alias、双写或迁移。
- 每个无解诊断最多投影 6 条说明：原因不超过上限时全部显示；超过上限时显示前 5 条稳定说明与一条剩余数量
  摘要。单条中的版本集合与范围同样压成有界的人类摘要，避免 4,096 条领域原因或超长合法范围撑爆移动端和
  Projection 文本预算；领域结果本身不截断、不改写。
- Package 没有精确 proposed version 时，标题 owner 复用当前固定 Index 中该 Package 最新发布版本的展示名；
  Component 没有精确版本时，使用最新 CardManifest 中已登记的展示名。精确版本存在时仍优先使用该版本的
  名称；未登记内容沿用现有无障碍标题策略，显示“未识别的扩展/角色卡组件”，不把长机器 ID 当作主文案，
  也不创造别名或模糊匹配。

### [S2.3] 单一诊断面板呈现

- 现有“找不到兼容的版本组合”诊断项在通用处理建议之前显示“以下条件无法同时满足”及语义化说明列表。
  不新增弹窗、Toast、第二张诊断卡、可展开证明树或新的客户端状态；折叠、排序、分类、图高亮与处理动作
  继续由现有 overlay 控制。
- `accessibleText` 包含同一组说明，屏幕阅读器与可视界面获得一致原因；React 测试通过 role/name/可见文字
  验证，不绑定私有 DOM、BEM class 或精确 CSS 数值。
- 基础设施失败仍只显示稳定 `worker-* / wasm-* / solver-*` stage 对应的安全提示。URL、异常正文、solver
  metrics、角色卡正文、SourceBinding 和其它本地内容不得进入说明或遥测。

### [S2.4] 复杂度边界与验证

- 允许的结构变化只有一个纯原因 formatter、一处 current-only Projection 字段和现有诊断项的列表渲染；
  不引入新依赖、证明树模型、规则引擎、国际化框架、错误注册中心、第二套状态机或跨模块 facade。
- 投影回归覆盖至少 dependency + hard exclusion、conflict、hard pin/no-versions、cycle、未知标题回退与超限摘要；
  组件回归证明说明默认可见、处理建议仍在、折叠行为与可访问文本不退化。测试先在现状上因缺少文字说明失败。
- 完成 Workshop 聚焦测试、typecheck、lint、module-boundaries、diff check 与 Cloudflare build；独立 reviewer
  分别审查规格符合性、正确性、代码库一致性，以及新增复杂度是否与需求成比例。

## [S3] Out of Scope

- 不修改 Rust/WASM resolver、原因 schema、候选策略、最小不可满足核心算法或自动修复策略。
- 不把基础设施异常、日志、metrics、原始 proof tree 或本地私有内容展示给用户。
- 不新增诊断详情路由、图内编辑、批量修复、版本选择器、远端存储、数据库/R2 写入、部署或发布。
- 不顺带重写其它 Local Preview warning/error 文案；只有共享标题 fallback 属于本次可读性根因的一部分。

## Tasks

- [ ] T1: 建立依赖解析说明失败回归 — acceptance: 当前实现因 overlay item 没有结构化文字说明而失败；
  测试覆盖名称、版本/范围、hard exclusion、冲突和可访问呈现 (covers: S2.1, S2.2, S2.3, S2.4)
- [ ] T2: 实现有界原因 formatter 与 current-only Projection — acceptance: 五种既有原因均得到诚实、稳定、
  有界说明；unknown/title/version、hard pin/exclusion 与超过 6 条原因边界明确，schema/fixture 原子切换且
  没有兼容分支 (covers: S2.1, S2.2, S2.4; depends: T1)
- [ ] T3: 在现有诊断面板呈现说明 — acceptance: `DEPENDENCY_UNSATISFIABLE` 默认展示语义化列表，
  companion diagnostics 不重复原因，通用下一步、折叠行为和屏幕阅读器文本保持一致 (covers: S2.3;
  depends: T2)
- [ ] T4: 同步稳定架构事实并完成工程验证 — acceptance: 本地配置预览架构记录结构化原因到有界文字说明的
  唯一链路；聚焦测试、Workshop typecheck/lint、module boundaries、diff check 与 Cloudflare build 全部通过
  (covers: S2.1, S2.2, S2.3, S2.4; depends: T3)
- [ ] T5: 完成独立审查与交付记录 — acceptance: reviewer 分别确认规格符合性、正确性、代码库一致性和
  复杂度合理性，无未解决 critical finding；spec 记录 reviewed range、最终验证和 journey evidence
  (covers: S1, S2; depends: T4)
