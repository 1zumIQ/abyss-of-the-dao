# 人物点赞 V1 运维与本地验证

实现契约以 [`docs/applause-counter-spec.md`](./applause-counter-spec.md) 为准。本文件只记录不含密钥的运行步骤；不得把真实 Upstash Token 或 `APPLAUSE_IP_HMAC_SECRET` 提交到仓库、命令日志或测试产物。

## 运行时配置

点赞 API 需要以下服务端变量：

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
Vercel-CDN-Cache-Control: public, s-maxage=30, stale-while-revalidate=30
```

本地只验证应用生成的响应头；Vercel CDN 的 `MISS / HIT / STALE` 必须在 Preview 验证。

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

清理完成后先通过批量接口确认当前周计数，再对本次涉及的每个人物使用规范名称单人物接口确认五项统计和 `total`。批量接口不再返回累计总计，不能用它验证 `total`：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause
curl -i http://127.0.0.1:3000/api/v1/characters/%E6%9E%97%E8%8B%A5%E6%82%A0/applause
```

## 发布与 WAF

本地实现完成不等于获准发布。固定顺序为：本地确认 → `dev` Preview → 配置 Preview 密钥 → 按规格第 8.1.2 节幂等应用五条 WAF 规则 → Preview 验证 → 用户确认 → 单独配置 Production 密钥 → 发布 `main`。

五条 WAF 规则中，非法方法拒绝和两个速率规则默认 active；Preview、Production 紧急停用规则默认 inactive。规则只允许匹配 applause API，不得修改现有地区拒绝、Bot Protection、CRS、其他 `/api` 或页面。当前 worktree 实现阶段不修改远端 WAF。
