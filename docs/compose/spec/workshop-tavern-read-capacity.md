---
feature: workshop-tavern-read-capacity
status: delivered
updated: 2026-09-12
branch: codex/tavern-read-capacity
commits: 36fe2b5b352df3d9f26a46e9ed67b1c17bb8645b..8d407c20664ed123a5dddddcc8bad6fc16584023
---

# Workshop Tavern 读取容量与边界一致性

## Report

**What was built** — 当前绑定读取不再受全局 settings 归档体积或其他角色 charLore
记录数量影响，只验证当前目标并保留持久一致性检查。归属发现采用四本一批的有界并发和输入顺序处理；候选书的非法读取、结构及归属
证据没有被当作未安装。2026-09-12 归属发现收窄为只请求保留工坊前缀的书，
普通附加绑定不请求；去掉前缀的历史安装须由用户恢复前缀及原角色绑定后再操作。
本报告的容量交付与下列验证是历史记录；当前读取范围以
[读取边界规格](./workshop-tavern-read-validation-boundaries.md) 为准。

共享的 Tavern 读取容量提高到 64 MiB / 16384 条组合记录，观察文本和关键词按本规格
扩大。host/snapshot 只写 v5，历史 reader 保留；持久写入和上传文件保持独立配额。
必需快照先通过实际 canonical 预算，再按完整 global/preset 作用域接纳可选内容，
放不下时准确标记 coverage=false。编码结果复用于发送，预览与 CAS 记录保持一致，
应用后必需内容增大导致可选覆盖降级不会把已确认安装误报为失败。

Worker 删除已验证 Tavern 快照的重复 stringify/通用 JSON 解析，只记录实际传输字节
和集合计数。单次宿主读取及capture/prepare/apply/cancel操作等待期限统一30秒；原取消、
会话和提交结果未知语义保持。文本上限提示使用真实 UTF-16 计量单位。没有新增依赖、
通用调度器、解析器、协商或持久缓存。

**Verification** —

- Test-first：root 在 controller 实现修改前运行
  `pnpm --filter @daoyuan/scripts test:unit src/modules/workshop/tavern/controller/controller.test.ts -t 'remaining capacity|canonical byte capacity|expanded record capacity'`，
  观察到2个预期失败、1通过、96跳过：可选集合使整体数量超限，以及可选文本使 canonical
  快照超限。owner 子任务先35通过/6预期失败，protocol子任务先6预期失败，Workshop
  入口子任务先54通过/7预期失败，分别对应旧容量、串行读取、旧期限和错误单位。
- 定向测试：Scripts owner/adapter三文件129通过、controller100通过；Catalog Tavern
  protocol/capacity28通过及相关严格内容/projector/crypto26通过；Workshop投影、文件、
  协议、动作六文件90通过。整合基线的ByRole测试修正后32通过。
- `pnpm check --concurrency=2`：PASS，56/56任务，48 cached，最终命令退出0。
  本轮完整执行/此前同源缓存覆盖Scripts803、Workshop4820、Wiki1737项测试；仓库
  原有显式跳过保留。Cloudflare workflow41、workflow9通过，类型、lint和模块边界通过。
- `pnpm build:script`：PASS，exit0，仅构建本地脚本。
- `pnpm build:cloudflare`：PASS，5/5任务，1 cached，exit0。
- `pnpm build:vercel`：PASS，5/5任务，3 cached，exit0。
- `git diff --check`：PASS；实现提交的pre-commit `pnpm check:affected`：PASS，
  42/42 cached任务，exit0。
- 全新上下文GPT-6 Astra独立审查初始范围36fe2b5b3..f932891d0：规格、正确性、仓库一致性、
  新增复杂度四项PASS，无actionable或critical。审查只读，没有重复已通过检查。
- 30秒期限修订（ed8e2e37..b8e4ee7f）：定向计时回归先3失败/33通过，修改后36通过；
  `pnpm check:affected --concurrency=2` PASS，42/42任务、23 cached；`pnpm build:script`
  与实现提交pre-commit PASS。新上下文独立复审规格、正确性、一致性、复杂度四项PASS。
  本次仅统一常量及等待期限，不改变平台/构建/schema边界；上列双平台构建是初始容量实现的
  验证，本次数值修订没有重复运行。
- 未验证真实Tavern写入、线上浏览器部署或部署E2E；没有push、发布CDN、部署或合并。

**Journey log** —

1. 把观察容量与持久写入配额分开；避免修改一个通用常量就连带扩大ledger/发布物。
2. 复用专用codec作为Tavern入口，删除重复文件JSON检查；没有为节点统计另造遍历器。
3. 可选预算按完整作用域接纳，实际编码字节与CAS状态同步；回归证明安装后覆盖变化
   不影响已确认的目标状态。期限按用户修订统一为30秒，删除分操作配置及取消专用分支。
4. 首次高并发全仓检查触发两个5秒测试期限；大容量应用回归明确允许30秒，随后以
   `--concurrency=2`完成全部检查。T4测试曾因深比较大型Uint8Array耗尽内存，改为验证
   传输引用后通过；生产逻辑未为这些测试问题放宽保护。
5. 工作期间基线从c21b444a4推进至36fe2b5b3，保留新增界面改动；该更新已有四处ByRole
   无效exact选项，仅修正测试选项并验证。审查范围以更新基线为起点，不包含他人界面实现。

## [S1] Problem

合法角色会因全局 settings 中的扩展归档、其他角色绑定记录、可选 Regex 预算、
串行世界书扫描及 Worker 重复套用文件 JSON 配额而读取失败。原有 16 MiB / 4096 条
快照与 20 秒动作期限不足；某些错误把字符串长度误称为 MiB。修复需要同时覆盖首次
读取和应用前后复用的 capture，不能丢失归属证据、真实冲突或未知提交结果。

## [S2] Design

### [S2.1] 当前目标解码与完整发现

settings 响应保持原 API 和原生 JSON 解析；移除把整份 settings 当作快照的字节限制，
移除全局 charLore 行数限制，并剥离未消费的容器字段。只严格验证当前 avatar 对应的
记录，附加绑定最多 1024 本；重复当前记录、非法当前绑定、内存与持久状态不一致仍失败。
世界书名称枚举上限提高到 16384，含控制记录的候选书提高到 1024，控制记录总数提高到
16384。普通词条不占控制预算。名称索引只校验有界字符串数组，保留全部名称用于
前缀候选发现和新建碰撞检查；无关非法寻址名称或重复项不阻断当前目标。当前主书、
前缀候选与 owner 实际读／写目标仍校验可寻址、索引唯一性和原有存在性。
归属读取只请求保留 `DaoYuan Workshop · ` 前缀的候选，候选读取失败、非法外层结构
和损坏控制证据保持原失败／歧义语义；名称不授予 ownership，绑定与历史控制凭据仍须验证。
去掉前缀的旧安装不会自动发现、迁移或删除，安装、更新或卸载前须恢复前缀及原绑定。
旧缓存 Controller 可能保留旧扫描范围，不删除历史 reader，也不声称旧字节已原子替换。

归属发现采用最多 4 个并发读取，保留输入顺序和原有完整性判断；不启动无界 Promise.all，
不新增调度框架、跨次缓存、分页协议或失败跳过。设置/角色/世界书请求继续复用现有 read scope。

### [S2.2] 统一 Tavern 容量与版本边界

在既有共享 Tavern protocol 中声明读取专用容量：快照 64 MiB、组合记录 16384、
单段观察文本 4194304 UTF-16 代码单元、每组关键词/trimStrings 1024、每项 16384
代码单元。名称与身份长度保持原值。观察值校验、capture、传输和 Worker 使用同一事实源。
必要的角色内容超过限额仍整体拒绝；禁用条目也属于真实观察值，保留完整内容和一致性检查。

host 和 snapshot writer 升为 Envelope v5，data 字段语义不变；保留 host v1-v4、
snapshot raw v1 和 Envelope v2-v4 reader。增加读取上限不解释或改写历史 bytes。
旧页面在 v5 host 握手时失败关闭；先部署 Workshop reader 再发布 Scripts writer，
回滚不得撤掉已发行版本的 reader。frame command/apply-plan 与 Tavern durable ledger
的版本、包容量、artifact 预算和写入语义保持。仅放宽观察值与本次读取路径的配额，
不顺带放大 Registry、发布物、持久控制记录或上传文件的容量。

### [S2.3] 必需内容优先与可选覆盖

主世界书、受管世界书和角色 Regex 构成必需快照；先证明其组合数量和编码字节在限额内。
全局 Regex 只要求 extensionSettings 与全局数组，当前预设只要求其实际能力与数组；
执行环境只校验 enable／allow 所需字段，有活动预设时才校验其授权容器及当前 API 名单。
各自目标异常沿既有 coverage 表达未知，不让无关字段异常牵连其它有效范围。
全局、预设 Regex 按 global 后 preset 的固定顺序，仅在整个作用域能装入
剩余数量和实际 canonical Envelope 字节预算时纳入，否则省略该整个作用域并设对应
coverage=false。不截断集合，不伪称完整，不用可选数据阻断合法必需内容。
预览与应用前后 capture 使用同一逻辑，read-set/CAS 记录与实际发出的覆盖保持一致。
复用现有 coverage 的未知状态与错误通道，不新增预算服务或新的恢复状态机。

### [S2.4] Worker 投影与期限

跨 realm 的未知快照仍由既有 canonical/Zod codec 验证形状、总字节和组合记录数。
已验证 Tavern 快照直接生成本地领域投影，不再 stringify 后套用角色卡文件的
200000 节点/16 MiB 解析器。资源用量保留真实传输字节与集合计数；仅文件输入记录
任意 JSON 的深度、节点及最大字符串统计，不填虚假指标或另写遍历器。
直接接受 unknown 的便利入口也必须完成相同边界验证，不能借 typed 入口绕开限额。

单次宿主读取与前端 capture/prepare/apply/cancel 操作等待期限统一为 30 秒，
共用一个常量，不按操作分别配置。收到 apply 进度后的等待与终态确认保持原行为。
保留既有取消、会话无效化和 apply 超时后未知提交结果语义，不自动重试写入。
超限文本提示使用准确的 UTF-16 长度单位；现有字段诊断、内容隐私和操作错误映射保持。

### [S2.5] 验证与复杂度

测试真实 owner+adapter、controller、codec 和 Worker 投影边界，覆盖大 settings/全局绑定、
完整并发发现、超过旧阈值的有效快照、可选作用域数量/字节降级、必要内容超限、历史版本、
慢读取和 apply 未知结果。保持角色漂移、归属歧义、持久写入确认及原文件配额回归。
先确认失败再实现；完成定向检查、pnpm check、双平台构建后独立审查。
审查分别报告规格、正确性、仓库一致性，以及新增复杂度是否有实际用途。

## [S3] Out of Scope

- 不改 Tavern 服务端或扩展数据，不清理 SoulLink 归档，不跳过不可读归属证据。
- 不增加新包、依赖、通用 JSON 解析器、协商协议、持久缓存或后台任务。
- 不改变角色卡文件上传、authoring、Registry、发布物或持久 ledger 的资源配额。
- 不发布 CDN、部署、push、合并或删除工作区。

## Tasks

- [x] T1: 收窄 settings 解码并并发完成归属发现 — acceptance: 无关归档/其他角色不阻断当前绑定；大名称集合和并发扫描完整且失败不被吞掉 (covers: S2.1)
- [x] T2: 建立读取容量与 v5 兼容边界 — acceptance: 新容量可编码/解码，历史版本可读，未知版本拒绝，持久写入预算不被连带扩大 (covers: S2.2)
- [x] T3: 统一必需/可选快照预算 — acceptance: 可选数量或文本过大仅使该 scope coverage=false，必需内容超限仍拒绝，前后 capture 与 CAS 一致 (covers: S2.3; depends: T2)
- [x] T4: 对齐 Worker 入口、期限与诊断 — acceptance: 合法大快照可投影，原文件限额保留，慢读取成功窗口扩大且 apply 超时仍未知，文本单位准确 (covers: S2.4; depends: T2)
- [x] T5: 完成集成验证与独立复杂度审查 — acceptance: 记录 fresh 检查结果，修复 critical，四项审查通过并整理交付报告 (covers: S2.5; depends: T1,T2,T3,T4)
