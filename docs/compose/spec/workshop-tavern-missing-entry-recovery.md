---
feature: workshop-tavern-missing-entry-recovery
status: in-progress
updated: 2026-09-11
branch: codex/tavern-missing-entry-recovery
---

# Workshop Tavern 缺失普通条目恢复

## Report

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
- [ ] T4: 验证并独立审查 — acceptance: 聚焦回归、相关 lint/typecheck 与提交门禁通过；独立审查分别确认规格、正确性、一致性与新增复杂度合理 (covers: S2.1, S2.2, S2.3; depends: T1, T2, T3)
