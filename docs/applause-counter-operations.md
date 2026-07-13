# 人物点赞 V1 运维与本地验证

实现契约以 [`docs/applause-counter-spec.md`](./applause-counter-spec.md) 为准。本文件只记录不含密钥的运行步骤；不得把真实 Upstash Token 或 `APPLAUSE_IP_HMAC_SECRET` 提交到仓库、命令日志或测试产物。

状态（2026-07-13）：匿名来源指纹自然日触发阈值、quota API、IETF 草案 `RateLimit` 数据流、客户端额度圆环、quota-only 跨标签页同步及仓库 WAF 清单已经本地实现；长按连续点赞、单批 `100`、当前 writer 最大 `299` 与旧 writer `399` 读取兼容也已完成本地实现，并通过默认自动化、production build、移动端 Playwright 与阻断真实 POST 的桌面卡片浏览器冒烟。完整的 opt-in 真实 KV provider contract、跨标签页及全部展示面的浏览器矩阵、远端 WAF、Preview 与 Production 验证尚未执行，不得据此宣称线上环境已经具备该能力；本轮没有向真实 KV 发送 POST，也不执行 Redis、远端 WAF、Preview 或 Production 变更。

## 运行时配置

点赞 API 需要以下服务端变量：

```text
VERCEL_ENV=development | preview | production
KV_REST_API_URL=<Vercel KV REST URL>
KV_REST_API_TOKEN=<Vercel KV REST Token>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 个随机字节>
```

- 三个环境必须使用不同的 HMAC 密钥。该既有变量同时派生 IP 来源 identifier 与 domain-separated 匿名来源指纹，不新增第二个 Secret，也不需要为本功能轮换现有值。
- 本地 production build 通过 `VERCEL_ENV=development` 明确选择 Development 命名空间，不能依赖 `NODE_ENV`。
- 缺少或错误配置时，只有 `/api/v1/characters/applause` 写入与其 `/quota`、`/rankings`、`/rankings/weekly` 读取 fail closed 为 `503 + Retry-After: 60`；网站其他页面仍可启动。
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
curl -i http://127.0.0.1:3000/api/v1/characters/applause/quota
curl -I http://127.0.0.1:3000/api/v1/characters/applause/quota
# POST 需要与请求 host 一致的 Origin；缺省会被 403 FORBIDDEN 拒绝（不读 body）
curl -i http://127.0.0.1:3000/api/v1/characters/applause \
  -H 'Content-Type: application/json' \
  -H 'Origin: http://127.0.0.1:3000' \
  -d '{"schemaVersion":1,"increments":[{"characterId":1,"delta":1}]}'
```

无 `Origin` 的 POST 应返回 `403` + `FORBIDDEN` 且不触达 Redis。合法浏览器同源请求会自动带 `Origin` 与 `Sec-Fetch-Site: same-origin`；embed iframe 点赞同样适用。双域名时可用未跟踪环境变量 `APPLAUSE_ALLOWED_ORIGINS`（逗号分隔）追加白名单。

Vercel 部署会向 Function 提供 `x-vercel-forwarded-for` 与 `x-vercel-ja4-digest`。本地 `vercel dev` 或手工 `curl` 可能缺少 JA4：合法 IP 仍按单一 `unknown-ja4` 指纹桶降级，IP 也缺失时进入 Development 共享 `unknown` 桶；两种降级都继续执行北京时间自然日触发阈值，不能把缺头当作不限额。本地 header 组合的确定性验证应由单元/API 测试注入完成，不把伪造 header 示例当作 Production 信任模型。

成功榜单 GET 的 Route Handler/本地源站响应应生成：

```text
Cache-Control: public, max-age=0, must-revalidate
X-Applause-Origin-Age: <非负整数秒>
Vercel-CDN-Cache-Control: public, s-maxage=<1..11 的安全剩余整数秒>
X-Applause-Featured-Top: <版本化 JSON；仅 weekly>
```

当前发布必须继续返回六字段 weekly body：稳定的 `schemaVersion / asOf / timezone / periods / characters` 五字段核心，加上现网客户端依赖的 `featuredTopByVersion`。同一响应同时附加 `X-Applause-Featured-Top` JSON header，header 的 `schemaVersion` 为 `1` 且 `asOf` 与 body 一致；现网客户端可继续使用 body 并忽略新增 header，新客户端接受五/六字段 body 且合法 header 优先。只有在兼容 bundle 已覆盖且仍打开的旧页面退出后，才允许通过独立后续服务端发布移除第六字段；本轮不得直接切换为五字段 body。

首次新鲜榜单读取的源站值通常接近 `X-Applause-Origin-Age: 0` 与 `s-maxage=11`。Runtime Cache、CDN 和客户端共用 `15s` 传播预算；服务端预留最后 `4s` 给缓存 miss 与一次前台请求，所有 Redis 逻辑操作统一使用 `2s` deadline，余量继续留给 Function 处理和响应回程。Redis/Runtime Cache 已消耗的时间会保守缩短可缓存时间；剩余不足 `4s` 时 `Vercel-CDN-Cache-Control` 为 `no-store`。只有没有完整榜单基线的首次 cold full 读取使用 `10s` 浏览器传输截止；已有基线的 revalidate 使用 `4s`。响应始终按原始 `asOf + HTTP Date + Age` 验证并拒绝过期数据；只容忍 HTTP 秒精度内最多 `999ms` 的跨机器时钟偏差，不能借此延长 `15s` 新鲜期。Vercel 会消费并从部署响应中剥离内部 CDN 指令，所以 Preview/Production 的浏览器 Network 或 `curl` **不应**期待看到该头；本地/单元测试验证应用生成值，部署验证改看可见的 `Cache-Control`、`Age`、`x-vercel-cache`、Runtime Logs 与 Observability → Runtime Cache。`x-vercel-cache` 只表示 CDN 层，不能证明 Runtime Cache miss。

成功 quota GET/HEAD 固定为 `204`，没有响应体或 `Content-Type`。Route Handler/本地源站应生成：

```text
Date: <合法 HTTP 日期>
Cache-Control: private, no-store
Vercel-CDN-Cache-Control: no-store
RateLimit: "applause-day";r=<0..200>;t=<1..86400>
```

部署后的客户端仍应看到 `Date`、`Cache-Control` 与 `RateLimit`，但 `Vercel-CDN-Cache-Control` 会被平台剥离；quota 不应出现公共 CDN/Runtime Cache hit。`r` 是本 API 带外定义的“成功点赞增量”到 `200` 软入场门槛的提示值，不是请求数或单日硬上限；成功越额后为 `0`，`t` 指向下一个北京时间零点，`Date + t` 与独立计算的该零点误差不得超过 `1s`。语法钉住 work-in-progress 的 `draft-ietf-httpapi-ratelimit-headers-11`，不发送会错误表达硬 `q=200` 的 `RateLimit-Policy`，也不发送 `pk`、JSON body 或 identifier。POST exact `200` 与匿名来源指纹自然日 `429` 应带同一 policy 的最新快照；来源短期 `429`、其他应用错误和 WAF 平台响应不带或不保证该头。自然日 `429` 的 `Retry-After` 与 `t` 指向同一零点，并以 `Retry-After` 为客户端冷却优先依据。POST JSON schema 继续为 `schemaVersion: 1`，但请求总增量硬上限已收紧为 `100`。

本地客户端实现完成后，在浏览器 Network 与 Application 面板按以下顺序验收：

1. 清空该站点当前标签页的 `sessionStorage`，首次 primary pointer down 或首次非 repeat `Space / Enter` keydown 时圆环先显示 muted `200`；quota request marker 在 GET 派发前写入。`399ms` 内释放只增加 `1`，识别前移动、滚动或离开按钮则零增量，但已发出的 quota GET 仍允许完成并作为本 page session 当日唯一一次独立 GET。quota 与 POST 先后到达都不能让同日剩余量回升。
2. 在同一标签页连续点击、切换人物、关闭/重开 Popover 和刷新页面；本日不得再发 quota GET，之后只用 POST `RateLimit` 校准。
3. 按住 pointer 或 `Space / Enter`：`400ms` 时立即生成第 `1` 次，之后按单调时钟固定 `25 次/秒`，持续 `8s` 精确停在 `200` 并等待释放；系统 key repeat、尾随 click、前台短暂卡顿、pointer capture 漂移都不能重复或丢失节拍。长按期间数字逐位滚动且按钮不抖动，`prefers-reduced-motion` 下禁用滚动动画。
4. 模拟开始时权威圆环显示 `50`，该手势只能生成并发送 `50`。quota GET pending 时允许本地乐观滚动但首批不上网；GET 失败只放行一个最多 `100` 的首批，必须等其 POST `RateLimit` 再决定余量。完整 `200` 常态形成两个顺序发送的 `100` POST，首批失败或缺少 fallback 权威额度头时不得发送后半批。
5. 用 `noopener` 或浏览器正常新建一个空标签页；即使先收到同源 `r=0` quota 广播，也只能写内存 hint 并显示 muted provisional `0`，不得持久化、禁用按压意图或撤回首批 pending，首次按压意图仍应发一次 quota GET；若本地 GET 返回 `r>0`，必须覆盖更低 hint 并恢复正常样式。再用浏览器“复制标签页”或 opener 克隆做兼容性验证：若初始 `sessionStorage` 被复制，副本允许继承 marker、localSnapshot 与 `hasLocalAuthority` 并跳过独立 GET；继承态仍允许写入时，其下一批 POST 必须继续校准权威额度。Broadcast 与 storage 使用版本化 quota schema，且不得包含人物、点击、IP、JA4、HMAC 或批次。
6. 模拟 quota 失败、移除 POST `RateLimit`、POST 网络异常或 `5xx`；合法 POST JSON 仍应成功，计数不回滚，其他不确定写入按既有规则撤回，圆环只进入 unknown/stale。已有 stale 数字可留在当前页，但 `sessionStorage` 必须只保留 `hasLocalAuthority=false` 的当日 request marker、不得保留 localSnapshot；刷新恢复 muted unknown `200` 且不得重发 GET。本地 fallback 零点清除 marker，后续合法 POST 头应恢复并重锚服务端自然日。另在 `pagehide.persisted=false` 且 keepalive/既有 POST 仍在途时确认卸载前已执行同一持久降级。
7. 模拟权威 `r=0`：成功 POST 仍完整应用且无错误提示，但必须撤回/丢弃其响应等待期间形成的后续 pending，再让全页停写；quota 在首批发出前返回 `r=0` 时撤回未发送增量并显示“今日点赞额度已用尽，明日再来”，已在途 POST 不强制取消。
8. 到 reset deadline 后，按钮自动恢复、圆环回到 muted `200`、当日 quota 持久态被清理；人物计数不重置，下一次有效按压意图才发新日 quota GET。把页面置于后台跨过零点再恢复 visible/pageshow，仍必须在读取 disabled 状态前同步完成清理，不能等待被节流的 timer。

当前本地验收已经运行 `pnpm test --runInBand`（`155` 个 suite、`1,407` 个 test 通过，两个 opt-in suite 共 `22` 个 test 按设计跳过）、`pnpm typecheck`、`pnpm lint`、`pnpm build` 与 `pnpm test:e2e`（`13` 个 Playwright test 通过）。Playwright quota 流程使用 pathname 全覆盖的路由 mock 验证首次按压意图仅一次 quota GET、unknown `200`、POST 权威 `170`、刷新不再 GET、移动端几何与控制台无错误，不会写真实 Redis。桌面卡片浏览器冒烟另以网络层阻断真实 applause POST，验证 `560ms` 长按进入 active、连续 Popover 显示 `+5`、按钮保持 `26 × 26`、松手恢复 idle，以及固定 tooltip/无障碍说明；该流程只对已配置 Development provider 执行榜单与 quota 只读 GET。既有本地 `vercel dev` quota GET/HEAD 证据仍确认二者均为 `204`、零字节、无 `Content-Type`，并携带推进中的 `Date`、`RateLimit` 与 `private, no-store`。这些证据仍不替代下述 opt-in Lua provider contract、完整手工浏览器矩阵或部署 CDN/WAF 验收。

需要验证真实 KV/Lua provider contract 时执行：

```bash
pnpm test:applause:redis
```

该测试读取本地未跟踪的 `.env.local` 中 `KV_REST_API_*`，使用随机临时命名空间，验证并发累计、精确滑窗解禁、北京时间自然日指纹 bucket/TTL、当前 writer 的 `199 + 100 → 299` 合法上界、旧 writer 已持久化 `300..399` 的兼容读取与损坏值 `400+`、quota 只读脚本零写入、`190 + 20 → 210` 的整批越额入场，以及直接调用冻结 Lua writer 时 `199 + 200 → 399` 的滚动兼容行为；达到阈值后的下一批零写入，source/fingerprint-day WRONGTYPE 零写入 fail-closed，读写脚本各自唯一 SHA 的首次 `NOSCRIPT → EVAL` 与后续 warm `EVALSHA`，全站请求/增量拒绝、全站保留字段损坏与旧桶自愈、retirement helper 写入无 TTL 精确 sentinel、当前 fingerprint-day 三键 writer 忽略它，以及冻结的旧 standalone-global 三键 writer 在该 sentinel 下 fail closed 且人物计数零变化；最后只清理本次测试创建的精确数据键。它不会执行全局 `SCRIPT FLUSH`，默认 `pnpm test` 不连接外部服务。指纹拒绝 cache hit 的 `Date/t/Retry-After` 单调推进属于默认单元测试，不依赖真实 KV。本轮未执行该外部 provider 测试，因此不能把脚本中的预期命令成本写成已测事实。

## 成本边界

- 轻量周榜 Runtime Cache miss 时对同一 counts Hash 执行一条 `HMGET`，字段按本周 `166` 项后接上一周 `166` 项，共读取 `332` 个 week 字段。命令失败或本周切片非法会使整次读取失败；上一周切片非法时直接使用本周 Top N。完整榜单 miss 独立执行一条 `HMGET`，当前按需读取 `166 × 5 = 830` 个字段；不维护 Sorted Set，也不按人物重复扫描。
- 榜单 Runtime Cache 使用 `v2` 键；weekly key 除环境、公共 schema、活跃 registry 指纹和周 ID 外，还包含由 `[version, id, name, realmTier]` 生成的数据集指纹，防止静态排序元数据变化后复用旧 featured Top。full key 不依赖该数据集指纹。
- 首屏只请求轻量周榜。完整榜单仅在用户实际打开统计 Popover 后请求；hover/focus 不预取。weekly/full 使用独立的区域共享 Runtime Cache entry 与 singleflight，不互相投影或等待；同一实例、同一响应形态和周期的并发 miss 只执行一次对应读取。已经发出的 Redis 请求不取消或重放。
- Runtime Cache 和 CDN 共用从原始 `asOf` 开始的 `15s` 总预算，并按自然周期边界进一步缩短；其中最多 `11s` 用于共享缓存，最后 `4s` 保留给一次 cache miss 与前台请求。排行榜读取、写入与 quota Redis 操作统一使用 `2s` deadline，且不会把多层缓存串成更长窗口。Runtime Cache 回填通过 Next.js `after()` 在响应完成后执行，不进入成功响应的关键延迟路径；跨实例/区域命中率以 Vercel Observability 为准。
- 已挂载的周榜 consumer 与已打开的完整统计 Popover 会在共享缓存窗口结束时单飞 revalidate；同一浏览器文档各自最多一条定时器，隐藏页暂停，读取失败不自动重试。已有完整榜单基线的 revalidate 与 weekly 一样使用 `4s` 浏览器截止，只有无基线首次 cold full 使用 `10s`。若 headroom 内的刷新仍返回同一份 authority，下一次检查等待到该 authority 真正过期，不能用零延迟定时器自旋。普通短按仍按 `1s` idle、最多 `3s` 合批；连续长按暂停该 `3s` timer，按单批 `100`、释放/取消/自动停止或页面生命周期边界立即刷批。完整 `200` 手势常态产生两个顺序 POST。活跃表面会在整条 `15s` 传播预算内看见权威值，而不是等待下一次路由或手动重开。
- quota 不在首屏、Provider 或 Popover 挂载时请求，而是在 primary pointer down 或首次非 repeat `Space / Enter` keydown 时预取。每个 top-level page session 每个北京时间自然日最多一次独立 quota GET；`sessionStorage` 使刷新不增加请求，正常空白新标签页各自一次，存储受限时允许刷新后额外一次。浏览器复制/opener 可能克隆 marker 并省略副本 GET，这是明确接受的降本退化；POST 仍返回权威快照。`BroadcastChannel` 不产生服务端流量，hint 只驻留内存，也不能为一个空 page session 创建请求标记或硬禁用写入。
- 每个 quota GET 执行一次只读逻辑脚本 request，warm 预期为内部 `TIME + GET` 加外层 `EVALSHA` 共 `3` 个 Upstash command-cost 单位；不读取 counts、不创建/续期 key。cold `NOSCRIPT` 才增加一个 `EVAL` request。该成本必须由真实 provider contract 与 Upstash 指标验证后才能标记为已测。
- 每批 POST 是一次逻辑原子脚本操作。warm 路径只发一个外部 `EVALSHA` REST request；仅当 Upstash 明确返回 `NOSCRIPT` 时，cold 路径才追加恰好一个 `EVAL`。若 `B` 是 POST 批次数、`C` 是服务端脚本 cache miss 次数，则外部脚本 requests 为 `B + C`，Vercel Function 冷启动本身不增加 `C`。
- 2026-07-11 已测的两键 warm 成功基线是 Lua 内部 `TIME + GET source + HMGET global-and-counts + SET source + HSET global-and-counts = 5` 个调用，连同外层 `EVALSHA` 为 `6` 个 Upstash command-cost 单位。当前本地 fingerprint-day 三键 writer 分别 `GET fingerprint` 与 `GET source`，避免 Redis `MGET` 把 WRONGTYPE 当成缺失；代码路径内部为 `TIME + GET fingerprint + GET source + HMGET + SET source + SET fingerprint + HSET = 7`，连同外层 warm `EVALSHA` 预期为 `8`。即成功批次预期增加 `2` 个 command-cost 单位，但外部 REST request 仍是一个，且不随人物数线性放大。该 `8` 必须由真实 provider contract 和 Upstash 指标验证后才能标记为已测；本轮不得改写 2026-07-11 基线数据。
- 目标脚本第一次从 Redis 判定指纹已达阈值时应在 `TIME + GET fingerprint` 后提前返回，不读取 source/counts 或写入任何键；同一函数实例随后通过有界 fingerprint denial cache 直接返回到北京时间零点，Redis 零调用。缓存以首次 Redis epoch 加进程单调 elapsed 重算每次响应的 `Date / RateLimit t / Retry-After`，不能复用旧头或改用 Function 墙钟。拒绝路径的精确 command-cost 以实现后的 provider 测试为准，不能用成功路径估算代替。
- POST 的 Lua 成功与指纹自然日拒绝结果直接携带生成 `RateLimit` 所需的 day/appliedDelta/reset 元数据；来源短期 `429` 不生成日额度头，任何路径都不得为了响应头追加 Redis read。quota GET/POST 元数据失败不触发自动重试。
- 2026-07-11 使用随机 Development 临时键、单人物批次交替采样 `8` 次：直接 `EVAL` 请求体 `12,987B`，warm `EVALSHA` 请求体 `373B`，每批减少 `12,614B / 97.13%`；中位时延从 `70.42ms` 降至 `60.91ms`（减少 `9.51ms / 13.50%`）。时延只代表当次本地到已配置 Upstash 的网络快照，不是 SLA；请求体节省来自固定 Lua source 与 SHA 的差值，更适合作为持续比较基线。
- Redis 故障时实例熔断 30 秒并只放行一个恢复探针；相同应用 `503` 日志也按分类在实例内去重 30 秒，避免故障期间继续放大 KV、Function 时长和日志费用。
- 平台层占用五条自定义 Firewall 规则，其中两条是 Rate Limit；命中 deny/rate limit 的恶意流量不会进入应用 Lua。未启用额外 Analytics、事件表、队列或第二个 Redis 资源。

## Development 测试计数清理

人物计数只保存聚合值，不保存逐次点赞事件。因此一旦出现“Redis 已写入、应用却返回失败”的不确定写入，无法从聚合键反推出其中哪些增量应当撤回。

当前本地实现对应的 Development 完整清理面只包括以下键：

```text
applause:v2:development:counts
applause:v2:development:rl:source:*
applause:v2:development:rl:fingerprint-day:v1:*
```

`counts` 同时包含人物计数和三个非来源型全站 limiter 字段：

```text
_:rl:global:v1:bucket
_:rl:global:v1:writes
_:rl:global:v1:deltas
```

操作前先对 `counts` 执行 `HGETALL` 保存备份，并分别用 `SCAN` 展开 source 与 fingerprint-day 通配模式；确认列表后只对精确键执行 `UNLINK` 或 `DEL`。删除 fingerprint-day key 会立即重置对应匿名来源指纹的当日触发状态，只允许用于可丢弃的 Development 数据；Preview 与 Production 必须作为显式额度重置独立审批。不得直接删除宽泛的 `applause:*`。旧 `applause:v2:{environment}:rl:global` String 已不参与当前 writer，但首次迁移后必须永久保留为第“发布与 WAF”节定义的 standalone-global retirement sentinel；只要任何对应旧部署仍持有可用 Redis 凭证，就禁止删除或改回合法旧状态，否则冻结的 standalone-global writer 会重新开始接受写入。

如果必须保留既有 `v2` 计数，只能在已知应撤回人物、增量和所属 day/week/month/year 的情况下使用一次性 Lua 脚本原子修正同一 Hash 中的五个字段。禁止分别手工修改字段，以免中途失败后造成周期与 total 不一致。仅修复全站 limiter 损坏时，精确 `HDEL` 上述三个字段；三者必须一起删除，下一次 Lua 才会按当前 Redis 分钟安全重建，不能只删其中一个。

任何人工计数修正、迁移或紧急纠错完成后，必须同时处理 Runtime Cache 与 CDN 的环境公共 tag。两个榜单响应和 Runtime entry 使用同一个 tag；远端命令中的 tag 必须与响应所在的 `VERCEL_ENV` 完全一致。Preview / Production 的常规低风险失效分别使用：

```bash
vercel cache invalidate --tag applause-rankings:v2:preview
vercel cache invalidate --tag applause-rankings:v2:production
```

`invalidate` 会把命中项标记为 stale；下一次请求仍可先收到旧值并在后台重验证。使用该路径时，必须等待最长 `15s` 的全链路预算耗尽后再做“纠错已对外生效”的回读确认。若错误数据在这段时间内也绝不能再返回，使用显式前台删除：

```bash
vercel cache dangerously-delete --tag applause-rankings:v2:preview --yes
vercel cache dangerously-delete --tag applause-rankings:v2:production --yes
```

以上每次操作只执行目标环境对应的一条命令，不能为修复 Preview 顺带清除 Production。前台删除会让下一次请求阻塞到 origin 重新生成，并可能在并发流量下形成 cache stampede，所以只用于人工迁移或紧急纠错，不用于普通 POST。两个命令都必须在已链接到目标 Vercel 项目且明确选择正确 scope 的工作区执行。本地 `development` Runtime Cache 不属于远端 CLI 的 Preview/Production 失效面；本地纠错等待最多 `15s` 或重启 `vercel dev`，不能用 `development` tag 的远端 no-op 代替，也不能用本地回读代替远端验证。

清理完成后先通过轻量周榜确认当前周计数，再通过完整榜单确认五项统计和 `total`。两个响应都只返回永久人物 ID；按 `characterId` 定位本次涉及人物：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings
```

## 发布与 WAF

### 指纹阈值与额度能力发布边界

- 本次目标新增 fingerprint-day 临时键、只读 quota API、POST `RateLimit` 快照、客户端额度状态/圆环，并原位扩展现有五条 WAF 规则中的四条；不新增第六条规则、不新增环境变量、不迁移人物计数，也不运行 `migrate:applause:global-limiter`。
- 已明确接受的范围是：只有运行当前 fingerprint-day writer 的新部署执行自然日触发阈值。仍可访问、仍运行旧 counts-hash-global 两键 writer 的历史 Deployment URL 不受新阈值约束；本次不增加新的 sentinel、双写层或 Deployment Protection 清理来关闭该绕过面。
- 上述范围缩小不授权删除既有 standalone-global retirement sentinel。该 sentinel 继续保护更早的 `counts + source + standalone global` writer，与新 fingerprint-day key 相互独立。
- 文档完成后先停下；只有用户另行确认才开始本地代码与本地 WAF 清单。后续本地验证通过后必须先取得远端 WAF dry-run/apply 的独立授权并完成回读，再由用户决定是否部署 Preview；未经相应授权不得改线上 Redis、WAF、`dev` 或 `main`。

### 既有 standalone-global retirement 栅栏

现有 counts Hash 全站 limiter 依赖一个必须长期保留的 Redis-side 版本栅栏：不能让冻结的 standalone-global 三键 writer（`counts + source + standalone global`）与当前 fingerprint-day 三键 writer（`counts + source + fingerprint-day`）在同一环境并行接收 POST，否则两套全站额度会分裂。尚未完成该既有迁移的环境必须使用维护窗口，并按以下顺序建立栅栏；新增指纹阈值本身不得重复执行这套迁移：

1. 在平台层停止该环境的 applause POST，确认 canonical 与至少一个仍可访问的旧 deployment URL 都已在边缘被拒绝。
2. 等待旧请求按 `2s` 服务端截止排空；在此之前不能改写旧 limiter key，避免已在途的旧 Lua 把它覆盖回合法状态。
3. 使用仓库受控命令先 dry-run，再显式 apply；命令只接受精确环境，apply 内部调用 canonical helper 对 `applause:v2:{environment}:rl:global` 执行无 TTL 的 `SET retired:counts-hash-global-limiter:v1`，并严格回读 exact value 与 `PTTL = -1`，任一不符即失败。Preview 示例：

   ```bash
   pnpm migrate:applause:global-limiter --environment preview
   pnpm migrate:applause:global-limiter --environment preview --apply
   ```

   该非 JSON sentinel 会让冻结的 standalone-global 三键 Lua 在解码阶段 fail closed；旧 counts-hash-global 两键 writer 与当前 fingerprint-day 三键 writer 都不读取该键，因此前者与后者可继续工作。Production 必须把参数明确改为 `production`，且两个环境分别执行、分别验证；禁止手工拼接宽泛键或绕过 helper。
4. 切换到新部署，保持平台 POST 停止，验证新部署版本、Redis 凭证与两个榜单读取；既有 `v2` 人物计数和 source limiter 无需搬迁，fingerprint-day 状态由目标 writer 首次成功 POST 自然创建。
5. 只在 retirement sentinel 仍原样存在时恢复 POST。执行一次小批写入，确认 counts Hash 的三个保留字段、两条榜单和 Runtime Cache；再从旧 deployment URL 发起受控 POST，必须 fail closed 且人物计数不变。

standalone-global retirement sentinel 是长期兼容栅栏，不是待清理数据；删除它会让仍持有对应旧代码和有效凭证的 deployment 重新获得写权限。只有能够证明所有该世代旧部署已永久失去 Redis 写权限（例如旧凭证已经撤销）时，才允许在独立变更中删除。不要用等待旧 key 的 `121s` TTL、临时双读双写或 canonical alias 切换代替这个栅栏：它们分别无法约束对应旧 deployment URL、会放大命令，或只改变流量入口而不撤销旧代码的写能力。

该 sentinel 只约束读取 `applause:v2:{environment}:rl:global` 的 v2 三键世代。更早使用独立 `applause:v1:*` 存储与 `@upstash/ratelimit` 的历史部署不会读取它；首次迁移前必须盘点仍可访问的 deployment URL，并通过 Deployment Protection、删除部署、主机级 WAF 或撤销其 Redis 凭证永久关闭这些历史写入面。它们不会修改 v2 counts，但仍会产生旧 Redis 成本，不能因为 canonical alias 已切换就忽略。

规格或本地实现完成都不等于获准发布。2026-07-11 基线记录 Development、Preview、Production 分别配置了独立 HMAC Secret；本轮不读取或回显 Secret，也不把该历史记录冒充当前环境验证。同一次最后授权回读的远端 WAF active version `6` 有五条托管规则：它们当时已覆盖根 POST、`/rankings` 与 `/rankings/weekly`，但**尚未覆盖本地新增且尚未部署的 `/quota`**。这只是历史基线，本轮没有重新读取远端，不能宣称它仍是当前状态。仓库 WAF 清单现已覆盖 quota，但只有新授权下的 live dry-run、apply 与回读才能证明远端受保护。

目标 WAF 仍为五条，具体原位变化是：

- unsupported-method 规则的读取组加入 `/quota`；
- GET/HEAD `60/10s` 规则加入 `/quota`；
- Preview 与 Production 两条 emergency-stop 路径都加入 `/quota`；
- POST `30/10s` 规则保持不变；不新增规则。

目标读取路径正则为 `^/api/v1/characters/applause/(?:quota|rankings(?:/weekly)?)/?$`；目标紧急停用正则为 `^/api/v1/characters/applause(?:/(?:quota|rankings(?:/weekly)?))?/?$`。完整 condition group 与保护边界以规格第 8.1.2 节为准。

固定发布顺序：

1. 本地 TypeScript/Lua/组件/测试与 WAF 清单已经完成，默认自动化、production build、Playwright 核心流程和真实 Development quota 只读冒烟已经通过；进入远端阶段前仍须完成 opt-in provider contract 与完整浏览器矩阵。
2. 停下并取得远端 WAF **只读 dry-run** 的独立授权；确认 active config、没有外部草稿、规则 ID 唯一及待原位更新集合。
3. 再取得 `--apply` 授权，原子发布并回读；确认五条规则精确匹配、三条保护规则 active、两条紧急规则 inactive、其他 Firewall 配置和优先级完全未变，再次 dry-run 必须为 `5 reusable, 0 to update, 0 to add`。
4. 只有 WAF 回读通过后，才可在用户另行授权下推送 `dev` 并部署含 quota endpoint 的 Preview；不得先暴露 endpoint 再补 WAF。
5. Preview 验证通过后仍需独立 Production 授权，才能发布 `main`。

WAF 配置由以下命令维护：

```bash
pnpm sync:applause:waf
pnpm sync:applause:waf --apply
```

第一条命令始终只读，但本功能仍要求用户先授权远端读取；第二条只在获得单独 apply 授权、没有外部草稿且确有待原位更新或缺失规则时暂存、回读完整草稿、校验并原子发布。唯一同名的托管规则沿用现有 ID 原位更新，只有缺失项才新增；重名或缺少 ID 时直接停止。五条规则中，非法方法拒绝和两个速率规则保持 active；Preview、Production 紧急停用规则保持 inactive。规则只允许匹配 applause API，不得修改现有地区拒绝、Bot Protection、CRS、IP、其他 `/api`、页面、非 applause 规则的任何字段或既有规则优先级。失败后只有能证明草稿完全由本次托管规则变更产生时才自动丢弃；无法排除并发变更时保留草稿并停止，交由人工核对。

2026-07-11 的基线记录是 active version `6`、`5 reusable, 0 to update, 0 to add` 且无未发布草稿；它只证明当时的三资源清单无漂移。当前本地清单加入 quota 后，首次实际 dry-run 应显示四条同 ID 原位更新、POST 规则 reusable，而不是新增第六条规则；以届时 live 回读为准，不能把旧记录当作当前确认。
