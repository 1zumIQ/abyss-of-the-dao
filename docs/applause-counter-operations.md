# 人物鼓掌 V1 运维与本地验证

实现契约以 [`docs/applause-counter-spec.md`](./applause-counter-spec.md) 为准。本文件只记录不含密钥的运行步骤；不得把真实 Upstash Token 或 `APPLAUSE_IP_HMAC_SECRET` 提交到仓库、命令日志或测试产物。

## 运行时配置

鼓掌 API 需要以下服务端变量：

```text
VERCEL_ENV=development | preview | production
UPSTASH_REDIS_REST_URL=<对应 Upstash REST URL>
UPSTASH_REDIS_REST_TOKEN=<对应 Upstash REST Token>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 个随机字节>
```

- 三个环境必须使用不同的 HMAC 密钥。
- 本地 production build 通过 `VERCEL_ENV=development` 明确选择 Development 命名空间，不能依赖 `NODE_ENV`。
- 缺少或错误配置时，只有 `/api/v1/characters/**/applause` fail closed 为 `503 + Retry-After: 60`；网站其他页面仍可启动。
- `.env*.local` 已被仓库忽略。密钥只放入本地未跟踪环境文件或 Vercel Secret，不写入本文档。

## 本地 production 验证

在 worktree 根目录执行：

```bash
pnpm build
pnpm preview
```

启动前需通过未跟踪环境文件或进程环境显式提供上述 Development 配置。然后验证：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause
curl -I http://127.0.0.1:3000/api/v1/characters/applause
curl -i http://127.0.0.1:3000/api/v1/characters/%E6%9E%97%E8%8B%A5%E6%82%A0/applause
```

成功 GET 应包含：

```text
Cache-Control: public, max-age=0, must-revalidate
Vercel-CDN-Cache-Control: public, s-maxage=5, stale-while-revalidate=10
```

本地只验证应用生成的响应头；Vercel CDN 的 `MISS / HIT / STALE` 必须在 Preview 验证。

## Development 测试计数清理

人物计数只保存聚合值，不保存逐次鼓掌事件。因此一旦出现“Redis 已写入、应用却返回失败”的不确定写入，无法从聚合键反推出其中哪些增量应当撤回。

若 Development 命名空间只包含本地测试数据，优先完整删除以下五类聚合键，让它们在后续写入时按需重建：

```text
applause:v1:development:total
applause:v1:development:day:*
applause:v1:development:week:*
applause:v1:development:month:*
applause:v1:development:year:*
```

操作前先用 `SCAN` 分别展开四个通配模式，并用 `HGETALL` 保存待删除键的备份；确认列表后只对展开得到的精确键执行 `UNLINK` 或 `DEL`。不得直接删除 `applause:v1:development:*`，因为该范围还包含 `applause:v1:development:rl:*` 限流状态。

如果必须保留既有计数，只能在已知应撤回人物、增量和所属 day/week/month/year 的情况下使用一次性 Lua 脚本原子修正五个桶。禁止分别手工修改五个 hash，以免中途失败后造成周期桶与 total 不一致。Preview 与 Production 必须独立评估，不能因 Development 清理而一并删除。

清理完成后通过以下接口确认所有人物 total 回到预期值：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause
```

## 发布与 WAF

本地实现完成不等于获准发布。固定顺序为：本地确认 → `dev` Preview → 配置 Preview 密钥 → 按规格第 8.1.2 节幂等应用五条 WAF 规则 → Preview 验证 → 用户确认 → 单独配置 Production 密钥 → 发布 `main`。

五条 WAF 规则中，非法方法拒绝和两个速率规则默认 active；Preview、Production 紧急停用规则默认 inactive。规则只允许匹配 applause API，不得修改现有地区拒绝、Bot Protection、CRS、其他 `/api` 或页面。当前 worktree 实现阶段不修改远端 WAF。
