---
feature: shared-wiki-workshop-legal-consent
status: delivered
updated: 2026-09-09
branch: dev-cf
commits: 0872890ec8f4a04a0211a14018d79d9e5e4541e3..776e5f0841140044f4fda2ae934aa5862d787dc6
---

# Shared Wiki and Workshop Legal Consent

> **2026-09-09 登录导航修订（取代下方历史实现，superseded）：**法律版本与同意规则保持现行
> contract 不变；每次新 OAuth 仍须重新确认，不能持久化 checkbox 或从已有 Discord 会话推定同意。
> 当前普通浏览器登录由 [`applause-popup-login-flow.md`](./applause-popup-login-flow.md) 与
> [`discord-auth-spec.md`](../../architecture/discord-auth-spec.md) 第 3、5 节规定：嵌入 Cookie 未知或
> 初次不可用不阻止 Storage Access，真实点击请求成功后立即提交原生同源表单；拒绝后保留同次
> attempt/consent，由“继续 Discord 登录”的新点击提交。表单以唯一 `request` 字段发送原有
> Envelope，popup 使用 `_blank`、`rel="opener"`，redirect 使用 `_self`；服务端写 state Cookie 并
> 返回 `303`。旧 JSON POST 的 `201` response 继续兼容。下方“保留空白 popup、等待 POST 后导航”
> 及其竞态修复仅为历史交付记录，不能继续作为实现要求。已验证 external/native 宿主保留现有
> probe 与 attempt relay；结果投递不等于登录成功，embed callback 与原界面保留返回/会话确认
> 动作，由最终真实会话决定成功，具体来源绑定与无 opener 恢复以现行认证规格为准。

> 发布状态修订（2026-08-30）：Workshop 已发布。本文中的 pre-launch/current-only 表述只记录当时交付背景，不再授权原地重基线、改写已发布 migration/version 或删除仍可达的历史 reader；后续遵循 [`schema-evolution.md`](../../architecture/schema-evolution.md) 与 [`2026-08-30-workshop-post-launch-compatibility.md`](../../decisions/2026-08-30-workshop-post-launch-compatibility.md)。

> **2026-08-28 现状修订：**下文最初交付的三份文件已经由唯一的
> `协议与声明`（`/legal/disclaimer`，版本 `2026-08-28`）取代。
> `/legal/terms` 与 `/legal/privacy` 的路由、metadata、导航和登录链接均已删除；
> 唯一文件以独立、显著的章节承载必要的风险与责任提示、Workshop 投稿许可和
> 个人信息处理说明。公开文本仅按法律告知列出第三方类别；用户主动选择的登录服务可以直接列名，不披露供应商拓扑、存储引擎、
> 鉴权协议或内部安全参数；运营主体为 `道渊 WIKI`，联系邮箱为
> `contact@mayuworld.com`。服务不向中国大陆地区提供，协议与声明不再以中国大陆法律、
> 法院或特定年龄规则作为默认适用口径；认证凭据链仍只绑定一个 `legalVersion`，本次没有增加第二份
> 同意状态或改变 wire shape。现行事实以
> [`discord-auth-spec.md`](../../architecture/discord-auth-spec.md) 为准；下方 Report、
> Design 与 Journey 继续保留为 2026-08-26 三文件初始实现的历史记录。

## Report（2026-08-26 历史交付）

**What was built** — Wiki 认证 owner 现在提供唯一的 `2026-08-26` 法律 bundle，固定文档名为
`道渊 WIKI 用户协议`、`道渊WIKI 隐私政策` 和 `道渊 WIKI 协议与声明`。三个规范页面、sitemap、
Wiki 登录 Dialog、Wiki/Workshop 账户设置以及 Workshop 页内登录动作全部消费同一共享 contract
与同一可访问 consent 组件；checkbox 默认未选中且不持久化，未确认时不能开始登录。Workshop 没有
专属条款、专属版本、同意字段、第二份 Cookie 或第二套登录状态。

普通登录不再允许通过公开 GET 直接创建 OAuth state。确认后的同源客户端必须向
`POST /api/auth/discord/start` 发送严格 current Envelope，服务端在同一响应中创建 PKCE/state Cookie
并返回 authorize URL；popup 在用户点击时先同步保留，再在 POST 成功后导航，redirect 同样先完成
POST。external 与 DPoP 的系统浏览器 GET 只认领已由同源动作创建、携带当前法律版本的一次性 attempt，
不接受 URL 自报版本。一次真实竞态回归还保证：如果 POST 等待期间已有有效主会话胜出，不会再导航
保留的 popup。

法律版本同时进入 OAuth state、current-only v3 签名会话、external/DPoP attempt、DPoP v2 grant、
access token 与 IndexedDB active state。旧 v1/v2 会话和 DPoP v1 凭据没有当前版本同意证据，会立即
按无效处理并要求重新登录；没有增加历史 reader、key ring、兼容别名、双写或远程同意表。Wiki 与
Workshop 继续验证同一个会话。浏览器 Origin/Sec-Fetch 校验归到中立的 Wiki HTTP server primitive；
Auth 不再受 Applause 专属 `APPLAUSE_ALLOWED_ORIGINS` 控制，Applause 只在自身 handler 显式传入该
迁移来源。

**Verification** — 最终源码的定向校验为 40 个 Wiki 行为测试与 1 个完整静态闭包测试全部通过；
`pnpm check` 为 47/47 tasks，其中 Wiki 为 238 个通过文件、1,594 个通过测试，verification 为 10 个
通过文件、104 个通过测试。`pnpm validate:module-boundaries` 检查 3,500 个 production sources 通过；
Discord start 的真实静态闭包从审查前 76 个文件降到 46 个，Applause server 命中为 0。最终
`pnpm build:cloudflare` 与 `pnpm build:vercel` 均为 5/5；Vercel 生成 9,075 个静态页面并将三个法律
页面确认为静态路由。最后两个实现提交的 pre-commit 分别为 29/29 与 24/24 affected tasks。

独立 reviewer 分别审查 spec compliance、correctness/security/data integrity、codebase consistency 与
测试缺口。首次复核发现 Auth 误经 Applause 宽入口，第二次复核发现 Applause 的迁移域仍会扩大 Auth
allowlist；两项 Low 均按 owner 根因修复并补图/行为回归。最终定向复核没有 Critical、High、Medium、
Low finding 或有意义测试缺口。

**Journey log**

1. 只在 checkbox 禁用按钮但保留公开 GET start，无法阻止跳过 UI；最终门禁收敛到同源 current-version
   POST，并让 callback 只从受保护 state 取得版本。
2. 只升级普通 Cookie 会留下最长 30 天的旧 DPoP 登录能力；因此 session、attempt、grant、token 与
   浏览器持久状态按 Workshop current-only 范围一起原子升级。
3. POST 前同步保留 popup 保住浏览器用户激活，但带来“会话先胜出、异步响应后到达”的竞态；最终以
   请求所有权检查阻止过期 popup 导航。
4. 独立审查用真实 import graph 找到 Applause 宽闭包和专属 origin authority 泄漏；实现只移动一个
   通用 primitive、显式传递领域追加来源并加入闭包回归，没有建立 service、registry 或第二套策略层。
5. 当前仓库没有可验证的运营主体和公开联系渠道，不能凭空写入法律文本；正式开放登录前仍必须由
   运营方提供联系渠道并完成主体/法律审查。最终安全修正后的真实 popup 浏览器 smoke，以及 Tavern
   使用的 Scripts 生成资产 release，也属于上线前操作；本次未 push、deploy、release 或写远端数据。

## [S1] Problem

Wiki 与 Workshop 共用同一个 Discord 登录和签名会话，但当前登录入口没有在 OAuth 前要求
用户明确同意用户协议、隐私政策和协议与声明，也没有可公开访问的当前法律文本。只在 Workshop
另加一次确认会制造两套条款和两套登录语义；只展示链接而不绑定会话版本，则已有会话和绕过 UI
直接访问 OAuth start 的请求仍可在未确认当前文本时取得登录状态。

## [S2] Design

### [S2.1] One canonical legal bundle

Wiki 作为认证 owner，公开一套同时覆盖 Wiki 与同一账户下 Workshop 的法律文本。三个文档使用
同一个 `2026-08-26` 版本和生效日期，固定名称为：

- `道渊 WIKI 用户协议`
- `道渊WIKI 隐私政策`
- `道渊 WIKI 协议与声明`

规范页面分别位于 `/legal/terms`、`/legal/privacy` 和 `/legal/disclaimer`。Wiki 与 Workshop
登录界面只链接这三个规范页面，不复制 Workshop 版本，也不使用原作书名代替产品名。公开文本
真实描述现有 Discord 账户、Cookie、点赞安全控制、Workshop 创作/审核/发布数据和基础设施
处理范围；责任限制、用户内容授权与第三方风险使用显著样式提示。

### [S2.2] Explicit consent before every login

Wiki 轻量登录 Dialog、Wiki/Workshop 共享账户设置以及 Workshop 页内登录动作都在登录按钮前
展示同一套法律链接和一个默认未选中的原生 checkbox。checkbox 未选中时登录按钮不可用；用户
选中后点击登录才可在同一次用户激活中启动现有 popup、redirect、external 或 DPoP 流程。
每次新的登录动作都重新要求确认，不把 checkbox 写入 Cookie、Web Storage 或数据库。已登录的
账户设置仍提供三个文档的当前版本链接。

### [S2.3] Consent-bound OAuth and session

共享 Auth contract 唯一导出当前法律版本、文档 metadata 与生效日期。普通 Wiki/Workshop 登录
只通过同源 `POST /api/auth/discord/start` 发送严格 current Envelope；body 携带精确当前
`legalVersion`，服务端在一次响应中创建 PKCE/OAuth state Cookie 并返回 Discord authorize URL。
普通 GET、公开 query 自报版本、跨源 POST、缺失或旧版 body 全部失败关闭。桌面端在用户点击时先
同步保留空白 popup，再在 POST 成功后导航；redirect 同样先 POST，不能退回公开 GET start。

external 与 DPoP 的系统浏览器 GET 只携带一次性 attempt locator。当前法律版本在同源 attempt
创建时进入 strict Envelope/Redis state，start 原子认领 attempt 后只从服务端状态取回版本；URL
中的 `legalVersion` 反而被拒绝。OAuth callback 只为携带当前版本的 state 签发会话。该门禁证明
当前同源客户端执行了当前版本的登录确认动作；浏览器 checkbox 并不是人的密码学点击证明。

签名浏览器会话升级为只写、只读当前 Envelope v3，并在加密 claims 中保存 `legalVersion`。
部署前签发的 v1/v2 会话没有合法同意证据，读取时按无效会话处理，用户重新登录即可恢复；在途
旧 OAuth state 同样失败关闭并要求重试。DPoP attempt/result、grant、access token 与 IndexedDB
active state 原子进入 current-only v2 并携带当前法律版本；旧 v1 grant/token/state 立即要求重新
登录，不保留 key ring、历史 reader 或最长 30 天兼容窗口。Wiki 与 Workshop 继续读取同一 Cookie
和同一 verifier，不增加账户同意表、Workshop profile 字段、第二份 Cookie、兼容别名或双写。

### [S2.4] Public and accessible presentation

法律页面使用服务端静态内容、独立阅读布局、语义化标题/区段、文档间导航、版本与生效日期，并
进入 XML sitemap。登录确认使用可聚焦的原生 checkbox、可访问 label 和独立新窗口链接；禁用
状态、键盘操作、移动端换行和 focus-visible 均复用共享 UI 样式。测试断言用户可见行为、URL、
版本化协议和会话有效性，不锁定私有 DOM 或 CSS 数值。

## [S3] Out of Scope

- 不创建 Workshop 专属协议、专属版本、二次同意状态或“登录后再确认”页面。
- 不增加注册流程、同意数据库、撤销列表、逐请求远程查询、账号中心或法律审计平台。
- 不改变 Discord scope、Cookie 生命周期、Workshop RBAC、点赞额度、发布审核或内容安装协议。
- 不执行 Preview/Production 部署、远程数据修改、Cookie 清理或用户通知。
- 本次实现提供与当前代码行为一致的产品文本和技术门禁，不替代运营主体的正式法律审查。
- 不猜测运营主体、邮箱或投诉地址；正式对外开放登录前必须由运营方提供可验证的公开联系渠道，
  并完成主体信息与法律文本复核。

## Tasks

- [x] T1: 建立共享法律版本/document contract 与失败关闭回归测试 — acceptance: 三个固定名称、
  URL、生效日期只有一个事实源；普通 OAuth start 只能由同源当前 POST 创建，直接 GET/旧版拒绝；
  external/DPoP 只能认领服务端版本化 attempt (covers: S2.1, S2.3)
- [x] T2: 实现规范法律页面和共享同意 UI — acceptance: 三个页面显示同一版本并覆盖 Wiki 与
  Workshop；checkbox 默认未选中、链接可访问且登录按钮在确认前不可用 (covers: S2.1, S2.2,
  S2.4; depends: T1)
- [x] T3: 将法律版本绑定全部认证凭据 lineage — acceptance: callback 只从当前 state 签发
  含当前 `legalVersion` 的 v3 会话；Wiki/Workshop verifier 拒绝旧会话；DPoP v2 grant/access/
  persistent state 与 external/DPoP attempt 同样拒绝旧版或缺失证据 (covers: S2.3; depends: T1)
- [x] T4: 收敛 Wiki 与 Workshop 全部登录入口 — acceptance: 轻量 Dialog、两端账户设置和
  Workshop 页内动作均使用共享同意组件，且 popup/redirect/external/DPoP 既有行为在确认后保持
  不变 (covers: S2.2, S2.4; depends: T2, T3)
- [x] T5: 更新认证/schema 事实源和公开发现 — acceptance: 架构文档准确记录当前 OAuth/session
  版本、旧会话失效理由与单一法律 bundle，XML sitemap 包含三个规范页面 (covers: S2.1, S2.3,
  S2.4; depends: T3)
- [x] T6: 完成定向测试、类型、lint、模块边界和跨 zone 构建验证及独立 review — acceptance:
  相关 gate 均通过或准确记录阻塞，reviewer 对 spec compliance、correctness、codebase
  consistency 分别给出无 critical finding 的结论 (covers: S2.1, S2.2, S2.3, S2.4;
  depends: T4, T5)
