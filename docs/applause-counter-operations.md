# 人物点赞 V1 运维与本地验证

实现契约以 [`docs/applause-counter-spec.md`](./applause-counter-spec.md) 为准。本文件只记录不含密钥的运行步骤；不得把真实 Upstash Token 或 `APPLAUSE_IP_HMAC_SECRET` 提交到仓库、命令日志或测试产物。

## 运行时配置

点赞 API 需要以下服务端变量：

```text
VERCEL_ENV=development | preview | production
KV_REST_API_URL=<Vercel KV REST URL>
KV_REST_API_TOKEN=<Vercel KV REST Token>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 个随机字节>
```

- 三个环境必须使用不同的 HMAC 密钥。
- 本地 production build 通过 `VERCEL_ENV=development` 明确选择 Development 命名空间，不能依赖 `NODE_ENV`。
- 缺少或错误配置时，只有 `/api/v1/characters/applause` 写入与其 `/rankings`、`/rankings/weekly` 读取 fail closed 为 `503 + Retry-After: 60`；网站其他页面仍可启动。
- `.env*.local` 已被仓库忽略。密钥只放入本地未跟踪环境文件或 Vercel Secret，不写入本文档。

## 本地 production 验证

在 worktree 根目录执行：

```bash
pnpm build
pnpm preview
```

启动前需通过未跟踪环境文件或进程环境显式提供上述 Development 配置。然后验证：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -I http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings
curl -I http://127.0.0.1:3000/api/v1/characters/applause/rankings
# POST 需要与请求 host 一致的 Origin；缺省会被 403 FORBIDDEN 拒绝（不读 body）
curl -i http://127.0.0.1:3000/api/v1/characters/applause \
  -H 'Content-Type: application/json' \
  -H 'Origin: http://127.0.0.1:3000' \
  -d '{"schemaVersion":1,"increments":[{"characterId":1,"delta":1}]}'
```

无 `Origin` 的 POST 应返回 `403` + `FORBIDDEN` 且不触达 Redis。合法浏览器同源请求会自动带 `Origin` 与 `Sec-Fetch-Site: same-origin`；embed iframe 点赞同样适用。双域名时可用未跟踪环境变量 `APPLAUSE_ALLOWED_ORIGINS`（逗号分隔）追加白名单。

成功 GET 应包含：

```text
Cache-Control: public, max-age=0, must-revalidate
X-Applause-Origin-Age: <非负整数秒>
Vercel-CDN-Cache-Control: public, s-maxage=<1..60 的剩余整数秒>
```

首次新鲜读取通常接近 `X-Applause-Origin-Age: 0` 与 `s-maxage=60`，但 Redis/Runtime Cache 已消耗的时间会保守缩短它；剩余不足一秒时 `Vercel-CDN-Cache-Control` 为 `no-store`。本地只验证应用生成的响应头与进程级内存 fallback，不能证明 Vercel 区域共享。Vercel CDN 的 `MISS / HIT`、Runtime Cache hit rate、entry/tag 和 Redis command 降幅必须在 Preview 的 Runtime Logs 与 Observability → Runtime Cache 分别验证；`x-vercel-cache` 只表示 CDN 层，不能证明 Runtime Cache miss。

需要验证真实 KV/Lua provider contract 时执行：

```bash
pnpm test:applause:redis
```

该测试读取本地未跟踪的 `.env.local` 中 `KV_REST_API_*`，使用随机临时命名空间，验证并发累计、精确滑窗解禁、唯一 SHA 的首次 `NOSCRIPT → EVAL` 与后续 warm `EVALSHA`、全站请求/增量拒绝、全站保留字段损坏与旧桶自愈、retirement helper 写入无 TTL 精确 sentinel、新两键脚本忽略它，以及冻结的旧 v2 三键脚本在该 sentinel 下 fail closed 且人物计数零变化；最后只清理本次测试创建的精确数据键。它不会执行全局 `SCRIPT FLUSH`，默认 `pnpm test` 不连接外部服务。

## 成本边界

- 轻量周榜 Runtime Cache miss 时无论返回多少活跃人物都只执行一次 Redis `HMGET`，当前 `166` 人读取 `166` 个 week 字段。完整榜单 miss 同样只执行一次 `HMGET`，当前按需读取 `166 × 5 = 830` 个字段；不维护 Sorted Set，也不按人物重复扫描。
- 首屏只请求轻量周榜。完整榜单仅在用户实际打开统计 Popover 后请求；hover/focus 不预取。weekly/full 使用独立的区域共享 Runtime Cache entry；完整榜单 Redis miss 会以同一 `asOf` 回填周榜，周榜 entry 独立淘汰时可从同周期 full entry 投影，完整榜单不能从周榜反向合成。同一实例、同一响应形态和周期的 miss 使用 singleflight；weekly 在发出轻量 HMGET 前还会复用已经可见的同周期 full flight。已经发出的 Redis 请求不取消或重放，因此更晚到达的 full 请求不会尝试撤销在途 weekly HMGET。
- Runtime Cache 和 CDN 共用从原始 `asOf` 开始的 `60s` 总预算，并按自然周期边界进一步缩短；不会把两个固定 `60s` 串成约 `120s`。Runtime Cache 回填通过 Next.js `after()` 在响应完成后执行，不进入成功响应的关键延迟路径；跨实例/区域命中率以 Vercel Observability 为准。
- 每批 POST 是一次逻辑原子脚本操作。warm 路径只发一个外部 `EVALSHA` REST request；仅当 Upstash 明确返回 `NOSCRIPT` 时，cold 路径才追加恰好一个 `EVAL`。若 `B` 是 POST 批次数、`C` 是服务端脚本 cache miss 次数，则外部脚本 requests 为 `B + C`，Vercel Function 冷启动本身不增加 `C`。
- warm 成功 Lua 内部稳定执行 `TIME + GET source + HMGET global-and-counts + SET source + HSET global-and-counts = 5` 个调用；连同外层 `EVALSHA`，按 Upstash command-cost 口径从旧布局的 `8` 降为 `6`，减少 `25%`，但仍只有一个外部 REST request。来源请求窗直接拒绝为 `3`；需要持久化 source/global 状态的全站或增量拒绝仍为 `6`，以保留既有保守扣减语义。继续禁止会随人物数放大命令的逐字段 `HINCRBY`。
- 2026-07-11 使用随机 Development 临时键、单人物批次交替采样 `8` 次：直接 `EVAL` 请求体 `12,987B`，warm `EVALSHA` 请求体 `373B`，每批减少 `12,614B / 97.13%`；中位时延从 `70.42ms` 降至 `60.91ms`（减少 `9.51ms / 13.50%`）。时延只代表当次本地到已配置 Upstash 的网络快照，不是 SLA；请求体节省来自固定 Lua source 与 SHA 的差值，更适合作为持续比较基线。
- Redis 故障时实例熔断 30 秒并只放行一个恢复探针；相同应用 `503` 日志也按分类在实例内去重 30 秒，避免故障期间继续放大 KV、Function 时长和日志费用。
- 平台层占用五条自定义 Firewall 规则，其中两条是 Rate Limit；命中 deny/rate limit 的恶意流量不会进入应用 Lua。未启用额外 Analytics、事件表、队列或第二个 Redis 资源。

## Development 测试计数清理

人物计数只保存聚合值，不保存逐次点赞事件。因此一旦出现“Redis 已写入、应用却返回失败”的不确定写入，无法从聚合键反推出其中哪些增量应当撤回。

若 Development 命名空间只包含本地测试数据，当前布局只需处理以下键：

```text
applause:v2:development:counts
applause:v2:development:rl:source:*
```

`counts` 同时包含人物计数和三个非来源型全站 limiter 字段：

```text
_:rl:global:v1:bucket
_:rl:global:v1:writes
_:rl:global:v1:deltas
```

操作前先对 `counts` 执行 `HGETALL` 保存备份，并用 `SCAN` 展开来源限流通配模式；确认列表后只对精确键执行 `UNLINK` 或 `DEL`。不得直接删除宽泛的 `applause:*`，Preview 与 Production 必须独立评估。旧 `applause:v2:{environment}:rl:global` String 已不参与当前实现，但首次迁移后必须永久保留为第“发布与 WAF”节定义的 retirement sentinel；只要任何旧部署仍持有可用 Redis 凭证，就禁止删除或改回合法旧状态，否则旧三键 Lua 会重新开始接受写入。

如果必须保留既有 `v2` 计数，只能在已知应撤回人物、增量和所属 day/week/month/year 的情况下使用一次性 Lua 脚本原子修正同一 Hash 中的五个字段。禁止分别手工修改字段，以免中途失败后造成周期与 total 不一致。仅修复全站 limiter 损坏时，精确 `HDEL` 上述三个字段；三者必须一起删除，下一次 Lua 才会按当前 Redis 分钟安全重建，不能只删其中一个。

任何人工计数修正、迁移或紧急纠错完成后，必须同时处理 Runtime Cache 与 CDN 的环境公共 tag。两个榜单响应和 Runtime entry 使用同一个 tag；远端命令中的 tag 必须与响应所在的 `VERCEL_ENV` 完全一致。Preview / Production 的常规低风险失效分别使用：

```bash
vercel cache invalidate --tag applause-rankings:v1:preview
vercel cache invalidate --tag applause-rankings:v1:production
```

`invalidate` 会把命中项标记为 stale；下一次请求仍可先收到旧值并在后台重验证。使用该路径时，必须等待最长 `60s` 的全链路预算耗尽后再做“纠错已对外生效”的回读确认。若错误数据在这段时间内也绝不能再返回，使用显式前台删除：

```bash
vercel cache dangerously-delete --tag applause-rankings:v1:preview --yes
vercel cache dangerously-delete --tag applause-rankings:v1:production --yes
```

以上每次操作只执行目标环境对应的一条命令，不能为修复 Preview 顺带清除 Production。前台删除会让下一次请求阻塞到 origin 重新生成，并可能在并发流量下形成 cache stampede，所以只用于人工迁移或紧急纠错，不用于普通 POST。两个命令都必须在已链接到目标 Vercel 项目且明确选择正确 scope 的工作区执行。本地 `development` Runtime Cache 不属于远端 CLI 的 Preview/Production 失效面；本地纠错等待最多 `60s` 或重启 `vercel dev`，不能用 `development` tag 的远端 no-op 代替，也不能用本地回读代替远端验证。

清理完成后先通过轻量周榜确认当前周计数，再通过完整榜单确认五项统计和 `total`。两个响应都只返回永久人物 ID；按 `characterId` 定位本次涉及人物：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings
```

## 发布与 WAF

本次全站 limiter 从独立 String 改为 counts Hash 保留字段，不能让旧三键 Lua 与新两键 Lua 在同一环境并行接收 POST，否则两套全站额度会分裂。每个环境的首次发布必须使用维护窗口，并按以下顺序建立 Redis-side 版本栅栏：

1. 在平台层停止该环境的 applause POST，确认 canonical 与至少一个仍可访问的旧 deployment URL 都已在边缘被拒绝。
2. 等待旧请求按 `2s` 服务端截止排空；在此之前不能改写旧 limiter key，避免已在途的旧 Lua 把它覆盖回合法状态。
3. 使用仓库受控命令先 dry-run，再显式 apply；命令只接受精确环境，apply 内部调用 canonical helper 对 `applause:v2:{environment}:rl:global` 执行无 TTL 的 `SET retired:counts-hash-global-limiter:v1`，并严格回读 exact value 与 `PTTL = -1`，任一不符即失败。Preview 示例：

   ```bash
   pnpm migrate:applause:global-limiter --environment preview
   pnpm migrate:applause:global-limiter --environment preview --apply
   ```

   该非 JSON sentinel 会让所有旧 v2 三键 Lua 在解码阶段 fail closed；新两键 Lua 不读取该键，因此这些旧 deployment URL 即使仍可访问也不能再写入 v2 人物计数或重建旧 limiter。Production 必须把参数明确改为 `production`，且两个环境分别执行、分别验证；禁止手工拼接宽泛键或绕过 helper。
4. 切换到新部署，保持平台 POST 停止，验证新部署版本、Redis 凭证与两个榜单读取；既有 `v2` 人物计数和来源 limiter 无需搬迁。
5. 只在 retirement sentinel 仍原样存在时恢复 POST。执行一次小批写入，确认 counts Hash 的三个保留字段、两条榜单和 Runtime Cache；再从旧 deployment URL 发起受控 POST，必须 fail closed 且人物计数不变。

retirement sentinel 是长期兼容栅栏，不是待清理数据；删除它会让仍持有旧代码和有效凭证的 deployment 重新获得写权限。只有能够证明所有旧部署已永久失去 Redis 写权限（例如旧凭证已经撤销）时，才允许在独立变更中删除。不要用等待旧 key 的 `121s` TTL、临时双读双写或 canonical alias 切换代替这个栅栏：它们分别无法约束旧 deployment URL、会抵消本次命令降本，或只改变流量入口而不撤销旧代码的写能力。

该 sentinel 只约束读取 `applause:v2:{environment}:rl:global` 的 v2 三键世代。更早使用独立 `applause:v1:*` 存储与 `@upstash/ratelimit` 的历史部署不会读取它；首次迁移前必须盘点仍可访问的 deployment URL，并通过 Deployment Protection、删除部署、主机级 WAF 或撤销其 Redis 凭证永久关闭这些历史写入面。它们不会修改 v2 counts，但仍会产生旧 Redis 成本，不能因为 canonical alias 已切换就忽略。

本地实现完成不等于获准发布。当前 Development、Preview、Production 已分别配置独立 HMAC Secret。五条 WAF 规则已经覆盖 POST 写入路径以及 `/rankings`、`/rankings/weekly` 读取路径；每次调整都必须先完成 dry-run，确认三条保护规则 active、两条紧急停用规则 inactive，再按授权执行原子发布和回读。后续固定顺序为：本地确认 → `dev` Preview → WAF dry-run → 按授权发布新规则 → Preview 验证 → 用户确认 → 发布 `main`。

WAF 配置由以下命令维护：

```bash
pnpm sync:applause:waf
pnpm sync:applause:waf --apply
```

第一条命令始终只读；第二条只在没有外部草稿且确有待原位更新或缺失规则时暂存、回读完整草稿、校验并原子发布。唯一同名的托管规则沿用现有 ID 原位更新，只有缺失项才新增；重名或缺少 ID 时直接停止。五条规则中，非法方法拒绝和两个速率规则保持 active；Preview、Production 紧急停用规则保持 inactive。规则只允许匹配 applause API，不得修改现有地区拒绝、Bot Protection、CRS、IP、其他 `/api`、页面、非 applause 规则的任何字段或既有规则优先级。失败后只有能证明草稿完全由本次托管规则变更产生时才自动丢弃；无法排除并发变更时保留草稿并停止，交由人工核对。

截至 2026-07-11，WAF active version 为 `6`，发布后回读及只读 dry-run 均报告 `5 reusable, 0 to update, 0 to add`，且不存在未发布草稿。
