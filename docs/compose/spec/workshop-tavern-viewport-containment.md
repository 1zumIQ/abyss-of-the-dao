---
feature: workshop-tavern-viewport-containment
status: delivered
updated: 2026-09-10
branch: codex/workshop-tavern-safe-area
commits: 810ad7c0826027179cf3f7909cefe9aad406d00c..030930a5112380e2108f84cd04e15ca855487f60
---

# Workshop Tavern 视口与安全区归属

## Report

**What was built** — Scripts host 显式采用 Tauri 既有 fullscreen-window ABI，在普通
SillyTavern 的 transformed html + fixed body 下也有明确的可用高度。宿主消费安全区，
初始 `tavernSafeArea=host` 展示提示让 Workshop 文档不再重复消费；内部导航保留该选择，
缺失/未知提示或独立页面继续使用系统 inset。共享 shell、主内容和抽屉入口使用统一有效
inset，没有改动认证、消息或持久化协议。

真实 iOS 键盘验证发现父 visual viewport 会单独收缩。现有 modal 生命周期因此订阅父
VisualViewport resize/scroll，为窗口增加可视底边 max-height 上限，保留宿主原有更小的
height/bottom/IME 约束；隐藏期间持续更新，销毁时清理。桌面首选 dialog 高度负责正常
垂直留白，外层不再重复扣除 padding；短视口抽屉使用可用高度和紧凑间距，保留标题、说明
及原有关闭目标，让横屏键盘下的输入区仍可见。没有增加轮询、UA 分支、尺寸消息、几何
读取反馈环或通用 viewport runtime。

测试复用真实 bootstrap/controller、bridge、MobileShell、WorkshopDrawer/Radix portal
与应用的 Tailwind/PostCSS 样式流水线。桌面模型保留决定行为的根样式与布局/可视视口
分离条件，断言占用面积、单次安全区、首尾内容、真实抽屉和焦点恢复。原生证据独立记录；
最终复审确认规格、正确性、一致性及新增复杂度通过，先前 critical acceptance findings
均已关闭。仅本地提交，未合并、push 或追加远端部署/CDN 发布。

**Verification** — 最终实现的全部命令均读到退出状态，测试/原生应用停止后才独立复审：

- `pnpm check` — PASS，56/56 tasks，日志 `final-check.log`。
- `pnpm test:e2e:workshop-runtime` — PASS，36/36，Chromium + 桌面 WebKit，日志
  `final-runtime.log`。
- `pnpm --filter @daoyuan/e2e exec playwright test --config workshop-runtime.playwright.config.ts workshop-tavern-viewport`
  — PASS，12/12，日志 `viewport-complete.log`。覆盖父 visual viewport 单独收缩、scroll
  offset 更新、隐藏时更新后重开、真实抽屉输入/滚动/关闭/焦点恢复和极短横屏。
- `pnpm build:cloudflare`、`pnpm build:vercel` — PASS，各 5/5，日志
  `final-build-cloudflare.log`、`final-build-vercel.log`。
- 最终实现提交的 `pnpm check:affected` pre-commit — PASS，42/42，日志
  `native-complete-commit.log`。`git diff --check` — PASS。
- 短横屏修复前的受控用例 — 预期 FAIL，因窗口未充分使用可用空间，日志
  `landscape-short-before.log`；修复后两种引擎通过，再完成最终 12 项回归。

原生环境为 **iOS 26.5 (23F77) / iPhone 17 Pro Simulator / TauriTavern 2.2.0 的真实
WKWebView**。使用新建的空白 QA simulator，未复制或修改用户数据。真实宿主 HTML/body、
classifier/firewall 与系统 env 均保留；安装包 style.css、geometry-firewall.js 的 SHA-256
与 TauriTavern `3a8c5401c859ac15ac11f3339846360615232896` 源码匹配。仅 helper/业务数据
和页面内容使用夹具；不是完整认证产品或物理 iPhone 验收。

| 原生观察（CSS px） | 修复前 | 最终结果 |
| --- | --- | --- |
| 纵向系统 inset 与 iframe | 62/34；y62，402×778 | 保持不变，安全区不被改写 |
| 纵向内层顶栏高度 / 重复 padding | 126 / 62 | 64 / 0 |
| iframe 内底栏以下空白 | 42 | 8 |
| 纵向软件键盘，可视底边 471 | iframe 到 840，底栏到 832，被键盘覆盖 | iframe 高409，到471；导航和关闭控件可用 |
| 横屏软件键盘，父可视高度126 | child89，drawer67.625，header95；输入被裁且 hit=false | child124，drawer124，header60；输入与44高关闭控件可见且 hit=true |

最终原生操作使用 Simulator 方向菜单、真实点击和屏幕键盘按键：

- 横竖屏切换与旋转回纵向保留正确区域；纵向恢复 iframe778、header64、导航712..770。
- 两种方向的真实键盘都能在抽屉输入 `Qa`。点击真实关闭按钮后，键盘及抽屉收起，焦点返回
  “打开检查与调整”按钮；原生记录 `triggerFocused=true`。
- 工坊窗口关闭后 iframe/可见 dialog 均为0，重开恢复“已连接酒馆”与正确 inset。
- 原生内层滚动区域可滚至末项，随后真实点击产生“抽屉末项操作完成”。**滚动定位为程序化
  准备，末项激活为原生 trusted BUTTON touchstart/touchend**，二者不混称。

**证据边界**：CUA drag 没有发送 touchmove，故原生手指拖动滚动仍未验证；这不是本次布局
与输入验收的特定手势要求。物理设备、完整 Discord 认证/安装、Android 原生键盘和独立
pinch-zoom 定位策略也未被这些结果证明。此前锁屏时的程序化 focus=false 不作为通过
证据；它已由解锁后的真实用户激活结果补齐。一次误命名的横屏截图因测量时实际状态已变，
在证据中明确排除。

本地证据目录 `/tmp/daoyuan-tavern-native-20260910/`：
`native-complete-evidence.json` 汇总原生记录、方法、排除项、完整产物 SHA-256；
`user-activation-transcript.jsonl` 保留原始测量；
`root-short-landscape-before.png`、`final-native-landscape-keyboard-pass.png`、
`final-native-portrait-keyboard-pass.png`、`final-native-reopened.png` 为对应截图。

复验入口：`pnpm exec tsx e2e/fixtures/workshop-viewport-server.ts <port>`。原生路径必须
保持 `modelSystemInsets=false`（CLI 默认），不能注入桌面模型变量；通过本机已有
appium-remote-debugger17.4.2读取实际 WKWebView，Simulator/CUA承担原生操作。
具体连接步骤和设备信息在证据目录 README。测试服务、inspector 和专用 simulator
`BF56D2AD-04DB-41C6-BBBA-932AEA453788` 已停止并保留，用户原 simulator 未改动。

**Journey log**

1. 最初测试遗漏 transformed html/fixed body 和 iframe 内系统 inset；“未越界”并不代表面积利用正确。
2. 原生测量证明外层已缩进时，跨源 iframe 仍报告62/34；通过既有 ABI 与单个初始展示提示明确归属。
3. 独立审查否定用状态字符串替代抽屉；改为真实 Radix portal 和应用样式流水线后补验。
4. 解锁后的真实键盘进一步暴露父 visual viewport 单独收缩及横屏标题区挤掉输入；按两处 owning 边界修复并新增失败回归。
5. 始终区分模型、原生程序化定位和原生用户激活；保留无 touchmove 的工具限制，不将其写成手指拖动通过。

## [S1] Problem

Workshop 在真实 SillyTavern 中曾因 transformed html 与 fixed body 使外层固定窗口高度
塌缩，iframe 高度为零。iOS TauriTavern 中还出现顶部大段留白、底栏偏高与内容空间浪费。
已有测试只模拟安全矩形并断言“不越界”，遗漏真实宿主的根布局与 iframe 内系统安全区，
不足以证明空间利用正确。此前的桌面 WebKit 结果不是 iOS WKWebView 验收。

## [S2] Design

- Scripts 继续拥有外层窗口、iframe 和恢复卡，Workshop/shared MobileShell 拥有页面导航
  和内容避让。使用已有宿主布局契约统一安全区归属，每一层只处理尚未被外层消费的空间；
  显式声明现有 Tauri `fullscreen-window` surface ABI；普通 Tavern 通过同一外层 CSS
  消费系统安全区。宿主创建 iframe 时添加初始 URL 提示 `tavernSafeArea=host`，内层只有在
  iframe 中且该提示精确匹配时不再重复消费系统 inset。该选择固定于 document 生命周期，
  内部导航不能重置。共享 MobileShell、主内容和抽屉使用同一组有效 inset CSS 变量。
  不新增通用 viewport runtime、UA 分支、轮询或动态跨窗口尺寸协议。
- iOS 软件键盘可只缩小父 visual viewport，而布局视口和跨源 iframe 保持原尺寸。既有
  modal 生命周期订阅父 VisualViewport resize/scroll，以 visible bottom（offsetTop + height）
  减去已有顶部 inset 形成独立 max-height 上限；宿主自身的 height/bottom/IME 仍可使窗口
  更小。隐藏期间保持最新上限，销毁时取消订阅。不传递动态尺寸到 iframe，不引入 DOM
  几何读取反馈环，也不实现独立的 pinch-zoom 定位策略。
- URL 布局提示只影响展示，不授予权限；顶层页面忽略它。缺失/未知提示继续使用系统 inset，
  保持独立页面和旧宿主行为；旧页面忽略新查询参数。Scripts 与 Workshop 独立发布，只有
  新宿主+新页面配对时启用单次消费；不修改已发布 JSON、消息、存储或认证协议。
- 普通 SillyTavern 保留真实 transformed html、fixed body、实际根尺寸与固定定位条件。
  手机 iframe 使用完整的可用区域；桌面保留既有上限、居中和圆角。不能用 min-height 或
  大块 padding 掩盖根尺寸问题。
- 在 iOS WKWebView 中测量宿主安全区、iframe 位置与其系统安全区、顶栏操作区域、底栏和
  首尾内容。安全区只避让一次；顶部内容不叠加额外一整份安全区，底栏不无故再上移一整份
  底部安全区；内容和底部抽屉保持在导航之外可见、可操作。
- 桌面 dialog 的首选高度本身提供垂直留白；外层不再重复预留垂直 padding，以免键盘
  场景浪费剩余高度。短视口中的 bottom drawer 使用完整可用高度，header/body 采用
  视口相对的紧凑间距，保留标题、说明及现有关闭触控目标，保证输入区可见。
- 关闭、重开、横竖屏及可用高度变化后保持上述结果；恢复卡的关闭/重载入口在受限区域中
  可滚动到达。继续保留现有导航、握手、认证、焦点与持久化行为。
- 改进现有 viewport suite 和其 fixture，复用真实 bootstrap/controller、bridge、共享
  MobileShell 与应用内容避让样式。仅简化聊天与业务数据；宿主几何条件以有来源、可核对的
  边界夹具保留，不能把新实现复制成 mock 或 expected。对 Tauri 的额外来源证据记录精确
  checkout 版本，不把 gitignored 源码静默变成 CI 必需依赖。
- 断言围绕可见窗口占据可用区域、单次安全区避让、导航与首尾内容可达、交互可用。采用
  几何关系与容差，不断言实现类名、内部状态或复制生产 CSS 算式。新增缺陷先建立失败回归。
- 证据分开记录：Chromium/桌面 WebKit 是自动化布局与交互回归；非零 CSS 安全区输入是
  明确标记的受控模型；原生 iOS Simulator 上真正 WKWebView 的运行时数值和截图才支持
  iOS 验收。记录 OS/device/app/artifact/source identity、方向及检查场景。无法取得原生
  证据时不得宣称该验收完成。

## [S3] Out of Scope

不修改 TauriTavern 用户数据或第三方实现，不重做导航设计，不改变认证、业务数据、迁移或
Tavern 安装状态。不增加与既有布局能力重复的框架、依赖、兼容层或脱离 modal 生命周期的后台监听器。
本轮以本地分支实现和验证为交付；推送、合并及追加远端发布不属于 compose finish 的自动动作。
不把 Simulator 证据称为物理 iPhone 验收，不把 iOS 证据推广为 Android 原生键盘验收。

## Tasks

- [x] T1: 建立真实宿主与原生基线 — acceptance: 保存可重现的根布局塌缩/重复安全区失败，记录 iOS WKWebView 宿主和 iframe 原始几何证据，明确桌面模型与原生证据的边界 (covers: S2)
- [x] T2: 统一窗口与安全区归属 — acceptance: 普通 Tavern 和 Tauri 下窗口不塌缩，安全区只消费一次；原有导航和恢复入口保持可操作，没有冗余运行时机制 (covers: S2; depends: T1)
- [x] T3: 完善并执行验证 — acceptance: 桌面/手机、旋转、受限高度、首尾内容/导航和恢复行为通过回归；iOS WKWebView 实测单次安全区与空间占用，相关静态检查通过 (covers: S2; depends: T2)
- [x] T4: 独立审查并交付 — acceptance: 分别审查规格、正确性、一致性及复杂度；修复 critical 后重验、复审，文档准确记录证据和未测范围 (covers: S2; depends: T3)
