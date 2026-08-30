# ADR：持久化 DPoP consumer grant

> 发布状态修订（2026-08-30）：Workshop 已发布。本文涉及未发布能力的描述仅保留当时背景；Workshop 后续 schema 与历史兼容以 [`2026-08-30-workshop-post-launch-compatibility.md`](./2026-08-30-workshop-post-launch-compatibility.md) 为准。

> 状态：Accepted（记录最初目标设计；当前 wire 版本与兼容范围见现行认证规格）
>
> 日期：2026-07-24
>
> 目标规格：[`../architecture/auth-dpop-v2.md`](../architecture/auth-dpop-v2.md)
>
> 现行规格：[`../architecture/discord-auth-spec.md`](../architecture/discord-auth-spec.md)

本文中的 v1 schema、audience 与 HKDF salt 是决策当时的初始 lineage 记录。2026-08-26
法律版本绑定将 DPoP attempt、grant、access token 与浏览器持久状态原子重定基线为
current-only v2；当前事实以现行规格和 `schema-evolution.md` 为准，本文不作为 wire
版本清单回写历史。

## Context

当前 DPoP consumer 只为无法可靠回传 Cookie 的 TauriTavern/WebView 提供受限授权。P-256 私钥和 access token 只存在原 iframe 内存，access token 固定 5 分钟；页面刷新、WebView 销毁或宿主退出会丢失凭据，用户下一次点赞必须重新完成 Discord OAuth。

该行为适合短期 fallback，但不适合大量长期使用 WebView 的用户。目标体验是关闭并重新启动 TauriTavern 后静默恢复，同时保留以下边界：

- DPoP 只进入显式登记的低至中风险 consumer；
- access token 保持短期；
- 高风险 Workshop 能力继续要求现有 Cookie principal、RBAC 与 route 门禁；
- 已发布 `.dymod` 即使物理存放在 private Store，也可以作为独立低至中风险
  consumer 由 Workshop 服务端签发短期读取能力；这不授权任何未发布或
  authoring private object；
- 升级可以要求重新登录，但旧 IndexedDB 数据不能让重新登录也无法恢复；
- 不要求用户手工清除 IndexedDB、`localStorage`、站点数据或应用数据；
- 不为了持久化 DPoP 建立通用设备管理或新的认证框架。

## Considered options

### 1. 保持 DPoP v1 全内存凭据

拒绝作为 v2 目标。实现简单且暴露窗口最短，但每次宿主重启都重新 OAuth，不满足目标体验。

### 2. 把当前 access token 直接延长到 30 天

拒绝。长生命周期 access token 会扩大 proof 预生成、运行上下文被攻陷和服务端策略变化后的风险，也混淆“长期恢复凭据”与“每次资源请求凭据”。

### 3. 由 TauriTavern native broker/系统 Keystore 持有私钥

暂不采用。当前 host ABI 只负责受约束的 external browser 导航；引入 native 签名 broker 会同时扩张 TauriTavern、Scripts、Wiki adapter 和跨版本发布边界。对当前低至中风险 consumer 不符合最小设计要求。

### 4. Wiki origin IndexedDB 持久化不可导出 CryptoKey

接受。它不要求宿主新增 ABI，能够跨 WebView 进程生命周期恢复，并保持私钥不可导出。损坏或不兼容时只清理 DaoYuan 自己拥有的 DPoP credential store。

### 5. 服务端持久化 opaque grant

拒绝。虽然可提供单 grant 撤销，但需要为每个设备保存、续期和清理服务端状态，不符合本次选择的无状态边界。

### 6. 服务端签名的无状态 grant JWT

接受。grant 固定 30 天并绑定 DPoP key 与服务端 consumer policy；服务端不保存单 grant 状态。退出依赖客户端以新的匿名 generation 移除本地私钥和 grant，产品接受不能单独服务端撤销某一枚 grant。

### 7. 为所有未过期 grant 保留完整服务端兼容窗口

拒绝。为每个正式 grant claims schema 和签名代际保留覆盖最长 30 天的验证窗口会扩大升级与密钥管理复杂度。DPoP v2 允许服务端升级使旧 grant 失效，只要求客户端通过稳定的 `reauth-required` 自动废弃旧 credential，并确保一次重新登录能够恢复。

### 8. 为每个 consumer policy 预建独立持久凭据

拒绝。当前所有获准的低至中风险 consumer 共用一份 key/grant；grant 只携带服务端签发并冻结的精确 policy allowlist。只有未来 consumer 出现明显不同的风险或用户授权含义时，才通过新决策拆分，不提前建立多凭据体系。

### 9. 为 grant 增加独立环境密钥或历史 key ring

拒绝。grant 复用现有 `DAOYUAN_AUTH_SESSION_SECRET`，以固定 `salt: "daoyuan-dpop-grant-key:v1"` 和 `info: "environment:<environment>"` 通过 HKDF-SHA-256 派生 32 字节专用 HS256 key。session secret 轮换使旧 grant 进入既定 `reauth-required` 路径，不新增环境变量、`kid`、非对称签名部署或历史验证 key ring。

### 10. 建立完整 OAuth token server 或为每个 consumer 建 renewal route

拒绝。v2 只增加 `POST /api/auth/dpop/token` 这一条窄作用域 grant exchange。版本化请求体携带 grant 与一个精确 policy ID，DPoP proof 证明持有绑定私钥；服务端只为已冻结且当前仍启用的 policy 签发短期 access token。

### 11. 退出时删除记录或建立多记录凭据状态机

拒绝。v2 只保留一个 `state` object store 和固定 `active` 记录。匿名状态仍保留随机 generation，以一次 transaction 的 generation 比较阻止迟到 OAuth 结果覆盖退出或更新后的凭据；不为此引入锁、leader election、历史表或多记录状态机。

### 12. 为 grant attempt 新增平行路由或把开发期 shape 迁移为 v2

拒绝。项目尚未正式发布当前 DPoP attempt 契约，不需要兼容开发期 `accessToken` success shape。现有 `/api/auth/dpop/attempt`、`/api/auth/dpop/attempt/result` 和 `mode=dpop` 继续使用，首次正式发布的 Envelope 仍从 schema v1 开始，success 直接定稿为 grant 语义。

## Decision

### 1. 两层凭据生命周期

- 持久 grant：服务端签名 JWT，固定 30 天，不滚动。
- 资源 access token：固定 5 分钟，只存在内存。
- DPoP proof：每个请求重新生成，并继续执行 method、URL、access-token hash、freshness 与 replay 验证。

启动时客户端从 IndexedDB 恢复 grant 和不可导出私钥，但不预取 access token。关闭宿主不等于退出登录；主动退出把持久状态原子替换为新的匿名 generation。

access token 改为受保护操作按需取得：未到 `expiresAt` 时复用，到期才 exchange。客户端不在启动时预取，不建立后台 timer 或提前刷新窗口；实现只需合并同一运行上下文、同一 policy 的重复并发 exchange，不把刷新调度扩张为持久协议。

grant 在整个固定生命周期内保持不变。只有完整 OAuth 登录签发 grant；静默换取只更新内存 access token，不返回或替换 grant。重新登录建立新的 key、grant 和 credential generation。无状态服务端不做不能使旧 JWT 失效的表面轮换，也不引入响应成功但新 grant 尚未写入 IndexedDB 的提交窗口。

一份 active credential bundle 服务所有当前获准的低至中风险 consumer。grant 在签发时冻结服务端决定的精确 `consumerPolicyIds` allowlist；每次 renewal 只为其中一个仍在当前 registry 启用的 policy 签发专用短期 access token。新增 policy 不扩张旧 grant，用户需要重新登录取得新的 allowlist。

客户端发现新 policy 不在旧 allowlist 时，可以在保留旧 bundle 的前提下提示明确重新登录；只有新 OAuth transaction 成功才原子替换。grant 已包含 policy 而服务端仍返回 `consumer-not-authorized` 时停止，不用重复登录猜测修复 registry。

未来只有 consumer 的风险或用户授权含义明显分离时才重新评估独立 grant。当前不实现多 key、多 grant、policy 组合器或凭据管理 UI。

grant 使用固定 HS256 protected header。签名 key 从 `DAOYUAN_AUTH_SESSION_SECRET` 通过 HKDF-SHA-256 派生：用途隔离字符串 `daoyuan-dpop-grant-key:v1` 是固定 `salt`，环境字符串 `environment:<environment>` 是 `info`，输出长度为 32 字节。该模式与现有 access-token 派生参数顺序一致，但使用独立 salt 隔离 key。不增加新环境变量、`kid` 或历史 key ring；session secret 更新后旧 grant 可以直接要求重新登录。

protected header 固定为 `typ: "daoyuan-dpop-grant+jwt"` 与 `alg: "HS256"`。payload 使用独立 schema v1，只包含固定 issuer/audience、伪名化 subject、`iat`、严格 30 天 `exp`、服务端冻结的 `consumerPolicyIds` 和 `cnf.jkt`。

grant 不增加没有当前用途的 `jti`、服务端 grant ID、设备/宿主信息、Discord 资料、客户端权限字段或 credential generation。IndexedDB generation 只解决本地原子替换，不成为 JWT 授权事实。

### 2. IndexedDB 所有权

精确 Wiki origin 的 IndexedDB 是 DPoP v2 客户端持久化事实源。私钥必须保持不可导出，不进入 JWK、字符串、Web Storage、Cookie、消息协议、父页面、日志或遥测。access token、刷新 Promise 和待重试操作不持久化。

DPoP 专用 database 固定名为 `daoyuan-auth-dpop`、database version 为 1；它只有一个无 keyPath/index 的 `state` object store，以及一个 out-of-line key 为 `active` 的记录。记录 schema v1 只保存 `schemaVersion`、随机 `generation`，以及可空的 `{ privateKey, publicJwk, grant }` credential。public JWK 必须与不可导出 P-256 私钥匹配且不含 `d`。grant claims 不在 IndexedDB 重复保存，也不建立历史、token、consumer、migration journal 或多凭据记录。

登录开始时捕获当前 generation；OAuth 返回后必须在同一个 read-write transaction 中重新读取并比较。只有 generation 未变化时，才能用新的 generation 原子提交 key、public JWK 和 grant。登录成功、主动退出和 `reauth-required` 都推进 generation；后两者写入 `credential: null`，不删除记录。事务提交后才能更新内存状态。

浏览器持久值必须版本化并从 `unknown` 解码。新 writer 只写当前版本；新 reader 迁移受支持的历史版本。未知未来版本、损坏值、失配 key/grant 和无法签名的 key 失败关闭，并原子替换为具有新 generation 的匿名 v1 状态。只重写 DPoP 自己的固定记录，不删除整个站点存储。

只有 database 无法按受支持版本打开、缺少 `state` store 或结构损坏到不能重写记录时，客户端才允许关闭自己的连接并对该 DPoP 专用 database 做一次 delete-and-recreate。正常退出或 credential 失效仍只写匿名记录；重建失败返回 `storage-unavailable`，绝不删除 origin 的其它存储。

跨页面同步复用现有 `daoyuan:auth` 无凭据 `session-changed` 广播，且只把它作为重新读取 IndexedDB 的失效提示。持久 transaction 提交后才广播；接收方、每次受保护操作开始前以及 focus/visibility 恢复时都核对 `active` generation。generation 变化会清除旧内存 token、刷新工作、key 引用和待重试操作。

BroadcastChannel 不可用或消息丢失时，操作前与生命周期恢复时的 IndexedDB 读取保证收敛。v2 不增加 `localStorage` fallback、轮询、跨页面锁、leader election，也不在广播中携带 generation 或 credential。

现行 Cookie principal 优先级不由本 ADR 改写。既有 facade 在确认有效 Cookie session 时已经清除内存 DPoP credential；v2 仅要求同一失效动作把持久 `active` 原子推进到新的匿名 generation。未知、失败或匿名 session 结果不能清理持久 grant，也不增加跨凭据 subject 比对或账户冲突模型。

### 3. 无状态与退出边界

服务端不保存单 grant 记录，也不承诺单 grant 即时撤销。正常退出清除内存并将 IndexedDB `active` 原子替换为新的匿名 generation，再通知其它正常同源上下文 best-effort 清除。签名 grant 可能保持密码学有效直到固定截止，但移除绑定私钥后正常客户端无法使用。

这一权衡只允许显式登记的低至中风险 consumer。当前运行时包括
`wiki.applause.v1`；已接受但尚未实施的
`workshop.artifact-download.v1` 只允许请求 Workshop 服务端为 current
Registry 中可安装的已发布 `.dymod` 签发 exact-path、`GET`-only、300 秒
private Blob URL。DPoP principal 不直接访问 Blob provider，不接收 private
object fact 或 Store credential，也不能选择 pathname、转换为 `WorkshopActor`
或获得创作、审核、发布、角色、管理及任何未发布内容能力。最终短期 URL 可能
包含 provider pathname，但该路径本身不是授权。

该 policy 可分别验证 `GET` 与 `HEAD` proof，但只有 `GET` 能调用 Blob signer、
下载计数 authority 并产生 `artifact_url_issued`。`HEAD` 仍执行鉴权、canonical
resource、共享 limiter 与 current Registry 检查，只返回不含 `Location` 或
任何下载能力的 `200` 空预检响应。

成功 `GET` 固定返回 `200` 专用下载能力 Envelope，不把带 DPoP 的 canonical
Workshop 请求跨源重定向。浏览器从 `unknown` 解码并核对 artifact identity，
再以 `credentials: "omit"`、`no-referrer` 且无 Cookie/Auth/DPoP headers 的
独立请求读取 Blob；短期 capability 不进入 Auth 持久 credential。

应用层按稳定 policy-scoped subject 对 Cookie/DPoP、`GET`/`HEAD` 合计执行
独立 `120/60s`。Workshop Project 的 exact-method rule、`IP+JA4 50/10s`
edge limit 和 Preview/Production 两条默认关闭 emergency stop 只属于前置成本/
运维边界，不进入 grant claims 或共享 Auth policy。edge deny/`429` 不得废弃
grant；emergency stop 也不能撤销此前已经签发且尚未过期的 URL。

### 4. 升级必须可自恢复

正式发布过的持久 schema 必须有明确 lineage。服务端可以拒绝不再支持的 grant，客户端也可以因无法迁移而要求重新登录；但任何不兼容都必须具备稳定、类型化的恢复结果，使客户端放弃旧 credential，并让新 OAuth 结果以新的 generation 原子替换。

不支持“让用户清站点数据”作为升级或故障恢复步骤。不能删除同 origin 的其它业务存储，也不能让旧记录在重新登录后重新成为 active。

服务端不承诺旧 grant 跨版本继续有效，也不为正常升级保留直到所有旧 grant 自然到期的完整验证窗口。`reauth-required` 必须从 v2 首版成为稳定恢复语义：当前 credential 立即停止使用，客户端自动废弃自己拥有的 DPoP bundle，下一次完整 OAuth 使用当前服务端契约建立新 key、grant 和 generation。

重新登录是允许的兼容恢复，不是人工清理步骤。使用当前客户端完成一次重新登录后仍因旧 bundle、旧 key、旧 token、旧签名参数或旧 active pointer 回到同一失败，属于不符合本 ADR 的发布故障。

`reauth-required` 不授权客户端在启动、Widget 初始化或后台恢复时自动打开系统浏览器。客户端先清理并进入需要登录的匿名状态；用户明确点击登录后才启动 OAuth。若登录由本次受保护操作触发，成功后自动继续仅存在当前页面内存中的原始意图；取消、失败或页面销毁则丢弃该意图。

### 5. OAuth grant 使用既有一次性 relay 交付

DPoP v2 复用当前 5 分钟、poll-secret 绑定且单次消费的 attempt relay。Discord callback 成功时，服务端使用 attempt `jkt`、伪名化 subject 和当前 registry 决定的冻结 allowlist 签发 grant，并把它仅作为短期 attempt 完成结果保存。grant 不进入 callback URL、HTML、Cookie、浏览器消息或日志。

poll 成功只返回匹配原 attempt 的 grant，不返回 access token，也不重复返回 grant expiry 或 allowlist。客户端核对 attempt、grant 结构和 `cnf.jkt` 后，以登录开始时捕获的 generation 执行原子安装；提交后才广播并按需 exchange access token。generation 已变化或 relay 响应丢失时丢弃候选，必要时重新登录，不增加二次领取或补偿队列。

短暂 relay 不改变 grant 的无状态含义：服务端没有 30 天 per-grant 记录，完成结果仍在单次消费或 5 分钟到期后删除。

现有 attempt/create/result route 与 `mode=dpop` 保持不变。因为项目尚未正式发布，首次正式 v1 success 直接从 `{ attempt, accessToken, expiresAt }` 改为 `{ attempt, grant }`；不新增平行 grant attempt route、schema v2、双响应 writer 或开发期 migration。

### 6. Grant exchange 保持窄作用域

`POST /api/auth/dpop/token` 使用 Envelope v1 请求体携带固定 grant 和一个 `consumerPolicyId`，使用 `credentials: "omit"`，不混入 Cookie，也不把 grant 放进 URL 或 `Authorization`。renewal DPoP proof 绑定固定 method、规范公开 URL、时间和至少 96 位随机 `jti`，但不包含资源请求专用的 `ath`。

服务端验证 grant、proof、`cnf.jkt`、冻结 allowlist 与当前 registry 后，只返回所选 policy 的 5 分钟 access token。请求和响应全部 no-store，不记录 credential。当前不实现 nonce；未来 consumer 风险明显提高时另行决策。

exchange failure 使用独立 Envelope v1 和最小 `{ error }` data。`invalid-request` 与 `invalid-dpop-proof` 返回 400，`reauth-required` 返回 401，`consumer-not-authorized` 返回 403，`rate-limited` 返回 429，`service-unavailable` 返回 503；只有 status 与准确解码的 `reauth-required` 同时匹配，才用新的匿名 generation 替换 IndexedDB credential。其它错误、未知 Envelope、非 JSON、网络失败和 resource API 的普通 `401` 全部保留 grant。

错误协议不增加 message、reason、details、嵌套 cause 或 retry metadata。429 的等待时间只使用标准 `Retry-After` header；所有响应 no-store 且不回显 credential。

`invalid-dpop-proof` 最多使用新 `jti` 和新 proof 立即重试 exchange 一次，第二次失败即停止。其它错误不建立自动循环或后台恢复任务。

resource `401` 只触发一个固定的有界恢复序列：删除该 policy 的内存 access token，静默 exchange 一次，并在成功后使用新 proof 将原请求重试一次。若 exchange 返回 `reauth-required`，才废弃 bundle；若新 token 的单次重试仍为 `401`，则保留 bundle、返回稳定的 resource authorization failure 并停止。不得循环换取、循环重放、猜测需要重新登录或自动打开 OAuth。

### 7. v2-capable Wiki deployment 是发布后的 rollback floor

Wiki server 必须先完整部署并验证 grant 签发、exchange、resource verifier 与稳定错误协议；之后才允许发布 Preview Scripts，完成真实目标 WebView 验收后才允许显式发布 Production Scripts。

Production v2 Scripts 发布后，不得把 Wiki 回滚到首个完整支持 v2 的 deployment 之前。pre-v2 server 无法保证 v2 客户端通过一次重新登录恢复，因此只能回滚到仍支持 v2 的版本或向前修复。rollback target 可以拒绝旧 grant，但必须返回 `reauth-required` 并让新 OAuth 签发其能够接受的当前 grant。

不为 rollback 增加 v1 fallback、协议协商、双 writer 或完整 30 天兼容窗口。遇到被禁止的 pre-v2 组合时，客户端保留持久 credential 并显示服务不可用，不清理存储也不猜测重新登录。

### 8. IndexedDB commit 属于登录与退出成功

DPoP 登录只有在新 bundle transaction 提交后才成功，不允许退化为内存登录。主动退出立即清除当前内存，但只有新的匿名 generation 提交后才报告成功。open、transaction 或 CryptoKey clone 失败统一返回客户端 `storage-unavailable`，不写第二持久介质、不广播成功，也不要求用户手工清站点数据。

`reauth-required` 的匿名写入失败时，当前内存仍立即失效；后续明确重新登录可以使用当前持久 generation 直接原子覆盖旧 bundle，不要求先提交中间匿名记录。新登录 transaction 本身仍必须成功，否则继续报告存储不可用。

## Consequences

- TauriTavern 重启后可以静默恢复低至中风险 consumer 授权。
- access token 暴露窗口仍保持 5 分钟，grant 暴露窗口固定为 30 天。
- 同源恶意代码仍可以在运行上下文中调用不可导出密钥；DPoP 不解决 XSS。
- 无状态 grant 简化服务端，但放弃单设备、单 grant 服务端撤销。
- 固定 grant 让 access-token renewal 不写 IndexedDB，也不需要处理 grant 轮换的双有效或崩溃恢复。
- access token 按需取得且没有后台 timer 或提前刷新参数；临界到期由既定的单次 resource `401` 恢复覆盖。
- 单一 key/grant 避免用户为 applause 与同风险 Workshop consumer 分别登录；冻结 allowlist 又防止旧 grant 随服务端新增 policy 静默扩权。
- 已发布 artifact 的 private Store placement 与 Workshop 高风险私有业务内容
  被明确分级；前者可以经已登记签发 endpoint 使用 DPoP，后者仍为 Cookie/RBAC
  闭包。
- 服务端可以按签名代际废弃一组 grant，不承担覆盖最长 30 天的历史验证窗口；代价是受影响客户端需要重新登录一次。
- 兼容恢复不会在宿主启动时弹出系统浏览器；它需要一次明确登录操作，但成功后不要求用户重复最初的业务动作。
- grant exchange 不演变为通用 token server；所有成功与错误都通过一个窄版本化 codec 驱动确定的凭据生命周期。
- exchange 错误只有一个最小版本化枚举；只有同时匹配 401 与 `reauth-required` 才改变持久 credential。
- OAuth callback 只通过既有短期一次性 relay 交付 grant；access token 始终由后续窄 exchange 签发。
- 未发布的开发期 attempt shape 直接收敛为正式 schema v1，不为不存在的外部兼容负担增加平行路由。
- Production v2 Scripts 发布后，运维失去回滚到 pre-v2 Wiki deployment 的选项；这是保证一次重新登录能够恢复所必需的发布下限。
- IndexedDB 故障会让 DPoP 登录或退出明确失败，而不是产生重启后反转的假成功；物理存储不可用时 v2 不提供不安全的内存降级。
- resource `401` 的恢复次数固定为一次 exchange 和一次请求重试，既允许过期 token 自愈，也避免 mutation 重放循环和错误地销毁持久 credential。
- IndexedDB 和 JWT 引入两个独立的持久 schema lineage，必须分别测试历史读取、损坏、未知未来版本和恢复登录。
- 单记录 generation compare-and-swap 阻止迟到 OAuth 覆盖退出或较新登录，不需要持久锁、历史记录或跨页面 leader。
- 现有无载荷认证广播只加速跨页面失效；IndexedDB generation 核对承担正确性，因此不需要新的通信协议或 Web Storage fallback。
- Cookie principal 策略保持现状；v2 只让既有 DPoP 失效动作覆盖新增的持久记录，避免内存清理后旧 grant 再次恢复。
- Workshop consumer 范围可以在未来扩展，但每个 policy 必须单独登记，不能因为“安装”示例建立通用权限框架。

## Implementation boundary

实施复用现有 `@daoyuan/auth/contracts`、browser facade/coordinator 与窄 ports。
IndexedDB repository、credential lifecycle 与 proof adapter 留在 browser auth；
OAuth、grant、token exchange 与签发 authority 留在 Wiki。Wiki 与 Workshop
共同需要的 policy definition、token/proof verifier primitive 和窄 replay port
进入显式 `@daoyuan/auth/server/dpop-consumer` export；Wiki 从同一规范定义
mint token，Workshop 从同一规范定义验证 artifact resource proof，并独占
Registry/Blob/计数业务组合、下载能力 Envelope 与 Workshop Project Firewall
tooling。Firewall 不进入共享 Auth package。Scripts host bridge 不接收
credential。不得为 v2 新建 auth service、通用 token framework、设备管理、
跨 app source import 或第二套状态机。

Production 发布前必须在 Android WebView 114/TauriTavern 验证不可导出
CryptoKey 跨宿主重启仍可签名、静默 exchange、主动退出、
`reauth-required` 一次重登恢复、generation 竞态、无 BroadcastChannel 和失败
语义。`workshop.artifact-download.v1` 已按真实 endpoint 在目标规格登记，并
必须额外完成旧 grant 一次重登录、private artifact 服务端签发和跨 policy
拒绝验收；还必须证明 `HEAD` 不调用 signer/计数、不返回 `Location` 且不产生
`artifact_url_issued`，`GET` 的 DPoP headers 不进入 Blob 第二跳，subject
`120/60s` 与 edge `IP+JA4 50/10s` 不能互相替代，两个环境的 emergency stop
不会联动或清除 grant。其它未来 Workshop consumer 仍需单独决策。
