---
feature: workshop-react-flow-static-geometry
status: delivered
updated: 2026-08-23
branch: preview-cf
commits: f0e850694b4027855c4abdbe6b50c4febff0b81f..0bde2f4b06384cc5da0d1742bb02546020584fba
---

# Workshop 静态依赖图测量生命周期

## Report

**What was built** — Workshop 依赖图现在由既有 layout 模块统一持有 188×48 节点尺寸、
`measured` 几何与左右零尺寸虚拟 Handle；节点组件不再渲染只用于第三方测量的 DOM Handle。
仓库通过 `patchedDependencies` 精确回补 xyflow #5826 的 `skipMeasurement` 契约：只有尺寸与
Handle 几何完整的静态节点跳过观察和强制更新，缺少任一前提时继续走默认测量。首次与真实结构
变化取景也收敛为节点、pan/zoom 和非零容器就绪后的单条可取消 rAF 路径；选择、高亮、悬停与
拖动画布不会重置用户视口。没有屏蔽 Window error、修改 vinext 覆盖层或全局关闭
`ResizeObserver`。

**Verification** — 实现提交后的 fresh Verify 全部通过：定向 Vitest 7 文件 / 49 测试、Workshop
typecheck、完整 lint、3458 个 production source 模块边界、`pnpm install --frozen-lockfile`、
Workshop Cloudflare build 与 `git diff --check`。实现提交的完整钩子另为 50/50 tasks，Workshop
509/509 测试文件、3920/3920 测试通过。真实 Tavern v5.3 配置读取出 12 节点 / 12 边、0 个 DOM
Handle；10 轮共 210 个长距离拖动点未产生目标 Window error、vinext 覆盖层或 Workshop 终端错误，
节点选择、定位与完整取景继续可用。新鲜独立审查无 findings，规范符合性、实现正确性、代码库
一致性均通过；唯一残余边界是补丁未覆盖未来可能新增的 CommonJS/UMD 消费，当前 `ssr: false`
客户端、测试、Cloudflare build 与 Tavern 路径均使用已回补的 ESM 产物。

**Journey log**

- 真实运行时先排除了宿主 iframe 尺寸变化和 `fitView` 控件；错误只在持续 pointer-pan 时出现，
  最终定位到 React Flow 对静态节点共享观察、读取 Handle 并强制写回几何的错误所有权。
- 最新已发布 xyflow 尚无静态免测量 API，因此直接回补上游开放 PR 的最小契约，并为两个精确
  版本和删除条件留下单一维护入口；升级到正式能力后应一起删除补丁，不保留双路径。
- 前两次实现提交被完整钩子拦下的不是目标错误，而是测试未结算的 lazy-load / MiniMap 更新；
  最终等待真实懒加载边界，并让只测 Tavern 反馈计时的用例使用空图，未增加猜测帧数或警告抑制。
- 成功拖动验证后的补充 Tavern 重开虽然 Workshop iframe 返回 200，但本地 controller handshake
  未建立，因此未冒充第二次运行时通过；交付只采用已完成的 210 点成功验证。
- 未部署、未 push、未修改任何远程状态；工作树中的 Scripts、Registry 与另一份 feature doc
  并发修改均保持未提交且未纳入本功能审查范围。

## [S1] Problem

Workshop 配置页嵌入 Tavern 后，持续拖动 React Flow 画布会高频触发
`ResizeObserver loop completed with undelivered notifications`，并被 vinext 开发覆盖层呈现为未处理脚本错误。

真实 Tavern 复现已经排除宿主 iframe 尺寸跳变和 `fitView`：画布、右侧检查器及其父容器在平移前后尺寸不变；按钮缩放与完整取景会改变同一个 viewport transform，但不产生错误；持续 pointer-pan 才会触发。当前 `@xyflow/react@12.11.2` 会让每个节点进入共享 `ResizeObserver`，通知后以 `force: true` 读取节点与 Handle 几何并写回 store。依赖图的 188×48 节点与左右连接点已由 ELK 布局确定，这条持续 DOM 测量属于错误的几何所有权。

## [S2] Static geometry ownership

- 依赖图布局模块是节点尺寸、连接点位置与 ELK 坐标的唯一所有者；React 组件只渲染节点内容，不再渲染不可见、不可交互且仅用于第三方测量的 DOM Handle。
- 每个节点向 React Flow 提供真实 `width`、`height`、`measured` 与左右虚拟 Handle 几何，并显式声明静态节点免测量。连接点位于节点左右边中点，零尺寸，只承担边路由锚点语义。
- 仅依赖图静态节点选择免测量；任何内容可变、异步图片、字体换行或可展开节点继续使用 React Flow 默认测量，避免把静态假设扩散为全局行为。

## [S3] Upstream boundary

- 当前最新版尚未发布静态节点免测量 API；仓库通过现有 `patchedDependencies` 机制精确回补 xyflow 上游 PR #5826 的 `skipMeasurement` 契约，不在业务组件中复制或猴补 `ResizeObserver`。
- 回补同时覆盖 `@xyflow/system` 的类型、静态几何采纳与强制更新短路，以及 `@xyflow/react` 的节点观察生命周期；缺少尺寸或 Handle 时仍回退默认测量，保持安全失败。
- 补丁文件注明上游 PR、适用版本和删除条件。上游正式版本包含等价能力后，升级依赖并删除两个补丁，不保留双路径或兼容别名。

## [S4] Viewport lifecycle

- 不使用 React Flow 的 `fitView` 初始化属性，因为静态节点会同步初始化，而当前上游仍有未合并的初始化竞态修复。
- 依赖图在节点初始化、容器与 pan/zoom 挂载完成后，由一条应用层 effect 安排下一动画帧首次取景；后续仅真实节点/边结构变化重新取景。高亮、悬停、选择和拖动画布保持用户视口。
- effect 清理取消待执行帧；不增加第二条首次取景路径。

## [S5] Verification contract

- 回归测试证明：提供完整静态几何的节点不会交给节点 `ResizeObserver`，缺少静态前提的节点仍走默认观察；布局投影为每个节点提供一致的尺寸与左右连接点。
- 既有节点选择、边选择、键盘焦点、缩放、完整取景、缩略图和平移交互保持。
- 真实 Tavern 配置页读取当前 v5.3 角色后，连续多轮长距离拖动画布不再产生该 Window error、vinext 覆盖层或 Workshop 终端错误。

## [S6] Out of scope

- 不屏蔽、过滤或降级全局 `ResizeObserver` 错误，不修改 vinext 开发覆盖层。
- 不关闭画布拖动，不移除 React Flow、缩略图或现有无障碍交互。
- 不改变依赖图数据投影、ELK 路由、Tavern 会话/消息协议、Registry、数据库或远程状态。
- 不把静态免测量抽象扩展到其他页面，也不引入新的图形框架。

## Tasks

- [x] T1: 锁定静态节点免测量回归 — acceptance: 完整静态几何节点不注册节点观察，缺少前提的对照节点仍注册，测试在回补前失败 (covers: S2, S3, S5)
- [x] T2: 精确回补 xyflow 静态免测量契约 — acceptance: 两个补丁与上游 #5826 语义一致，补丁元数据写明来源与删除条件，默认动态节点行为不变 (covers: S3; depends: T1)
- [x] T3: 归一依赖图静态几何 — acceptance: 布局模块统一产生尺寸、measured 与左右虚拟 Handle；节点组件不再渲染测量专用 Handle DOM，边、选择和无障碍语义保持 (covers: S2; depends: T2)
- [x] T4: 统一首次与结构变化取景 — acceptance: 不传 `fitView` 属性；节点、pan/zoom 与非零容器初始化后仅安排一条可取消的下一帧取景，高亮、悬停、选择和平移不重置视口 (covers: S4; depends: T2)
- [x] T5: 完成定向与真实运行时验证 — acceptance: 相关测试、Workshop 类型/ lint、模块边界与 diff 检查通过；真实 Tavern 连续多轮长距离拖动无目标错误 (covers: S5; depends: T3, T4)
- [x] T6: 独立复审并整理交付 — acceptance: 新鲜审查覆盖正确性、补丁生命周期、交互回归和测试边界；修复 finding 后更新 Report 与任务状态 (covers: S2, S3, S4, S5; depends: T5)
