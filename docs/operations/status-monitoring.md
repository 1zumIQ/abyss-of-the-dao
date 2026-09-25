# Production Status 监控配置

> 适用环境：Production
>
> Better Stack 新建入口：
> <https://uptime.betterstack.com/team/t575295/monitors/new?group_id=0>
>
> 决策 ADR：
> [`../decisions/2026-07-28-workshop-monitoring-layering.md`](../decisions/2026-07-28-workshop-monitoring-layering.md)
>
> 本文同时描述目标配置与 2026-07-28 的实际迁移结果；本轮远端修改均通过
> Better Stack MCP 完成。

## 当前执行状态

| 对象 | 当前状态 |
| --- | --- |
| Workshop Production | 已部署；L1 为 `200/schemaVersion 2`，两个 L2 与 L3 均为空 `204` |
| L1 Monitor | `4735518`，`180` 秒，Up，已公开为 `Workshop 浏览` |
| Authoring / Downloads | `4729859` / `4729860`，均为 `1800` 秒，Up |
| 旧 Registry / L3 | `4729858`，已移出状态页，但仍为 `180` 秒 |
| Workshop healthz | `4729863`，仍为 `1800` 秒 |
| Status Page | `256684`，三个 Workshop 资源与页面整体均为 Operational |

Better Stack MCP 当前不提供 Monitor 的更新、暂停或删除操作。因此旧 L3 的改名与
降频、healthz 的提频不能在“Better Stack 只通过 MCP 修改”的约束下完成。不要
创建重复 L3；这会保留旧三分钟唤醒并额外增加一次 Neon 检查。

## 1. 监控原则

- 用户已经能匿名访问的功能优先监控真实公开 URL。
- `healthz` 只证明对应 Next.js zone 已启动，不访问远端依赖。
- `readyz` 按功能拆分，只检查该功能的实际硬依赖，而且只执行只读操作。
- 用户可用性与跨存储完整性审计分开；深度审计不得冒充公开浏览状态。
- 所有 Production `readyz` 共用一个
  `DAOYUAN_PRODUCTION_READINESS_SECRET`，不为组件单独创建 Secret。
- `readyz` 不返回依赖名称、配置、异常或 JSON，只用 HTTP 状态和稳定响应头表达结果。
- Flags 不进入 `readyz`，应由带测试账号的合成检查覆盖。
- Workflow、Cron 与 Runtime Cache 不进入 `readyz`。
- 本次不为 Workshop 每环境单条组合式 Cron Trigger 创建或接入
  Monitor/Heartbeat。

## 2. Production readiness Secret

生成一个 canonical Base64URL 编码的 32 字节随机值：

```bash
node --input-type=module -e \
  "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('base64url'))"
```

在 Cloudflare Workers 中（历史 Vercel 线为 Vercel Environment Variable）：

1. 为 Wiki 与 Workshop 两个 Worker 注入同名 `DAOYUAN_PRODUCTION_READINESS_SECRET`。
2. 只配置 Production 环境。
3. 按 Workers 的 Dashboard 可见 plaintext Text/JSON `vars` 管理，不使用 Worker
   Secret（历史 Vercel 线使用普通 Environment Variable，关闭 Sensitive）。
4. 将同一个变量和值同时配置到 Wiki 与 Workshop Worker。
5. 重新部署两个 Production Worker 后再启用 Better Stack Monitor。

虽然该变量按上述方式不是 Secret 类型，它在安全语义上仍然是 Bearer
凭据。不得放入 URL、query、状态页说明、日志或客户端代码。

在 Better Stack 的 `readyz` Monitor 中统一添加请求头：

```text
Authorization: Bearer <DAOYUAN_PRODUCTION_READINESS_SECRET 的值>
```

Better Stack 的 HTTP Monitor 默认使用 `GET`，也支持自定义请求头和精确期望状态码：
[请求参数与鉴权](https://betterstack.com/docs/uptime/request-parameters-headers-and-http-authentication/)、
[Create monitor 参数](https://betterstack.com/docs/uptime/api/create-a-new-monitor/)。

## 3. 接口契约

| 接口类型 | 鉴权 | 成功 | 其它状态 |
| --- | --- | --- | --- |
| `healthz` | 无 | `204`，空 body | zone 未启用或配置读取失败时 `404` |
| Production `readyz` | `Authorization: Bearer …` | `204`，空 body | 非 Production、Secret 无效或 zone 未启用为 `404`；未授权为 `401`；请求形状无效为 `400`；探针失败为 `503` |

`healthz` 与 `readyz` 都返回：

```text
Cache-Control: no-store
Cloudflare-CDN-Cache-Control: no-store（历史 Vercel 线为 Vercel-CDN-Cache-Control）
X-Content-Type-Options: nosniff
X-Daoyuan-Monitor-Component: <内部组件 ID>
X-Daoyuan-Zone: wiki | workshop
```

`503` 额外返回 `Retry-After: 5`。`readyz` Monitor 必须使用无 query、无 body
的 `GET`。

主域的 Multi-Zone 响应由 Wiki 外层统一写入 `X-Daoyuan-Zone: wiki`；Workshop
readiness 仍保留 `X-Daoyuan-Monitor-Component: workshop-*`。直接 Workshop
origin 才返回 `X-Daoyuan-Zone: workshop`。生产验收应按访问入口选择预期值，
不能把主域的外层 zone header 误判为未执行 rewrite。

## 4. 目标公开组件与主 Monitor

目标状态下每一行对应一个独立 HTTP Monitor，并将它作为同名 Status Page
资源；已有 Monitor 原地复用。使用用户入口域名监控 Workshop，才能同时覆盖
Wiki Multi-Zone rewrite 与 Workshop upstream；不要改成直接 Workshop origin。

| Better Stack Monitor 名称 | URL | 期望状态 | 请求头 | Status Page 公开组件名 | 组件说明 |
| --- | --- | ---: | --- | --- | --- |
| `[Production] 网站与图鉴` | `https://daoyuan.mayuworld.com/` | `200` | 无 | 网站与图鉴 | 道渊主站、页面路由与公开图鉴内容。 |
| `[Production] 账户与登录` | `https://daoyuan.mayuworld.com/api/auth/session` | `200` | 无 | 账户与登录 | 匿名会话读取、Session 配置与登录基础能力；不代表 Discord OAuth 全流程。 |
| `[Production] 点赞与分享` | `https://daoyuan.mayuworld.com/api/readyz/community` | `204` | readiness Bearer | 点赞与分享 | 检查 Applause 配置与 Wiki Upstash Redis；不把 Runtime Cache 当作可用性依赖。 |
| `[Production] Workshop 浏览` | `https://daoyuan.mayuworld.com/workshop/api/registry/packages?limit=1` | `200` | 无 | Workshop 浏览 | 请求真实公开 Registry API，覆盖 Multi-Zone rewrite、Workshop Worker、private current pointer、public immutable Index、正常 verified snapshot cache 与版本化响应编码；不访问 Neon。 |
| `[Production] Workshop 创作` | `https://daoyuan.mayuworld.com/workshop/api/readyz/authoring` | `204` | readiness Bearer | Workshop 创作 | 并行执行 Neon `SELECT 1` 与 private current pointer `HEAD`；`HEAD` 只检查 private Blob 可达性，不承担内容完整性证明。 |
| `[Production] Workshop 下载` | `https://daoyuan.mayuworld.com/workshop/api/readyz/downloads` | `204` | readiness Bearer | Workshop 下载 | 检查正常 materialized Registry reader、代表性 private artifact fact、下载用 Upstash Redis，以及 Auth、HMAC、DPoP 和 private Blob signer 配置；不签发真实下载能力。 |
| `[Production] 小组件 CDN` | `https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/manifest.json` | `200` | 无 | 小组件 CDN | Production Widget release 的可变 manifest 指针；正式发布流程继续负责逐文件字节与缓存策略验证。 |

公共 Monitor 配置：

- Monitor 类型：Expected status code。
- HTTP method：`GET`。
- Check frequency：
  - Workshop `authoring`、`downloads` 与内部 Registry Integrity 三个会访问
    Neon 的 Monitor 统一为 `1800` 秒，并尽量保持在同一分钟；
  - Workshop 浏览、其它不访问 Neon 的公共 Monitor 与内部 `healthz` 使用当前
    Free 账户可选的 `180` 秒。
- Request timeout：默认 `15` 秒。Workshop 下载探针的 Redis 操作截止时间为
  `10` 秒；`[Production] Workshop 下载` Monitor 已于 2026-09-25 调整为
  `30` 秒并回读确认，为并行的 Registry／Neon 检查留出余量。
- Follow redirects：默认关闭，以免错误跳转被当成成功；只有
  `[Production] 网站与图鉴` 开启，因为 `/` 会按用户偏好跳转到当前版本页，
  该 Monitor 应继续验证最终页面为 `200`。
- Verify SSL：开启。
- Regions：至少 Asia；只有确实面向对应地区时再增加 US、EU 或 AU。
- Status Page widget：`history`；公开名称与说明使用上表内容。

当前 Better Stack 账户的 Check frequency 面板可选 `3`、`5`、`10`、`15` 与
`30` 分钟，最长为 30 分钟；[官方说明](https://betterstack.com/docs/uptime/check-frequency/)
只声明 Free 最短 3 分钟、付费最短 30 秒，API 文档没有声明全平台最长值。因此
30 分钟是本账户的当前可配置上限，不写成永久 API 契约。

三个访问 Neon 的 Workshop Monitor 应保持在同一分钟附近执行，避免把一次依赖
检查拆成三个唤醒窗口。Neon Free 在 5 分钟无活动后休眠；忽略真实用户流量、
确认重试与探针执行时间时，30 分钟检查周期的理论上限是每轮约 5 分钟 active、
25 分钟 suspended，即最多约 83.3% 的墙钟时间处于休眠。三分钟的 Workshop
浏览与 `healthz` 不访问 Neon，不计入该预算。Workshop 的 Cloudflare Preview 与
Production 每环境各有一条 maintenance Cron Trigger，目标均为 `10 */2 * * *`；单次
触发并发、有界地组合 assets、publication cleanup 与 Registry 三项 maintenance
service。它在每个偶数小时的 `:10` UTC 执行，尽力与 Monitor
检查簇共用唤醒窗口；同相只优化成本，不参与正确性。

Status Page 可以把一个 Monitor 作为资源，并单独设置公开名称、说明和历史
widget；字段定义见 Better Stack 的
[Status page resource 文档](https://betterstack.com/docs/uptime/api/create-a-new-status-page-resource/)
和 [Widget 类型文档](https://betterstack.com/docs/uptime/working-with-status-pages/widget-types/)。

## 5. 内部诊断 Monitor

以下 Monitor 不放到公开 Status Page。它们用于区分“进程/路由故障”与
“功能依赖或发布控制面故障”。

| Better Stack Monitor 名称 | URL | 期望状态 | 请求头 | 周期 | 内部组件 ID | 说明 |
| --- | --- | ---: | --- | ---: | --- | --- |
| `[Production][Diag] Wiki healthz` | `https://daoyuan.mayuworld.com/api/healthz` | `204` | 无 | 3 分钟 | `wiki-runtime` | 只检查 Wiki Route Handler 可达。 |
| `[Production][Diag] Workshop healthz` | `https://daoyuan.mayuworld.com/workshop/api/healthz` | `204` | 无 | 3 分钟 | `workshop-runtime` | 只检查 Multi-Zone rewrite、Workshop Route Handler 与 enable flag。 |
| `[Production][Integrity] Workshop Registry` | `https://daoyuan.mayuworld.com/workshop/api/readyz/registry` | `204` | readiness Bearer | 30 分钟 | `workshop-registry` | 完整验证 Neon durable state、private pointer、public Index、签名、ETag、长度与 SHA-256；不代表公开浏览状态。 |

两个 `healthz` 不需要 Authorization Header，也不检查 Redis、Neon、Blob、
Flags、Workflow、Cron 或 Runtime Cache。

Registry Integrity 使用两次 authenticated、`useCache: false` 的 Blob GET：
Neon durable state 与 pointer GET 并行，descriptor 验真后再 GET 它指定的
immutable Index。当前 Cloudflare provider 的 R2 对象读取同时返回 ETag、size、
content type 和正文，不再为同一对象额外执行 HEAD；`uploadedAt` 不参与
readiness（历史 Vercel 线为 Vercel Blob
[`get()`](https://vercel.com/docs/vercel-blob/using-blob-sdk#get-a-blob)）。

该探针总预算为 12 秒，必须先于 Better Stack 的 15 秒 timeout 主动结束。本次
不增加分阶段耗时日志或固定次数性能采样。不得记录 URL、token、请求头、签名、
公钥 ID、Provider 响应正文或异常详情。
`ifNoneMatch` 返回 `304` 时没有正文，只能用于未来的连续性检查，不能替代本探针
的周期性正文哈希审计。

### 功能与故障语义

Downloads readiness 使用正常 materialized Registry reader，不调用 Registry
Integrity。存在可下载 release 时，确定性选择首个 release，并从 Neon 读取完全
匹配的 private artifact fact；不存在可下载 release 时，以最小 Neon 连通性查询
作为健康结果。该抽样只证明下载主链路可用，不冒充全量历史 artifact 审计。

| 故障 | 浏览 | 创作 | 下载 | 新发布 |
| --- | --- | --- | --- | --- |
| Neon 暂时不可用 | 保持可用 | 不可用 | 不可用 | 阻断 |
| Public Index 无效 | 不可用 | 保持可用 | 不可用 | 阻断 |
| DB 与 Blob generation 不一致 | 已签名快照有效时仍可浏览 | 按自身依赖判断 | 按代表性下载链路判断 | 阻断 |
| Redis 不可用 | 可用 | 可用 | 不可用 | 不受影响 |
| Workshop Worker 不可达 | 全部不可用 | 全部不可用 | 全部不可用 | 阻断 |

现有 Registry 发布流程在 pointer CAS 前验证新对象、descriptor 与签名，CAS
后读取 pointer 确认目标 descriptor，再完成 durable finalization。发布流程不
调用 HTTP readiness，也不重新下载刚刚验真的 immutable Index。Blob CAS 与
数据库事务不能原子回滚，因此 CAS 后失败沿用既有 retry/reconciliation，不承诺
自动撤回已经切换的 pointer。

### 远端迁移顺序

迁移按以下顺序执行：

1. 先完成 ADR 对应实现和本地验证，包括把 Cloudflare Preview/Production 每环境的
   单条 Cron Trigger 统一为 `10 */2 * * *`，并确认它组合三项 maintenance service。
2. 经明确授权部署 Preview，只验证公开 L1 与构建结果；Production-only
   `readyz` 在 Preview 按契约返回 `404`。
3. 经明确授权部署 Production，但暂不修改 Monitor 或 Status Page。
4. 对 L1、两个 L2 与 L3 各做一次响应契约 smoke check。
5. 新建三分钟的公开 Registry API Monitor，确认成功后把 `Workshop 浏览`
   Status Page 资源切换到它。
6. 保留现有 `/readyz/registry` Monitor，将其改名为内部 Registry Integrity、
   调整为 30 分钟并移出公开 Status Page。
7. 让 Authoring、Downloads 与 Integrity 三个 30 分钟 Monitor 尽量同相。

步骤 1 至 5 已完成。步骤 6 已完成“移出公开 Status Page”，但旧 L3 的改名与
`1800` 秒降频仍受 Better Stack MCP 能力阻塞；步骤 7 中 Authoring 与 Downloads
已为 `1800` 秒，Integrity 仍为 `180` 秒。状态页维护报告的 resolved update 被
MCP/API 以 `422` 拒绝，因此在 L1 切换后重新关联三个已恢复的 Workshop 资源，
既有维护报告保留为历史记录，页面聚合状态已恢复 Operational。

本轮部署与远端修改已获用户明确授权。后续保存仍按仓库权限边界单独确认。

## 6. 后续合成检查

Flags 是 user/subject 相关准入判断，不能由匿名 `readyz` 正确判断。后续单独创建
一个带专用测试账号的浏览器合成检查：

1. 完成测试账号登录。
2. 访问 `https://daoyuan.mayuworld.com/workshop`。
3. 验证没有进入 preparing/denied 页面。
4. 验证 Registry 目录的稳定可见元素。
5. 将该检查关联到 `Workshop 浏览`，或单独公开为 `Workshop 准入`。

测试账号凭据使用合成检查自己的安全变量，不能复用
`DAOYUAN_PRODUCTION_READINESS_SECRET`。

## 7. 明确不创建的监控

| 项目 | 本次处理 |
| --- | --- |
| Workshop 每环境单条 maintenance Cron Trigger | 不创建 Monitor/Heartbeat；一次触发组合以下三项 service |
| Registry maintenance service | 不单独创建 Monitor/Heartbeat |
| Asset cleanup maintenance service | 不单独创建 Monitor/Heartbeat |
| Publication cleanup maintenance service | 不单独创建 Monitor/Heartbeat |
| Workflow | 不进入 `readyz`；未来检查最后成功心跳、队列积压与最老非终态任务年龄 |
| Runtime Cache | 不监控为 readiness；它只影响性能 |
| Flags | 不进入 `readyz`；由测试账号合成检查覆盖 |

因此本次 Better Stack Heartbeat 数量为 **0**。未来真正接入周期任务时，应让任务
在成功完成后调用 Heartbeat，而不是在 `readyz` 中现场启动任务；Better Stack
Heartbeat 的 frequency、grace period 与失败上报语义见
[Cron and heartbeat monitor](https://betterstack.com/docs/uptime/cron-and-heartbeat-monitor/)。

## 8. 部署后验收

先验证公开 liveness：

```bash
curl --fail-with-body --include \
  https://daoyuan.mayuworld.com/api/healthz

curl --fail-with-body --include \
  https://daoyuan.mayuworld.com/workshop/api/healthz
```

再逐个验证 Production readiness：

```bash
curl --fail-with-body --include \
  "https://daoyuan.mayuworld.com/workshop/api/registry/packages?limit=1"

curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/api/readyz/community

curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/workshop/api/readyz/registry

curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/workshop/api/readyz/authoring

curl --fail-with-body --include \
  --header "Authorization: Bearer ${DAOYUAN_PRODUCTION_READINESS_SECRET}" \
  https://daoyuan.mayuworld.com/workshop/api/readyz/downloads
```

公开 Registry API 应返回 `200` 与当前版本化 JSON envelope。`readyz` 成功状态
为 `204`、body 为空，并满足上文所述主域/直连 zone header 契约；两类
Cache-Control 都应为 `no-store`。未携带 Bearer 的 `readyz` 应返回 `401`；
Preview 或 Development 的同一路径应返回 `404`。

Production 部署后、切换远端 Monitor 前，对浏览、创作、下载与 Integrity 各做
一次响应契约 smoke check；不进行固定次数的性能采样。
