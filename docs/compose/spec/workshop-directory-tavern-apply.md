---
feature: workshop-directory-tavern-apply
status: delivered
updated: 2026-09-06
branch: preview-cf
commits: 53cf6e79abfc3e2c200e062983c7b6518b975260..1a24f7d28016392ae90fdb36cb583bde20421028
---

# Workshop Directory Tavern Apply

## Report

**What was built** — 移动端目录移除了依赖预览入口和弹层，Tavern 嵌入环境直接使用与配置页相同的应用、确认和取消控件。桌面 dock 保留依赖图，在现有预览动作组内提供快捷应用；完整预览和展开/收起改为图标按钮，应用按钮使用简短可见文字并保留完整无障碍名称。

应用摘要、写入进度和错误由单一反馈组件通过 portal 固定在视口中，不占正文空间，也不受 dock 裁剪。错误关闭按钮位于右上角；关闭当前错误不会抑制下一次同文案失败。准备与写入仍由 Provider 管理，首次进入嵌入目录会初始化预览，展开/收起已就绪的预览不会中止准备或取消确认。

**Verification** —

- `pnpm --filter @daoyuan/workshop test:unit src/modules/local-preview/ui/panel src/modules/local-preview/ui/session/WorkshopPreviewProvider.test.tsx 'src/app/workshop/(consumer)/configurations/LocalPreviewWorkspace.test.tsx'`：PASS，6 文件 / 92 项测试。覆盖首次启动、目录入口、准备/确认、展开连续性、取消保护、错误关闭及同文案重试。
- 正常 pre-commit 的 `pnpm check:affected`：PASS，30/30 tasks；Workshop typecheck、lint 实际执行通过，528 文件 / 4284 项主测试通过，workflow 9/9、Cloudflare workflow 38/38 通过。
- `pnpm validate:module-boundaries`：PASS，3545 个 production sources；后续修正只涉及原组件的启动条件与展示，不增加模块依赖。
- `pnpm --filter @daoyuan/workshop build:cloudflare`：最终实现 fresh build PASS；存在 chunk-size 提示，无构建错误。
- `git diff 53cf6e79abfc3e2c200e062983c7b6518b975260..1a24f7d28016392ae90fdb36cb583bde20421028 --check`：PASS。
- `node /tmp/daoyuan-preview-apply-harness/verify.mjs`：PASS，8 组组件浏览器检查；移动目录 320/390，桌面 dock 641/768/1280，配置组合 320/390/1280。确认摘要、写入及失败提示均处于视口内、不遮挡移动应用按钮，正文位置和高度保持不变；桌面包含 4 次撤销状态的操作条无重叠；无 pageerror 或 console error。临时服务已关闭。
- 浏览器使用真实 React 组件与 CSS、模拟 Provider/Next 环境；配置场景为真实 picker 加正文位置哨兵的组合。未验证完整 App Router 配置页、真实 Tavern 协议、持久写入或成功回读；未推送、部署或发布。
- 独立审查在修正后通过 Spec compliance、Correctness、Codebase consistency、Complexity 四项，无剩余 Critical。最终文档提交位于上述审查范围之外。

**Journey log** —

1. 复用 picker 的 render props，让两页共享应用控件与读取生命周期；移除旧移动弹层及其专用展示参数，没有增加 toast 框架、事务 owner 或依赖。
2. 首次嵌入目录需要主动启动预览，才能解除 snapshot picker 对 initializing 的等待；已就绪会话不重复启动。
3. 独立审查发现原展开回调的 `start()` 会经 Provider 取消 preparing/prepared。收紧启动条件，并补足“准备中展开”和“准备完成后收起再展开”回归；无需改动 Provider 事务语义。
4. 浏览器截图发现长确认文字挤压标题、移动错误关闭按钮独占一行；通过短文字、完整无障碍名称与浮层右上角关闭按钮收紧布局。

## [S1] Problem

移动端公开目录的依赖预览入口不能直接完成 Tavern 应用；桌面预览操作条缺少快捷应用。配置页的确认摘要和报错占用文档流，导致内容移动。

## [S2] Design

- 移动端公开目录及共享消费页移除依赖预览按钮与弹层，Tavern 嵌入环境复用配置页的应用、确认与取消控件。桌面 dock 保留预览，并在现有预览操作按钮组中加入同一应用控件；桌面应用按钮显示“应用 / 确认应用 / 应用中”，完整预览与展开/收起使用图标按钮，均保留完整无障碍名称和 title。
- 沿用 Provider 的 bridge、snapshot、capability 和 operation 作为唯一状态源，保留“应用 → 验证锁定 → 确认写入”流程、准备失败可重试、写入期间禁用重复确认及不可取消阶段的保护。目录页复用既有 snapshot picker 的嵌入连接与首次读取流程；目录仅在首次 initializing 时启动 session，已存在的准备/确认不重新启动。不另建事务或状态机；非 Tavern 环境不展示应用控件。
- 配置页与目录页共用一处应用反馈展示：确认摘要、写入进度、错误用固定在视口中的提示，独立于正文和 dock 的布局与裁剪。信息保留到对应状态结束，错误可手动关闭；不自动抢焦点，状态使用 polite 播报，错误使用 alert。浮层限制宽度与高度，兼顾小屏安全区，不覆盖移动顶栏应用按钮。
- 删除已失去调用方的移动预览展示分支和样式；沿用现有按钮、图标与 Notice，不引入依赖或通用 toast 管理框架。

## [S3] Out of Scope

- 不改变 Tavern 协议、持久化格式、Worker 求解、应用事务或独立发布边界。
- 不改变完整配置页的依赖图、诊断入口、导入能力；不执行远程推送、部署或 Tavern 实际写入。

## Tasks

- [x] T1: 增加目录及共享应用反馈行为回归 — acceptance: 移动目录没有依赖预览入口，准备后显示确认；桌面折叠 dock 可应用；错误可关闭且应用保护保留 (covers: S2)
- [x] T2: 复用应用控件并移除移动预览分支 — acceptance: 目录与配置页由同一 owner 生成应用/确认按钮，desktop 预览与导航可操作 (covers: S2; depends: T1)
- [x] T3: 将应用反馈移出正文 — acceptance: 准备、写入和失败提示不改变正文几何位置，小屏提示可读且不挡顶栏按钮 (covers: S2; depends: T1)
- [x] T4: 验证并独立审查 — acceptance: 相关组件测试、类型、lint、边界检查和浏览器桌面/移动验证通过；独立审查分别检查需求、正确性、一致性与复杂度 (covers: S2; depends: T2, T3)
