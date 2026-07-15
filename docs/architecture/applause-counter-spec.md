# 人物点赞与热度统计规格

状态：2026-07-13 Discord 账户额度与长按连续点赞合并规格。认证、Cookie、OAuth2、Storage Access API 与嵌入授权以 [`docs/architecture/discord-auth-spec.md`](./discord-auth-spec.md) 为准。

## 1. 产品目标

- 人物卡片、站内人物 Modal、独立人物页和人物 embed 均可重复点赞。
- 已登录用户可短按增加 `1`，也可长按连续增加；两者共享同一永久计数、账户额度与服务端写入契约。
- 未登录用户可以浏览所有公开计数、周榜和完整榜单；点赞写入和额度读取必须使用有效 Discord 会话。
- 每个 Discord 账户在每个部署环境拥有独立的北京时间自然日点赞入场额度。
- 只保存每个人物的聚合计数和临时限流状态，不保存账户到人物的点赞历史。
- 保持现有低延迟乐观交互；普通短按最多 `3s` 合批，连续长按按单批 `100` 顺序刷批；公开榜单缓存与分层防滥用设计不变。

本文中的“点赞”和代码中的 `applause` 指同一计数能力。

## 2. 账户自然日额度

### 2.1 入场语义

- 触发阈值固定为 `200`，时区固定为 `Asia/Shanghai`。
- 同一账户对全站全部人物共享一个自然日用量，不按人物、浏览器或标签页拆分。
- 每个 POST 批次在服务端执行时，如果已有成功增量 `< 200`，整个合法批次入场；如果已有成功增量 `>= 200`，整个批次拒绝。
- 不切割已经入场的批次。因此 `190 + 20 → 210` 与 `199 + 100 → 299` 合法；达到或越过阈值后的下一批才拒绝。
- 当前 writer 单批总增量最多 `100`，所以新写入的自然日合法最大终态为 `299`。滚动期间旧 writer 已合法持久化的 `300..399` 继续可读并只走额度耗尽拒绝；`400` 或更大的持久值视为损坏并 fail closed。
- 只有人物聚合计数与账户日状态在同一个 Lua 原子写入中成功时才消费额度。无效请求、未知人物、来源/全站拒绝、账户日拒绝或存储失败都不消费。
- 北京时间零点立即进入新逻辑 bucket。时间、reset 与 TTL 全部来自同一次 Redis `TIME`，不使用 Function 墙钟。

这是降低请求成本并允许客户端合批的软入场门槛，不是把一次成功批次裁剪到 `200` 的硬配额。UI 不解释该内部批次细节。

### 2.2 账户 identifier

- 会话中的原始 Discord ID 仅在当前服务端请求内使用。
- 服务端复用共享 `APPLAUSE_IP_HMAC_SECRET`，对 Discord ID 以版本化 domain separation 计算小写 SHA-256 HMAC identifier；来源限流仍只对归一化 IP 计算 HMAC。
- Production、Preview、Development 使用不同的共享 HMAC 值与 Redis namespace，同一 Discord 账户不会得到跨环境可关联的 key。
- identifier 不返回客户端，不进入日志、Analytics、聚合计数 value 或 BroadcastChannel。
- 账户额度与来源限流有意共用同一环境级 HMAC 密钥，但输入、调用路径和账户 identifier 的版本化消息保持独立。

### 2.3 点赞输入与连续手势

- 离散 click、touch 或键盘激活永久增加 `1`；没有取消、减一或“已点赞”状态。
- 所有现有点赞入口支持 primary mouse/touch/pen 以及 `Space / Enter` 长按。按住 `400ms` 时立即生成第 `1` 次，之后按单调时钟每 `40ms` 生成一次，即 `25 次/秒`，单个手势最多生成 `200`。
- `399ms` 内释放仍是一次短按。识别前移动、滚动、离开按钮或取消手势时不增加；系统 key repeat、尾随 click、pointer capture 漂移、blur、hidden 与 pagehide 不得重复或后台补增量。
- 只有有效 Discord 会话可以开始短按或长按写入。首次用户激活必须先保留 Storage Access 所需的瞬时激活并完成懒会话检查；未登录时丢弃原手势并打开轻量登录 Dialog，发现既有 embed 登录时原激活最多继续一次。
- pointer/key down 时预取当前账户 quota。quota pending 时可以本地乐观滚动，但首批不上网；预取失败只放行一个最多 `100` 的批次，并等待该 POST 的权威 `RateLimit` 决定是否继续。

## 3. API

API 前缀固定为 `/api/v1`。所有 Route Handler 使用 Node.js runtime、动态执行，并拒绝未声明的 query 参数。

### 3.0 公开人物登记表

- `GET|HEAD /applause-character-registry.json` 是静态公开资源，不需要认证或来源证明。
- 该文件由 `pnpm build:data` 从仓库内的永久身份基线 `data/catalog/applause/character-registry.json` 生成到 `public/`；外部接入方应读取这个 URL，不应依赖仓库 source 文件路径。
- 响应是 exact JSON 对象：`schemaVersion` 固定为 `1`，`characters` 是以规范人物名为 key、永久数字 `characterId` 为 value 的映射，例如 `{ "schemaVersion": 1, "characters": { "林若悠": 2 } }`。
- 公开映射只包含 `active` 人物；`retired` 身份仅保留在内部永久基线中。`pnpm build:data` 在写入公开文件前必须扫描并拒绝重复的人物名或 `characterId`。

### 3.1 `POST /api/v1/characters/applause`

要求：

- 有效 Discord 会话；缺失或过期返回 `401 UNAUTHORIZED`。
- 浏览器同源来源证明通过。
- `Content-Type: application/json`。
- 请求体不超过 `4 KiB`。
- exact schema：

```ts
type ApplausePostRequest = {
  schemaVersion: 1;
  increments: Array<{
    characterId: number;
    delta: number;
  }>;
};
```

- `increments` 为 `1..50` 项，人物 ID 唯一且必须属于活跃登记表。
- 单人物 `delta` 为 `1..100` 的安全整数，整批总量为 `1..100`。请求与响应继续使用 `schemaVersion: 1`。

成功 exact `200`：

```ts
type ApplausePostResponse = {
  schemaVersion: 1;
  appliedAt: string;
  timezone: "Asia/Shanghai";
  periods: {
    day: string;
    week: string;
    month: string;
    year: string;
  };
  applied: Array<{
    characterId: number;
    delta: number;
    counts: {
      day: number;
      week: number;
      month: number;
      year: number;
      total: number;
    };
  }>;
};
```

错误 JSON 使用固定 schema：

```ts
type ApplauseErrorResponse = {
  schemaVersion: 1;
  error: {
    code:
      | "INVALID_REQUEST"
      | "METHOD_NOT_ALLOWED"
      | "UNAUTHORIZED"
      | "FORBIDDEN"
      | "PAYLOAD_TOO_LARGE"
      | "UNSUPPORTED_MEDIA_TYPE"
      | "RATE_LIMITED"
      | "SERVICE_UNAVAILABLE";
    message: string;
    retryAfterSeconds?: number;
  };
};
```

状态语义：

- `400 INVALID_REQUEST`：格式、字段或人物非法。
- `401 UNAUTHORIZED`：会话缺失、非法或过期；客户端回滚未确认增量并打开轻量登录 Dialog。
- `403 FORBIDDEN`：来源证明失败。
- `405 METHOD_NOT_ALLOWED`：方法不支持。
- `413 PAYLOAD_TOO_LARGE`：有界读取超限。
- `415 UNSUPPORTED_MEDIA_TYPE`：不是 JSON。
- `429 RATE_LIMITED`：HMAC IP 来源滑动限制，或账户日已达到入场阈值。
- `503 SERVICE_UNAVAILABLE`：配置、Redis、损坏状态、全站熔断或内部安全失败。

服务端和客户端都不自动重试 POST。

### 3.2 `GET|HEAD /api/v1/characters/applause/quota`

- 要求有效 Discord 会话；未认证返回 `401`。
- 不接受 query，不读取人物 counts，不消费来源或账户额度。
- 使用一次只读 Lua `TIME + GET account-day`，不得创建、续期或修改任何 key。
- 成功固定 `204`，没有 body 或 `Content-Type`。
- 固定响应头：

```text
Date: <Redis TIME 对应 HTTP date>
Cache-Control: private, no-store
Vercel-CDN-Cache-Control: no-store
RateLimit: "applause-day";r=<0..200>;t=<1..86400>
```

`r = max(0, 200 - appliedDelta)`，单位是还可用于批次入场的成功点赞增量提示，不是通用请求数或当前批次的硬上限。合法整批可以从 `< 200` 越过 `r`；当前 writer 最高到 `299`，旧 writer 的 `300..399` 只做滚动兼容读取。`t` 指向下一个北京时间零点。服务端不发送 `RateLimit-Policy`、`pk`、identifier 或 quota JSON。

### 3.3 公开榜单

- `GET|HEAD /api/v1/characters/applause/rankings/weekly` 返回当前周轻量计数与版本 featured Top。
- `GET|HEAD /api/v1/characters/applause/rankings` 返回 day/week/month/year/total 完整计数。
- 两者保持匿名公开，不读取 Discord 会话或账户额度。
- GET 成功 `200`，HEAD 与 GET 使用同一校验、缓存和限流语义但无 body。
- 榜单返回永久 `characterId`，不返回账号、来源、点赞事件或 identifier。

## 4. Redis 数据模型

### 4.1 聚合计数

每个环境只有一个 Hash：

```text
applause:v2:{environment}:counts
```

人物字段：

```text
d:{YYYY-MM-DD}:{characterId}
w:{GGGG-Www}:{characterId}
m:{YYYY-MM}:{characterId}
y:{YYYY}:{characterId}
t:{characterId}
```

缺失人物字段逻辑为 `0`，GET 不预写。所有值必须是非负安全整数。

全站 limiter 保留字段继续位于同一 Hash：

```text
_:rl:global:v1:bucket
_:rl:global:v1:writes
_:rl:global:v1:deltas
```

### 4.2 临时状态

```text
applause:v2:{environment}:rl:source:{sourceIdentifier}
applause:v2:{environment}:rl:account-day:v1:{accountIdentifier}
```

- source key 保存 HMAC IP 的滑动窗口状态，不保存账户或人物。
- account-day key 保存 schema version、北京时间 day bucket 和成功总增量，不保存原始 Discord ID、profile、人物或请求。
- 当前 writer 只会把 account-day 写到 `0..299`；严格解码仍接受旧 writer 已合法写入的 `300..399`，但任何 `>=200` 值都只能拒绝新批次，`400+` fail closed。
- account-day TTL 覆盖当前自然日并带短安全余量；旧日 key 即使暂未物理删除也逻辑为零。
- 旧 `rl:fingerprint-day:v1:*` key 不再读取或写入，按既有 TTL 自然过期；不迁移、不扫描、不主动删除。

### 4.3 原子写入顺序

POST 只执行一次逻辑原子 Lua：

1. Redis `TIME` 与账户日状态严格解码。
2. 账户日入场判断；已达阈值立即拒绝。
3. 来源请求/增量滑动窗口检查。
4. counts 与全站 limiter 字段预检。
5. 全站请求/增量熔断检查。
6. 提交 source、account-day 与人物五项聚合计数。
7. 返回人物权威计数和同一裁决的 quota 元数据。

任一状态损坏、脚本异常或超时都零部分写入并 fail closed。不得在额度裁决与人物计数之间插入第二个 Redis 操作。

## 5. 防滥用与成本边界

- Vercel WAF 保留 IP + JA4 规则、自动 DDoS 缓解和紧急停用规则。JA4 不再用于应用账户身份。
- 应用保留 HMAC IP 来源限制：已知来源 `24 requests/10s`、`300 delta/10s`、`3000 delta/10m`、`20000 delta/24h`；未知来源使用更保守的 `12/200/1000/5000`。
- 全站请求与增量 limiter 保留为成本熔断器，明确超限返回 `503`。
- Redis 操作统一使用 `2s` deadline，故障时实例熔断 `30s` 并只允许恢复探针。
- 每批 POST warm 路径只有一个外部 `EVALSHA` REST request；只有明确 `NOSCRIPT` 才增加一次 `EVAL`。
- 普通短按按 `1s` idle、最多 `3s` maximum 合批；长按暂停 maximum timer，在每满 `100`、手势停止、自动完成或页面生命周期边界立即刷批。全局始终最多一个在途 POST，完整 `200` 手势通常形成两个顺序批次。
- quota warm 路径只有一个只读脚本 request；Settings 与点赞共享同一 page session 去重结果，不轮询。
- 账户日拒绝、来源拒绝和全站拒绝使用用途分离的有界实例缓存；每类最多 `2048` 项。账户拒绝缓存只保存 HMAC identifier 与非识别性 quota/reset 时间锚点，到北京时间零点失效。

## 6. `RateLimit` 与客户端额度

- policy identifier 固定为 `"applause-day"`，语法保持现有 IETF draft-11 解析契约。
- `RateLimit` 只出现在 quota `204`、POST exact `200` 和账户日 `429`。
- 来源短期 `429`、其他错误、公开榜单与 WAF 响应不承诺该头。
- 账户日 `429` 同时返回 `Retry-After`，它和 `RateLimit t` 指向同一个北京时间零点。
- 客户端只展示 label“赞数”和剩余数字，辅助说明“每天 0 点（北京时间）刷新”；不展示账户 identifier、已用人物或软入场解释。

额度客户端状态必须绑定认证会话的随机 `sessionKey`：

- `sessionStorage` schema 版本升级，记录中包含 `sessionKey`、day/reset marker 与可选本地权威快照。
- 新登录、退出或账户切换时，不匹配的额度快照、pending、inFlight 与长按会话立即清除。
- 首次已认证的 primary pointer down、首次非 repeat `Space / Enter` keydown 或程序化 click 兜底时才 GET；同一 page session 同一账户同一自然日最多一次。取消按压不撤销 marker，刷新可复用合法 marker。
- quota-only BroadcastChannel 不包含 sessionKey、Discord ID、人物、点击、pending、IP、JA4 或 HMAC；认证变化广播只触发重新拉取 session。
- 广播额度只是内存 hint，不能让一个尚未验证本地会话/额度的标签页硬禁用首击。
- reset 后同步清理额度状态，人物聚合计数不重置。

## 7. 客户端点赞状态机

1. 用户 pointer/key down 或 click 激活点赞；Auth Provider 先懒检查会话，按钮标记 busy，未认证时计数不变。
2. 未登录则打开轻量登录 Dialog 并丢弃原手势；embed 可在同一次用户激活内请求 Storage Access，发现既有登录时绑定会话并最多继续一次短按。
3. 已登录的 pointer/key down 同时建立按压意图并预取 quota；`399ms` 内释放提交一个短按，`400ms` 起进入连续状态。
4. 短按立即写入 pending。长按按单调时钟生成本地 held 增量，quota pending 时不释放首批到网络。
5. quota 返回权威剩余量时只缩小本手势上限；预取失败只释放一个最多 `100` 的 fallback 批次。广播 hint 不能扩大或替代当前账户的本地权威。
6. 普通短按按 `1s` idle、最多 `3s` 合批；长按每满 `100` 或停止时把 held 移入 pending 并立即请求 drain。
7. 全局最多一个在途 POST；后续长按批次必须等待前一批 exact `200` 和权威 `RateLimit` 后才能释放。
8. exact `200` 用服务端人物计数和 `RateLimit` 校准；长按全部批次 settle 后才启动反馈 Popover 的 `1.5s` 自动关闭。
9. 普通失败回滚该批次；`401` 还清空后续 pending、held 与长按会话，解绑额度并打开“登录已过期”轻量 Dialog。
10. 不自动重试、不保证不确定网络失败的补偿写入。

最终成功 POST 返回 `r=0` 时，该批成功保留，但响应期间新增且尚未发送的 pending 必须丢弃。quota GET 在首批 POST 发出前返回权威 `r=0` 时取消未发送增量并禁用到 reset。

## 8. 排行榜缓存

- weekly 和 full 使用独立 Runtime Cache `v2` key 与 singleflight，不互相投影。
- 公共 key 包含环境、schema、活跃登记表指纹和 period；weekly 额外包含 Gallery 排序数据集指纹。
- Runtime Cache 与 CDN 共用从原始 `asOf` 开始的 `15s` 服务端传播预算，其中最多 `11s` 共享缓存，最后 `4s` 留给 cache miss 与前台请求。该预算不是客户端轮询周期，也不是同周页面快照的年龄 TTL。
- 客户端不使用 SSE、WebSocket 或定时 revalidate。weekly 只在当前 page session 数据缺失、自然周变化、页面刷新后的新 store，或用户显式启用热度排序时请求；读取失败不自动重试。
- Gallery、站内人物 Modal、独立人物页与人物 embed Modal 挂载时都登记 weekly 需求。已有同周快照时直接复用；人物 embed 的隐藏预热 iframe 挂载也允许完成这次首次读取，不增加额外激活协议。
- 同周内快照年龄、页面 focus 和 `visibilitychange → visible` 不触发 weekly。北京时间周一 `00:00` 作废旧周数据；存在已挂载 weekly 表面且页面可见时请求一次，隐藏页面延迟到恢复可见后请求。
- 用户每次从发现模式显式启用热度排序都强制请求 weekly；并发触发复用同一个在途请求。成功 POST 继续用权威响应修正人物计数及已加载的 weekly/full 快照。
- full 不定时 revalidate。热度统计每次从关闭变为打开都请求一次；同一次在途请求去重，保持打开不重复请求，失败后只在下次打开重试。
- full 成功响应在客户端同步更新其 current-week 人物计数、weekly 排名和徽标；同周时保留 weekly 独有的 featured Top 元数据。该客户端合并不改变 weekly/full 服务端 cache key、singleflight 或读取命令的独立性。
- weekly/full 不写入 Web Storage，不通过 BroadcastChannel 跨标签页共享；每个标签页独立拥有 page-session store。
- weekly miss 使用同一 Hash 的单条 `HMGET current+previous`，full miss 使用单条 `HMGET day/week/month/year/total`。
- quota、session 和 auth 路由绝不进入 Runtime Cache、CDN 公共缓存或 Service Worker。

## 9. 浏览器来源校验

- POST 在读取 body 前验证 `Origin` 与请求 host 的允许集合，并校验 `Sec-Fetch-Site`。
- DaoYuan iframe 内的 fetch 仍由 DaoYuan document 同源发出，使用相同规则。
- 不启用 CORS，不接受客户端自报 account identifier、IP、JA4 或额度。
- `APPLAUSE_ALLOWED_ORIGINS` 只用于受控双域名迁移，不得通配任意第三方宿主。

## 10. 日志与隐私

- 不记录成功榜单读取、quota、点赞、登录或退出。
- 不记录人物、delta、原始 IP、JA4、Discord ID、profile、account/source HMAC、Cookie、请求体或完整 URL/query。
- 应用 `429` 只允许固定低比例无身份采样；`503` 使用固定错误分类和实例内去重，不包含原始 Error。
- Vercel Firewall 和 Redis provider 仍按各自服务策略处理网络元数据；本功能不新增 Log Drain、Analytics、队列或事件副本。
- 人物聚合 counts 是永久产品数据；source 与 account-day 是有 TTL 的伪名化防滥用状态。

## 11. 发布边界

- 现有人物聚合计数、counts key、source limiter、榜单 cache key 与 standalone-global retirement sentinel 保持不变。
- 切换后所有 Discord 账户从新的 account-day namespace 获得新额度；旧指纹日 key 自然过期。
- 不迁移、重算或删除既有人物计数。
- 只有运行本规格代码的新部署保证登录与账户额度。仍可访问且仍持有 Redis 凭证的旧 Deployment URL 可能继续匿名写入；这是明确接受的限制。
- 本地实现不等于获得 Redis、WAF、Preview 或 Production 变更授权。远端变更继续遵循运维文档中的 dry-run、回读与独立发布授权。

## 12. 验收矩阵

### 服务端

- 未登录/过期 session 的 quota GET/HEAD 与 POST 为 `401`，不访问额度/写入 Redis；公开榜单仍为 `200`。
- 同一账户跨浏览器 context 共享服务端额度，不同账户和不同环境隔离。
- `0+100→100`、`190+20→210`、`199+100→299` 成功，随后批次 `429`；旧 writer 的 `300..399` 可读但拒绝新批，`400+` 状态为 `503`。
- quota 只读零写入；POST 人物 counts、source 与 account-day 原子一致。
- source/account-day WRONGTYPE、损坏 counts、脚本超时和 Redis 故障零部分写入。
- 原始 Discord ID 只参与服务端 HMAC，不出现在 key、响应或日志。

### 客户端

- 首次会话检查期间不乐观增加；已登录才进入 pending。
- 未登录的原点击不重放；Storage Access 发现既有登录时原点击只执行一次。
- `401` 回滚、清 pending、显示“登录已过期”、无重试。
- account/sessionKey 切换不能继承旧账户 exhausted 或 remaining 状态。
- Settings、短按与长按共享额度请求；同账户同 page session 不重复 quota GET。
- `399ms` 短按为 `+1`，`400ms` 立即进入连续状态，之后固定 `25 次/秒` 且最多 `200`；primary pointer、`Space / Enter`、取消、尾随 click、timer 漂移和页面生命周期边界均不重复。
- quota pending、权威 `r=50`、预取失败 fallback、两个顺序 `100` 批次、首批失败/缺头、账户切换和 POST `401` 都必须停止或裁剪长按且不发送未获授权的后半批。
- reset、刷新、BFCache、复制标签页、BroadcastChannel 不会跨账户泄漏或错误禁用。
- Gallery、站内 Modal、独立人物页和人物 embed 行为一致；Lore embed 无点赞。
- weekly 挂载读取后同周复用且没有按年龄定时请求；热度排序强刷、可见表面跨周单次刷新、隐藏跨周延迟刷新均不放大为轮询。
- 人物 embed 预热 iframe 只因首次挂载读取一次 weekly；真正打开时不因激活消息重复读取。
- full 在每次打开热度统计时读取一次、保持打开时不轮询；成功 full 会更新 weekly 排名但不会丢失同周 featured Top。
- 多标签页独立读取且不广播人物/榜单数据；本功能不建立 SSE 或 WebSocket 连接。

### 回归

- 周榜、完整榜单、featured Top、服务端 15 秒传播预算、按需客户端读取、普通短按合批、长按单批 `100`、反馈圆环和响应 schema 保持兼容。
- 桌面和移动端布局、键盘焦点、Dialog 关闭、忙碌/禁用状态与 reduced motion 均可用。
- 官方 widget 的 iframe sandbox、Storage Access、popup 和精确 postMessage 校验通过真实 SillyTavern fixture 验证。
