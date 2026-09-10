---
feature: workshop-tavern-viewport-containment
status: in-progress
updated: 2026-09-10
branch: codex/workshop-tavern-safe-area
---

# Workshop Tavern 视口与安全区归属

## Report

**What was built** — Scripts host 显式采用 Tauri 既有 fullscreen-window ABI，并在普通
Tavern 中以系统/宿主 inset 和明确视口高度约束外层，保留 transformed html + fixed body
下的可用窗口。初始 URL 的 `tavernSafeArea=host` 只传递展示归属；Workshop 在该 iframe
文档内保留这一选择，shared shell、主内容与抽屉入口复用同一组有效 inset。独立页面、
缺失/未知提示和旧宿主继续使用系统 inset。没有增加认证能力、消息格式或轮询。原生键盘复验进一步发现父 visual viewport 单独收缩，
现由既有 modal 生命周期订阅其 resize/scroll，为外层增加可视底边的 max-height 上限；
销毁时清理订阅，不改变宿主安全区或原生 IME 输入。

测试保留决定布局的根条件，分别验证窗口占用、单次安全区和首尾内容可达；同一个编译
fixture server 供桌面浏览器与原生 WKWebView 使用。检查与调整采用真实 WorkshopDrawer /
Radix portal 及应用的实际 Tailwind/PostCSS 样式，覆盖打开、内部滚动、末项操作、关闭和
焦点恢复。E2E workspace 只显式复用已有 catalog 的 PostCSS/Tailwind 编译依赖。

**当前状态：原生补验与修复已完成，等待最终复审。** 独立审查与复审未发现已证实的生产正确性问题，
一致性和新增复杂度通过；真实抽屉的替代实现问题已关闭。解锁后已补原生旋转、真实软件键盘输入与关闭焦点恢复，
并修复父 visual viewport 收缩和极短高度抽屉裁剪两个新暴露的问题。T3 已完成，T4 等待
最终复审；本次代码尚未标记 delivered。前轮实现审查范围为
`1cf641ca01c4f23d410b7cfc9d01310526c9323f..43ab8d5f36f22a34b0adf13b4517ffc522186434`。

**Verification** — 下列命令均读取最终退出状态，核对输出后才进入独立审查：

- `pnpm check` — PASS，56/56 tasks；Workshop 562 files / 4798 tests，Workflow 9 tests，
  Cloudflare Workers 41 tests。初次发现 tooling fixture 直接导入 app CSS 的边界 lint 错误，
  改由测试资产服务器读取后重跑通过。
- `pnpm test:e2e:workshop-runtime` — PASS，32/32，Chromium + 桌面 WebKit。
- `pnpm --filter @daoyuan/e2e exec playwright test --config workshop-runtime.playwright.config.ts workshop-tavern-viewport`
  — 最终真实抽屉版本 PASS，8/8；含受控 inset/受限高度模型、原始根布局、导航、长内容、
  真实 portal 滚动、输入焦点、关闭后焦点恢复和恢复操作。
- `pnpm exec turbo run typecheck lint --filter=@daoyuan/e2e --filter=@daoyuan/workshop --output-logs=new-only`
  — 最终抽屉版本 PASS，30/30 tasks。
- `pnpm build:cloudflare`、`pnpm build:vercel` — 生产实现均 PASS，各 5/5 tasks。
  后续 commit 只改测试夹具/编译工具声明，没有改动生产实现。
- 两次 implementation commit 的 `pnpm check:affected` pre-commit — PASS，各 42/42 tasks。
- `pnpm install --frozen-lockfile`、`git diff --check` — PASS。Lockfile 仅增加 E2E importer
  的六行声明，没有新增依赖版本或改动其他 importer。

本轮最终验证追加：`pnpm check` 56/56、`pnpm test:e2e:workshop-runtime` 36/36、
精确 viewport suite 12/12、Cloudflare/Vercel build 各 5/5 全部 PASS。
新增模型保留 layout viewport 不变，仅触发父 VisualViewport resize/scroll；极短横屏
场景修复前因“窗口没有充分使用可用空间”失败，修复后输入可点击、可编辑且关闭恢复焦点。

原生证据来自 **iOS 26.5 (23F77) / iPhone 17 Pro Simulator / TauriTavern 2.2.0 的真实
WKWebView**；不是桌面 WebKit，也不是物理设备。使用单独新建的空白 simulator，保留真实
宿主 html/body、样式、classifier/firewall 和系统 env；只替换 helper/业务数据和页面内容。
通过 WKWebView 读取安装包中的 style.css 与 geometry-firewall.js，其 SHA-256 与
TauriTavern `3a8c5401c859ac15ac11f3339846360615232896` checkout 一致。

| 原生纵向测量（CSS px） | 修复前 | 修复后 |
| --- | --- | --- |
| 宿主 viewport | 402 × 874 | 402 × 874 |
| 系统 top / bottom inset | 62 / 34 | 62 / 34 |
| iframe | y=62，402 × 778 | y=62，402 × 778 |
| iframe 原生 env top / bottom | 62 / 34 | 62 / 34 |
| 内层顶栏高度 / 顶部 padding | 126 / 62 | 64 / 0 |
| iframe 内底栏以下空间 | 42 | 8 |

原生纵向的长内容末项最初不可见，滚动后在底栏之上可见且中心 hit-test 成功。SPA 导航
移除初始查询参数后，布局选择仍保持；关闭/重开恢复正确区域。最终真实抽屉落在
`x=16, y≈186.734, width=370, height≈591.266`，底边为 iframe 内 778；内部滚动区域从
`scrollHeight=2125/clientHeight=508` 滚至 `scrollTop=1617`，末项操作位于
`y≈723.734..741.734`，hit-test、程序化操作和关闭均成功。检查过程中未改原生 inset。

**前轮未验证（已由本轮原生激活证据补齐）**：当时 Mac 锁定阻止 Simulator 的原生旋转/触摸操作；检查器程序化 focus 返回 false，
activeElement 为 BODY，因此不将原生输入、焦点恢复、软件键盘、可用高度变化或横屏算作
通过。桌面模型中的这些结果不能替代原生证据。真实 Discord 认证与 MOD 安装、Android
原生键盘和物理 iPhone 也未验证，后两类本来不在本次原生验收范围。

本地证据目录：`/tmp/daoyuan-tavern-native-20260910/`，包含 `actual-modal-before.json`、
`exact-final-evidence.json`、`real-drawer-evidence.json`、前后截图、资源完整 SHA-256 和
`geometry-transcript.jsonl`。共享服务启动命令为
`pnpm exec tsx e2e/fixtures/workshop-viewport-server.ts <port>`；原生执行必须保持
`modelSystemInsets=false`（CLI 默认），不能注入桌面测试的 `--fixture-system-inset-*`。
原生 inspector 使用本机已有 appium-remote-debugger 17.4.2，重连步骤在上述目录 README。

继续验收时，在 Mac 解锁后启动已保留的专用 simulator
`BF56D2AD-04DB-41C6-BBBA-932AEA453788`，重新编译夹具并记录产物哈希，执行原生旋转、
真实触摸打开/关闭抽屉、输入和键盘出现/收起，复测边界及焦点恢复，再复审 T3/T4。
测试服务器、inspector 和本次专用 simulator 已停止；用户原 simulator/data 未修改。
本轮没有 push、合并或追加远端部署/CDN 发布。

**Journey log**

1. 原测试保留了安全矩形，却遗漏 transformed html/fixed body 与 iframe 内非零系统 inset；
   “未越界”不能证明面积利用或单次避让。
2. 原生 WKWebView 实测证明 iframe 已被外层缩进时仍报告 62/34，不能假定浏览器会自动归零。
3. 复用宿主静态 ABI 和单个初始展示提示，避免新的动态尺寸协议；提示生命周期由现有持久
   layout 保存，缺失/未知值保持旧行为。
4. 独立审查否定只改状态字符串的抽屉夹具；改为现有 Radix portal 和真实样式流水线后补验。
5. 原生程序化 hit-test/点击不等于原生用户激活、键盘或旋转；环境阻塞必须留下未完成任务。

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
- [ ] T4: 独立审查并交付 — acceptance: 分别审查规格、正确性、一致性及复杂度；修复 critical 后重验、复审，文档准确记录证据和未测范围 (covers: S2; depends: T3)
