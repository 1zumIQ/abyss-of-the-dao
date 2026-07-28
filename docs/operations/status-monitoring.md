# Production Status 监控配置

> 适用环境：Production
>
> Better Stack 新建入口：
> <https://uptime.betterstack.com/team/t575295/monitors/new?group_id=0>
>
> 本文只描述要手工创建的 Monitor 与 Status Page 组件，不执行远端创建。

## 1. 监控原则

- 用户已经能匿名访问的功能优先监控真实公开 URL。
- `healthz` 只证明对应 Next.js zone 已启动，不访问远端依赖。
- `readyz` 按公开组件拆分，只检查该组件的硬依赖，而且只执行只读操作。
- 所有 Production `readyz` 共用一个
  `DAOYUAN_PRODUCTION_READINESS_SECRET`，不为组件单独创建 Secret。
- `readyz` 不返回依赖名称、配置、异常或 JSON，只用 HTTP 状态和稳定响应头表达结果。
- Flags 不进入 `readyz`，应由带测试账号的合成检查覆盖。
- Workflow、Cron 与 Runtime Cache 不进入 `readyz`。
- 本次不创建或接入 Workshop 三条 Cron 的 Monitor/Heartbeat。

## 2. Production readiness Secret

生成一个 canonical Base64URL 编码的 32 字节随机值：

```bash
node --input-type=module -e \
  "import { randomBytes } from 'node:crypto'; console.log(randomBytes(32).toString('base64url'))"
```

在 Vercel 中：

1. 新建 `DAOYUAN_PRODUCTION_READINESS_SECRET`。
2. 只勾选 Production。
3. 使用普通 Environment Variable，关闭 Sensitive。
4. 将同一个变量和值同时连接到 Wiki 与 Workshop Project。
5. 重新部署两个 Production Project 后再启用 Better Stack Monitor。

虽然 Vercel 变量类型按要求不是 Sensitive，它在安全语义上仍然是 Bearer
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

所有新增接口都返回：

```text
Cache-Control: no-store
Vercel-CDN-Cache-Control: no-store
X-Content-Type-Options: nosniff
X-Daoyuan-Monitor-Component: <内部组件 ID>
X-Daoyuan-Zone: wiki | workshop
```

`503` 额外返回 `Retry-After: 5`。Monitor 必须使用无 query、无 body 的 `GET`。

## 4. 要创建的公开组件与主 Monitor

以下每一行创建一个独立 HTTP Monitor，并将它作为同名 Status Page
资源。使用用户入口域名监控 Workshop，才能同时覆盖 Wiki Multi-Zone rewrite
与 Workshop upstream；不要改成直接 Workshop origin。

| Better Stack Monitor 名称 | URL | 期望状态 | 请求头 | Status Page 公开组件名 | 组件说明 |
| --- | --- | ---: | --- | --- | --- |
| `[Production] 网站与图鉴` | `https://daoyuan.mayuworld.com/` | `200` | 无 | 网站与图鉴 | 道渊主站、页面路由与公开图鉴内容。 |
| `[Production] 账户与登录` | `https://daoyuan.mayuworld.com/api/auth/session` | `200` | 无 | 账户与登录 | 匿名会话读取、Session 配置与登录基础能力；不代表 Discord OAuth 全流程。 |
| `[Production] 点赞与分享` | `https://daoyuan.mayuworld.com/api/readyz/community` | `204` | readiness Bearer | 点赞与分享 | 检查 Applause 配置与 Wiki Upstash Redis；不把 Runtime Cache 当作可用性依赖。 |
| `[Production] Workshop 浏览` | `https://daoyuan.mayuworld.com/workshop/api/readyz/registry` | `204` | readiness Bearer | Workshop 浏览 | 读取 Neon durable Registry head/snapshot/object、private current pointer 与公开 immutable Registry Index，并完成信任根、签名与内容完整性验证。 |
| `[Production] Workshop 创作` | `https://daoyuan.mayuworld.com/workshop/api/readyz/authoring` | `204` | readiness Bearer | Workshop 创作 | 对 Neon 执行 `SELECT 1`，并对 private Blob current pointer 执行 `HEAD`；不启动发布 Workflow。 |
| `[Production] Workshop 下载` | `https://daoyuan.mayuworld.com/workshop/api/readyz/downloads` | `204` | readiness Bearer | Workshop 下载 | 检查 Registry、Neon、下载用 Upstash Redis，以及 Auth origin、Session、subject HMAC 和 Blob 环境配置；不签发真实下载能力。 |
| `[Production] 小组件 CDN` | `https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/manifest.json` | `200` | 无 | 小组件 CDN | Production Widget release 的可变 manifest 指针；正式发布流程继续负责逐文件字节与缓存策略验证。 |

公共 Monitor 配置：

- Monitor 类型：Expected status code。
- HTTP method：`GET`。
- Check frequency：
  - Workshop `registry`、`authoring`、`downloads` 三个会访问 Neon 的
    `readyz` 统一为 `1800` 秒；
  - 其它不访问 Neon 的公共 Monitor 与内部 `healthz` 使用当前 Free 账户可选的
    `180` 秒。
- Request timeout：`15` 秒。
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

三个 Workshop `readyz` 应保持在同一分钟附近执行，避免把一次依赖检查拆成三个
Neon 唤醒窗口。Neon Free 在 5 分钟无活动后休眠；忽略真实用户流量、确认重试与
探针执行时间时，30 分钟检查周期的理论上限是每轮约 5 分钟 active、25 分钟
suspended，即最多约 83.3% 的墙钟时间处于休眠。Workshop 三条 Vercel
maintenance Cron 固定在 `00:10`、`08:10`、`16:10` UTC，尽力与当前约
`:10`/`:40` UTC 的 Monitor 检查簇共用唤醒窗口；该同相只是成本优化，不参与
正确性。

Status Page 可以把一个 Monitor 作为资源，并单独设置公开名称、说明和历史
widget；字段定义见 Better Stack 的
[Status page resource 文档](https://betterstack.com/docs/uptime/api/create-a-new-status-page-resource/)
和 [Widget 类型文档](https://betterstack.com/docs/uptime/working-with-status-pages/widget-types/)。

## 5. 内部诊断 Monitor

以下两个 Monitor 推荐创建，但不必放到公开 Status Page。它们用于区分
“进程/路由故障”与“依赖 readiness 故障”。

| Better Stack Monitor 名称 | URL | 期望状态 | 内部组件 ID | 说明 |
| --- | --- | ---: | --- | --- |
| `[Production][Diag] Wiki healthz` | `https://daoyuan.mayuworld.com/api/healthz` | `204` | `wiki-runtime` | 只检查 Wiki Route Handler 可达。 |
| `[Production][Diag] Workshop healthz` | `https://daoyuan.mayuworld.com/workshop/api/healthz` | `204` | `workshop-runtime` | 只检查 Multi-Zone rewrite、Workshop Route Handler 与 enable flag。 |

这两个接口不需要 Authorization Header，也不检查 Redis、Neon、Blob、Flags、
Workflow、Cron 或 Runtime Cache。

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
| Workshop Registry maintenance Cron | 不创建 Monitor/Heartbeat |
| Workshop asset cleanup Cron | 不创建 Monitor/Heartbeat |
| Workshop publication cleanup Cron | 不创建 Monitor/Heartbeat |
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

验收时确认成功状态为 `204`、body 为空、`X-Daoyuan-Zone` 正确且两类
Cache-Control 都是 `no-store`。未携带 Bearer 的 `readyz` 应返回 `401`；
Preview 或 Development 的同一路径应返回 `404`。
