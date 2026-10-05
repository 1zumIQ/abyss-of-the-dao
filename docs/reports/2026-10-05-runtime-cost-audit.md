# Cloudflare / Upstash / Neon 运行成本审计

> 状态：本地实现、最终全量验收与独立审查完成；已获提交与串行集成授权，未部署，线上改善尚未观测。
> 日期：2026-10-05，时间均为 UTC。
> 工作分支：`codex/runtime-cost-optimization`。

## 基线与授权边界

复用已发布且 fresh 验收的环境版本
`6ac1bb27-ede2-4e8c-a64d-548213dc8d43~cecfgver_6ac3c3cfbf38819d99bbec32a2ee872f`。
本实例从 `bab8aa7933201ff6833fb793dceddfa41ceb588d` 创建独立工作分支。
审计开始时只读远端核验显示 `dev-cf` 为 `0122b4325df992ae16d755db242aea5204573167`；
[PR #6](https://github.com/1zumIQ/abyss-of-the-dao/pull/6) 当时为 open draft、未合并，
head 为上述 `bab8aa79`，包含 2 个环境配置提交、16 文件、+232/-10。
本次业务 diff 以 PR #6 head 为依赖基线，不含重做的环境配置。
父级随后确认 PR #6 已正常合并，merge SHA 为
`b911bd38bb5f322eb33cc1d69f2cbabc8edad1d3`，两个 Cloudflare 检查通过。
成本 PR 以含该配置的 `dev-cf` 为目标，合并仍等待 Wiki 的明确集成信号。

`pnpm` 11.6.0 管理 Node 24.15.0，Rust 1.92.0；未重装、未 source legacy activate、
未降低 TLS/host 检查。四个开发变量由环境自动注入，未打印其值。
审计及本地验收阶段的远端诊断仅使用已连接服务的只读操作，没有生产配置/数据库写入、部署或 grant。
用户随后授权提交、推送、草稿 PR、合并及部署。集成顺序为环境配置、Wiki、成本优化，
由父级协调；本分支等待明确 base 更新信号，沿 `dev-cf` Preview 集成，不自行晋升 `main-cf`。
旧暂停实例的未提交修改没有复制或覆盖；没有修改 Wiki 排名图片逻辑。
全量构建产生 Wiki modal manifest 与 catalog search 的生成文件差异，已在本实例独立备份，
不纳入本次业务补丁或提交。该备份属于本地辅助材料，不作为跨实例交付链接。

## 生产观测口径

先确认 Cloudflare 字段再查询：Workers Logs 的 `$workers.cpuTimeMs` 单位为毫秒，
`$workers.wallTimeMs` 独立记录等待在内的耗时；GraphQL
`AccountWorkersInvocationsAdaptiveSum.cpuTimeUs` 明确以微秒计。
补充 schema introspection 确认 `cpuTimeP50` / `cpuTimeP99` 也为微秒；均除以 1,000
转为毫秒。Workshop 原始 sum 为 20,927,559,013 us，即 20,927,559.013 ms，表中总量
四舍五入到整数。P99 直接使用整段窗口、按 scriptName 分组返回的服务分位数，
不由 sum/count 推算，也不平均路由、小时或采样分组的 P99。
下表 CPU 全部换算为毫秒，没有将 wall time 当 CPU。CPU 不含网络等待的定义见
[Cloudflare CPU time](https://developers.cloudflare.com/workers/platform/limits/#cpu-time)。

24 小时窗口为 2026-10-04 16:00 至 2026-10-05 16:00。
GraphQL 使用 adaptive dataset，不能视为完整发票计量。路由诊断仅查询一小时的
service/path/count/CPU/sample interval 聚合；不取业务正文、cookie、token 或 Workers vars。
路径身份被归一化，不把不同路径的 P95 再平均。

| Worker | 请求数 | CPU 总计 ms | CPU P50 ms | CPU P99 ms | Subrequests | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Workshop Production | 34,721 | 20,927,559 | 60.061 | 4,427.564 | 27,660 | 3 |
| Wiki Production | 59,305 | 2,992,616 | 16.550 | 329.221 | 31,108 | 0 |
| Check IP | 6,396 | 65,932 | 7.379 | 31.927 | 0 | 0 |
| Workshop Preview | 168 | 54,653 | — | 5,159.536 | — | — |
| Wiki Preview | 336 | 25,237 | — | — | — | — |

一小时路径窗口为 2026-10-05 15:12:51.749 至 16:12:51.749。
返回的 `sampleInterval` 为 1–10；配置 head sampling=1 不代表 analytics 没有 adaptive sampling。
采用服务返回的聚合 sum/count，没有再次乘采样率。以下仅用于热点排序，非账单或月度预测。
日志扫描器返回 rows_read=4,313,643、bytes_read=2,538,891,941，属于查询扫描量，
不是应用网络传输账单。
路径查询归一化后返回 52 组，合计 3,244 次 / 1,958,529 ms；同窗口事件类型查询
的 fetch 聚合为 3,268 次 / 1,967,126 ms。不同分组查询的有界路径覆盖与 adaptive
聚合不保证严格相等，本轮未独立还原 provider 内部加权算法或强行校准缺口。
因此路径表用于热点排序，不能作为完整 HTTP 请求账本或精确计费总量。

| 归一化路由 | 聚合请求数 | CPU 总计 ms | 单次最大 CPU ms | 样本间隔范围 |
| --- | ---: | ---: | ---: | --- |
| `/workshop/packages/:id` | 459 | 468,666 | 7,087 | 1–4 |
| `/workshop/api/registry/downloads/counts` | 845 | 290,691 | 5,031 | 1.0445 |
| `/workshop/packages/:id/releases/:id` | 280 | 252,520 | 6,142 | 1 |
| `/workshop/api/drafts/:id/assets/:id/preview/:path` | 607 | 249,350 | 1,011 | 1–2.125 |
| `/workshop/publishers/:id` | 157 | 178,329 | 5,463 | 1–4 |
| `/workshop/api/registry/packages/:id/downloads` | 196 | 169,476 | 6,046 | 1 |
| `/workshop/embed/packages/:id/releases/:id/entries/:id` | 75 | 69,757 | 6,155 | 1 |
| `/workshop/api/registry/packages/:id/releases/:id/artifact` | 82 | 66,512 | 5,491 | 1 |
| `/workshop/api/drafts/:id/entries/:id` | 126 | 52,800 | 857 | 1 |
| `/workshop/api/drafts/:id/editor` | 175 | 51,202 | 1,883 | 1 |
| `/workshop-static/registry/v1/current.json` | 61 | 1,013 | 53 | 1 |

同一小时再按 `$workers.eventType` 聚合，区分 HTTP 与后台事件：

| 事件类型 | 聚合次数 | CPU 总计 ms | 单次最大 CPU ms | 样本间隔 |
| --- | ---: | ---: | ---: | ---: |
| fetch | 3,268 | 1,967,126 | 7,087 | 1.0342 |
| workflow | 2 | 56,646 | 51,693 | 1 |
| queue | 4 | 12,334 | 12,063 | 1 |
| scheduled | 7 | 241 | 106 | 1 |

本窗口 HTTP 占返回 CPU 总量约 96.6%；51.693 秒的 service 峰值属于 Workflow，
不能作为下载或 embed 的单次 CPU。后台样本仅 2/4/7 次，不足以推断月度成本或具体
Workflow operation；仍需部署后按不含业务数据的 operation/step 标签确认。
代码中 publication 的 artifact 构建为独立 Workflow step，下载 HTTP 不做构建；
archive 使用 `store` / `level: 0`，因此不能凭峰值认定存在压缩瓶颈。
既有 Registry 等待使用 `step.sleep`，不消耗 CPU 忙等；本轮未削弱 hostile-reader 验证。

## 热点优先级与处理

1. **Registry 查询构造的全量投影：已优化。**
   `createPublicIndexQuery` 原先在每次精确查询前投影/校验所有目录项，并构造不需要的
   resolver candidates。现按需构造目录/targets，精确读取仅投影目标，目录仅投影返回页。
   Identity maps 仍一次建立；Index wire 解码、当前 availability 和响应 schema 保留。
   页面、下载统计、artifact admission 共用此查询，因此覆盖多个实际热点，未增加缓存实现。
2. **Embed 动态 SSR 与重复鉴权：已优化。**
   两个精确 embed 页面成为不读取内容/session 的一年 ISR 空外壳。
   Production 的精确 published preview/opening-directory GET/HEAD 读取现有验证后的公共内容，
   复用 Registry 的公共缓存 header、环境标签和事件 purge。浏览器不发送凭据，省去该公开
   读取中的 session/flag/consumer grant 访问。Preview/Development 继续原 Cookie/DPoP 鉴权。
   实际 vinext 会否决 middleware-eligible API 的共享缓存，因此同时调整静态精确 matcher，
   通过 Next 和 vinext 实际引擎及最终响应验证，没有框架补丁。
   页面则沿用已有 public Proxy 放行，使 zone 检查先于 ISR 命中；动态 entry 空壳显式
   force-static，符合已安装 Next 的运行时 ISR 约束，不添加复杂页面排除正则。
3. **统计与私有资产预览：仍需部署后分段确认。**
   下载量已有 authority 15 秒预算、最多 11 秒 CDN TTL；本次不扩大它以避免数据过期。
   私有草稿资产预览保持权限和 no-store，不能跨用户缓存。它的一小时 CPU 总量接近
   精确版本页，应在后续按安全的 operation 标签区分鉴权、数据库、素材处理后再改。
4. **下载 cold path：已减少查询投影，其余未冒进重构。**
   下载服务读取一次 current admission、核对 private artifact fact，再签发既有短期
   capability 并记录统计；HEAD preflight 不签发、不计数。没有在请求内生成整个下载包。
   仍有冷 Index 验签/解码和 private fact/signing/counting 成本，本地投影改善不能解释全部
   3–5 秒 CPU。没有按 URL 跨用户缓存签名能力，也未取消 current availability 检查。
5. **Neon 休眠：保留配置，未发现禁用休眠证据。**
   实际 Preview endpoint `suspend_timeout_seconds=0` 表示使用默认 300 秒，Production 为
   显式 300 秒；`-1` 才表示不休眠。依据为
   [Neon 官方 API 说明](https://github.com/neondatabase/ai-rules/blob/main/neon-api-projects.mdc)。
   初步检查把 0 误读为禁用休眠，已更正；不据此提出配置改动或节省金额。连接池/任务是否
   持续唤醒 compute 仍需实际活跃时间和 CU-hours，而不是一次 active 状态。

## 中间件、轮询与产品盘点

| 服务/产品 | 已取得的只读事实 | 判断或剩余缺口 |
| --- | --- | --- |
| Workers | 上述 CPU/请求/错误，Workshop 明显高于其它交付单元 | 月度 CPU 约 $20 为用户报告，未验证发票；billing usage 返回 Authentication error 10000 |
| R2 | 账号标准存储 9,212 objects，payload 11,194,654,373 bytes；infrequent=0 | 账号汇总，不能全部归到本项目；请求类别、下载带宽与账单未知 |
| KV | Workshop production access、preview access、share 三个 namespace | 未读 key/value；命令量和计费未知 |
| Queues | 16 个队列，含 prod/preview 的四类任务及 DLQ | provider retry_delay=0 不等于忙重试；代码主动使用 60 秒基础设施重试及 blocked-until 延迟；未取消息正文，未取得队列收费量 |
| Hyperdrive | 两个环境配置，query cache disabled，origin connection limit=60 | 不为节费盲开数据库查询缓存；会话/写读一致性需保持，连接量与计费未知 |
| D1 / Durable Objects | D1 一个与本项目无关的空库；DO namespace 列表为空 | 不把 inventory 空或无关当作账单为零 |
| Workflows / Cron | 现有 Queue 唤醒，Cron 补偿/续期；代码无变化/纯续期保留缓存 | 未取得完整独立产品用量、日志/Workflow 账单或其它 Cloudflare 产品账单 |
| Upstash Redis | PAYG，TLS，Singapore，预算上限 $20；月请求 324,162（read 233,790 / write 90,372），月度 billing 字段 $0.648，bandwidth 863,244,494 bytes | 这是工具返回的当月快照，非预测或最终发票。当前存储 47,757 bytes、峰值 195,895；过去小时 throughput 最大约 3.02/s，未发现高频洪泛证据 |
| Neon Production | 实际 endpoint min=max 0.25 CU，suspend timeout=300 秒 | 项目默认 timeout=0 不覆盖 endpoint 实值；项目 cpu_used_sec=0 不是消费账单，实际 CU-hours/金额未知 |
| Neon Preview | 实际 endpoint min=0.25/max=8 CU，suspend timeout=0（默认 300 秒） | 未发现禁用休眠；未改配置/执行 SQL，实际金额及持续活跃原因未知 |
| Better Stack | source 列表成功，仅见历史 Vercel integration；字段为空 | 只读聚合查询失败 CLUSTER_DOESNT_EXIST，不能给出日志存量/摄入费用；未申请新访问 |

公共查询没有 SQL fallback；删除其不需要的鉴权可减少 Redis/session 访问，但实际减少的
Redis/数据库操作次数要生产同负载观测，不能从总请求数推算。共享 SWR provider 的
`refreshInterval=0`；validation polling 为 1.5 秒起、上限 6 秒、连续 3 错误停止，
publication polling 仅瞬态阶段每 5 秒、结束停止且不重叠。没有看到无条件全局高频轮询。
这不能证明所有活跃作者 tab 都低成本；后续应以路由/操作计数验证并保留任务状态及时性。

## 公开性与隔离依据

生产公开 preview 只调用现有 `loadWorkshopModalEntry`：current signed snapshot freshness、
available package/release admission、ReleaseDocument hash/length/schema 验证及读取后 freshness
均保留。开局目录验证当前 source set、canonical bytes/hash/length。来源为已发布公共
Registry 及其公共内容对象，不涉及草稿/审核、private artifact fact、付费或个人状态读取。
没有把“匿名”扩展到私有 artifact 下载、密钥、创作、审核、管理或 mutation。

公共成功响应不设置 cookie，复用 `workshop-registry-public:v1:<environment>` 标签；
撤回/恢复和资料变化继续走已有 purge/retry。错误、禁用、缺失及非 Production 预览
使用 private no-store。页面保留 Proxy 的严格 zone=true 检查，ISR 命中不绕过 zone；
空壳 prerender 不读取运行时 zone binding，避免构建时未注入变量把页面永久生成成 404。
未知路径/额外后缀仍受 Proxy 门禁，
预览 handler 拒绝 query/noncanonical 输入和不支持的方法。没有读取客户端提供的用户身份。
Cookie/DPoP 下载验证、replay、limiter、preview 能力和统一 browser auth facade 均保留。

## 同负载本地比较

使用同一已解码的合成公共 Index，2,000 packages；每项预热 10 次，5 组各 100 请求，
取 `process.cpuUsage()` 中位数。精确读取一个 release，目录返回 60 项。无网络、无并发，
不包含 Index 验签/解码、I/O、Worker startup 或账单 CPU。

| 操作 | 基线 ms/request | 修改后 ms/request | 本地投影 CPU 降幅 |
| --- | ---: | ---: | ---: |
| exact release | 33.71465 | 0.30118 | 99.1% |
| consumer directory | 31.19562 | 8.01163 | 74.3% |

基准脚本：`apps/workshop/tooling/http/registry-query-cost.bench.ts`。
复现当前版本：`pnpm --filter @daoyuan/workshop exec node --conditions=react-server --import tsx tooling/http/registry-query-cost.bench.ts`。
前后输入、500 个计量请求和 provider 数据访问数（均为 0）相同；没有用 wall time
代替 CPU。公开 preview 在本地 handler 测试验证 authorize 调用为 0，Preview 仍调用原鉴权。
初次重测为 0.19825 / 7.73044 ms；表中使用完成基准脚本类型边界修正后的重测，
避免把单次测量的小幅波动当成新的生产改善。
生产相同负载的 CPU、请求命中和数据访问次数尚未知，不能把这些百分比当作账单节省。

## 验收与独立审查

定向 Registry、preview/client、proxy、page 与真实 vinext cache admission 测试已通过；
模块边界及 Workshop 类型检查已通过。最终空壳相关 3 文件 / 170 测试及 lint 通过。
真实 Next 构建/HTTP 验收确认两空壳进入 ISR HIT、无 Cookie、零额外 Registry I/O，
同一构建运行时 zone 关闭仍返回 private no-store 404。该集成测试曾发现构建期读取 zone
会生成 404，现由请求前 Proxy 判断 zone，保持空壳 prerender 与运行时 binding 分离。
正常 pre-push 又发现复用构建中的既有 ISR 条目会先返回 STALE，后台再生成后才返回 HIT。
HTTP 验收改为有限轮询等待实际 HIT，每次仍断言 200、无 Cookie，所有请求仍计入零
Registry I/O 检查。修正后的定向 HTTP 验收和独立复审通过，持续 STALE 或动态响应仍失败。

Fresh 独立 reviewer 已完成只读审查，无可行动正确性、授权、数据泄漏或回归 findings，
复杂度判为合理简洁；核对了公共源、current/available/hash/freshness、Cookie/DPoP、
环境 tag、等待 purge 和 Queue 重投、matcher/ISR、基准与报告口径。
没有新增缓存、存储或失效框架。审查未编辑文件、访问远端或运行额外测试。
最终 fresh 执行 `pnpm verify:local:cloud`，2026-10-05 17:30 UTC 开始，18:01 UTC
完成，退出码 0。采用项目正常 Turbo 缓存，未强制重跑未变更包；修改后的 Workshop
完整单元测试为本轮执行：616 文件 / 5,387 测试通过。`check` 57/57 任务通过，
模块边界覆盖 4,084 production sources；Wiki 253 文件 / 1,784 测试通过。
Workflow 8 文件 / 9 测试及 Cloudflare Workflow 8 文件 / 51 测试通过；Rust 7 测试通过。
数据库 lineage、WASM、两套构建（各 5/5）、route runtime boundaries、Next build budgets、
真实 HTTP semantics 均通过。导航 5、Cloudflare Preview 9、public-production 7 浏览器测试通过。

核心 Cookie / DPoP / runtime Chromium 分别 6/12/20，合计 38 项全部通过。
48 个 WebKit 用例仅因实际 probe 确认缺少 `libGLESv2.so.2` 跳过（6/22/20）；
没有改动普通 local/CI 命令或扩大云例外。原有其它跳过单独披露：
Wiki 34 个 live Redis provider 用例（5 文件）、catalog-data 1 个外部 LLM provider 用例，
未启用其原有 provider 测试开关；public-production 13 个项目矩阵条件跳过，
例如 config/no-JavaScript/指定 viewport 各运行适用的测试。这些不是 WebKit 缺库豁免。
生产 HIT/purge/CPU 改善不在本地验收证明范围内。上述计数为本轮日志的脱敏转录，
独立审查结论载于本节；本实例保留的辅助日志不作为跨实例交付链接。

本轮 `audit:prod` 按现有门禁规则通过，仍报告 2 moderate 和 1 ignored high。
唯一 high 例外为 `braces` 的 `GHSA-vfj7-8cjw-p6xm`，仓库已有说明将其限定在受信任
源码的 Vite/ESLint glob 构建路径，见
[项目结构说明](../architecture/project-structure.md)。
本次未改依赖、lockfile 或 audit 例外；不将门禁通过表述为没有依赖公告。

补充 `pnpm audit --prod --json` 定位两项 moderate 均来自 `qs@6.15.3`，
传递路径为 `workflow → @workflow/cli|nitro|nuxt → @workflow/web → express
→ qs` 或 `express → body-parser → qs`。该默认阈值命令退出 1，和最终门禁的
`--audit-level high` 通过不矛盾；未改任何配置。

- [GHSA-x5fp-wj9c-mxmx](https://github.com/advisories/GHSA-x5fp-wj9c-mxmx)：
  使用 `comma: true` 解析 bracket-key 数组时可绕过数组长度限制，导致过量内存分配和
  DoS。Audit API 返回补丁范围 >=6.15.4，但官方 GHSA 当前列出修复版本 6.16.0。
- [GHSA-4mjr-xmp4-gh2g](https://github.com/advisories/GHSA-4mjr-xmp4-gh2g)：
  敌对输入形成不可调用的 `constructor.isBuffer`，`qs.stringify` 抛 TypeError；
  特定 parse→stringify 路径或未捕获异步回调可造成请求失败/进程终止。修复版本 6.16.0。
- [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)：
  `braces<=3.0.3` 对深层嵌套模式递归缺少深度防护，可能栈耗尽 DoS；官方仍列 patched
  versions None。现有 ignore 仅接受仓库受信任源码的构建/检查风险，不覆盖不可信 glob。

两项 qs 风险的本应用真实触发条件和部署可达性尚未完整证明，不能声称线上可直接利用，
也不能因属于传递依赖就当作已消失。后续应统一升级至至少 6.16.0 并验收 Workflow
依赖链，避免另加豁免；本轮保留依赖不变，不把公告推测为已经观察到的 CPU 原因。

## 后续发布观测

本次没有生产部署。生产 HEAD 探测被环境网络代理的 CONNECT 403 阻断，未降低 TLS/host
检查或绕过代理；因此没有现网 HIT/失效或修改后 CPU 证据。
后续发布须在依赖 PR #6 配置的基线上交付业务 diff，再比较同归一化路由、相同流量形状与
采样口径的 CPU/request、边缘请求/HIT、Redis命令及数据库访问，避免将自然流量变化当优化。
沿用既有 revalidation smoke 验证撤回/恢复的 HIT→MISS→HIT；该 smoke 会写 Queue，
不在本轮只读授权中执行。
未拿到的 Cloudflare/Neon/Better Stack 费用均标未知，不给出月度节省金额。
