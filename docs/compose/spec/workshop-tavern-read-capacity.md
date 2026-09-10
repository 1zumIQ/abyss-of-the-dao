---
feature: workshop-tavern-read-capacity
status: in-progress
updated: 2026-09-11
branch: codex/tavern-read-capacity
---

# Workshop Tavern 读取容量与边界一致性

## Report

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
16384。普通词条不占控制预算。所有名称仍参与发现，非法名称、读取失败、非法外层结构
和损坏控制证据保持原失败/歧义语义；不将未知归属当作未安装。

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
全局、预设 Regex 继续独立读取，按 global 后 preset 的固定顺序，仅在整个作用域能装入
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

单次宿主读取期限提高到 30 秒；前端 capture/prepare 期限 120 秒、apply 期限 300 秒。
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

- [ ] T1: 收窄 settings 解码并并发完成归属发现 — acceptance: 无关归档/其他角色不阻断当前绑定；大名称集合和并发扫描完整且失败不被吞掉 (covers: S2.1)
- [ ] T2: 建立读取容量与 v5 兼容边界 — acceptance: 新容量可编码/解码，历史版本可读，未知版本拒绝，持久写入预算不被连带扩大 (covers: S2.2)
- [ ] T3: 统一必需/可选快照预算 — acceptance: 可选数量或文本过大仅使该 scope coverage=false，必需内容超限仍拒绝，前后 capture 与 CAS 一致 (covers: S2.3; depends: T2)
- [ ] T4: 对齐 Worker 入口、期限与诊断 — acceptance: 合法大快照可投影，原文件限额保留，慢读取成功窗口扩大且 apply 超时仍未知，文本单位准确 (covers: S2.4; depends: T2)
- [ ] T5: 完成集成验证与独立复杂度审查 — acceptance: 记录 fresh 检查结果，修复 critical，四项审查通过并整理交付报告 (covers: S2.5; depends: T1,T2,T3,T4)
