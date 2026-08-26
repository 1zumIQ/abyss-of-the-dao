---
feature: shared-wiki-workshop-legal-consent
status: in-progress
updated: 2026-08-26
branch: dev-cf
commits:
---

# Shared Wiki and Workshop Legal Consent

## Report

## [S1] Problem

Wiki 与 Workshop 共用同一个 Discord 登录和签名会话，但当前登录入口没有在 OAuth 前要求
用户明确同意用户协议、隐私政策和免责声明，也没有可公开访问的当前法律文本。只在 Workshop
另加一次确认会制造两套条款和两套登录语义；只展示链接而不绑定会话版本，则已有会话和绕过 UI
直接访问 OAuth start 的请求仍可在未确认当前文本时取得登录状态。

## [S2] Design

### [S2.1] One canonical legal bundle

Wiki 作为认证 owner，公开一套同时覆盖 Wiki 与同一账户下 Workshop 的法律文本。三个文档使用
同一个 `2026-08-26` 版本和生效日期，固定名称为：

- `道渊 WIKI 用户协议`
- `道渊WIKI 隐私政策`
- `道渊 WIKI 免责声明`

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
- [ ] T6: 完成定向测试、类型、lint、模块边界和跨 zone 构建验证及独立 review — acceptance:
  相关 gate 均通过或准确记录阻塞，reviewer 对 spec compliance、correctness、codebase
  consistency 分别给出无 critical finding 的结论 (covers: S2.1, S2.2, S2.3, S2.4;
  depends: T4, T5)
