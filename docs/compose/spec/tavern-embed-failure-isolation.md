---
feature: tavern-embed-failure-isolation
status: delivered
updated: 2026-08-12
branch: dev-cf
commits: 5c85d502c614af031792df7ae6316f86e581c19d..f396d91bb4448de96cc83515cc01d5e960096aa1
---

# Tavern Embed Failure Isolation

## Report

**What was built** — `dao-modal-frame` 现在以协议状态控制业务 iframe：loading 与预热阶段使用 `hidden`、`inert`、`aria-hidden` 和负 tabindex 完整隔离，只有来自预期 origin、当前 `contentWindow` 且通过 decoder 的 `ready` 才揭示。load error 或 ready timeout 会重建为宿主自有的不透明 fallback，原业务 iframe 同步从 DOM 移除，因此 WAF 状态页、404 或其它无协议页面不会再透到 loading/error chrome 后方。

远程协议失败的 fallback 通过独立组件展示固定的 DaoYuan status badge 与 `check-ip` SVG，并以专属选择器同业务 iframe 的消息、focus 与 auth bridge 生命周期隔离；本地 missing/untrusted source 不请求外部诊断。Applause 保留既有共享 runtime 架构，并新增回归证明 ready 前的用户手势不会打开 top-layer，超时会销毁 iframe/host 并报告可重试错误。

**Verification** — focused Vitest 3 files / 87 tests PASS；pre-commit `check:root + turbo typecheck/lint/test --affected + validate:module-boundaries` 42/42 tasks PASS，其中 Scripts 44 files / 387 tests PASS、Wiki 228 files / 1544 tests PASS（34 provider tests configured skip）、3310 production sources boundary validation PASS；`pnpm build:script --channel preview` PASS；独立 review 对 Spec compliance、Correctness、Codebase consistency 均判定通过，无 critical 或 non-critical finding。

**Journey log** — 1) 跨域宿主无法读取 iframe 最终 URL，redirect 与无协议错误页必须统一以可信 ready handshake 作为边界。2) status badge 本身也是 iframe，必须用 `[data-frame-embed]` 把业务 frame 的 message/auth/focus 生命周期与诊断资源隔离。3) Applause 已经在 ready 前保持 manual popover 关闭，正确改动是锁定回归而非再造一个错误 modal。4) 默认 prod script build 在本地 preview trust registry 下按设计 fail closed；无外部写入的本地验证应显式运行 `pnpm build:script --channel preview`。5) root pnpm 脚本直接接受 `--channel preview`，额外的参数分隔符 `--` 会作为未知参数被拒绝。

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

- [x] T1: 为 term embed 三态补充失败隔离回归 — acceptance: loading iframe 在可信 `ready` 前不可见/不可交互；ready 后才揭示；load error 与 ready timeout 都移除失败 iframe且不泄露其页面；本地 source 错误不加载外部诊断 (covers: S1, S2)
- [x] T2: 重构 `dao-modal-frame` 的状态呈现与诊断组件 — acceptance: 三态由单一状态解析结果驱动；协议未就绪 fallback 显示固定 status badge、IP SVG 和可用关闭动作；成功路径的安全属性与消息校验保持不变 (covers: S2; depends: T1)
- [x] T3: 锁定 applause 未就绪隔离行为 — acceptance: applause iframe 未发送 ready 时，即使已有用户手势也不打开 top-layer；超时后 iframe/host 被销毁并报告既有可重试 runtime error (covers: S2; depends: T1)
- [x] T4: 运行 Scripts workspace 与边界验证 — acceptance: 相关 Vitest、Scripts typecheck、Scripts lint、module boundary check 与 script asset build 均通过 (covers: S2; depends: T2, T3)
