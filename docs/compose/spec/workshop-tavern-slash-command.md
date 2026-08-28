---
feature: workshop-tavern-slash-command
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: af7d87ae577a766c67d4577bcc3b1a2bea370a18..53976dfa0068255180281891f89a5a9eb0366b95
---

# Workshop Tavern Slash Command

## Report

### What built

Workshop 现在有三个汇入同一 runtime `open()` 的入口：主动注册的 `/dymod`、被动响应的已有
「道渊工坊」button event，以及保持不变的 `DaoyuanWorkshopAPI.open()`。每次 bootstrap 都新建
`dymod` command 并无条件覆盖 parser 当前同名 registration；callback 调用本次 `open` 后返回空字符
串。缺少 `sourceWindow.SillyTavern` 或现代 slash-command API 时明确失败。

Workshop 不再拥有按钮配置：旧 `open-button` 创建实现与测试已删除，生产 bundle 不读取按钮列表，也
不调用任何创建、补齐或修改 API。新的 passive adapter 只用 `getButtonEvent`、`eventOn` 与
`eventRemoveListener`；同一 script iframe 重复 bootstrap 时精确移除自身前一个 callback，再绑定捕获
本次 `open` 的 listener，同 event 上的外部 listener 保持不变。iframe 卸载继续复用 JS-Slash-Runner
现有 `pagehide` 清理生命周期。

### Verification

- button event 测试先在实现文件不存在时以 2 个 suite import failure 建立 RED；实现后 focused
  4 files / 21 tests 通过，覆盖已有 event 打开、无 mutation API、重复 bootstrap 最新 `open`、外部
  listener 保留，以及缺少三项事件 API 的明确失败。
- Scripts 全套为 51 files / 553 tests，Scripts 与 E2E 的 lint/typecheck 均通过；实现提交的 affected
  gate 为 25/25 tasks。
- 最终根 `pnpm check` 为 50/50 tasks，module-boundary validator 覆盖 3,504 个 production sources；
  Cloudflare 与 Vercel build 各为 5/5，Scripts `build:script` 通过。
- readable/minified Workshop bundle 均包含 `dymod`、`SillyTavern`、`getButtonEvent`、`eventOn` 与
  `eventRemoveListener`，且不含 `appendInexistentScriptButtons`、`replaceScriptButtons`、
  `updateScriptButtonsWith` 或 `getScriptButtons`。构建只产生 20 行无关 Catalog `generatedAt` 变化，
  已按精确 diff 恢复。
- 聚焦 Chromium-mobile JS-Slash-Runner E2E 为 1/1：fixture 预先配置按钮但不暴露 mutation/list API，
  连续四次 bootstrap 后分别通过当前 `/dymod` 和已有按钮打开 modal，并覆盖 controller reload、角色
  切换、uninstall/reinstall、空 command 返回与聊天内容不变。
- fresh reviewer 对 `323c396c..fea4b607` 的规格、正确性/安全/数据完整性、代码库一致性与复杂度审查
  均无 P0-P3 findings；同时核对真实 Runner 的原始 listener 映射、解绑与 `pagehide` 清理语义。
- 未在真实安装的 SillyTavern + JS-Slash-Runner 客户端中手工输入 `/dymod` 或点击按钮；没有发布
  Scripts CDN 资产，没有 push、deploy 或远端写入。

### Journey

1. 从 bootstrap、public API、旧 button owner 与真实 SillyTavern parser 追踪入口所有权，把主动入口
   收敛为每次新建并无条件覆盖的 `/dymod`，删除同名协调、owner marker 与 command 复用。
2. 首轮审查纠正 slash API realm 为 JS-Slash-Runner 的 `sourceWindow.SillyTavern`，并把旧按钮型浏览
   器 fixture 迁移为真实 parser registry 验收。
3. 新需求保留已有按钮点击后，重新核对 JS-Slash-Runner 的 `getButtonEvent`、原始 listener wrapper map、
   `eventRemoveListener` 与 `pagehide`，确认只需一条被动事件适配，不恢复按钮注册 owner。
4. 用同一 iframe 上的两字段 `{ event, listener }` registration 精确替换自身旧 callback；行为测试证明
   最新 `open` 与外部 listener 共存，E2E 则证明没有 mutation API 时真实 bundle 仍可响应宿主按钮。
5. 完成 focused、全量 Scripts、根检查、双平台构建、bundle 扫描和 Chromium-mobile 验收后冻结范围；
   fresh reviewer 确认没有兼容层、并行状态机或不必要抽象。

## [S1] Problem

Workshop 的 JS-Slash-Runner bootstrap 原本会自行补充一个「道渊工坊」按钮，并把按钮事件绑定到
Tavern host 的 `open()`。Workshop 不应拥有或修改宿主的按钮配置；当前主动入口改为唯一 `/dymod`
slash command。但宿主仍可能独立配置同名按钮，因此 Workshop 还必须被动订阅「道渊工坊」按钮的
click event，让已有按钮与 `/dymod` 进入同一个当前 `open()`，同时继续保留
`DaoyuanWorkshopAPI.open()` 公共 API。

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

### [S2.2] Passive existing-button event

bootstrap 使用 JS-Slash-Runner 的 `getButtonEvent("道渊工坊")` 取得当前脚本的 button event，并用
`eventOn` 订阅。该适配只响应事件，不调用 `appendInexistentScriptButtons`、`replaceScriptButtons` 或
任何其他 button mutation API；按钮是否存在、是否可见和如何配置仍完全由宿主拥有。

重复 bootstrap 必须撤销前一个 Workshop button listener，再注册捕获本次 runtime `open` 的 listener，
避免一次点击同时触发旧 runtime 与新 runtime。缺少 button event API 时 bootstrap 明确失败；iframe
卸载后的整体 listener 清理由 JS-Slash-Runner 现有生命周期负责，不新增跨 iframe 或历史兼容状态。

### [S2.3] Preserve the public open API

`DaoyuanWorkshopAPI.open()`、内部 runtime `open()` 与 modal/session 生命周期保持不变。bootstrap 在
成功发布既有公共 API 后，把同一 runtime `open` 交给 slash-command 与 passive button-event 两个窄
宿主适配；第三方仍可直接调用 `DaoyuanWorkshopAPI.open()`，但 Workshop 自身不再注册或修改
「道渊工坊」按钮。

### [S2.4] Current documentation and verification boundary

更新 Tavern 集成架构文档，使安装入口、重复 bootstrap、焦点恢复和公共 API 描述同时表达主动
`/dymod`、被动已有按钮 event 与保留的 `open()`，不再声明 Workshop 创建按钮。测试在最窄 Scripts
层证明命令替换、button listener 替换、无 button mutation、宿主能力缺失和 bootstrap wiring；真实
JS-Slash-Runner fixture 继续证明两个入口都打开当前 modal，现有 host/public API 测试继续证明
`open()` 行为。

## [S3] Out of Scope

- 不修改 `DaoyuanWorkshopAPI` 的名称、字段、ready/publication 语义或错误码。
- 不创建、补齐、替换或持久化「道渊工坊」按钮，不增加 slash command 别名、迁移层或历史宿主兼容。
- 不修改 Workshop iframe/modal UI、Tavern apply 协议、Registry、数据库或持久化格式。
- 不发布 Scripts CDN 资产，不 push、deploy 或执行任何远端写入。

## Tasks

- [x] T1: 建立唯一 `/dymod` command registration 与公开行为测试 — acceptance: 每次 bootstrap 创建新 command 并替换 parser 当前 `dymod`；最终可访问的命令执行本次 `open` 并返回空 pipe；缺少真实宿主 context 或现代 API 时明确失败 (covers: S2.1, S2.4)
- [x] T2: 将 Workshop bootstrap 接到 slash command 并删除 button mutation owner — acceptance: 成功 bootstrap 从 `sourceWindow.SillyTavern` 注册 `/dymod`；生产代码不再调用或保留 Workshop script-button 创建/修改实现 (covers: S2.1, S2.3; depends: T1)
- [x] T3: 建立被动 button event adapter — acceptance: 已有「道渊工坊」event 调用本次 bootstrap 的 `open`；重复 bootstrap 只保留当前 listener；实现不读取或修改 button 列表，缺少事件 API 时明确失败 (covers: S2.2, S2.3; depends: T2)
- [x] T4: 对齐 Tavern 集成文档与浏览器验收并完成验证 — acceptance: 文档区分主动 `/dymod`、被动 button event 和公共 `open()`；fixture 不暴露 button mutation API，同时证明已有按钮与当前 slash command 均打开当前 modal；focused tests、Scripts typecheck/lint、相关 module/build gates 与 diff hygiene 通过 (covers: S2.4; depends: T3)
