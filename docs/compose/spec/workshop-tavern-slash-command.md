---
feature: workshop-tavern-slash-command
status: in-progress
updated: 2026-08-29
branch: dev-cf
commits:
---

# Workshop Tavern Slash Command

## Report

## [S1] Problem

Workshop 的 JS-Slash-Runner bootstrap 当前会自行补充一个「道渊工坊」按钮，并把按钮事件绑定到
Tavern host 的 `open()`。这让 Workshop 额外占用一套宿主按钮入口，也使重复 bootstrap 同时涉及
按钮去重和事件 listener 生命周期。用户需要改为在 Tavern 中执行唯一的 `/dymod` slash command
打开 Workshop，同时继续保留既有 `DaoyuanWorkshopAPI.open()` 公共 API。

## [S2] Design

### [S2.1] One current slash-command entry

Scripts bootstrap 使用 SillyTavern 当前的
`SlashCommandParser.addCommandObject(SlashCommand.fromProps(...))` 注册名称精确为 `dymod` 的命令。
命令不提供旧名称、别名、参数或按钮 fallback；执行后调用当前 Workshop runtime 的同一个 `open`
capability，并返回空 pipe 值，避免把入口命令变成聊天内容。

命令注册边界从 JS-Slash-Runner iframe 的 `sourceWindow.SillyTavern` context 读取并验证 parser 与
command factory；缺失 context 或现代 slash-command API 时 bootstrap 明确失败。每次 bootstrap 都
创建一个捕获本次 runtime `open` 的新 command，并通过一次 `addCommandObject` 调用原子式替换
parser 当前的 `dymod` registration。注册后 parser 必须只通过 `dymod` 访问这个新 command，从而
自然采用最新 `open` 并淘汰旧 callback。

### [S2.2] Preserve the public open API

`DaoyuanWorkshopAPI.open()`、内部 runtime `open()` 与 modal/session 生命周期保持不变。bootstrap 在
成功发布既有公共 API 后，把同一 runtime `open` 交给 slash-command owner；第三方仍可直接调用
`DaoyuanWorkshopAPI.open()`，但 Workshop 自身不再注册「道渊工坊」按钮。

### [S2.3] Current documentation and verification boundary

更新 Tavern 集成架构文档，使安装入口、重复 bootstrap、焦点恢复和公共 API 描述只表达 `/dymod`
与保留的 `open()`，不继续声明按钮兼容。测试在最窄 Scripts 层使用真实嵌套宿主形状证明命令名称、
执行结果、每次 bootstrap 替换已有 registration、宿主能力缺失和 bootstrap wiring；现有
host/public API 测试继续证明 `open()` 行为。

## [S3] Out of Scope

- 不修改 `DaoyuanWorkshopAPI` 的名称、字段、ready/publication 语义或错误码。
- 不增加旧按钮 fallback、slash command 别名、迁移层、dual registration 或历史宿主兼容。
- 不修改 Workshop iframe/modal UI、Tavern apply 协议、Registry、数据库或持久化格式。
- 不发布 Scripts CDN 资产，不 push、deploy 或执行任何远端写入。

## Tasks

- [ ] T1: 建立唯一 `/dymod` command registration 与公开行为测试 — acceptance: 每次 bootstrap 创建新 command 并替换 parser 当前 `dymod`；最终可访问的命令执行本次 `open` 并返回空 pipe；缺少真实宿主 context 或现代 API 时明确失败 (covers: S2.1, S2.3)
- [ ] T2: 将 Workshop bootstrap 接到 slash command 并删除 button owner — acceptance: 成功 bootstrap 从 `sourceWindow.SillyTavern` 注册 `/dymod`；`DaoyuanWorkshopAPI.open()` 保持原契约；生产代码与测试不再调用或保留 Workshop script-button 注册实现 (covers: S2.1, S2.2; depends: T1)
- [ ] T3: 对齐 Tavern 集成文档并完成 Scripts 验证 — acceptance: 架构文档只描述 `/dymod` 与公共 `open()` 两个入口，并明确 current registration replacement；focused tests、Scripts typecheck/lint、相关 module/build gates 与 diff hygiene 通过 (covers: S2.3; depends: T2)
