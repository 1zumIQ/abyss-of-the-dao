# 下载量、下载签发与 Registry 解码 CPU 修复报告

本轮已在 savedcloud 的独立分支 `codex/download-cpu-20261008` 完成有限重构，基于新核实的 `dev-cf` `79de0c61059fb13478ff51f443b90844c4bc5d4f`。没有使用 Mac、推送分支、创建 PR 或部署。最终提交与完整门禁结果见交付记录。

2,000 包、每包两个版本的合成样本中，最新完整复测的冷快照读取 CPU P50 从 3,876.641 降至 2,050.292 ms，下载量缓存命中从 24.884 降至 12.546 ms。独立的高迭代签发成对测量从 2.151 降至 1.482 ms（31.09%）。鉴权、DPoP、签名、撤回、完整性和 15 秒 authority 一致性预算保持有效。这些是本地性能证据，尚未证明线上 CPU 或账单节省。

## 数据范围与基准方法

- 基线来自修改前的最新 `dev-cf`。基线 JSON 生成于 2026-10-07 16:39:14 UTC；第一次完整复测为 2026-10-07 16:50:55.991–16:52:54.737 UTC，保留在 `download-cpu-final-repeat1.json`；最新完整复测的进程时间为 `2026-10-07T18:07:59.704Z`–`2026-10-07T18:10:03.743Z`（UTC；新加坡时间加 8 小时）。
- Node 24.15.0、Linux x64、4 个可用 CPU。每阶段预热 3 次，然后测量 9 个批次，每批次操作次数记录在 JSON。CPU 使用 `process.cpuUsage()` 的 user+system 微秒差值换算为每操作毫秒，wall time 单独记录。
- 两种规模：100 包/200 releases/184,195 index bytes/14,789 ranking bytes；2,000 包/4,000 releases/3,678,295 index bytes/292,189 ranking bytes。真实领域 schema、canonical/hash/Ed25519 验证、CF Cache API adapter 和 aws4fetch R2 签名；current、对象、计数和 private fact 使用合成内存边界。没有远程压测或真实业务数据。
- `reader-cold` 表示同一已预热进程中重建 reader、无已验证快照缓存，不代表新 Worker isolate 启动。热读复用现有 reader，仍每次读 current。缓存命中阶段包括真实 `Response.json()`、CF adapter 和服务投影；miss 阶段包括权威投影与后台回填，但 authority I/O 是内存 fixture。
- P50 是九样本中位数；P95 是九样本的经验最大值。各阶段包含重叠工作，不能加总成一个请求 CPU。结果包括进程内异步 crypto、GC/JIT，不能换算成 Workers 的实际计费 CPU。
- 每规模基线/最终的计数器一致：current reads 885、index reads 13、cache gets 94、cache puts 93。改善没有来自减少 current 重读或计数写入。
- 基线脚本在测量前导入 private fact schema；最终脚本改为同值、带领域类型的内存 fixture，以避免无关数据库依赖进入 profiling 工具。测量阶段与输入保持一致，但进程初始化、JIT/GC 与 heap 条件并非完全相同；未改 primitive 的变化不能当作优化收益。
- 基线 JSON 未自带 Git SHA、provider、harness hash 或运行起止时间；其生成时间来自保存文件的 UTC mtime，分支与执行命令来自本轮操作记录。不能仅凭该 JSON 完整恢复基线执行环境。最终 JSON 已记录实际时间区间和 provider，当前可复现脚本随补丁交付。

## 基准前后

下表均为 CPU 毫秒/操作。下降比例根据未四舍五入的 P50 计算。

| 阶段 | 100 包 P50 前 → 后 | 2,000 包 P50 前 → 后 | 2,000 包 P50 变化 | 2,000 包 P95 前 → 后 |
|---|---:|---:|---:|---:|
| Descriptor canonical decode，独立 primitive | 0.806 → 1.138 | 0.753 → 0.696 | 下降 7.60%，实现未改 | 22.345 → 1.418 |
| Descriptor Ed25519 验证，独立 primitive | 1.445 → 1.646 | 1.673 → 1.478 | 下降 11.65%，实现未改 | 7.672 → 2.162 |
| Index JSON.parse | 0.577 → 0.691 | 12.510 → 13.721 | 增加 9.69%，实现未改 | 16.771 → 16.449 |
| Index canonical JSON，独立 primitive | 16.184 → 18.718 | 416.450 → 455.866 | 增加 9.46%，实现未改 | 483.071 → 625.174 |
| Index schema decode，含 lossless canonical wrapper | 145.520 → 53.899 | 3054.341 → 1362.101 | 下降 55.40% | 3758.005 → 1559.680 |
| Index 完整原始字节/完整性验证 | 169.320 → 114.654 | 3933.998 → 2015.408 | 下降 48.77% | 4104.315 → 2276.278 |
| 冷快照读取，无 reader 缓存 | 169.755 → 91.702 | 3876.641 → 2050.292 | 下降 47.11% | 4550.731 → 3120.169 |
| 热快照读取，每次重读 current | 0.791 → 0.007 | 0.728 → 0.009 | 下降 98.82% | 1.366 → 0.063 |
| Ranking JSON.parse | 0.025 → 0.039 | 1.031 → 1.041 | 增加 0.96%，实现未改 | 1.300 → 1.477 |
| Ranking 通用 JSON walk，独立旧 primitive | 0.512 → 0.397 | 4.813 → 5.451 | 增加 13.26%，实现未改 | 6.471 → 10.560 |
| Ranking codec decode，独立旧 primitive | 1.118 → 0.757 | 16.052 → 19.266 | 增加 20.02%，实现未改 | 21.967 → 41.207 |
| 下载量缓存命中，选择 60 包 | 2.620 → 0.806 | 24.884 → 12.546 | 下降 49.58% | 26.571 → 13.992 |
| 下载量未命中、投影并回填 | 2.837 → 1.254 | 24.323 → 13.681 | 下降 43.75% | 26.615 → 16.125 |
| Artifact admission，热 reader | 1.325 → 0.545 | 1.783 → 0.951 | 下降 46.64% | 2.203 → 1.358 |
| R2 签名本身 | 1.499 → 0.453 | 0.267 → 0.379 | 增加 41.73%，实现未改 | 0.438 → 0.752 |
| 下载 capability 签发完整服务流程 | 3.586 → 1.257 | 2.295 → 2.386 | 增加 3.98% | 2.777 → 6.228 |

尾部与小阶段存在明显波动：第一次完整复测的 100 包完整 Index 验证 P95 201.991 → 398.755 ms；最新复测的 100 包冷 reader P95 350.208 → 699.135 ms。2,000 包整体签发的第一次 P50 2.295 → 1.429 ms，而最新 P50 2.295 → 2.386 ms、P95 2.777 → 6.228 ms。不能声称全场景签发固定下降 37.75%，也不能声称所有分位改善。未修改的 signer/crypto/canonical primitive 的变化不是代码优化收益。GC/JIT 或阶段残留只是可能原因，这两次完整测量不足以证明具体成因。

为确认签发链路，新增可复用 `--artifact-only` 模式。相同 SHA256 的脚本分别复制到未改运行时代码的 detached `3235e52` 和修复 checkout，顺序隔离运行；两个规模各只测 admission、signer 和 service issue。每阶段先 3 批 × 500 次预热，再 9 批 × 500 次计时，CPU 与 wall 均换算到每次。该模式没有改动运行时代码或安全逻辑，不能与完整模式的单次 warmup/25 次小批数据混为同一实验。

| 隔离签发成对阶段 | 100 包 CPU P50 前 → 后 | 2,000 包 CPU P50 前 → 后 | 2,000 包下降 | 2,000 包 P95 前 → 后 |
|---|---:|---:|---:|---:|
| Admission，每次重读 current | 1.643 → 0.608 | 1.981 → 0.877 | 55.73% | 2.461 → 0.913 |
| R2 signer，本身未修改 | 0.304 → 0.341 | 0.241 → 0.244 | 增加 1.16%，不归因于实现 | 0.282 → 0.519 |
| Service issue，包含计数成功与响应校验 | 2.068 → 1.269 | 2.151 → 1.482 | 31.09% | 2.459 → 1.616 |

这组成对实验支持该条件下签发 P50 约下降 31%，且 signer 本身近似不变（增加约 1.16%）；它不推翻完整模式的波动结果，也不证明线上请求、冷启动或 P99 已改善。当前复现脚本与两个成对 JSON、实际命令/时间/harness SHA256 随证据交付。

## 根因与已完成改动

| 领域 | 根因证据 | 本轮实现 | 收益与置信度 | 成本与复杂度 | 安全、一致性与兼容边界 | 验证 |
|---|---|---|---|---|---|---|
| Index 历史版本解码 | 当前 V3 进入 `union(V1,V2,V3)`，每个 lossless wrapper 在选择前 canonicalize 全 Index；错误版本还生成整棵 schema 错误。2,000 包 decode 3,054 ms | 一个 lossless wrapper 内用 `schemaVersion` discriminated union 选择原 V1/V2/V3 object schemas；decoder/identify 共用同一 owning schema | 最新 Decode P50 -55.40%，冷 reader -47.11%；第一次为 -58.55%/-53.11%；对这组大样本根因有较高置信度 | 一处内部 schema，无新增依赖、协议或缓存 | 历史 reader、strict unknown fields、superRefine、原始字节 canonical、重复键、fatal UTF-8、hash/length、签名均保留；未知 future version 仍失败 | 历史 V1/V2、当前 V3 原 bytes round trip；现有负面协议、预算和 hash-chain 测试 |
| 已验证快照的重复 descriptor 解码 | 原缓存命中前仍 canonical/JSON/schema/hash 解码约 0.7–0.8 ms | 现有有界 LRU 条目保存已验证 descriptor 的防御字节副本；每次新读 current 后，仅精确字节相同才复用 fully verified snapshot，并检查 createdAt | 热 reader 约 -98.8%；不包含 private current 的真实 I/O | 复用现有 Map、LRU、singleflight，未新增 cache 层 | 不缓存 mutable current 读取；未精确匹配任一已验证 LRU 条目的 bytes 必须完整校验，读取/校验失败不回退旧 snapshot；合法 current 切回仍在 LRU 的已验证 descriptor 也可命中。2 条目、32 MiB Index canonical budget 保持，descriptor 额外空间受原协议字节上限和条目数约束。该 budget 不是 JS heap 上限 | 暖缓存后 generation/index/signature 篡改、provider buffer 变更、恶意重复键、读失败/恢复；并发与失败 singleflight、LRU 既有用例 |
| 下载量 cache hit/miss | CF adapter 的通用 z.json walk，codec 的 persisted parse 与无迁移 current parse，投影后 encode 重复遍历全量 ranking | Cache API adapter 返回 unknown，所属 V1 envelope schema 单遍校验；projectSnapshot 使用现有 codec writer 生成并验证 envelope，再供 singleflight 和后台 cache.set 复用；provider 只 JSON 序列化 | 最新 Hit -49.58%，miss+fill -43.75%；第一次为 -59.30%/-49.69%；真实 authority/network 未计入 | 复用现有 cache/singleflight/codec；无新内存 ranking cache，无 key/TTL/Redis 格式变更 | 每次先读 current；key 仍含 environment+index identity；排序、计数一致性、future/invalid schema、过期和 mismatch→authority；15 秒预算、4 秒 headroom、最多 11 秒共享缓存保持 | 内部不一致 cache、identity 切换、future timestamp、10,999/11,000/15,000 ms 边界、并发 miss、cache I/O 失败；writer 与 HTTP 回归 |
| 下载 capability 组装 | 服务已用 current data schema 校验，再 encode/decode 回环；重复 current 读取也消耗热态 CPU | 服务直接返回已校验 data；版本化 HTTP writer 保留。受上项 reader 改善共同影响 | 隔离成对 P50 -31.09%；完整模式第一次 -37.75%、最新增加 3.98%，没有固定全场景收益结论；收益也包含 reader/admission 改善 | 删除多余回环，不增加抽象 | Cookie/DPoP/replay/limiter 顺序、current freshness/yank/withdraw、私有 fact hash/length/mediaType、精确 GET R2 pathname、300 秒 TTL、计数成功前不返回 capability 均保留 | 现有 GET/HEAD/匿名/DPoP/撤回/过期/私有隔离/计数失败用例；真实合成 aws4fetch 签名基准 |
| Benchmark 和导入边界 | 需要可重复地逐阶段测量真实 owning 实现 | 非部署 tooling harness；使用已有 #provider 条件导出，命令显式 Cloudflare；仅登记实际跨边界的两个现有 Registry 叶入口 | 可重复证据；不是 runtime 优化收益 | 一个脚本（默认完整模式与高迭代 artifact-only）、一个 pnpm 命令、两项 exact entry，无 facade/barrel | 不读取真实密码/token/密钥或 Workers vars/env；所有签名材料为内存生成的 synthetic fixture | focused lint；完整模块图；同规模字节/操作计数一致 |
| 完整门禁中的 client 初始化同步 | 监控测试在 imports settled 后立即取 client；生产 Promise 的 finally 可能继续重试初始化，导入完成不是 client 就绪契约 | 仅在 delayed opt-in 测试加一条 `vi.waitFor(() => expect(getClient()).toBeDefined())`，再执行原有发送/flush 检查；不改运行时代码 | 仅验证同步修正，不归入 CPU 收益；不能据此认定所有原失败成因 | 一条测试等待断言，无公共 helper 或新抽象 | 原 opt-out client undefined、事件数量断言完整保留；不 mock 成功、不触发新的 opt-in/load、不移除断言、不修改 waitFor 默认时限或测试整体时限；实际不能初始化时仍失败 | 独立审查源码与 Vitest import-settled 实现；组合两文件连续两次各 20/20，通过 focused lint；完整门禁最终记录另附 |

## CDN 与其余候选方向

本轮优先消除重复计算；完整优化方向、原始 Cloudflare 热点排行及数据限制另见 2026-10-07 Cloudflare CPU 调查报告。此表区分本轮完成项和后续候选。

| 方向 | 本轮状态/建议 | 理由与边界 | 后续验证 |
|---|---|---|---|
| 公开下载量响应 CDN | 现有公共响应与 Runtime Cache 已保留；本轮优化其解码成本，没有加新层 | 需要 environment/index identity 与查询参数组成正确 key，保持 15 秒 authority budget；不能只提高 TTL 来掩盖 CPU | Preview 部署后比较路由 CPU、Cache API/CDN hit、authority age、撤回传播和多 POP；配对版本/流量窗口 |
| 公开 immutable Registry object CDN | 复用现有 content-hash 地址与 provider cache policy | CDN 可节省对象传输/子请求；首次接收仍必须验证 bytes/hash/schema，不能相信 CDN 就跳过完整性 | 对照同字节内容、cold cache 和 warm isolate，保留错误 hash/长度/UTF-8 的拒绝测试 |
| 私有文件直达下载 | 已通过 R2 GET presigned URL 直达，继续复用 | 文件传输已不经 Worker；不能将私有/付费/草稿 artifact 变为公开 CDN object。签发仍需要授权、DPoP、current admission 和 private ledger 一致性 | 精确 pathname、期限、撤回后拒绝新签发、授权变化、计数失败、HEAD 无 URL/count |
| 缓存签名 URL 或长期缓存 private admission | 不建议 | 会扩大 capability 共享/私有隔离风险，可能弱化撤回、授权和时效；signer P50 仅约 0.3 ms，没有值得承担该复杂度的证据 | 若未来重新考虑，先证明 issuer/consumer/security scope 与撤回窗口；本轮没有实施 |
| 缓存 Ed25519 importKey / 自研 crypto / 去掉重复键与 canonical 检查 | 不实施 | 真实签名验证约 1.5 ms，远小于冷 Index 的遍历；现有 warm verified snapshot 已跳过重复验签。维护原 crypto 与完整性边界更合适 | 新 isolate 的 crypto-only profile，明确保留域/key/签名覆盖字段；不能用未经验证的输入建立 cache |
| 把所有业务 decode 改为共享 fast codec | 不实施 | 本轮根因局限于 Index 版本选择和单一无迁移 ranking cache；其他历史 migration/transform 可能不幂等，不能泛化删除复验 | 每条 JSON lineage 独立证明 producer/storage/consumer 与历史可达性 |
| 添加多层 snapshot/ranking cache 或 query memo | 不实施 | 现有 LRU/Cache API 已足够；admission query 投影测量不足 1 ms（2,000 包），不支持扩大缓存状态 | 规模与 heap/eviction 基准，证实新增复杂度会取得有意义净收益后再讨论 |
| DB/Redis 批量读取、分页、客户端合并请求与轮询退避 | 后续候选，未改 | 当前基准隔离 I/O，不能宣称已定位线上 DB/Redis/重试开销；可继续复用已有 60 包批量接口，保持授权与 rate limit | 脱敏 route/stage CPU+subrequest 元数据，不采集业务正文或 token；观察单 request/consumer 请求量和 retry 分布 |
| 冷启动 bundle / 高频新 isolate | 后续候选，未改 | 本基准未测新 isolate。需区别 imports/initialization 与 Registry bytes 验证 | 官方 CPU profiler与实际 workerd/Preview isolate，配对相同 bundle/版本；不能以 Node reader-cold 代替 startup |
| 正常 descriptor 续签但 Index 不变时的复用 | 后续候选，未改；优先评估现有 LRU，避免新缓存层 | 源码现有 key 为完整 descriptor canonical JSON；本轮仅 exact bytes 相同才走快路径。签名、时间或 generation 合法刷新但 Index 相同时仍有再次解码机会。发生频率和收益尚未测量，不能套用冷 reader 降幅 | 先统计脱敏的正常 pointer 切换频率与同 Index 比例；仍完整验证新 descriptor/签名，检查域、来源、所有 immutable 引用及 hash/长度一致，使用新的时效元数据；覆盖 key rotation、撤回、引用变化、预算/eviction 与失败恢复，再评估复用已验证 Index |
| Workflow `exceededCpu` | 独立候选，本轮排除 | 属于不同事件类型/执行边界，不能混到下载 HTTP CPU 或套用本轮节省百分比 | 分 step CPU、输入规模、重试与 termination，单独调查/实现/审查 |

## 正确性、安全与独立审查

修改前后均保留发布过的协议版本与所有存储形状，没有数据库 migration、Redis/Lua、root key、授权或签名算法变更。新 benchmark 不获取真实业务内容、secret、session/token 或 Workers 配置。

Trust root 的现有生命周期是 provider factory 一次加载、reader 防御复制 key bytes，业务没有原地修改内部 key map 的接口；配置更新需重建 runtime/reader。旧实现原本也在 fully verified LRU 命中时直接返回、不重新验签。本轮不增加动态信任根撤销能力，也不取消任何已有信任检查。

独立 GPT-6.1-Sol xhigh 审查沿 HTTP→鉴权/DPoP→admission/current→private fact→signer/count/writer，以及 schema/canonical/hash/bytes/cache/LRU/singleflight 全链检查。审查发现的 P2（业务手写 cache envelope）已修复：现有 codec writer 前移到 projection，并复用已验证 envelope。复查没有未解决的安全、正确性或复杂度 findings；独立重算基准 P50/P95、规模、操作数均一致。完整门禁证据仍需与代码审查结论分别评估。

## 门禁与发布限制

针对性 8 文件 121 测试 exit 0，writer 补充回归 12 测试 exit 0，focused lint exit 0；修正 profiling fixture 的历史联合类型与测试 TypedArray 类型后，Workshop 四套 TypeScript 项目和工具 focused lint 均 exit 0。初次并行 check 的 graph hook 超时已在串行同任务中通过；该次串行的 Workshop 616 文件/5,396 测试全部通过，但最后因 fixture 类型错误 exit 2。类型问题已修复。

2026-10-07 18:49:30–19:31:14 UTC 的完整 `pnpm check` exit 1：57 个任务中 56 成功，Workshop 单元 614 文件/5,394 测试通过、2 文件/2 测试失败。失败为未改动的 `loader.test.ts:119` 延迟 opt-in 后 client 未初始化，以及 `ConsumerReleaseShowcase.test.tsx:308` 异步 README heading 未就绪。两文件一起隔离复跑仍有 loader 一项失败；随后逐文件复跑 loader 7/7 与 Showcase 13/13 均 exit 0，未改断言或时限。未改运行时代码的 detached `3235e52` 上 loader 7/7 也通过。代码审查未发现与本轮 server CPU 改动的实际调用关系，但上述结果不能证明失败的具体成因，也不能把单项复跑改写为根命令通过。最终根命令与本地 pre-commit 状态均以 `download-cpu-gates-final.json` 的实际退出记录为准。

首次正常提交钩子于 19:36:37–20:16:56 UTC 完整执行并 exit 1；上述两个客户端文件这次均通过，但 creator install 的 tsx IPC socket 和 artifact workerd 的 localhost 监听返回 `EPERM`，后者同时引发 30 秒 hook/test timeout。实际汇总为 614 文件通过、2 文件失败，5,392 测试通过、1 测试失败、3 测试跳过。该调用未提供本地运行时套件所需网络权限。20:19:56–20:20:08 UTC 原样带所需权限隔离复核，两文件/4 测试 exit 0，无代码、断言或时限变更。首次失败和权限修正后的完整钩子退出均保留，不能用单项恢复替代完整检查。

权限修正后的第二次完整钩子于 20:22:57–21:01:41 UTC 最终 exit 1：56/57 任务成功，Workshop 615 文件/5,395 测试通过，同一 delayed opt-in 测试失败。该文件执行时仍为原始测试；后续测试同步修正不能追溯改变此失败结果。

按新增根因要求停止无变化的全仓重跑，在未修改 tracked 文件的 detached `3235e52` 基线上，仅组合执行 loader 与 Showcase 两个原始文件。21:05:12–21:05:53 UTC 三次结果分别 exit 1/0/0：第一次同一 `loader.test.ts:119` 的 `undefined.flush` 失败、19/20 通过，后两次各 20/20 通过。这直接证明该失败在 CPU 改动之前已存在，但基线复现本身不能区分生产 bug 与测试同步错误。精确记录为 `download-cpu-pristine-client-pairs.json`。

独立审查确认应用的 Promise/finally 重试链与 Vitest imports-settled 契约不同，支持只在该测试等待真实 `getClient()` 已定义，再继续原断言。新增一条默认 `vi.waitFor` 等待断言，没有修改生产 loader/bootstrap/privacy 源码、移除或放宽原断言、修改默认等待时限或整体时限。20:57:41–20:58:20 UTC，两文件连续两次组合复核均 20/20 exit 0、focused lint exit 0。该有限验证修正单独记录，不进入性能收益估算；不能据此归因此前所有异步失败。最终源码需由正常完整钩子与原根命令确认。

为进一步区别同步错误与实际初始化失败，在修复 worktree 添加临时仅布尔探针，共固定五次聚焦运行，保留全部结果。21:10:20–21:12:47 UTC 五次均为两文件/20 测试 exit 0；第 3、5 次直接记录 imports settled 返回时 `getClient()` 为空，随后在没有再次写 consent 或调用 load 的情况下，原默认 waitFor 观察到真实 client 就绪，原发送/flush 后 delivered 恰为 1；五次 opt-out 的 client 均为空。真实 SDK、bootstrap 和原 transport fixture 保持不变。该观测支持此 delayed opt-in 失败的测试同步根因，没有发现该次生产初始化持续失败。它不证明此前 README 或其他超时的成因。探针全部还原，最终代码只保留一条等待断言；生产 loader/bootstrap/privacy 相对基线无 diff。证据为 `download-cpu-readiness-root-cause.json`。

真实 Cookie 验收 12/12 exit 0；初次真实 DPoP/Runtime 在其他检查运行时分别出现 4/1 个 WebKit 30 秒总时限失败。保持所有断言和时限原样，停止其他重任务后隔离复跑，DPoP 34/34、Runtime 40/40 均 exit 0，无 WebKit skip。该结果解除这两个复跑门禁，但不能单凭复跑证明首次超时的具体根因。

浏览器使用云环境中实际启动验证过的 Chromium 与 WebKit。系统 host dependency 检测未识别从既有 apt 缓存隔离提取的动态库，因此只跳过该静态 host 校验；没有跳过浏览器、测试项目、断言或提高时限。公开页面套件保留原有 13 个项目条件 skip、实际 7 项通过；全仓 Wiki 单元套件保留原有 5 文件/34 测试 skip（含外部 provider），没有对生产 Redis/数据库补做写入测试。本地模拟浏览器、受控 Tavern/Tauri fixture 与生产模式服务器均不代表物理设备或线上生产 QA。Vercel 构建按正常 Turbo 缓存规则全部命中，并非强制重新编译；Cloudflare 构建与真实本地 Worker 验收均实际完成。

| 门禁 | 最终退出码 | 覆盖/限制 |
|---|---:|---|
| `pnpm verify:local` | 1 | 首项 production 依赖审计阻断；其余步骤随后逐项独立执行 |
| `pnpm check` | 0 | 根因修正后原始完整命令实际退出 0；先前失败记录全部保留 |
| Cookie / DPoP / Workshop runtime | 0 / 0 / 0 | 12 / 34 / 40 实际测试通过，含 WebKit |
| DB check / rebaseline contract / current lineage | 0 / 0 / 0 | 本地 schema/谱系契约，没有远程 migration |
| Resolver WASM / navigation | 0 / 0 | Rust/WASM 验证与本地浏览器导航 |
| Cloudflare build / 本地 CF preview | 0 / 0 | `pnpm build`；真实本地 Worker 9 项通过，合成签名 Registry |
| Vercel build | 0 | 正常缓存命中；没有部署 |
| Wiki route boundaries / Workshop build budgets | 0 / 0 | 对构建输出执行既有检查 |
| HTTP semantics / 本地 public production | 0 / 0 | 合成 HTTP fixture；页面 7 项通过、13 项按项目条件跳过 |
| Git diff whitespace / 本地 pre-commit | 0 / 见精确交付记录 | 同步修正正常 hook 已退出 0；CPU 独立提交 hook 结果单独记录，没有 pre-push 或推送 |


`pnpm verify:local` exit 1，在首项 `audit:prod` 停止。当前锁定依赖未随本轮改变，已有 advisory 的阻塞如下；不能将代码审查通过或性能下降当作生产可发布证明。

| 依赖 | 当前 audit 版本 | 等级 | 修复范围（advisory） | 官方证据 |
|---|---:|---|---|---|
| source-map-js | 1.2.1 | High | ≥1.2.2 | [GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) |
| proxy-addr | 2.0.7 | Critical | ≥2.0.8 | [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h) |
| sharp | 0.35.4 | High | ≥0.35.5 | [GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) |

以上是 package-level 审计结果，不证明对应漏洞已暴露在下载路由。audit 汇总含 2 moderate、3 high（其中 1 ignored）、1 critical；本轮未扩大为依赖升级或修改 ignore 策略。应由现有生产门禁任务或独立依赖修复处理，完成后再重新执行整条发布门禁。

## 证据与复现

交付内容：修改前 `download-cpu-baseline.json`、两次完整复测 `download-cpu-final-repeat1.json`/`download-cpu-final.json`、高迭代成对 `download-cpu-artifact-baseline.json`/`download-cpu-artifact-after.json` 与命令/SHA256 记录、最终门禁 JSON、修复 patch、本报告，以及原 Cloudflare CPU 调查报告和脱敏 evidence JSON。云端绝对路径是执行证据，不等同于 Mac 上的附件；用户文件交付需通过实际成功的附件/Library 保存结果确认。

在完成仓库依赖安装的云端 checkout 运行：

```sh
pnpm --filter @daoyuan/workshop profile:registry-download-cpu
pnpm --filter @daoyuan/workshop profile:registry-download-cpu --artifact-only
```

该命令只生成 synthetic fixture 并输出阶段 JSON，阶段进度写 stderr。只运行一个 benchmark 进程，避免与 build/test 并行。应保留原始 samples、host/provider/规模参数和所有失败/波动结果。改变指针、invalid bytes、cache 错误的正确性由测试证明，不用远程负载压测。

参考平台说明：[Workers CPU profiling](https://developers.cloudflare.com/workers/observability/dev-tools/cpu-usage/)、[Workers best practices](https://developers.cloudflare.com/workers/best-practices/workers-best-practices/)。实际 Preview/Production 收益必须在发布后按相同 Worker version、事件类型、窗口、采样率和 route 分布重新测量。

最终同步修正独立提交为 `0f05cf8062f913361483e273f595bc64ef7952cf`，只包含上述一行测试等待。其正常 pre-commit 于 `2026-10-07T21:16:00.642985+00:00`–`2026-10-07T21:53:44.792204+00:00` 完整退出 0；当时 CPU 修改仍在工作树，故该门禁覆盖的是组合工作树，不能称为只对未修改基线的检查。随后原始 `pnpm check` 于 `2026-10-07T21:55:56.833424+00:00`–`2026-10-07T21:55:58.094908+00:00` 实际退出 0。CPU 改动与报告在后一提交中独立记录；其正常 hook 和最终 HEAD 见精确交付记录。
