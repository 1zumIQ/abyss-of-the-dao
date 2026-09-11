---
feature: workshop-tavern-read-validation-boundaries
status: delivered
updated: 2026-09-12
branch: ui
commits: a06aed4a37589d91f23ff0fb4f7c37963578d086..08026fe4811f20fbda6608a14f86830dd738e2a7
---

# Workshop Tavern 读取边界简化

> 2026-09-12 范围修订：不支持改名且解绑的孤儿查找。归属扫描仅请求当前角色
> 附加绑定及工坊前缀书，取消全库请求；已改名且仍绑定的书与保留前缀的孤儿书
> 继续识别。无关书读取失败不进入扫描，不增加额外查找、恢复或防御机制。
> 下列 Report 和验证数量记录 9 月 10 日交付历史；当前设计以 S2.2 为准。

## Report

**What was built** — 只读 Regex capture 现在直接核对持久数据和当前角色，不再依赖
编辑器 DOM 或整份 JSON。世界书完整读取对缺省显示排序使用 UID 默认值；归属扫描
通过既有桥接的可选 ownership scope 跳过普通正文，并发现改名且解绑的控制标记。
名称枚举与当前角色绑定按各自消费目标解码，同一次 capture 仍共享持久请求。

现有角色／目标冲突、控制词条和持久写入确认保持。生产修改只在两个既有文件，
净增 26 行；主要新增是局部 ownership 分支和既有限额的控制记录计数，没有新包、
依赖、reader 层、公开协议或重试／状态系统。旧默认调用保留；缓存旧 bridge 仍有
其原本读取限制。A1／U1 未扩展为本次功能。

**Verification** — 本轮命令均退出后才进行独立实现审查：

- Test-first：修改 owner 前，`capture-read-scope.test.ts` 10 failed / 18 passed，
  失败均对应编辑器、显示排序和全量设置前提；adapter 子任务先 6 failed / 27 passed，
  修改后 33/33 passed。集成后三文件定向测试 100/100 passed。
- `cd apps/scripts && node_modules/.bin/vitest run --config vitest.config.ts`：PASS，
  63 files / 767 tests。随后 `pnpm check` 又对最终源码和正常应用测试执行 fresh 单测。
- `pnpm check`：PASS，56/56 tasks，52 cached；Scripts fresh 63 files / 767 tests，
  `tsc` + `vue-tsc`、全 Scripts lint 通过，模块边界检查 3988 production sources 通过。
- `pnpm build:script`：PASS，exit 0，只生成本地脚本产物，没有发布。
- Chrome localhost 只读对照：旧生产 bridge 仍报 editor 不同步；隔离加载的新 owner
  成功读取同一角色的 23 条 Regex。编辑器差异保留、原全局 bridge 未替换，未调用 mutation。
- `git diff --check`、文档相对链接：PASS；实现提交 pre-commit 的
  `pnpm check:affected`：PASS，23/23 cached tasks。
- 独立上下文 reviewer 对上述 commit range 的规格、正确性、代码库一致性和复杂度
  四项审查均通过，无未解决 critical。没有重跑真实 Tavern 写入、完整应用构建或 E2E，
  不将只读现场结果描述成生产发布或真实安装验证。

**Journey log** —

1. 以收敛后的四项读取修正为范围；没有把未知组件语义和可能的恢复风险变成前置工程。
2. 组合回归先复现错误，保留真实 owner 与 adapter，避免仅 mock 已投影条目掩盖正文耦合。
3. 在原桥接增加可选读取用途，旧默认行为保留；设置请求继续复用，解码按目标延后。
4. Chrome 原现场在不改数据、不替换运行实例的条件下完成旧失败／新成功对照。
5. 独立审查确认局部分支和预算计数有直接用途，未要求增加额外防御或抽象。

## [S1] Problem

[ADR](../../decisions/2026-09-10-workshop-tavern-read-validation-boundaries.md) 已明确
四项实施范围：Regex 读取被无关编辑器 JSON 阻断，世界书显示排序缺省被拒绝，
归属发现先投影普通正文且漏扫改名孤儿书，以及名称／当前绑定读取被其他角色
记录污染。此工作修正现有读取 owner，不建设新的准入、重试或状态管理系统。

## [S2] Design

### [S2.1] Regex 读取与写后确认

只读 capture 保留持久 Regex、当前角色身份和当前内存 Regex 的一致性检查；不读
编辑器 DOM，不要求角色 `json_data` 与编辑器整串相等。写后同步确认仍属于写入
owner，保留现有精确 avatar、提交前冲突检查、持久回读和部分失败语义。
同一角色切换聊天、无关字段／JSON 格式差异、缺少编辑器控件及空 Regex 不妨碍
读取。正常读取到应用的路径不回归，不借此增加通用未保存编辑跟踪。

### [S2.2] 世界书投影与归属发现

完整内容读取对 null／缺失 `displayIndex` 使用宿主的 UID 回退，并保持稳定排序；
非法显式值、无效业务字段仍由当前边界检查。回退仅在内存中发生，不写回世界书。

复用现有 `getWorldbook`：默认保留完整读取，可选第二参数 `{ scope: 'ownership' }`
只投影固定名称的 binding／ledger 控制词条，跳过普通条目的排序和正文前提。
控制词条仍完整校验，损坏的同名控制记录保留为歧义证据。ownership 模式不依赖
展示排序；条目的业务定位仍由 UID、控制名和有效 Envelope 提供。

adapter 仅对当前角色 `additional[]` 和带工坊前缀的候选书请求归属模式；不支持
同时改名且解绑的孤儿查找。实际绑定和控制凭据仍共同决定写权限。读取限额沿用
当前共享协议，普通正文不占安装控制条目预算。候选书读取失败或超限继续使用
已有失败通道；未绑定且无工坊前缀的书不请求，不影响当前角色读取。

该可选参数是同源宿主桥接调用，不改公开 Tavern Envelope 或持久化数据。新
bridge 的默认调用与旧 controller 兼容；旧 bridge 忽略新参数时仍返回完整条目，
新 adapter 按控制名筛选，保持旧读取行为及其限制。缓存旧脚本可能尚无新优化，
不添加另一套兼容框架，也不删除旧调用方式。

### [S2.3] 按消费目标解码设置

同一个 read scope 继续复用设置请求。名称列表只解码 `world_names`；绑定读取
对 settings JSON 做原有有界解析，获取 `charLore` 后只严格解码匹配当前 avatar
文件名的记录。无关记录的 `extraBooks` 不参与当前绑定校验；当前角色的重复、
非法记录或与宿主内存绑定不一致仍拒绝。写入绑定的精确回读复用同一目标解码。

### [S2.4] 验证与复杂度

回归使用真实 owner + adapter 组合覆盖普通副书、仍绑定的改名书、前缀孤儿书、
缺省显示字段和候选书资源失败，并证明无关书不被请求；不要只 mock 已投影数组
来证明正文隔离。保留既有角色切换、真实冲突、受管完整性和持久化测试。先运行新增失败用例，再实现并运行 Scripts 定向／完整
单测、类型检查、lint、模块边界与脚本构建。未发布新协议或跨部署行为，不修改
Workshop 运行源码。独立 review 必须分别评估规格符合性、正确性、代码库一致性
和新增复杂度，不能把删除读侧误阻断重新实现成另一套全局门槛。

## [S3] Out of Scope

- ADR 的 A1 恢复机制和 U1 组件未知状态消费继续单独核实；不新增全局阻断，
  不把未知描述成关闭，不把其后续工程作为本次修复前提。
- 不改 UID＋名称定位、可选组件准入、插件元数据探测、角色级安装语义。
- 不增加 dirty-state、预算管理器、协议版本／诊断 code、重试、缓存或 service 层。
- 不修改用户 Tavern 数据、角色、聊天和 MOD，不部署、不发布、不 push 或合并。

## Tasks

- [x] T1: 分离只读 Regex 与写后 UI 确认 — acceptance: 无关 UI 状态不阻断读取，真实身份／Regex 冲突仍拒绝，正常应用保持持久确认 (covers: S2.1, S2.4)
- [x] T2: 按用途收窄世界书投影和归属扫描 — acceptance: 缺省排序可读，普通正文不阻断控制发现，仍绑定的改名书及前缀孤儿可发现，无关书不请求，旧调用和候选书失败语义保留 (covers: S2.2, S2.4)
- [x] T3: 收窄名称与当前角色绑定解码 — acceptance: 无关角色记录不牵连当前读取，当前目标非法／重复／漂移仍拒绝，共享请求继续复用 (covers: S2.3, S2.4)
- [x] T4: 完成集成验证与独立复杂度审查 — acceptance: 相关测试、类型、lint、边界和构建完成，review 无未解决 critical，更新 ADR 和稳定规范的已实施事实 (covers: S2.1, S2.2, S2.3, S2.4; depends: T1, T2, T3)
