---
feature: tavern-embed-image-switch
status: in-progress
updated: 2026-08-11
branch: compose/tavern-embed-image-switch
commits: pending
---

# Tavern Embed Modal 图片切换

## Report

Pending delivery.

## [S1] Problem

用户从浏览器版 SillyTavern 的本地页面通过 `daoyuan-term-widget` 打开 Wiki embed modal 时，首张立绘可以由同源优化缩略图显示；切换立绘后，`ProgressiveImage` 的原图层会直接请求 `cdn.daoyuan.mayuworld.com`，该请求在 localhost 顶层页面的跨域 iframe 中被 Chromium 以 `LocalNetworkAccessPermissionDenied` 拒绝。组件随后把整个图片区域替换为文字 fallback，因此出现“首图可见、切换后只剩 fallback”的现象。直接打开 `daoyuan.mayuworld.com` 不处于该嵌入权限边界，所以原图可以正常加载与切换。

Chromium 142 起的 Local Network Access 使用用户权限与 Permissions Policy，而不是旧 Private Network Access 的响应端 preflight opt-in。跨域 iframe 默认不能请求该权限，父页面必须显式委派；当前 Widget 的统一 `allow` 清单只包含 clipboard/fullscreen/storage/web-share，没有委派 LNA。Safari 当前没有在同一路径实施 Chromium 这套 iframe LNA 权限模型，所以不复现。

## [S2] Design

### S2.1 Widget 统一委派 Local Network Access

在 `daoyuan-term-widget` 创建 embed modal iframe 的唯一能力清单中，显式加入：

- `local-network-access`：Chrome 142 起使用的兼容别名。
- `local-network`：新版规范拆分后的本地网络权限。
- `loopback-network`：新版规范拆分后的回环网络权限。

使用结构化数组生成 `allow` 字符串，使现有权限和 LNA 兼容项集中在同一个受审计的安全边界；iframe sandbox、信任来源白名单和 referrer policy 不变。

### S2.2 保持原图直连与现有渐进加载

最终图层继续使用 catalog 中的 CDN 原图 URL 与 `unoptimized` 路径，不经过 `/_next/image` 转换，不改变编码、质量、尺寸或缓存契约。缩略图仅承担既有的渐进占位职责；modal 切换状态、handoff、prefetch 和 fallback 语义均不修改。

### S2.3 回归覆盖

在 Widget runtime 的 iframe 安全契约测试中验证：

- 预热/打开 modal 复用的 iframe `allow` 同时保留既有能力，并包含三项 LNA 兼容权限。
- iframe sandbox 仍不包含 top-navigation，referrer policy 与 storage access 约束不变。
- 浏览器嵌入夹具中切换立绘后不再立即产生 `LocalNetworkAccessPermissionDenied`；在用户已授予站点 LNA 权限时，最终图层仍加载 CDN 原图。

## [S3] Out of Scope

- 不修改 iframe sandbox、SillyTavern 配置、CDN 响应头或用户浏览器的权限选择。
- 不修改公开 URL、`ImageSource`、embed modal、catalog 数据或图片资源契约。
- 不增加代理端点、图片转换、客户端 blob/cache 层、环境探测或 Tavern 专用分支。
- 不改变 `ProgressiveImage`、画廊缩略图、portrait prefetch 和 modal 切换交互。

## Tasks

- [x] T1: 添加 Widget iframe 安全契约回归测试 — acceptance: 新断言在修复前因 `allow` 缺少 LNA 委派而失败，同时保留 sandbox/referrer/storage 断言 (covers: S2.1, S2.3)
- [x] T2: 将 embed iframe 能力清单结构化并加入新旧 LNA 权限名 — acceptance: T1 通过，CDN 原图 URL、sandbox 和信任白名单代码无变更 (covers: S2.1, S2.2; depends: T1)
- [x] T3: 完成定向测试、受影响 workspace 检查、Cloudflare/Vercel 构建与嵌入场景浏览器验证 — acceptance: 每项记录 PASS、FAIL 或 PRE-EXISTING；切换立绘后请求不再因 iframe 缺少 Permissions Policy 委派而立即失败 (covers: S2.1–S2.3; depends: T2)
- [ ] T4: 对已验证的实现提交进行独立审查并处理发现 — acceptance: 审查分别给出 spec compliance、correctness、codebase consistency 结论，无未解决阻断项 (covers: S1–S3; depends: T3)
