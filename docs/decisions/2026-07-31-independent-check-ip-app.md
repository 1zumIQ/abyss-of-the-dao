# ADR：新增独立 Check IP Vercel App

> 状态：Amended by [`2026-08-04-check-ip-vinext-cloudflare.md`](./2026-08-04-check-ip-vinext-cloudflare.md)
> （Check IP 增加 Cloudflare Workers 线，生产域名改由 `daoyuan-check-ip` 承载；
> 本 ADR 的 badge 语义、路由与安全边界继续有效，Vercel-only 与域名归属表述不再适用）
>
> 日期：2026-07-31
>
> 稳定规范：[`../architecture/project-structure.md`](../architecture/project-structure.md)

## Context

`daoyuan.mayuworld.com` 的 WAF 可能把访问者重定向到
`status.mayuworld.com`。第三方 IP badge 只能观察访问者针对第三方域名的代理出口，
不能证明其针对 `mayuworld.com` 的代理规则是否生效。状态页需要嵌入一个由
`mayuworld.com` 子域直接提供的动态 SVG。

该能力与 Wiki、Workshop、Scripts 的页面、认证、数据和 Multi-Zone route ownership
无关，不应进入任一现有 app，也没有第二个消费者可以支撑共享 package。

## Decision

1. 新增 `apps/check-ip`，对应独立 Vercel Project `check-ip`，Production domain
   为 `check-ip.mayuworld.com`，本地端口为 `3003`。
2. `/` 返回动态 SVG badge，作为唯一对外服务路由，不再维护 `/check-ip-zh-blue` 等旧路由。
3. Badge 左侧包含 `mayuworld.com` 主域名标识与 Base64 内嵌白边圆底 SVG 图标；右侧区分 CN 出口 IP 与非 CN 出口 IP。非 CN IP 展示白边圆底绿色对号与绿色背景，CN IP 展示琥珀橙警告背景，检测失败展示红色背景。
4. Vercel 直连通过官方 `@vercel/functions` 读取出口 IP 与国家码；Cloudflare
   代理请求在存在 Cloudflare marker 时读取其 visitor headers，避免展示 CDN
   到 Vercel 的回源地址。Cloudflare headers 只用于诊断展示，不构成可信安全边界。
4. `ipaddr.js` 负责 IP 校验与规范化，`Intl.DisplayNames` 负责中文国家名，
   `badge-maker` 负责安全、可维护的 Shields 风格 SVG 生成。
5. 响应禁止浏览器和共享 CDN 缓存，允许跨源图片嵌入，并设置 SVG 内容类型、
   nosniff、noindex 与最小 CSP。检测失败仍返回一张明确的失败 badge。
6. 服务无 Cookie、无持久化、无外部 geolocation 请求、无环境变量，也不导入
   其它 app source。

## Consequences

- 状态页可嵌入 `https://check-ip.mayuworld.com/`，访问者看到的是
  针对 `mayuworld.com` 域名规则产生的出口。
- 每次图片请求都会执行一次轻量函数，换取不泄露其他访问者 IP 的正确缓存语义。
- 若未来把结果用于鉴权、审计或限流，必须另立可信代理与安全边界决策；本 app
  的展示逻辑不能直接复用为安全事实。
