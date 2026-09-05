---
feature: workshop-package-updates
status: in-progress
updated: 2026-09-06
branch: codex/workshop-package-updates
commits: pending
---

# Workshop 安装版本更新

## Report

## [S1] Problem

已安装 1.0.0 的扩展在 Registry 发布 1.0.1 后，公开目录仍只显示禁用的「已安装」和卸载操作，配置依赖图也没有新版本标记。用户无法从当前安装状态发现并发起更新。

## [S2] Design

- 使用当前会话已验证的 Registry Index 中最新 available release。共用一个纯版本判断：只有已安装版本明确、方案仍保留该版本、候选 SemVer 严格更高时，才提供更新。不把版本不同当作升级，不提示撤回 release、withdrawn package、未知安装版本、待卸载或已有版本切换方案。
- 公开目录显示「更新至 vX」主操作和包含当前版本的更新状态，保留卸载和版本固定控件。已固定版本仍可由用户显式更新；这次操作将固定目标替换为用户选择的新版本，原有解除固定操作继续可达。没有后台自动升级或自动解除约束。
- 目录操作按内容分配宽度，在窄卡片内自然换行，文字完整可读，固定版本控件保持既有可点击尺寸；沿用列表已有行高测量，不增加布局状态或脚本测量。
- 配置依赖图在节点 meta 显示小型「可更新」标记，悬停和无障碍文本包含目标版本；节点详情提供相同的更新入口。更新提示不作为冲突、警告或安装方案变更计数。图的拥有层对 unsupported card 不发出更新候选，避免提供 Worker 必然拒绝的操作；只读/检查中沿用既有禁用规则。已安装旧 release 被撤回但新版本仍 available 时，可以更新到新版本。
- 节点详情头部使用自身宽度的容器查询；窄于 32rem 时将标题、操作、消息分行，防止更新按钮挤压移动端或桌面窄侧栏标题。
- 更新统一发送已有 `pin` exact-version intent，经原有 proposal、完整依赖求解、全部选中 ReleaseDocument 验证与原子提交，再由现有预览和 Tavern prepare/apply 流程执行。新增、传递依赖和现有其他包的约束全部参与求解。无新增更新操作、下载路径或安装器。
- UNSAT 保留现有直接意图及诊断，禁止部分 solver 结果进入方案或应用；ReleaseDocument 验证失败遵守既有 checkpoint 恢复。直到用户通过既有应用流程确认，实际 Tavern 安装不变。
- 唯一新增 wire 事实是 graph node 的 nullable `availableUpdateVersion`。这是既有 Worker projection 的同版本可选扩展：reader 对缺失字段归一为 null，旧 reader 按既有 Zod object 策略忽略新字段；writer 发出当前完整字段。现有字段语义、Envelope 版本、Registry、ReleaseDocument、Tavern 与 Scripts 协议不变。节点详情通过已加载 graph 取得此事实，无新增请求或第二份持久状态。
- 回归覆盖版本发现边界、目录按钮/状态、图标的可访问语义和详情入口，以及真实 Worker/WASM 更新的完整传递依赖、UNSAT 与无部分提交。使用既有 fixture 验证 rendered UI，并运行 Workshop 类型、lint 和模块边界检查。

## [S3] Out of Scope

- 不增加轮询、后台升级、批量升级或与当前会话分离的 Registry 刷新机制。
- 不改变依赖求解策略、安装所有权、用户正文/开关处理、宿主 CAS/readback 与现有版本固定语义。
- 不部署、push、发布 Scripts 或写入远端 Registry、数据库、R2 和真实 Tavern 状态。

## Tasks

- [x] T1: 复现更新发现缺口 — acceptance: 原实现下，目录更新入口和图标回归因缺少按钮、状态或标记按预期失败 (covers: S1, S2)
- [x] T2: 共用版本判断并接入界面 — acceptance: 1.0.0 → 1.0.1 的目录和图详情都能发起既有 pin 操作，图 meta 展示提示；相同/更低/撤回/待卸载/待切换状态没有误提示，历史 graph 缺字段仍可读 (covers: S2; depends: T1)
- [x] T3: 验证完整更新安装链 — acceptance: 真实 Worker/WASM 回归证实新版本及传递依赖全部验证后一起进入方案，UNSAT 和验证失败无部分 resolved 安装，实际库存保持原版本 (covers: S2)
- [ ] T4: 完成验证和独立复杂度审查 — acceptance: 相关测试、typecheck、lint、边界检查和浏览器验证有最终结果；fresh reviewer 分别评估规格、正确性、一致性和复杂度，无未解决 critical (covers: S2; depends: T2, T3)
