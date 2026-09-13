# iOS TauriTavern 词条嵌入修复

2026-09-13：iPhone 17 Pro / iOS 26.5 模拟器中的 TauriTavern 点击 Workshop
角色高亮后显示「内容加载失败」。Web Inspector 确认生产角色 embed 与状态徽章均被
`frame-ancestors` 拦截；角色与 lore 共用 `/workshop/embed/**` 响应头规则。

根因：`frame-ancestors *` 不自动匹配 `tauri://localhost` 自定义协议宿主。
详情文档无法执行 `ready` 握手，最终进入 Widget 超时兜底；出口 IP 使用图片，故仍能显示。

修复：Workshop `/workshop/embed/:path*` 与存在同类配置的 Wiki `/embed/applause`
统一显式允许 `frame-ancestors * tauri://localhost`，沿用各应用现有响应头配置和测试。
不增加 UA 分支、代理、依赖或 CSP 生成器；管理页的禁止嵌入策略、认证及消息校验保持不变。

验证：两应用 embed 响应头及 Workshop 管理页边界的 4 项定向测试通过。
独立 macOS WKWebView 对照实验使用 `tauri://localhost` 父页、相同 iframe sandbox
和仅响应头不同的两个本地页面：旧策略无握手，新策略成功返回消息。
该实验验证 CSP 行为，不替代修改部署后的 iOS 角色、lore 与登录流程验收。
变更文件 ESLint、`pnpm build:cloudflare` 和 `pnpm build:vercel` 均通过。
`pnpm check` 未通过：已有 `workshop-public-initial-graph` 测试指出
`WorkshopPreviewPanelContent.tsx` 导入 `@/modules/local-preview/ui/session`，与本次变更无关。
提交时 `check:affected` 另有目录页失败测试 3 项因缺少 `WorkshopPreviewProvider` 失败；
Workshop 其余 4972 项、Wiki 1745 项测试通过。本次提交按用户提供的参数单次禁用 hooks。
独立审查无阻断问题，确认修复范围及新增复杂度合理。

发布：此变更尚未部署，需发布 Workshop 与 Wiki，核心修复不需要重发 Scripts。
独立状态服务 `status.daoyuan.mayuworld.com` 的 badge 也返回 `frame-ancestors *`，
其服务配置不在本仓库；需由该服务单独允许 Tauri 宿主，本站变更不会修复徽章空白。

参考：[CSP 非 HTTP(S) 协议匹配规则](https://www.w3.org/TR/CSP/#match-url-to-source-expression)。
