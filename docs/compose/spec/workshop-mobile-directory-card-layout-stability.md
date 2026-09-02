---
feature: workshop-mobile-directory-card-layout-stability
status: delivered
updated: 2026-09-02
branch: dev-cf
commits: 1dbf449fa..85fcc8f84
---

# Workshop 移动目录卡片布局稳定性

## Report

### What built

Workshop 公开目录的窗口虚拟栅格现在只有一个真实行高所有者。`VirtualizedPackageGrid` 不再从当前
首张可见卡片读取高度，也不再把这个内容相关高度写入全局 metrics 后调用 TanStack `measure()` 清空
全部行缓存。列数、grid gap 与文档 scroll margin 仍由栅格测量；每个虚拟行的真实高度继续由现有
`measureElement` 和行级 `ResizeObserver` 维护，未测量行只使用一次初始化的稳定估值。响应式列数
进入 item key，因此移动单列与桌面双列拥有各自的测量身份，同时保留静态首屏、12 项阈值、overscan、
动态标签折行、下载量和操作状态。

生产浏览器 fixture 新增可选目录数量，并复用既有签名 Registry fixture 生成 13 项、单标签与四标签
交替的确定性目录。移动回归使用“公开内容” region 与 article 语义读取用户可见卡片几何，在连续向下
和反向滚动的每个采样点验证卡片不重叠且维持既有间距，并确认最终回到顶部附近；断言不依赖虚拟器
缓存、transform、BEM 类名、`data-index` 或私有 DOM 层级。

### Verification

- 新语义回归在旧运行时实现上先以相邻卡片 `-16px` 重叠失败；恢复修复后聚焦回归为
  `1 passed (29.6s)`，最终独立 reviewer 复跑为 `1 passed (29.7s)`。
- 完整 public-production Playwright 套件为 `6 passed / 9 skipped`。最新提交的 affected gate 为
  `28/28` tasks，Workshop 完整单元套件为 `524 files / 4108 tests`；此前根 `pnpm check` 为
  `53/53` tasks。
- Workshop 四套 typecheck、变更文件 ESLint 与 `pnpm validate:module-boundaries` 均通过，模块边界检查
  覆盖 3533 个 production sources；`git diff --check` 通过。
- 本地 production build 在 `412×915` 移动视口分段滚动到 `scrollY=1380.5`，抽样行高同时包含
  `190.49px` 与 `239.69px`，可见间距保持 `11.5078–12.3125px`，没有重叠、横向溢出、底栏覆盖或
  console warning/error；`1280×800` 桌面双列切换与滚动同样通过。
- 没有 push、部署、发布或远端写入。自动回归使用 Chromium 320px 视口和 wheel 滚动；实体 iOS
  WebKit/Android 设备的触摸惯性滚动仍属于发布前设备级验收边界。

### Independent review and complexity

首轮独立审查没有发现生产实现缺陷，但指出回归缺少反向滚动回顶覆盖，并依赖 `.c-pub-card` 与
`data-index` 私有结构。测试改为完整的向下/向上往返滚动和纯语义 article 几何断言后，最终 reviewer
复审冻结范围 `1dbf449fa9b754e71294b983caec63e5b77e446e..85fcc8f84a0cdd70f882262ef5cdebd59e012b8f`，
确认两项 finding 均已关闭，且没有新的 correctness、regression 或 test-quality finding。

复杂度复审确认运行时代码净删除第二套高度状态、全量失效 key、ref 和 effect，没有增加 debounce、
轮询、定时器、卡片定高、标签截断、额外缓存或共享框架修改。fixture 的可选数量保留原单项默认值，
数据 helper、空下载量响应与几何断言各自只拥有测试边界内的单一职责；没有发现更简单且同样保留动态
内容、响应式换列和 TanStack 行级测量语义的 owner-level 修复。

### Journey

1. 在生产 412px 视口复现 13 项虚拟目录，记录不同真实行高、14–35px 重叠和 spacer 总高度跳变，
   将问题定位到超过 12 项后启用的 `VirtualizedPackageGrid`，而不是卡片 CSS 或底部导航。
2. 沿 TanStack 调用路径确认 `measure()` 会清空行尺寸缓存；滚动时首张可见卡片高度进入全局
   measurement key，使已测量的不等高行退回同一估值，形成挤压、空白和位置跳动。
3. 先用交替单行/多行标签的真实生产 fixture 建立旧实现失败回归，再删除首卡高度与全量失效链路，
   保留现有行级测量作为唯一尺寸 owner。
4. 完成移动往返滚动、桌面换列、几何、完整测试、类型和模块边界验证；浏览器实测同时覆盖不同行高、
   固定间距、横向边界与 console 状态。
5. 两轮独立审查先增强回归的滚动方向与语义稳定性，再对最终冻结范围确认无缺陷且复杂度合理。

## [S1] Problem

Workshop 公开目录超过 12 项后会从静态栅格切换为窗口虚拟栅格。移动端每行只有一张卡片，
标题、主题标签和操作状态会让各行形成不同的真实高度。当前虚拟栅格同时使用两套互相冲突的
高度所有权：TanStack 通过 `measureElement` 记录每行真实高度，外层 `ResizeObserver` 又反复把
当前已渲染的第一张卡片高度写成全局行高，并在该值变化时清空全部真实测量。

滚动使首个已渲染行从单行标签卡片切换到多行标签卡片（或反向切换）后，相邻行会退回同一
估算高度。线上 412px 视口已观测到相邻卡片重叠 14–35px、列表 spacer 高度约从 2923px 跳到
2679px；反向误差会表现为大块空白。这造成卡片挤压/覆盖、滚动闪烁和位置跳动。

## [S2] Design

### [S2.1] 单一行高所有权

- 保留目录现有的有界分页、窗口虚拟化阈值、overscan、静态首屏回退和响应式 1/2 列布局。
- 虚拟化激活后，每个虚拟行的实际高度只由现有 `measureElement` 与其行级
  `ResizeObserver` 拥有；标签折行、标题折行、下载量或操作状态变化均作为该行自身的尺寸变化
  处理。
- 全局 grid metrics 只保存真正属于栅格的列数、行间距和文档滚动边距，不再读取首张卡片高度，
  不再因可见卡片内容变化清空全部行测量。未测量行仅使用稳定的启动估值。
- 响应式列数变化通过布局相关的 item key 形成新的测量身份；不增加防抖、轮询、定时器、
  卡片定高、Tag 截断或另一套尺寸缓存。

### [S2.2] 回归与浏览器验收

- 生产浏览器 fixture 提供超过虚拟化阈值且标签行数不同的目录数据，在移动视口执行真实滚动。
- 对每次稳定后的可见虚拟行，后一行顶部必须不早于前一行底部，并保持既有栅格间距；滚动前后
  页面不得出现框架错误覆盖或相关 console error/warning。
- 真实移动视口复核首屏、滚动中段和返回顶部；同时检查桌面两列目录未发生重叠、横向溢出或
  卡片语义回归。

## [S3] Out of Scope

- 不改变主题标签内容、换行规则、卡片视觉密度、图片裁切、安装/固定动作或底部导航。
- 不改变 Registry、下载量、目录查询、分页、URL、HTTP 或持久化契约。
- 不把 Workshop 专属栅格尺寸逻辑上移到共享 window virtualizer，也不重写虚拟化框架。

## Tasks

- [x] T1: 增加多种标签行高的移动目录真实滚动回归 — acceptance: 当前实现可复现相邻虚拟行重叠或异常间距，修复后连续可见行保持非重叠与既有间距（covers: S2.2）
- [x] T2: 收敛虚拟栅格的行高测量所有权并删除全局首卡高度失效链路 — acceptance: 标签行数变化不再清空行级真实测量，静态首屏、阈值、1/2 列和动态内容测量语义保留（covers: S2.1; depends: T1）
- [x] T3: 完成聚焦测试、类型/边界检查及移动端与桌面浏览器验证 — acceptance: 相关 Vitest/Playwright、Workshop typecheck/lint、module boundaries 均通过，目标视口无重叠、异常空白、横向溢出、框架覆盖或相关 console 错误（covers: S2.2; depends: T2）
