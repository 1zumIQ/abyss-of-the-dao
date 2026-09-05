---
feature: workshop-directory-tavern-apply
status: in-progress
updated: 2026-09-06
branch: preview-cf
---

# Workshop Directory Tavern Apply

## Report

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

- [ ] T1: 增加目录及共享应用反馈行为回归 — acceptance: 移动目录没有依赖预览入口，准备后显示确认；桌面折叠 dock 可应用；错误可关闭且应用保护保留 (covers: S2)
- [ ] T2: 复用应用控件并移除移动预览分支 — acceptance: 目录与配置页由同一 owner 生成应用/确认按钮，desktop 预览与导航可操作 (covers: S2; depends: T1)
- [ ] T3: 将应用反馈移出正文 — acceptance: 准备、写入和失败提示不改变正文几何位置，小屏提示可读且不挡顶栏按钮 (covers: S2; depends: T1)
- [ ] T4: 验证并独立审查 — acceptance: 相关组件测试、类型、lint、边界检查和浏览器桌面/移动验证通过；独立审查分别检查需求、正确性、一致性与复杂度 (covers: S2; depends: T2, T3)
