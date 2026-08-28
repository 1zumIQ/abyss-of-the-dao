# Discord 认证与人物点赞运维手册

实现契约以 [`docs/architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md) 和 [`docs/architecture/applause-counter-spec.md`](../architecture/applause-counter-spec.md) 为准。本文只记录不含密钥的当前运行步骤。

## 1. 运行时配置

```text
DAOYUAN_ENVIRONMENT=development | preview | production（历史 Vercel 线使用 VERCEL_ENV）
KV_REST_API_URL=<Redis REST URL>
KV_REST_API_TOKEN=<Redis REST Token>
APPLAUSE_IP_HMAC_SECRET=<标准 Base64，解码后至少 32 字节；账户额度与来源限流共用>
DAOYUAN_AUTH_SESSION_SECRET=<标准 Base64，解码后恰好 32 字节>
DAOYUAN_AUTH_ORIGIN=<当前环境精确 origin>
DAOYUAN_DISCORD_CLIENT_ID=<Discord application client id>
DAOYUAN_DISCORD_CLIENT_SECRET=<Discord application secret>
APPLAUSE_CRON_TOKEN=<任意随机串；周界 cron 内部失效路由的共享凭证>
```

- Production、Preview、Development 的 Redis namespace、共享 HMAC 与会话密钥必须分别隔离。
- `APPLAUSE_CRON_TOKEN` 是 Cloudflare Wiki Worker 周界 cron（每周日 16:05 UTC = 北京时间周一 00:05）的内部请求凭证：`scheduled()` 把它作为 `x-applause-cron-token` header 派发到 `POST /api/cron/applause-revalidate`，route 校验后才执行 `revalidatePath` 失效所有 Gallery 版本页与排行榜 layout。未配置该变量时 cron 与 route 都 fail closed（跳过并记录日志，返回 403），不影响公开页面；Vercel 线不配置 cron，只依赖页面级 `revalidate = 604800` 兜底。
- Production 使用独立 Discord Application。Preview 与 Development 使用另一个非生产 Application。
- Production、Preview 和 Development 的 callback 都由 `DAOYUAN_AUTH_ORIGIN` 补全，且不带查询参数。
- Preview Discord Application 注册裸 callback。测试者经 Preview 域名（`preview.daoyuan.mayuworld.com`）进入；Cloudflare 线不配置 Vercel Deployment Protection，禁止把任何自动化 bypass token 放入 OAuth URL。
- 从 Vercel Preview 环境删除历史遗留的 `VERCEL_AUTOMATION_BYPASS_SECRET`；认证运行时不读取该变量。
- `DAOYUAN_AUTH_ORIGIN` 必须与当前部署的 callback 和 DPoP 资源公开 origin 一致，不得使用 Deployment 请求的 Host、forwarded header 或代理后的内部请求 URL 动态拼接。
- `.env*.local` 保持未跟踪。不得在命令、日志、截图、测试产物或文档中回显 Secret、Token、Cookie、OAuth code/state 或 Discord ID。

缺少认证或账户密钥时，登录、quota 与点赞 POST fail closed；公开页面和榜单仍可用。缺少 Redis 配置时榜单同样按现有存储故障契约返回 `503`。

## 2. Discord Application 检查

在 Discord Developer Portal 分别检查生产和非生产 Application：

1. redirect URI 与本节列出的 exact callback 完全一致，包括 scheme、host、port 与 path。
2. 不配置 wildcard redirect。
3. OAuth scope 只由应用请求 `identify`；服务不申请服务器列表权限，也不调用服务器列表 API。
4. Client Secret 只存在于 Cloudflare Workers 环境配置（历史 Vercel 线为 Vercel Secret）或本地未跟踪环境文件。
5. 修改 redirect 或 secret 后，分别验证目标环境，不能拿 Preview 的成功代替 Production。

## 3. 本地开发

先确认端口 `3000` 是否已由本项目提供服务；可复用时不要另起实例。否则执行：

```bash
pnpm dev:wiki
```

本地 OAuth 使用 `http://127.0.0.1:3000`，不要在同一次流程中混用 `localhost`，否则 Cookie、origin、state 与 callback 不属于同一站点上下文。

公开读取冒烟：

```bash
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -I http://127.0.0.1:3000/api/v1/characters/applause/rankings/weekly
curl -i http://127.0.0.1:3000/api/v1/characters/applause/rankings
curl -I http://127.0.0.1:3000/api/v1/characters/applause/rankings
```

未登录的个性化接口必须拒绝：

```bash
curl -i http://127.0.0.1:3000/api/auth/session
curl -i http://127.0.0.1:3000/api/v1/characters/applause/quota
curl -I http://127.0.0.1:3000/api/v1/characters/applause/quota
curl -i 'http://127.0.0.1:3000/api/v1/characters/applause/quota?characterId=1'
curl -i http://127.0.0.1:3000/api/v1/characters/applause \
  -H 'Content-Type: application/json' \
  -H 'Origin: http://127.0.0.1:3000' \
  -d '{"schemaVersion":2,"data":{"increments":[{"characterId":1,"delta":1}]}}'
```

预期：

- `/api/auth/session` 为 `200`、`authenticated:false`、`private, no-store`。
- quota GET/HEAD 为 `401 UNAUTHORIZED`，没有 `RateLimit`。
- POST 为 `401 UNAUTHORIZED`，人物 counts 不变。
- 无 `Origin` 的 POST 即使带有效会话也为 `403 FORBIDDEN`，且不读取 body 或访问 Redis。

不要通过手工构造会话 Cookie 或在 shell 中打印真实 Cookie 来验证已登录路径。使用浏览器完成 Discord OAuth，再在 DevTools Network 中检查请求/响应；需要自动化时注入测试专用的服务端 session fixture。

## 4. 已登录 API 检查

### 4.1 会话

- `GET /api/auth/session` 返回 `authenticated:true`、profile、随机 `sessionKey` 与 fixed expiry。
- body、headers、Network URL 与 BroadcastChannel 中不得出现 Discord ID、guild 或 OAuth token。
- 连续读取不会改变 Cookie expiry。
- `POST /api/auth/logout` 清除主会话和当前顶层分区的 embed 会话；Discord 授权本身仍存在。

### 4.2 quota

已登录 quota GET/HEAD 固定为 `204`、零字节、无 `Content-Type`：

```text
Date: <合法 HTTP date>
Cache-Control: private, no-store
RateLimit: "applause-day";r=<0..200>;t=<1..86400>
```

- `?characterId=<active id>` 的 scoped quota 同时返回：

```text
RateLimit: "applause-day";r=<0..200>;t=<1..86400>, "applause-character-day";id=<characterId>;r=<0..80>;t=<1..86400>
```

- 部署后平台会剥离 `Cloudflare-CDN-Cache-Control`（历史 Vercel 线为 `Vercel-CDN-Cache-Control`），浏览器不应期待看到它。
- quota 不应命中 CDN 或 Runtime Cache。
- `Date + t` 与下一个北京时间零点误差最多 `1s`。
- GET 与 HEAD 都不得创建、续期或迁移 account-day key。
- bare `r` 表示当前 Discord 账户到每日 `200` 次总软入场门槛的剩余成功增量；角色 item 的 `r` 表示到当前角色每日 `80` 次软入场门槛的剩余成功增量。两者都不是请求次数或硬上限，成功越额后为 `0`。
- scoped quota 只允许一个有效 `characterId`；重复、空值、未知角色或其他 query 为 `400`。
- 不发送会错误表达硬配额的 `RateLimit-Policy`，也不发送账户 identifier。

### 4.3 点赞

- POST 成功 `200` 携带账户总 policy，并为请求中的每个角色携带最新角色 policy。
- 总额度或角色子额度 `429` 同时携带 `Retry-After` 与可判定阻断维度的 `RateLimit`，所有 reset 指向同一零点。
- 来源短期 `429`、`401`、`403`、`503` 与 WAF 响应不保证 `RateLimit`。
- POST JSON 使用 `{"schemaVersion":2,"data":{...}}` Envelope，请求总增量硬上限为 `100`；人物五项聚合计数保持现有契约。服务端在迁移窗口内仍读取 legacy flat v1，但所有新请求、响应和 Runtime Cache value 只写 v2。
- 普通短按按 `1s` idle、最多 `3s` 跨角色合批。连续长按和 quota fallback 固定单角色，并在 `min(账户剩余, 角色剩余)`、释放、取消、自动停止或页面生命周期边界立即刷批；scoped quota 失败最多放行一个 `80` 批次。
- 会话过期后的下一次 POST 为 `401`；客户端回滚未确认状态、显示“登录已过期”且不重试。

## 5. 浏览器验收

### 5.1 主站

1. 未登录打开 Gallery，确认公开周榜/计数可见，不出现主动登录提示。
2. 打开 Action Drawer，确认“设置”按钮进入无 URL 变化的设置 Dialog。
3. 设置 Dialog 未登录态只显示“账户”、权限说明与 Discord 登录；桌面为侧栏，移动端为顶部选择器。
4. 桌面点击登录，验证 popup；阻止 popup 后验证当前标签页 fallback；移动模拟验证直接 current-tab。
5. 取消 Discord 授权，确认回到来源 Dialog 的内联错误，无 toast、无自动重试。
6. 成功后确认 profile、头像、连接状态、“赞数”及“每天 0 点（北京时间）刷新”。
7. 从轻量 Dialog 登录成功时 Dialog 自动关闭且只显示 toast“Discord 已连接”；原点赞不重放。
8. 从完整设置登录成功时设置保持打开。
9. 退出后公开内容仍在，下一次点赞再次打开轻量 Dialog。

### 5.2 点赞

1. 未登录第一次点击时按钮 busy，人物计数不增加；会话检查完成后出现轻量 Dialog。
2. 已登录时，primary pointer down 或首次非 repeat `Space / Enter` keydown 按需预取账户总 quota 与当前角色 quota；`399ms` 内释放只增加 `1`，`400ms` 进入连续点赞并立即生成第 `1` 次，之后固定 `25 次/秒`，最多生成 `min(账户剩余, 角色剩余)`，全新自然日单角色最多 `80`。
3. 识别前移动、滚动或离开按钮不增加；系统 key repeat、尾随 click、pointer capture 漂移、blur、hidden 与 pagehide 不得造成重复或后台补增量。
4. 账户或角色权威剩余额度为 `50` 时手势最多生成 `50`；quota pending 时首批不上网，scoped quota 失败只放行一个单角色、最多 `80` 的批次，并等待 POST 双 policy `RateLimit` 决定后续。
5. 同一 page session 打开设置、短按和长按时，总额度 GET 继续复用；每个已触达角色的 scoped quota GET 最多一次。
6. 切换 Discord 账户后，旧账户的额度快照、pending、长按会话与 exhausted 状态不继承。
7. 模拟 POST `401`，确认当前批及后续长按状态回滚、无重试且出现“登录已过期”。
8. 总额度或角色子额度归零后，按钮仍可打开双环额度查看模式，但不生成增量或启动长按；该模式由外部点击或 `Escape` 关闭，不自动关闭。
9. 双环外圆金色表示总额度、内圆玉绿色表示角色额度；中央显示两者最小值并跟随约束圆环颜色，相等时内圆优先。
10. 到北京时间 reset 后两种额度恢复，人物聚合计数不重置。

### 5.3 榜单按需读取

使用浏览器 DevTools Network，分别过滤 `/rankings/weekly` 与 `/rankings`：

1. 刷新 Gallery 后 weekly 只因当前 page session 数据缺失读取一次；页面持续停留至少 `30s`，不得出现按 `11s`/`15s` 周期重复请求。
2. 同周内切换后台再恢复可见、打开并关闭人物 Modal、以及在已有同周快照时进入独立人物表面，都不得仅因快照年龄再次读取 weekly。
3. 每次从 `legacy`（传统）或随机模式显式切换到热度周榜排序都读取一次 weekly；请求仍在途时重复触发只保留一个请求。
4. 人物 embed 可在隐藏预热 iframe 挂载时读取一次 weekly；真正激活已预热 Modal 时不得再发第二次。保持 embed 打开不轮询。
5. 在可控时钟测试中越过北京时间周一 `00:00`：可见且存在已挂载人物/Gallery 表面时只读取一次 weekly；页面隐藏时先不读取，恢复可见后读取一次。
6. 热度统计每次从关闭变为打开都读取一次 full；保持打开至少 `30s` 不得重复读取，关闭后再次打开应再次读取。快速重开且前一请求仍在途时不得并发重复。
7. full 成功后，本周人物计数与 rank 徽标同步更新；已有同周 featured Top 仍保留。本地点赞 exact `200` 后人物、weekly 与已加载 full 均由 POST 响应校准。
8. weekly/full 失败后不定时重试；分别通过下次挂载/显式热度排序或下次打开热度统计触发重试。

上述客户端规则不改变服务端缓存。Network 请求仍可能命中 CDN；`15s` 只描述 Runtime Cache/CDN 从原始 `asOf` 计算的服务端传播预算，不是浏览器刷新间隔。

### 5.4 SillyTavern embed

使用真实 `127.0.0.1:8000` SillyTavern 或项目 fixture 验证人物 embed：

1. iframe sandbox 含 `allow-storage-access-by-user-activation`、popup 与 escape token，且 `allow` 属性显式包含 `storage-access`。
2. 主站已有登录且 Storage Access 已授权时，点击可直接确认会话并只执行一次原点赞。
3. 尚未授权 Storage Access 时，只在点赞用户手势内请求；拒绝后显示轻量 Dialog。
4. 没有既有登录时，第一次点赞只打开轻量 Dialog；第二次明确点击才打开外部 Discord 授权。
5. OAuth 成功后 popup 以 exact origin/source 消息返回，grant 只兑换一次，并在当前顶层站点建立 partitioned Cookie。
6. popup blocked 时宿主不导航，保留可再次点击的登录链接。
7. 错误 origin、错误 source、`*`、null origin 与重复 grant 全部拒绝。
8. embed 不显示设置或退出；Lore embed 不显示点赞。

旧 WebView、file 页面或外部浏览器丢失 opener 只 best-effort。不得为了兼容放宽 postMessage 或 CORS。

## 6. Redis provider contract

默认测试不连接外部 Redis。只在明确授权的 Development 临时 namespace 运行：

```bash
pnpm test:applause:redis
```

provider 测试必须使用随机精确前缀，并在结束时只清理本次创建的 key。至少验证：

- bare/scoped quota 都只读同一个 account-day value；scoped 只额外返回 envelope 中目标角色的额度，两者都零写入。
- 总额度 `190+20→210`、当前 writer 的 `199+100→299`、旧 writer 已持久化 `300..399` 的兼容读取与随后拒绝。
- 角色子额度 `70+20→90`、`79+100→179`、达到 `80` 后拒绝、混合批次任一角色耗尽时整批零部分写入。
- legacy `[1, dayBucket, total]` 在 quota 读取后保持原值，首次成功 POST 才原子迁移为 `{"schemaVersion":2,"data":...}` envelope；失败与额度拒绝不得触发迁移。
- 当前 envelope 的 `accountAppliedDelta`、`characterAppliedDeltas`、条目数量和聚合一致性严格校验；account-day/source WRONGTYPE、未知 schema 或损坏 value 零部分写入并 fail closed。
- 人物 counts、source、账户总额度和全部角色子额度同一 Lua 原子提交。
- 两个脚本各自 `NOSCRIPT → EVAL` 冷路径与 warm `EVALSHA`。
- Redis `TIME` 驱动的北京时间 bucket、TTL 和 reset。
- standby standalone-global retirement sentinel 仍使对应冻结 writer fail closed。
- account Redis key 只含用途分离 HMAC，不含原始 Discord ID。

测试不得执行全局 `SCRIPT FLUSH`，不得扫描或删除不属于随机测试前缀的 key，不得把真实 identifier 输出到测试日志。

## 7. 数据键与 Development 清理

当前键：

```text
applause:v2:development:counts
applause:v2:development:rl:source:*
applause:v2:development:rl:account-day:v1:*
daoyuan:auth:development:embed-grant:v1:*
```

旧 `applause:v2:development:rl:fingerprint-day:v1:*` 不再参与当前读写，按 TTL 自然过期，不需要迁移或主动删除。

操作前：

1. 对 counts 精确 `HGETALL` 并保存备份。
2. 用 `SCAN` 分别展开临时 key 的精确 pattern。
3. 人工确认列表，只对精确 key 执行 `UNLINK` 或 `DEL`。
4. 禁止删除宽泛的 `applause:*` 或 `daoyuan:auth:*`。

额度重置只删除同一 HMAC 账户的精确 account-day key；账户总额度和角色子额度位于同一 envelope，不存在成对清理或部分状态。该操作只允许在可丢弃的 Development 数据中执行，Preview 与 Production 需要单独审批。人物 counts 无事件明细，不能从公开聚合值推导或撤回某个账户的历史点赞。

既有 `applause:v2:{environment}:rl:global` retirement sentinel 是长期兼容栅栏，不属于清理数据。只要任何旧 deployment 仍有对应 Redis 写权限，就禁止删除或改写。

## 8. 排行榜缓存与纠错

正常链路不主动 purge；Cloudflare 每次直读 Upstash，并只在 CDN 使用短缓存。人工修正
counts 后，若允许最多 `15s` 的旧值传播，只需等待窗口结束并显式刷新 weekly/full。
错误值绝不能继续返回时，才对目标环境执行前台 purge。

Cloudflare 的 `Cache-Tag` 是字面精确匹配，不支持 glob。当前两个合法 tag 为：

```text
applause-rankings:v2:preview
applause-rankings:v2:production
```

取得目标环境的独立外部写入授权，并确认 `CLOUDFLARE_API_TOKEN` 只具备目标 zone 的
Cache Purge 权限后，只运行对应环境的一条命令；不得把 `*` 作为 tag 发送：

```bash
curl --silent --show-error --fail-with-body \
  --request POST \
  "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache" \
  --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  --header "Content-Type: application/json" \
  --data '{"tags":["applause-rankings:v2:preview"]}'

curl --silent --show-error --fail-with-body \
  --request POST \
  "https://api.cloudflare.com/client/v4/zones/${CLOUDFLARE_ZONE_ID}/purge_cache" \
  --header "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
  --header "Content-Type: application/json" \
  --data '{"tags":["applause-rankings:v2:production"]}'
```

响应必须解码并确认顶层 `success = true`；随后分别回读 weekly 与 full，确认新请求不再
返回旧 authority 数据。tag 是显式运维 purge 的唯一入口，缓存分层见
[`wiki-cloudflare-runtime.md`](../architecture/wiki-cloudflare-runtime.md)。

历史 Vercel 线的普通失效保留：

```bash
vercel cache invalidate --tag applause-rankings:v2:preview
vercel cache invalidate --tag applause-rankings:v2:production
```

错误值绝不能再返回时，历史 Vercel 线使用：

```bash
vercel cache dangerously-delete --tag applause-rankings:v2:preview --yes
vercel cache dangerously-delete --tag applause-rankings:v2:production --yes
```

每组都只运行目标环境对应的一条。Cloudflare purge 与 Vercel 前台删除都可能造成 cache
stampede，只用于人工迁移或紧急纠错。本地 development 等待最多 `15s` 或重启本地 dev
（`pnpm dev:wiki`），不能用远端 development tag no-op 代替。

这里的 `15s` 只约束服务端 Runtime Cache/CDN。正常客户端不会在等待窗口结束后自动 revalidate；人工纠错验收必须显式刷新页面、重新启用热度排序或重新打开热度统计来发起新读取。

## 9. WAF

WAF 继续保护：

- applause POST 的方法与边缘 rate limit：Cloudflare 当前使用强制 colo identity + 来源 IP，只有具备 Bot Management/JA4 entitlement 并经独立评审后才加入 JA4；历史 Vercel 线使用 IP + JA4。
- quota、weekly、full GET/HEAD 的方法与读取 rate limit。
- Preview 和 Production 的 applause API 紧急停用规则。
- Discord auth start/callback/session/avatar/bootstrap/logout 的异常速率与 DDoS 由平台现有能力保护；新增规则必须先独立审查，不能挤占或无意扩大 applause 五条托管规则。

仓库 applause WAF 清单按构建 Provider 单选。当前生产平台为 Cloudflare WAF：清单翻译为
Rulesets API 的 custom 与 ratelimit phase；`CLOUDFLARE_ZONE_ID` 也可改为
`--zone-id <id>`：

```bash
DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare CLOUDFLARE_ZONE_ID=<zone-id> \
  pnpm sync:applause:waf
DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare CLOUDFLARE_ZONE_ID=<zone-id> \
  pnpm sync:applause:waf --apply
```

历史 Vercel 线使用 Project Firewall：

```bash
DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel pnpm sync:applause:waf
DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel pnpm sync:applause:waf --apply
```

每组第一条是只读 plan，第二条才写入远端。Cloudflare 规则以稳定 `ref` 管理并在 apply
后回读；默认 rate-limit characteristics 是强制的 colo identity 加来源 IP，只有账号
具备 Bot Management/JA4 entitlement 时才另行评审加入 JA4。历史 Vercel 线的
draft/publish/discard 保护保持不变。所有命令都需要用户对当前远端阶段的明确授权；
apply 后必须确认托管规则身份、状态、路径与其他 Firewall/WAF 配置未变化，再次
dry-run 必须零 drift。

## 10. 发布顺序

历史 Vercel Wiki 构建的 Preview/Production Project 必须各自配置非空
`NEXT_PUBLIC_ASSET_CDN_BASE_URL`；它是公开构建输入但保持 fail-closed，不能借用
Cloudflare 的 `DAOYUAN_ASSET_ORIGIN` 或在代码中设置 fallback。

1. 本地完成 docs、代码、单元/组件测试、typecheck、lint、两套 production build 与浏览器矩阵。
2. 用 Development 临时 namespace 完成 opt-in Redis provider contract；不得用规格预期代替实测成本。
3. 确认目标环境没有依赖升级前二进制的回滚计划；首次成功写入 v2 后，旧二进制对该账户只会 fail closed 为 `503`。
4. 取得 WAF dry-run 授权并回读 current active config。
5. 如有变更，另取 WAF apply 授权并验证零 drift。
6. 只有用户另行授权，才推送 `dev-cf` 并部署 Cloudflare Preview。
7. Preview 验证 OAuth callback、Cookie、Redis namespace、真实 SillyTavern embed、v1 Lazy Migration 与 WAF。
8. 只有独立 Production 授权，才推送 `main-cf`。

不得先暴露新 endpoint 再补 WAF，不得把本地通过描述为线上已部署，也不得用 Preview 成功代替 Production 验证。

## 11. 回滚与已接受限制

- 回滚应用不会回滚已经成功写入的人物聚合计数。
- 新代码可读取旧 v1 三元组，quota GET/HEAD 不写回，首次成功 POST 才 Lazy Migration；部署不需要手工 Redis migration。
- 升级前二进制无法读取 `schemaVersion: 2` envelope：quota GET/HEAD 与 POST 会因确定性存储解码失败返回 `503`。一旦任何账户已迁移，不得回滚到升级前版本；使用修复后的兼容版本滚动前进，必要时先启用 WAF emergency-stop。
- envelope 仍位于原 account-day key；key namespace 中的 `v1` 是 key derivation 版本，不是 JSON value schema。不要为 schema 升级新增平行额度 key。
- 旧浏览器指纹日 key 自然过期，不与账户额度 key 迁移或互相读取。
- 回滚到匿名旧部署会重新开放匿名写入。仍可访问且持有 Redis 凭证的历史 Vercel Deployment URL 同样可绕过当前认证；本版本明确不新增 Deployment Protection 或旧部署清理。
- 如果必须紧急停止写入，优先启用目标环境既有 WAF emergency-stop，再确认在途请求排空；不要用删除 Redis key 代替停止流量。
- Discord 或 Storage Access 故障不影响公开页面和榜单。认证/点赞写入 fail closed，客户端不自动重试。
