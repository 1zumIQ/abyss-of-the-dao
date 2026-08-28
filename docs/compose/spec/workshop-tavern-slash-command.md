---
feature: workshop-tavern-slash-command
status: delivered
updated: 2026-08-29
branch: dev-cf
commits: 323c396c3f80c140ee610fc56f05df286d8933a1..edb25564474cfc7efafe831d12258c485303cbe2
---

# Workshop Tavern Slash Command

## Report

### What built

Workshop 的自注册入口已从「道渊工坊」script button 收敛为唯一 `/dymod` slash command。每次
JS-Slash-Runner bootstrap 都从本次 `sourceWindow.SillyTavern` 读取现代
`SlashCommandParser`/`SlashCommand`，创建捕获当前 runtime `open()` 的新 command，并通过
`addCommandObject` 无条件替换 parser 当前的 `dymod`。callback 打开 Workshop 后返回空字符串；
`DaoyuanWorkshopAPI.open()`、modal/session 生命周期和公共 API 形状没有变化。

旧 button owner、listener 与对应测试已删除，没有保留 owner marker、同名拒绝、command 缓存、旧
API fallback、别名或双重注册。JS-Slash-Runner 浏览器 fixture 也改为真实嵌套的现代 API 形状，并从
runner iframe 的 `SillyTavern.SlashCommandParser.commands.dymod` 读取和执行当前命令，覆盖连续
bootstrap、角色切换、controller reload、卸载与重新安装。

### Verification

- 测试先在被废弃的 owner 协调实现上以 2/4 失败证明“每 parser 只注册一次”和“拒绝已有同名命令”
  与最终契约冲突；改为无条件替换后 slash-command 测试为 4/4，通过不同 command identity 与
  `open` spy 证明当前命令只调用最新 capability。
- 最终 focused Vitest 为 3 files / 16 tests；Scripts 全套为 50 files / 548 tests，Scripts lint 与
  typecheck 通过。
- 根 `pnpm check` 为 50/50 tasks，module-boundary validator 覆盖 3,503 个 production sources；
  Cloudflare 与 Vercel build 各为 5/5，Scripts `build:script` 通过。生成的 minified/unminified bundle
  均包含 `dymod` 与 `SillyTavern`，且不含 owner marker 或旧 button 注册符号。后续只有 E2E 测试文件
  变化，生产 runtime 未再修改。
- 最终 `edb255644` 上 E2E lint/typecheck、提交钩子 affected gate 16/16、根 `pnpm check` 50/50 均
  通过；聚焦 Chromium-mobile JS-Slash-Runner 用例为 1/1，通过四次新 command 覆盖、空返回、聊天
  内容不变和卸载后新 runtime 打开行为。
- fresh reviewer 对冻结范围 `323c396c..edb255644` 分别审查规格、正确性/安全/数据完整性、代码库
  一致性与复杂度，P0-P3 均无 findings。reviewer 另行核对检入的 SillyTavern/JS-Slash-Runner 源码，
  确认 `fromProps` 创建新对象，`addCommandObject` 对同名 registration 直接覆盖。
- 未在真实安装的 SillyTavern + JS-Slash-Runner 中手工输入 `/dymod`；没有发布 Scripts CDN 资产，
  没有 push、deploy 或远端写入。

### Journey

1. 从 bootstrap、runtime/public API、旧 button owner 和宿主源码追踪真实所有权，确定 slash command
   只需作为 `open()` 的新宿主入口，不改变 modal 或公共 API。
2. 首轮审查纠正了 API realm：现代 API 位于 JS-Slash-Runner 的 `sourceWindow.SillyTavern`，不是父
   Tavern window 或 iframe 顶层平铺字段。
3. 根据最终产品契约删除 owner marker、WeakMap、外部同名拒绝和 command 复用，让每次 bootstrap
   直接新建并覆盖当前 `/dymod`。
4. 最终审查前发现真实跨区 E2E 仍在模拟旧按钮；先删除 button fixture，再让测试从 runner parser
   registry 验证新对象替换、最新 callback、空 pipe 与重装行为。
5. 完成 focused、Scripts、根检查、双平台构建、产物扫描与 Chromium-mobile 验收后冻结范围；fresh
   reviewer 确认最终实现没有兼容成本、并行 owner 或不必要抽象。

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

- [x] T1: 建立唯一 `/dymod` command registration 与公开行为测试 — acceptance: 每次 bootstrap 创建新 command 并替换 parser 当前 `dymod`；最终可访问的命令执行本次 `open` 并返回空 pipe；缺少真实宿主 context 或现代 API 时明确失败 (covers: S2.1, S2.3)
- [x] T2: 将 Workshop bootstrap 接到 slash command 并删除 button owner — acceptance: 成功 bootstrap 从 `sourceWindow.SillyTavern` 注册 `/dymod`；`DaoyuanWorkshopAPI.open()` 保持原契约；生产代码与测试不再调用或保留 Workshop script-button 注册实现 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 对齐 Tavern 集成文档并完成 Scripts 验证 — acceptance: 架构文档只描述 `/dymod` 与公共 `open()` 两个入口，并明确 current registration replacement；focused tests、Scripts typecheck/lint、相关 module/build gates 与 diff hygiene 通过 (covers: S2.3; depends: T2)
