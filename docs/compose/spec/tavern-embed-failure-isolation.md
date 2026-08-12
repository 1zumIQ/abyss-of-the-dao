---
feature: tavern-embed-failure-isolation
status: in-progress
updated: 2026-08-12
branch: dev-cf
---

# Tavern Embed Failure Isolation

## Report

## [S1] Problem

`daoyuan-term-widget` 在 Tavern 中打开跨域 embed 时，会在子页面发送可信 `ready` 消息前把 iframe 作为全屏 modal 的底层内容渲染。正常加载时上层 loading card 只能遮住局部区域；若 Wiki embed 被 WAF 重定向到状态页，或目标返回不支持 embed 协议的 404 页面，这些跨域页面会在 loading card 后方完整可见，形成截图中的叠层与误导性页面。

浏览器同源策略不允许宿主读取跨域 iframe 的最终 URL，因此宿主不能可靠区分 WAF redirect、HTTP 错误页与其它未实现 DaoYuan embed 协议的文档；可靠边界是 iframe 是否在时限内从预期 origin 和 `contentWindow` 发出可解码的 `ready` 消息。

## [S2] Design

把 `dao-modal-frame` 收敛为协议驱动的三态表面，并让页面可见性只由状态决定：

1. `loading`：受信 embed iframe 可以在 modal 内发起加载，但必须保持不可见、不可聚焦、不可点击且不暴露给辅助技术；宿主只显示自己的不透明 loading card。预热和用户主动打开共用同一隐藏加载规则。
2. `ready`：仅接受来自请求 origin、当前 iframe `contentWindow` 且通过现有消息 decoder 的 `ready` 后，才揭示 iframe、恢复交互并发送现有 focus/auth bridge 消息。URL allowlist、sandbox、权限、referrer policy 与消息来源校验保持不变。
3. `fallback`：`error` 事件或 ready 超时都归为协议未就绪失败。宿主立即移除失败 iframe，仅显示自己拥有的不透明错误 card，避免 404、WAF 状态页或其它跨域文档继续留在背景；缺少 source 与不可信 source 继续 fail closed，且不请求外部诊断资源。

协议未就绪 fallback 在既有错误标题、说明和关闭动作之外展示一个独立的网络诊断区域：

- 服务状态使用固定受信 URL `https://status.daoyuan.mayuworld.com/badge?theme=light`，iframe 使用 `width="250"`、`height="30"`、`frameborder="0"`、`scrolling="no"` 和 `color-scheme: normal`，并加上明确 title、no-referrer 与限制性 sandbox；CSS 将其限制在响应式 card 内。
- 访问出口使用 `<img src="https://check-ip.mayuworld.com" alt="ip-check">`，保留服务返回 SVG 的原生比例，并以响应式 CSS 防止窄屏溢出。
- 诊断资源失败不影响关闭动作，也不重新展示原失败 iframe。中英文 frame chrome 继续由同一 copy resolver 提供，不混用语言。

Applause 的共享 iframe 也以可信 `ready` 为公开表面的门槛，但其 manual popover 在收到 surface 消息前本来就是关闭的。保留该架构：WAF redirect 或协议超时不得调用 `showPopover()`，超时后销毁 iframe/host 并通过既有可重试 runtime error 对外报告。为此增加回归证明，不创建与 term modal 重复的 applause 错误弹窗。

## [S3] Out of Scope

- 不尝试绕过同源策略读取 iframe 最终 URL，也不以 user agent、WAF 页面 DOM 或 timing heuristic 猜测 redirect。
- 不修改 Wiki embed 路由、WAF redirect 策略、status/check-ip 服务、跨进程消息协议、CDN 路径或 Widget 公共 API。
- 不让诊断 iframe 取得脚本、表单、同源存储或顶层导航能力。
- 不改变成功 embed 的全屏布局、关闭语义、焦点恢复、预热策略或 applause 交互协议。

## Tasks

- [ ] T1: 为 term embed 三态补充失败隔离回归 — acceptance: loading iframe 在可信 `ready` 前不可见/不可交互；ready 后才揭示；load error 与 ready timeout 都移除失败 iframe且不泄露其页面；本地 source 错误不加载外部诊断 (covers: S1, S2)
- [ ] T2: 重构 `dao-modal-frame` 的状态呈现与诊断组件 — acceptance: 三态由单一状态解析结果驱动；协议未就绪 fallback 显示固定 status badge、IP SVG 和可用关闭动作；成功路径的安全属性与消息校验保持不变 (covers: S2; depends: T1)
- [ ] T3: 锁定 applause 未就绪隔离行为 — acceptance: applause iframe 未发送 ready 时，即使已有用户手势也不打开 top-layer；超时后 iframe/host 被销毁并报告既有可重试 runtime error (covers: S2; depends: T1)
- [ ] T4: 运行 Scripts workspace 与边界验证 — acceptance: 相关 Vitest、Scripts typecheck、Scripts lint、module boundary check 与 script asset build 均通过 (covers: S2; depends: T2, T3)
