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
curl -i http://127.0.0.1:3000/api/v1/characters/applause
```

成功 GET 应包含：

```text
Cache-Control: public, max-age=0, must-revalidate
Vercel-CDN-Cache-Control: public, s-maxage=60
```

本地只验证应用生成的响应头；Vercel CDN 的 `MISS / HIT / STALE` 必须在 Preview 验证。

需要验证真实 KV/Lua provider contract 时执行：

```bash
pnpm test:applause:redis
```

该测试读取本地未跟踪的 `.env.local` 中 `KV_REST_API_*`，使用随机临时命名空间，验证并发累计、精确滑窗解禁、唯一 SHA 的首次 `NOSCRIPT → EVAL` 与后续 warm `EVALSHA`，并只清理本次测试创建的精确数据键；它不会执行全局 `SCRIPT FLUSH`，默认 `pnpm test` 不连接外部服务。

## 成本边界

- 轻量周榜无论返回多少活跃人物都只执行一次 `HMGET`，当前 `166` 人读取 `166` 个 week 字段。完整榜单同样只执行一次 `HMGET`，当前按需读取 `166 × 5 = 830` 个字段；不维护 Sorted Set，也不按人物重复扫描。
- 首屏只请求轻量周榜。完整榜单仅在用户实际打开统计 Popover 后请求，并由同一文档和 `60s` CDN 缓存跨人物共享；hover/focus 不预取。
- CDN 以 `s-maxage=60` 共享成功 GET，不再在 30 秒时提前后台回源；在持续访问下，每个 POP 的常态 Function/KV 回源频率约减半，同时数据年龄上限仍为约 60 秒。
- 每批 POST 是一次逻辑原子脚本操作。warm 路径只发一个外部 `EVALSHA` command/request；仅当 Upstash 明确返回 `NOSCRIPT` 时，cold 路径才追加恰好一个 `EVAL`。若 `B` 是 POST 批次数、`C` 是服务端脚本 cache miss 次数，则外部 Redis commands/requests 为 `B + C`，Vercel Function 冷启动本身不增加 `C`。
- 成功 Lua 内部稳定执行 `TIME + 2 GET + HMGET + 2 SET + HSET = 7` 个内部调用；它们不应与外部 REST/request 或 Upstash 按 command 计费口径混为八条请求。warm 优化不降低每批的一条 command 费用，主要减少 Function 到 Upstash 的请求体、序列化和时延；cold miss 暂时多一条 command。
- 2026-07-11 使用随机 Development 临时键、单人物批次交替采样 `8` 次：直接 `EVAL` 请求体 `12,987B`，warm `EVALSHA` 请求体 `373B`，每批减少 `12,614B / 97.13%`；中位时延从 `70.42ms` 降至 `60.91ms`（减少 `9.51ms / 13.50%`）。时延只代表当次本地到已配置 Upstash 的网络快照，不是 SLA；请求体节省来自固定 Lua source 与 SHA 的差值，更适合作为持续比较基线。
- Redis 故障时实例熔断 30 秒并只放行一个恢复探针；相同应用 `503` 日志也按分类在实例内去重 30 秒，避免故障期间继续放大 KV、Function 时长和日志费用。
- 平台层占用五条自定义 Firewall 规则，其中两条是 Rate Limit；命中 deny/rate limit 的恶意流量不会进入应用 Lua。未启用额外 Analytics、事件表、队列或第二个 Redis 资源。

## Development 测试计数清理

人物计数只保存聚合值，不保存逐次点赞事件。因此一旦出现“Redis 已写入、应用却返回失败”的不确定写入，无法从聚合键反推出其中哪些增量应当撤回。

若 Development 命名空间只包含本地测试数据，当前布局只需处理以下键：

```text
applause:v2:development:counts
applause:v2:development:rl:source:*
applause:v2:development:rl:global
```

操作前先对 `counts` 执行 `HGETALL` 保存备份，并用 `SCAN` 展开来源限流通配模式；确认列表后只对精确键执行 `UNLINK` 或 `DEL`。不得直接删除宽泛的 `applause:*`，Preview 与 Production 必须独立评估。

如果必须保留既有 `v2` 计数，只能在已知应撤回人物、增量和所属 day/week/month/year 的情况下使用一次性 Lua 脚本原子修正同一 Hash 中的五个字段。禁止分别手工修改字段，以免中途失败后造成周期与 total 不一致。

清理完成后先通过轻量周榜确认当前周计数，再通过完整榜单确认五项统计和 `total`。两个响应都只返回永久人物 ID；按 `characterId` 定位本次涉及人物：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings
```

## 发布与 WAF

本地实现完成不等于获准发布。当前 Development、Preview、Production 已分别配置独立 HMAC Secret。五条 WAF 规则已经覆盖 POST 写入路径以及 `/rankings`、`/rankings/weekly` 读取路径；每次调整都必须先完成 dry-run，确认三条保护规则 active、两条紧急停用规则 inactive，再按授权执行原子发布和回读。后续固定顺序为：本地确认 → `dev` Preview → WAF dry-run → 按授权发布新规则 → Preview 验证 → 用户确认 → 发布 `main`。

WAF 配置由以下命令维护：

```bash
pnpm sync:applause:waf
pnpm sync:applause:waf --apply
```

第一条命令始终只读；第二条只在没有外部草稿且确有待原位更新或缺失规则时暂存、回读完整草稿、校验并原子发布。唯一同名的托管规则沿用现有 ID 原位更新，只有缺失项才新增；重名或缺少 ID 时直接停止。五条规则中，非法方法拒绝和两个速率规则保持 active；Preview、Production 紧急停用规则保持 inactive。规则只允许匹配 applause API，不得修改现有地区拒绝、Bot Protection、CRS、IP、其他 `/api`、页面、非 applause 规则的任何字段或既有规则优先级。失败后只有能证明草稿完全由本次托管规则变更产生时才自动丢弃；无法排除并发变更时保留草稿并停止，交由人工核对。

截至 2026-07-11，WAF active version 为 `6`，发布后回读及只读 dry-run 均报告 `5 reusable, 0 to update, 0 to add`，且不存在未发布草稿。
