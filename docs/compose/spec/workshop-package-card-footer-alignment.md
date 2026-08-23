---
feature: workshop-package-card-footer-alignment
status: in-progress
updated: 2026-08-23
branch: dev-cf
commits:
---

# Workshop Package Card Footer Alignment

## Report

## [S1] Problem

公开目录的横向 package 卡片允许简介最多显示两行，却没有为不足两行的简介保留相同高度。卡片处于同一网格行时，短简介会使 meta 与安装操作区整体上移，导致相邻卡片的日期、下载量和按钮无法对齐。

## [S2] Design

共享 `PackageCard` 继续作为所有消费者目录卡片的唯一结构所有者，不在目录页、发布者页或操作组件中增加平行布局分支。

- 简介保持现有两行截断语义，并始终占用恰好两行文字的最小空间；一行或空简介也不会压缩 footer 区域。
- meta 行承担弹性间隔，将自身与紧随其后的可选操作区共同锚定在卡片正文底部；有操作时 meta 和按钮保持既有顺序与间距，无操作时 meta 自身贴底。
- 标题、状态、封面、链接覆盖层、交互层级、文案、响应式列数和移动端行为保持不变。
- 以真实浏览器中的短简介与两行简介卡片为回归场景：meta 行和操作区的纵向位置应分别对齐，并确认摘要仍为最多两行。

## [S3] Out of Scope

- 不修改 Registry 数据、简介内容或 Markdown 展示规则。
- 不重做卡片视觉语言、尺寸令牌、封面比例、按钮样式或虚拟列表测量机制。
- 不新增面向单个页面的卡片变体，也不调整 package 详情页与版本页布局。

## Tasks

- [ ] T1: 建立真实渲染基线并收敛共享卡片纵向布局 — acceptance: 一行简介与两行简介并排时，简介各自保留两行区域，meta 行和操作区分别处于相同纵向位置；无操作卡片的 meta 贴底 (covers: S2)
- [ ] T2: 运行针对性静态检查与浏览器回归验证 — acceptance: Workshop lint/typecheck 通过，浏览器验证摘要截断及短/长简介卡片 footer 对齐 (covers: S2; depends: T1)
