---
feature: stable-feedback-layout
status: delivered
updated: 2026-09-11
branch: codex/stable-feedback-layout
commits: 6f1c741cae6387b0f034a7e448149caa637e706f..d5c19f344da3d8a1a54541e82f8706ae78840d4f
---

# 稳定布局的表单与状态反馈

## Report

**What was built** — 五类反馈统一为稳定布局：固定说明常显，派生标题/编号按需查看；
输入与 textarea 的错误在右侧固定入口打开；成功反馈使用操作区固定状态行；弹窗错误
不再增高外框；异步告警持续显示暂停状态并保留恢复入口。完整消息、长连续字符、长帮助
与诊断均可在浮层内阅读，保留键盘、焦点恢复、可访问描述及动态播报。

共享 `FeedbackHint`、`InputFeedback`、`FeedbackStatus` 复用既有 InputGroup、Button 与
Popover，Wiki 与 Workshop 共同消费。未新增通知依赖、Provider 或状态机。实际创作、
审核与管理数据容器始终保持同一子树；暂停时关闭 Portal 确认并禁用操作，同时保留
筛选、未保存输入以及正在执行请求的引用和身份。当前排序失败优先于旧成功提示；
提交成功但刷新失败仍明确保留已完成事实。数据库、API、鉴权与请求重放契约未改变。

**Verification** — 以下最终命令均读到 exit 0：

| 命令 / 检查 | 观察结果 |
| --- | --- |
| `pnpm check --concurrency=1` | PASS，56/56 tasks；最终缓存确认。三次实现提交的 pre-commit 均完整执行 `pnpm check:affected` 并通过；最终 44/44 tasks，fresh Workshop 573 files / 4,898 tests，Workflow 9、Cloudflare Workflow 41 tests 通过 |
| Wiki / Scripts unit gates | 同轮完整门禁通过：Wiki 1,737 passed / 34 existing skipped，Scripts 803 passed；未修改跳过条件或测试超时阈值 |
| `pnpm build:cloudflare`、`pnpm build:vercel` | 当前 reviewed head 两者均 PASS，5/5 tasks；最终各 4 cached / 1 fresh |
| `pnpm --filter @daoyuan/wiki verify:route-runtime-boundaries --assume-fresh` | PASS；根布局没有禁止依赖，轻量路由的 Markdown 依赖边界保持正确 |
| `pnpm --filter @daoyuan/workshop verify:next-build-budgets --assume-fresh` | PASS；公开/轻量 trace 不含 Sharp 或 Workflow，执行与图片路径保持各自所有权 |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:1 pnpm exec playwright test e2e/stable-feedback-layout.spec.ts --workers=1 --reporter=line` | PASS，最终 16/16，8.4s；1440px / 390px 真实组件 fixture，所有服务正常退出 |
| `pnpm --filter @daoyuan/workshop test:unit src/modules/authoring/ui/editor/entries/EntryWorkspace.test.tsx` | PASS，45/45；新增导入成功后排序保存失败回归先红后绿，既有部分成功结果检查保留 |
| 实际数据容器与 Portal 回归 | 创作/管理调用方 fresh→stale→fresh 保留输入，暂停关闭删除/创建 Portal，恢复不自动重开，未触发删除请求；新增回归先红后绿 |
| `git diff --check` | PASS |
| 独立审查与复审 | 规格 / 正确性 / 代码一致性 / 复杂度全部 PASS；首轮两个 CRITICAL 已关闭，剩余 0 |

五类均交付修复前、修复后、展开详情的手机与桌面对照图；另有长英文姓名、长作品编号
和长帮助滚动补充图。测试及原始测量输出目录为 `/tmp/daoyuan-stable-feedback`，图片同时
交付在本次任务附件。代表场景中被测输入框、按钮、列表、弹窗的坐标与尺寸变化均为
0px；合法长值浮层 `scrollWidth=clientWidth=286px`，长帮助可内部滚动到末段。
截图与交互证据限于本地 Chromium 真实组件及触摸/视口模拟，不等同于真实账号或酒馆验收。

初轮检查发现旧 inline 断言与未等待完成的重试交互，修订为公开反馈入口、完整消息和
稳定的异步结果断言后通过。并行检查曾遇到未改动 Scripts 构建用例的 5s 超时，保持原阈值
并串行确认；后续完整提交门禁再次通过。部分关系测试有非阻断 React act 提示，套件通过；
浏览器验收无运行时错误。当前交付为本地分支提交，未执行合并、push 或部署。

**Journey log**

1. 提示节点常驻仍不足以保证稳定：空内容 `display:none`、预览文案换行和依赖子节点位置的
   margin 都会改变几何。将反馈入口和操作状态位置固定，保留完整说明的按需阅读。
2. 移动端旧的 footer 全宽按钮规则使新增 hint 超出面板。只约束直接提交按钮的 flex 尺寸，
   消除越界；InputGroup 由组合边框承担焦点，forced-colors 保留可见焦点。
3. 只修共享过期容器会遗漏实际调用方的条件包装。调用方常驻同一 wrapper，Portal 操作
   显式暂停；关闭瞬时确认时保留请求引用，避免用重建业务组件处理禁用状态。
4. 独立审查发现长 ASCII 帮助溢出与旧成功消息遮蔽后续保存错误。用四条现有 owner CSS
   约束和一个派生错误优先级修复，新增打开态长帮助与真实顺序保存回归证明闭环。

## [S1] Problem

创建、编辑、导入和登录界面将帮助、预览、错误或操作结果动态插入正常文档流，
使输入框、按钮、列表和居中弹窗在交互中移位。快速角色表单输入有效名称后按钮下移
约 23.5px；390px 视口中错误换行、长名称预览继续增加位移。

## [S2] Design

### [S2.1] 固定帮助与输入反馈

- 固定规则常显或复用现有可触摸、键盘操作的帮助 Popover，不按焦点改变文档流。
- 创建表单不再根据输入追加作品标题/编号预览；派生预览放入既有帮助区域，按需查看。
- 输入框及 textarea 右侧使用固定占位的 error/warning hint，点击后以 Popover 展示完整
  错误。复用 InputGroup、Button、Popover；保持输入原有 id、ref、键盘、校验及保存行为。
- 字段仍设置 aria-invalid；关联不占视觉布局的错误说明并保留动态播报。图标有具体
  可访问名称，错误不仅依赖颜色；触摸、Tab、Enter/Space、Escape 可用，关闭恢复触发器焦点。
- Popover 在手机宽度内换行、长 token 可断行，内容过长时内部滚动；打开不推动原表单。
- 复用一个中性反馈 hint primitive，由 Wiki 与 Workshop 共同消费；数据库、API、错误码、
  诊断编号及请求重放语义不变，不引入通知依赖或新的状态机。

### [S2.2] 操作结果与表单错误

- 创建表单、条目列表、开局预设和上传区域的反馈不能在控件上方突然增加一块内容。
- 短成功反馈复用固定的现有操作/状态区域，不堆叠多个结果，也不为每个字段留大段空白。
- 表单级错误在对应表单/操作区域右侧有持续可发现的反馈入口，点击读取完整说明和
  既有诊断信息；保留错误播报和正确的恢复动作。
- 名称输入/导入等弹窗中的局部校验使用同一 hint，错误出现/消失不能改变弹窗外框及
  主要输入、操作按钮的坐标。用户主动展开业务详情不属于禁止的布局变化。

### [S2.3] 异步阻断与登录反馈

- 后台刷新失败的告警持续可见，至少直接显示过期/暂停状态及恢复入口；完整说明和
  诊断可以在浮层中查看。布局预先拥有稳定的告警入口，不插入告警块挤走已有内容。
- WorkshopStaleData 保持子树稳定，disabled/inert 和 fail-closed 行为不变；不以隐藏错误
  或恢复操作权限换取布局稳定，恢复按钮不得落在 disabled/inert 子树中。
- 实际创作/审核/管理调用方常驻同一过期状态包装；Portal 操作显式接收暂停状态，
  暂停时关闭确认弹窗但保留正在执行的请求引用，不重建页面或业务操作组件。
- Preview 失败提示、Wiki 登录提示采用相同的稳定位置原则，保留各自错误事实及认证行为。

### [S2.4] 覆盖与证据

覆盖上轮审计的快速角色、MOD/DLC 创建、基本信息、条目数值/列表、开局预设、输入弹窗、
图片上传、过期数据与 Preview 提示、Wiki 登录反馈；同时迁移相邻 README、资源样式和关系
输入中的同类保存/查询/校验错误。相同共享消费者随 owner 一起修复。
验证真实组件在桌面与 390px 手机下的初始、错误/警告、成功和恢复状态；测量控件位置，
验证键盘、焦点、错误可发现性、长文案无溢出和失败关闭。每类修复保留修复前/后图片，
截图放仓库外，最终报告按五类展示；不声称本地 fixture 等同真实账号/酒馆验收。

## [S3] Out of Scope

不改变发布/保存/鉴权/数据库契约，不移除必要说明或错误，不改造全站设计系统、路由或
通知框架。正常展开业务详情和切换不同业务页面不要求等高。不推送、不部署、不合并。

## Tasks

- [x] T1: 复用基础组件形成输入反馈入口并修复创建/基本信息/数值字段 — acceptance: 原输入行为和可访问错误保留，错误及派生预览不移动主要控件 (covers: S2.1, S2.2)。
- [x] T2: 稳定操作状态、上传与弹窗反馈 — acceptance: 成功及局部错误不移动列表/弹窗主要控件，诊断和恢复可访问 (covers: S2.2; depends: T1)。
- [x] T3: 稳定异步阻断及登录反馈 — acceptance: 告警可见、恢复可用、原内容禁用与状态保持正确，无被动文档流位移 (covers: S2.3; depends: T1)。
- [x] T4: 五类前后图片与行为回归 — acceptance: 两类视口验证交互、位置、长文案、焦点及失败关闭，五类图片可交付 (covers: S2.4; depends: T1, T2, T3)。
- [x] T5: 全量相关门禁与独立审查 — acceptance: 检查完成后独立评审规格、正确性、一致性与复杂度，修复并复审所有 critical (covers: S2.1, S2.2, S2.3, S2.4; depends: T4)。
