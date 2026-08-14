# 人物点赞与热度统计规格

状态：2026-07-16 Discord 账户总额度、角色子额度与长按连续点赞合并规格。认证、Cookie、OAuth2、Storage Access API 与嵌入授权以 [`docs/architecture/discord-auth-spec.md`](./discord-auth-spec.md) 为准。

## 1. 产品目标

- 人物卡片、站内人物 Modal、独立人物页和人物 embed 均可重复点赞。
- 已登录用户可短按增加 `1`，也可长按连续增加；两者共享同一永久计数、账户额度与服务端写入契约。
- 未登录用户可以浏览所有公开计数、周榜和完整榜单；点赞写入和额度读取必须使用有效 Discord 会话。
- 每个 Discord 账户在每个部署环境拥有独立的北京时间自然日总额度，并为每个角色拥有独立的当日子额度。
- 只保存每个人物的公开聚合计数，以及到北京时间零点失效的账户总量/角色子额度聚合状态；不保存单次点赞事件、时间戳或长期个人点赞历史。
- 保持现有低延迟乐观交互；普通短按最多 `3s` 跨角色合批，连续长按与 quota 降级批次固定为单角色；公开榜单缓存与分层防滥用设计不变。

本文中的“点赞”和代码中的 `applause` 指同一计数能力。

## 2. 账户与角色自然日额度

### 2.1 入场语义

- 总额度触发阈值固定为 `200`，单角色子额度触发阈值固定为 `80`，时区统一为 `Asia/Shanghai`。
- 同一账户对全站全部人物共享总额度；角色子额度按 `账户 × characterId × 北京自然日` 独立累计，不按浏览器或标签页拆分。
- 每个 POST 批次在服务端执行时，只有账户已有成功总增量 `< 200`，且批次内每个角色已有成功增量都 `< 80`，整个合法批次才入场。
- 任一额度在批次执行前已达到门槛时，整个 POST 拒绝。混合角色批次不做部分成功，客户端回滚整批。
- 不切割已经入场的批次。因此总额度 `190 + 20 → 210`、`199 + 100 → 299` 合法；角色子额度 `70 + 20 → 90`、`79 + 100 → 179` 也合法。达到或越过对应门槛后的下一批才拒绝。
- 当前 writer 单批总增量和单角色增量最多 `100`，所以总额度合法最大终态为 `299`，单角色子额度合法最大终态为 `179`。滚动期间旧 writer 已合法持久化的总额度 `300..399` 继续可读并只走额度耗尽拒绝；总额度 `400+` 或角色额度 `180+` 视为损坏并 fail closed。
- 只有人物聚合计数、账户总额度与批次内全部角色子额度在同一个 Lua 原子写入中成功时才消费。无效请求、未知人物、来源/全站拒绝、任一额度拒绝或存储失败都不消费。
- 北京时间零点立即进入新逻辑 bucket。时间、reset 与 TTL 全部来自同一次 Redis `TIME`，不使用 Function 墙钟。

两种额度都是降低请求成本并允许客户端合批的软入场门槛，不是把一次成功批次裁剪到 `200` 或 `80` 的硬配额。UI 不解释批次穿透细节，只展示可操作的剩余量。

### 2.2 账户 identifier

- 会话中的原始 Discord ID 仅在当前服务端请求内使用。
- 服务端复用共享 `APPLAUSE_IP_HMAC_SECRET`，对 Discord ID 以版本化 domain separation 计算小写 SHA-256 HMAC identifier；来源限流仍只对归一化 IP 计算 HMAC。
- Production、Preview、Development 使用不同的共享 HMAC 值与 Redis namespace，同一 Discord 账户不会得到跨环境可关联的 key。
- identifier 不返回客户端，不进入日志、Analytics、聚合计数 value 或 BroadcastChannel。
- 账户额度与来源限流有意共用同一环境级 HMAC 密钥，但输入、调用路径和账户 identifier 的版本化消息保持独立。

### 2.3 点赞输入与连续手势

- 离散 click、touch 或键盘激活永久增加 `1`；没有取消、减一或“已点赞”状态。
- 所有现有点赞入口支持 primary mouse/touch/pen 以及 `Space / Enter` 长按。按住 `400ms` 时立即生成第 `1` 次，之后按单调时钟每 `40ms` 生成一次，即 `25 次/秒`。
- 单个手势上限为 `min(账户今日剩余, 当前角色今日剩余)`，因此全新自然日对单个角色最多本地生成 `80`；已有用量会继续缩小该值。
- `399ms` 内释放仍是一次短按。识别前移动、滚动、离开按钮或取消手势时不增加；系统 key repeat、尾随 click、pointer capture 漂移、blur、hidden 与 pagehide 不得重复或后台补增量。
- 只有有效 Discord 会话可以开始短按或长按写入。首次用户激活必须先保留 Storage Access 所需的瞬时激活并完成懒会话检查；未登录时丢弃原手势并打开轻量登录 Dialog，发现既有 embed 登录时原激活最多继续一次。
- pointer/key down 时按需预取当前账户总 quota 与当前角色 quota。quota pending 时可以本地乐观滚动，但首批不上网；预取失败只放行一个单角色、最多 `80` 的批次，并等待该 POST 的权威 `RateLimit`，缺少角色额度元数据时不释放后续增量。

## 3. API

API 前缀固定为 `/api/v1`。所有 Route Handler 使用 Node.js runtime、动态执行，并拒绝未声明的 query 参数；quota 路由只额外接受一个可选的 `characterId`。所有结构化 JSON 边界遵循 [`schema-evolution.md`](./schema-evolution.md)：版本联合只存在于 decoder，应用层消费归一化 DTO，encoder 只写当前 Envelope。

### 3.0 公开人物登记表

- `GET|HEAD /applause-character-registry.json` 是静态公开资源，不需要认证或来源证明。
- 该文件由 `pnpm build:data` 从永久身份基线 `packages/catalog/src/applause/domain/character-registry.json` 生成到 `packages/catalog-data/generated/public/applause-character-registry.json`，再同步到 `apps/wiki/public/`；外部接入方应读取公开 URL，不应依赖仓库 source 文件路径。
- 响应是 exact JSON 对象：`schemaVersion` 固定为 `1`，`characters` 是以规范人物名为 key、永久数字 `characterId` 为 value 的映射，例如 `{ "schemaVersion": 1, "characters": { "林若悠": 2 } }`。
- 公开映射只包含 `active` 人物；`retired` 身份仅保留在内部永久基线中。`pnpm build:data` 在写入公开文件前必须扫描并拒绝重复的人物名或 `characterId`。

### 3.1 `POST /api/v1/characters/applause`

要求：

- 有效 Discord 会话；缺失或过期返回 `401 UNAUTHORIZED`。
- 浏览器同源来源证明通过。
- `Content-Type: application/json`。
- 请求体不超过 `4 KiB`。
- 当前 wire schema 使用版本化 Envelope：

```ts
type ApplausePostRequest = {
  schemaVersion: 2;
  data: {
    increments: Array<{
      characterId: number;
      delta: number;
    }>;
  };
};
```

- `increments` 为 `1..50` 项，人物 ID 唯一且必须属于活跃登记表。
- 单人物 `delta` 为 `1..100` 的安全整数，整批总量为 `1..100`。
- decoder 使用 Zod 版本联合读取 legacy flat v1 与当前 Envelope v2，归一化后再执行人物、顺序和总量语义校验；未知附加字段被剥离，未知版本 fail closed。客户端与服务端 encoder 只产生 v2。

成功 `200`：

```ts
type ApplausePostResponse = {
  schemaVersion: 2;
  data: {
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
};
```

错误 JSON 使用固定 schema：

```ts
type ApplauseErrorResponse = {
  schemaVersion: 2;
  data: {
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
};
```

状态语义：

- `400 INVALID_REQUEST`：格式、字段或人物非法。
- `401 UNAUTHORIZED`：会话缺失、非法或过期；客户端回滚未确认增量并打开轻量登录 Dialog。
- `403 FORBIDDEN`：来源证明失败。
- `405 METHOD_NOT_ALLOWED`：方法不支持。
- `413 PAYLOAD_TOO_LARGE`：有界读取超限。
- `415 UNSUPPORTED_MEDIA_TYPE`：不是 JSON。
- `429 RATE_LIMITED`：HMAC IP 来源滑动限制，或账户总额度/任一角色子额度已达到入场阈值。
- `503 SERVICE_UNAVAILABLE`：配置、Redis、损坏状态、全站熔断或内部安全失败。

服务端和客户端都不自动重试 POST。

### 3.2 `GET|HEAD /api/v1/characters/applause/quota`

- 要求有效 Discord 会话；未认证返回 `401`。
- bare URL 不接受其他 query；可选 `characterId=<active numeric id>` 用于读取一个角色子额度，重复、空值、未知角色或额外参数返回 `400 INVALID_REQUEST`。
- 不读取人物 counts，不消费来源、账户总额度或角色子额度。
- 使用一次只读 Lua 执行 `TIME + GET account-day`。bare URL 只返回总额度，带 `characterId` 时从同一 envelope 返回该角色子额度；两种读取都不得创建、续期、迁移或修改 key。
- 成功固定 `204`，没有 body 或 `Content-Type`。
- 固定响应头：

```text
Date: <Redis TIME 对应 HTTP date>
Cache-Control: private, no-store
Cloudflare-CDN-Cache-Control: no-store（历史 Vercel 线为 Vercel-CDN-Cache-Control）
RateLimit: "applause-day";r=<0..200>;t=<1..86400>
```

带 `characterId` 时：

```text
RateLimit: "applause-day";r=<0..200>;t=<1..86400>, "applause-character-day";id=<characterId>;r=<0..80>;t=<1..86400>
```

`r` 是还可用于批次入场的成功点赞增量提示，不是通用请求数或当前批次的硬上限。合法整批可以越过 `r`：总额度当前 writer 最高到 `299`，角色子额度最高到 `179`。两种 `t` 都指向同一个北京时间零点。服务端不发送 `RateLimit-Policy`、`pk`、identifier 或 quota JSON。

POST 成功 `200` 返回账户总额度 item，并为请求中的每个角色返回一个带 `id` 的角色子额度 item。额度 `429` 同样返回可用于判断实际阻断维度的 quota items；来源短期 `429` 不承诺 `RateLimit`。

### 3.3 公开榜单

- `GET|HEAD /api/v1/characters/applause/rankings/weekly` 返回当前周轻量计数（Envelope v3，不再携带 featured Top；featured Top 由 Gallery 页面 SSR 按版本单独解析）。
- `GET|HEAD /api/v1/characters/applause/rankings` 返回 day/week/month/year/total 完整计数。
- 两者保持匿名公开，不读取 Discord 会话或账户额度。
- GET 成功 `200`，HEAD 与 GET 使用同一校验、缓存和限流语义但无 body。
- 榜单返回永久 `characterId`，不返回账号、来源、点赞事件或 identifier。
- weekly 与 full 均写为 `{ schemaVersion: 3, data: ... }` Envelope；读取同时接受 legacy flat v1 与 Envelope v2（v2 的 `featuredTopByVersion` 字段在迁移时剥离），并归一化为同一个应用 DTO。`X-Applause-Featured-Top` JSON header 及其独立 codec 已删除。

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
- account-day 的当前 value 使用具名 envelope，而不是位置数组：

```json
{
  "schemaVersion": 2,
  "data": {
    "dayBucket": 20650,
    "accountAppliedDelta": 80,
    "characterAppliedDeltas": {
      "7": 30
    }
  }
}
```

- `schemaVersion` 只负责选择迁移器；业务字段全部位于具名 `data` 中。角色 ID 使用规范十进制字符串 key，value 是当日成功增量。根对象、`data`、数值范围、角色条目数量与“角色总和不超过账户总量”由 Zod schema 定义并 fail closed。
- 旧 value `[1, dayBucket, accountAppliedDelta]` 仅作为 legacy migration input。quota GET/HEAD 可只读解析它但绝不写回；首次成功 POST 在同一 Lua 原子提交中补入空的角色稀疏状态并写成当前 envelope，这就是 Lazy Migration。拒绝或失败请求不迁移。
- TypeScript 的 Zod schema、迁移器和构造器是持久化模型的可测试定义；writer/quota 通过同一个 Lua partial 复用等价的 Redis 原子解码逻辑。未来升级必须新增具名 envelope 版本和显式迁移步骤，不得恢复位置数组、复制两份解码器或扩散新的额度 key。
- 当前 writer 只会把总额度写到 `0..299`、角色子额度写到 `0..179`；严格解码仍接受旧 writer 已合法写入的总额度 `300..399`，但任何达到门槛的值都只能拒绝新批次，越过终态上界则 fail closed。
- account-day TTL 覆盖当前自然日并带短安全余量；旧日 value 即使暂未物理删除也逻辑为零。key 名中的 `account-day:v1` 是 key derivation namespace 版本，不等于 value 的 `schemaVersion`。
- 旧 `rl:fingerprint-day:v1:*` key 不再读取或写入，按既有 TTL 自然过期；不迁移、不扫描、不主动删除。

### 4.3 原子写入顺序

POST 只执行一次逻辑原子 Lua：

1. Redis `TIME` 与 account-day legacy/envelope 状态严格解码；旧 v1 在内存中规范化为当前 envelope，并验证角色聚合总和不超过账户总量。
2. 账户总额度与批次内全部角色子额度入场判断；任一已达阈值立即整批拒绝。
3. 来源请求/增量滑动窗口检查。
4. counts 与全站 limiter 字段预检。
5. 全站请求/增量熔断检查。
6. 提交 source、account-day 当前 envelope 与人物五项公开聚合计数；legacy v1 只在此成功提交点完成 Lazy Migration。
7. 返回人物权威计数和同一裁决的账户/角色 quota 元数据。

任一状态损坏、脚本异常或超时都零部分写入并 fail closed。不得在额度裁决与人物计数之间插入第二个 Redis 操作。

## 5. 防滥用与成本边界

- Cloudflare WAF 保留基于 `cf.colo.id + ip.src` 的规则、自动 DDoS 缓解和紧急停用规则；只有账号具备 Bot Management/JA4 entitlement 并经独立评审后才加入 `cf.bot_management.ja4`。历史 Vercel Project Firewall 使用 IP + JA4；JA4 在任一平台都不再用于应用账户身份。
- 应用保留 HMAC IP 来源限制：已知来源 `24 requests/10s`、`300 delta/10s`、`3000 delta/10m`、`20000 delta/24h`；未知来源使用更保守的 `12/200/1000/5000`。
- 全站请求与增量 limiter 保留为成本熔断器，明确超限返回 `503`。
- Redis 操作统一使用 `2s` deadline，故障时实例熔断 `30s` 并只允许恢复探针。
- 每批 POST warm 路径只有一个外部 `EVALSHA` REST request；只有明确 `NOSCRIPT` 才增加一次 `EVAL`。
- 普通短按按 `1s` idle、最多 `3s` maximum 跨角色合批；长按与 quota fallback 始终为单角色，手势停止、自动完成、达到有效剩余量或页面生命周期边界时立即刷批。全局始终最多一个在途 POST。
- bare quota 与按角色 quota 都只有一个只读脚本 request；Settings 复用总额度 authority，人物交互按 `账户 × characterId × page session × day` 去重，不轮询。
- 来源拒绝和全站拒绝继续使用用途分离的有界实例缓存。总额度或角色子额度拒绝不做实例级短路缓存：每次都由 Lua 返回本批请求涉及的完整额度快照，确保 `RateLimit` 同时包含账户项与全部请求角色项，且不会因其他角色后续写入而返回过时子额度。

## 6. `RateLimit` 与客户端额度

- 总额度 policy identifier 固定为 `"applause-day"`，角色子额度 policy identifier 固定为 `"applause-character-day"`，语法保持现有 IETF draft-11 解析契约。
- `RateLimit` 只出现在 quota `204`、POST 成功 `200` 和额度 `429`。
- 来源短期 `429`、其他错误、公开榜单与 WAF 响应不承诺该头。
- 额度 `429` 同时返回 `Retry-After`，它和所有 `RateLimit t` 指向同一个北京时间零点。
- Settings 只展示账户总额度。人物反馈使用双层同心圆：金色外圆表示账户总额度，玉绿色内圆表示当前角色子额度；中央数字显示两者最小值，并使用实际约束圆环的颜色，相等时内圆优先。

额度客户端状态必须绑定认证会话的随机 `sessionKey`：

- `sessionStorage` schema 版本升级，记录中包含 `sessionKey`、day/reset marker、可选账户总额度 authority，以及只针对已触达角色的稀疏 authority。
- 新登录、退出或账户切换时，不匹配的额度快照、pending、inFlight 与长按会话立即清除。
- 首次已认证的 primary pointer down、首次非 repeat `Space / Enter` keydown 或程序化 click 兜底时才按需 GET。总额度同一 page session 同一账户同一自然日最多一次；角色子额度同一角色最多一次。取消按压不撤销 marker，刷新可复用合法 marker。
- quota-only BroadcastChannel 不包含 sessionKey、Discord ID、点击事件、pending、IP、JA4 或 HMAC；允许同步已触达角色的 `characterId`、剩余量与 reset，不广播完整角色清单。认证变化广播只触发重新拉取 session。
- 广播额度只是内存 hint，不能让一个尚未验证本地会话/额度的标签页硬禁用首击。
- reset 后同步清理额度状态，人物聚合计数不重置。

## 7. 客户端点赞状态机

1. 用户 pointer/key down 或 click 激活点赞；Auth Provider 先懒检查会话，按钮标记 busy，未认证时计数不变。
2. 未登录则打开轻量登录 Dialog 并丢弃原手势；embed 可在同一次用户激活内请求 Storage Access，发现既有登录时绑定会话并最多继续一次短按。
3. 已登录的 pointer/key down 同时建立按压意图并按需预取账户总 quota 与当前角色 quota；`399ms` 内释放提交一个短按，`400ms` 起进入连续状态。
4. 短按立即写入 pending。长按按单调时钟生成本地 held 增量，quota pending 时不释放首批到网络。
5. quota 返回权威剩余量时，把本手势上限缩小到 `min(账户剩余, 当前角色剩余)`；预取失败只释放一个单角色、最多 `80` 的 fallback 批次。广播 hint 不能扩大或替代当前账户的本地权威。
6. 普通短按按 `1s` idle、最多 `3s` 跨角色合批；长按 held 只属于当前角色，在停止、达到有效剩余量或页面生命周期边界时立即请求 drain。
7. 全局最多一个在途 POST；fallback 后必须等待前一批 exact `200` 和包含角色 policy 的权威 `RateLimit`，缺少角色 authority 时不释放后续增量。
8. exact `200` 用服务端人物计数和双维度 `RateLimit` 校准；正常点赞在全部批次 settle 后启动反馈 Popover 的 `1.5s` 自动关闭。
9. 普通失败回滚该批次；`401` 还清空后续 pending、held 与长按会话，解绑额度并打开“登录已过期”轻量 Dialog。
10. 不自动重试、不保证不确定网络失败的补偿写入。

任一维度最终返回 `r=0` 时，该批成功保留，但对应范围内尚未发送的 pending 必须丢弃：总额度为零清理全部角色，角色子额度为零只清理该角色。quota GET 在首批 POST 发出前返回权威 `r=0` 时同样取消对应未发送增量。

总额度或角色子额度归零后，按钮仍可聚焦并打开只读反馈，但不生成增量、不启动长按。该额度查看模式不自动关闭，由外部点击、`Escape`、角色切换或页面上下文变化关闭；真正的服务故障/短期限流仍可使用原生 `disabled`。

## 8. 排行榜缓存

- weekly 和 full 使用独立 Runtime Cache `v2` key 与 singleflight，不互相投影。
- Runtime Cache value 复用 HTTP 榜单 codec：读 legacy flat v1 或 Envelope v2，写只写 Envelope v3，不允许用 TypeScript cast 绕过外部 `unknown` 解码。weekly cache key 不含 dataset 指纹（快照只存周计数）。
- 公共 key 包含环境、schema、活跃登记表指纹和 period；weekly 额外包含 Gallery 排序数据集指纹。
- Runtime Cache 与 CDN 共用从原始 `asOf` 开始的 `15s` 服务端传播预算，其中最多 `11s` 共享缓存，最后 `4s` 留给 cache miss 与前台请求。该预算不是客户端轮询周期，也不是同周页面快照的年龄 TTL。
- 客户端不使用 SSE、WebSocket 或定时 revalidate。weekly 只在当前 page session 数据缺失、自然周变化、页面刷新后的新 store，或用户显式启用热度排序时请求；读取失败不自动重试。
- Gallery、站内人物 Modal、独立人物页与人物 embed Modal 挂载时都登记 weekly 需求。已有同周快照时直接复用；人物 embed 的隐藏预热 iframe 挂载也允许完成这次首次读取，不增加额外激活协议。
- 同周内快照年龄、页面 focus 和 `visibilitychange → visible` 不触发 weekly。北京时间周一 `00:00` 作废旧周数据；存在已挂载 weekly 表面且页面可见时请求一次，隐藏页面延迟到恢复可见后请求。
- 用户每次从 `legacy`（传统）或随机模式显式切换到热度周榜排序都强制请求 weekly；并发触发复用同一个在途请求。成功 POST 继续用权威响应修正人物计数及已加载的 weekly/full 快照。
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
- 不记录人物、delta、原始 IP、JA4、Discord ID、profile、account/source HMAC、Cookie、请求体或完整 URL/query。角色子额度只存在于当日 Redis 聚合、当前会话的已触达角色缓存及同源 quota hint，不进入日志或 Analytics。
- 应用 `429` 只允许固定低比例无身份采样；`503` 使用固定错误分类和实例内去重，不包含原始 Error。
- Cloudflare WAF（历史 Vercel 线为 Vercel Firewall）和 Redis provider 仍按各自服务策略处理网络元数据；本功能不新增 Log Drain、Analytics、队列或事件副本。
- 人物聚合 counts 是永久产品数据；source 与 account-day 都是有 TTL 的伪名化防滥用状态。

## 11. 发布边界

- 现有人物聚合计数、counts key、source limiter、榜单 cache key 与 standalone-global retirement sentinel 保持不变。
- account-day Redis key namespace 保持不变，旧 v1 三元组由新代码在首次成功写入时按账户惰性升级；不需要扫描、批量重写或停机迁移。旧指纹日 key 继续自然过期。
- 未升级的旧二进制只接受 `[1, dayBucket, total]`。它遇到当前 `schemaVersion: 2` envelope 时会严格解码失败，repository 抛出存储错误，quota GET/HEAD 与 POST 最终返回 `503`。因此一旦目标环境开始写入 v2，不得回滚到本次升级之前的二进制；应滚动前进或先用 WAF emergency-stop 停写。
- 不迁移、重算或删除既有人物计数。
- 只有运行本规格代码的新部署保证登录与账户额度。仍可访问且仍持有 Redis 凭证的旧 Deployment URL 可能继续匿名写入；这是明确接受的限制。
- 本地实现不等于获得 Redis、WAF、Preview 或 Production 变更授权。远端变更继续遵循运维文档中的 dry-run、回读与独立发布授权。

## 12. 验收矩阵

### 服务端

- 未登录/过期 session 的 quota GET/HEAD 与 POST 为 `401`，不访问额度/写入 Redis；公开榜单仍为 `200`。
- 同一账户跨浏览器 context 共享服务端额度，不同账户和不同环境隔离。
- 总额度 `0+100→100`、`190+20→210`、`199+100→299` 成功，随后批次 `429`；旧 writer 的 `300..399` 可读但拒绝新批，`400+` 状态为 `503`。
- 角色子额度 `0+80→80`、`70+20→90`、`79+100→179` 成功，随后批次 `429`；`180+` 状态 fail closed。混合批次任一角色已达 `80` 时整批拒绝且零部分写入。
- bare/scoped quota 都只读零写入；POST 人物 counts、source、账户总额度与全部角色子额度原子一致。
- legacy v1 quota 读取不迁移，首次成功 POST 写成具名 v2 envelope；已是 v2 的后续写入保持同一 schema。
- source/account-day WRONGTYPE、未知 schema、损坏 envelope、损坏 counts、脚本超时和 Redis 故障零部分写入。
- 原始 Discord ID 只参与服务端 HMAC，不出现在 key、响应或日志。

### 客户端

- 首次会话检查期间不乐观增加；已登录才进入 pending。
- 未登录的原点击不重放；Storage Access 发现既有登录时原点击只执行一次。
- `401` 回滚、清 pending、显示“登录已过期”、无重试。
- account/sessionKey 切换不能继承旧账户 exhausted 或 remaining 状态。
- Settings 共享账户总额度请求；每个已触达角色在同账户同 page session 只发一次 scoped quota GET。
- `399ms` 短按为 `+1`，`400ms` 立即进入连续状态，之后固定 `25 次/秒`，并在 `min(账户剩余, 角色剩余)` 处停止；primary pointer、`Space / Enter`、取消、尾随 click、timer 漂移和页面生命周期边界均不重复。
- quota pending、账户或角色 authority 缩小、预取失败单个 `80` fallback、首批失败/缺角色头、账户切换和 POST `401` 都必须停止或裁剪长按且不发送未获授权的后续批次。
- 账户总额度或角色子额度为零时仍可打开双环额度查看模式，但不产生增量；外部点击、`Escape` 或上下文变化可关闭，模式本身不自动关闭。
- 双环外金内玉，中央显示两者最小值并跟随约束圆环颜色，相等时角色内圆优先；屏幕阅读器同时获得两种剩余量。
- reset、刷新、BFCache、复制标签页、BroadcastChannel 不会跨账户泄漏或错误禁用。
- Gallery、站内 Modal、独立人物页和人物 embed 行为一致；Lore embed 无点赞。
- weekly 挂载读取后同周复用且没有按年龄定时请求；热度排序强刷、可见表面跨周单次刷新、隐藏跨周延迟刷新均不放大为轮询。
- 人物 embed 预热 iframe 只因首次挂载读取一次 weekly；真正打开时不因激活消息重复读取。
- full 在每次打开热度统计时读取一次、保持打开时不轮询；成功 full 会更新 weekly 排名但不会丢失同周 featured Top。
- 多标签页不广播人物公开计数或榜单数据；quota channel 只同步账户总额度和已触达角色的 `characterId`/remaining/reset。本功能不建立 SSE 或 WebSocket 连接。

### 回归

- 周榜、完整榜单、featured Top、服务端 15 秒传播预算、按需客户端读取、普通短按合批和 POST body schema 保持兼容；反馈圆环升级为双同心圆，长按/fallback 收敛为单角色最多 `80`。
- 桌面和移动端布局、键盘焦点、Dialog 关闭、忙碌/禁用状态与 reduced motion 均可用。
- 官方 widget 的 iframe sandbox、Storage Access、popup 和精确 postMessage 校验通过真实 SillyTavern fixture 验证。
