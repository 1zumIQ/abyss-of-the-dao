---
feature: workshop-tavern-read-validation-boundaries
status: delivered
updated: 2026-09-12
branch: ui
commits: ad4c90b177bfb5f7a493a40905860dcbccee20c5..e0e7264f188ce96f969e6b53713c131cccfeb2e6
---

# Workshop Tavern 读取边界简化

## Report

**What was built** — 工坊归属发现及 runtime 只扫描保留 `DaoYuan Workshop · ` 前缀的
世界书，普通附加书请求失败或外层结构异常不再阻断当前角色。保留前缀的改名继续
由实际绑定和控制凭据识别；去掉前缀的历史安装须先由用户恢复前缀及原绑定后操作，
没有自动查找、迁移或改名。架构 D-003c／D-003e、原 ADR 与容量规格已同步修订。

相邻修复包括名称索引按实际寻址目标验证，以及全局 Regex、当前预设 Regex、执行
环境各自校验消费字段。主书缺失、前缀候选失败、角色身份、完整绑定 CAS、实际目标
唯一性、持久确认和历史 reader 保留。生产改动只在两个既有文件，新增 30 行、删除
48 行；没有新依赖、接口层、状态机或兼容框架。

独立审查对规格符合性、正确性、仓库一致性及新增复杂度四项均通过，无未解决关键
问题。以上为本地交付，不代表 Scripts CDN 已发布或用户现场已经更新。

**Verification** — 本轮命令均完整退出后才进行独立审查：

- 基线：`pnpm --filter @daoyuan/scripts test:unit src/modules/workshop/tavern/adapters/silly-tavern.test.ts src/modules/workshop/tavern/entrypoint/capture-read-scope.test.ts`：PASS，2 文件／91 tests。
- Test-first：`pnpm --filter @daoyuan/scripts test:unit src/modules/workshop/tavern/entrypoint/capture-read-scope.test.ts -t 'reads current content despite|reads global Regex|reads active preset Regex|captures execution without|captures fresh content'`：修改生产代码前 6 failed／49 skipped，分别复现非前缀附加书、无关名称和可选 Regex 之间的误阻断／降级。
- `pnpm --filter @daoyuan/scripts test:unit src/modules/workshop/tavern`：PASS，15 文件／354 tests。
- `pnpm --filter @daoyuan/scripts test:unit`：PASS，63 文件／814 tests。
- `pnpm --filter @daoyuan/scripts typecheck`：PASS，`tsc` + `vue-tsc`。
- `pnpm --filter @daoyuan/scripts lint`：PASS。
- `pnpm --filter @daoyuan/scripts build:script --channel preview`：PASS，仅本地脚本产物。
- `pnpm validate:module-boundaries`：PASS，4005 production sources。
- `git diff --check` 与修改文档的 39 个相对链接：PASS。
- 实现提交正常 pre-commit / `pnpm check:affected`：PASS，23 tasks／20 cached；Scripts fresh 63 文件／814 tests。
- 独立审查核对完整 reviewed range、读写入口及测试证据，四项结论均 PASS，没有重复已通过检查。

未运行真实 Tavern 浏览器安装／更新／卸载、全站 Cloudflare/Vercel 构建或 E2E；本次
没有 UI、公共协议或部署边界变更。没有推送、部署、发布 CDN 或修改用户 Tavern 数据。

**Journey log** —

1. 延续此前真实 owner + adapter 的组合回归；只 mock 已投影条目会掩盖外层结构与请求失败。
2. 先明确取消非前缀任意改名的产品能力，再删除扫描依赖，避免用别名表或迁移状态机替代它。
3. 只改候选筛选不足以隔离第三方故障：原名称索引仍校验无关名称，因此将严格校验归回实际寻址目标。
4. Regex 范围原已通过 `Promise.allSettled` 隔离，但聚合设置校验仍传播失败；直接收窄各消费入口即可保留既有 coverage 语义。
5. 原有主书、角色和持久写入保护具有实际用途，未把“减少防御”扩大为静默忽略必需数据。

## [S1] Problem

[ADR](../../decisions/2026-09-10-workshop-tavern-read-validation-boundaries.md) 的既有读取修正
已经隔离编辑器、普通正文和其他角色设置。当前仍为“任意改名后的工坊书继续识别”
扫描全部附加绑定，第三方副书的请求／外层结构失败会阻断当前角色。
全局名称索引仍校验无关名称；全局 Regex、当前预设 Regex 和执行开关共用过宽的设置
校验，也会传播无关异常。本次收窄明确支持范围和实际消费边界，保留真正的写入保护。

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

adapter 只对物理名称保留 `DaoYuan Workshop · ` 前缀的书请求归属模式；普通附加
绑定即使已登记在索引中也不读取。只读运行时实体采集复用同一发现入口；完整快照仍
读取当前主世界书和已证明归属的工坊书。主书缺失／不可读取仍失败，不把必需内容当空。

取消任意非前缀改名的自动识别，保留前缀的改名仍通过实际绑定和控制凭据识别。
已去掉前缀的旧安装不在新发现范围；使用新版本进行安装、更新或卸载前，用户必须在
酒馆恢复前缀及原角色绑定。系统不扫描、自动改名、迁移、认领或删除这些书，也不承诺
自动识别其已有安装。保留前缀的孤儿仍可发现并沿用既有阻断／诊断，不自动重新绑定。

名称仅限制发现范围，不授予写权限；实际绑定、角色与 installation ID、控制凭据和
账本完整性仍共同决定写入权限。候选请求失败不解释成未安装。历史持久 Envelope、
跨页面协议及旧 reader 均保留，不更改 schema 或 writer 形状；旧缓存 Controller 可能
仍使用旧扫描范围，收益随 Scripts Controller 更新生效，不声称原子替换历史字节。
读取限额沿用当前共享协议，普通正文不占安装控制条目预算。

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

回归使用真实 owner + adapter + Controller／runtime 组合证明坏的非前缀附加书不请求、
主书内容和角色 Regex 可成功采集；对前缀保留／去除后的发现边界和既有失败保护做
窄层测试。数据请求次数属于此读取范围契约，避免用源码或私有实现断言代替行为。
保留角色切换、真实冲突、受管完整性、持久化和历史读取测试。
先运行新增失败用例，再运行 Scripts 相关／完整单测、类型、lint、边界和本地脚本构建。
独立审查分别评估规格符合性、正确性、仓库一致性与复杂度；不增加依赖、别名表、
迁移器、状态机、自动修复、重试或新的 service 层。

### [S2.5] 名称索引按寻址目标验证

全局索引只验证有界字符串数组形状，不因其他名称的寻址字符或重复项阻断当前操作。
保留全部名称用于发现和新建碰撞检查；adapter 输出继续去重。
当前主书绑定与前缀候选仍验证名称可寻址，主书及候选在索引中重复时拒绝。
owner 的实际目标读／写共用原有世界书状态读取入口，在该处验证目标名称和目标
索引唯一性、存在性；不存在仍按既有 absent 语义处理。不会过滤无关绑定或改变原始
bindings，以保留完整绑定的写前比较和写后确认。

### [S2.6] 可选 Regex 读取各自消费数据

全局 Regex 读取只要求 extensionSettings 和全局 Regex 数组；当前预设 Regex 读取只
要求实际预设能力和该预设的 Regex 数组，无预设返回空集合。
执行环境只校验 enable／allow 所需的开关和名单，有活动预设时才校验其授权容器和
当前 API 名单，不依赖全局 Regex 内容。
实际读取目标无效仍沿原路径失败，Controller 继续以既有 coverage 表达未知，不能把
读取失败伪装为空集合、已关闭或已完整覆盖。有效的其他可选范围不随无关失败降级。

## [S3] Out of Scope

- ADR 的 A1 恢复机制和 U1 组件未知状态消费继续单独核实；不新增全局阻断，
  不把未知描述成关闭，不把其后续工程作为本次修复前提。
- 不改 UID＋名称定位、可选组件准入、插件元数据探测、角色级安装语义。
- 不扩大为全站兼容性审计；本次相邻修复限定为名称索引与可选 Regex 的读取耦合。
- 不增加 dirty-state、预算管理器、协议版本／诊断 code、重试、缓存或 service 层。
- 不修改用户 Tavern 数据、角色、聊天和 MOD，不部署、不发布、不 push 或合并。

## Tasks

- [x] T1: 收窄工坊发现范围并同步设计 — acceptance: 非前缀附加书不被归属／runtime 读取，保留前缀改名与孤儿检查，取消任意改名承诺并记录旧安装操作边界 (covers: S2.2, S2.4)
- [x] T2: 校验只作用于实际寻址名称 — acceptance: 无关非法／重复名称不阻断有效目标，主书／前缀／写入目标非法或重复仍拒绝，索引形状与资源限额保留 (covers: S2.5, S2.4)
- [x] T3: 隔离可选 Regex 读取前提 — acceptance: 一个可选范围异常不牵连其他有效范围，各自目标异常仍如实表现为未知或失败 (covers: S2.6, S2.4)
- [x] T4: 完成验证、独立审查及交付记录 — acceptance: 相关测试、类型、lint、边界、本地脚本构建完成，审查无未解决关键问题，明确复杂度收益及未验证事项 (covers: S2.4; depends: T1, T2, T3)
