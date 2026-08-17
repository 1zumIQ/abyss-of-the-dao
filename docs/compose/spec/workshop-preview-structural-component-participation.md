---
feature: workshop-preview-structural-component-participation
status: delivered
updated: 2026-08-17
branch: dev-cf
commits: 63ed147ddb83955c0d1d44dbcf994a4d9e788162..9e8da20ee9ba6863ac2da7ecac4dab73eb0457ec
---

# Workshop Preview Structural Component Participation

## Report

**What was built** — Workshop 本地预览新增一个共享、无状态的 component
participation 投影：只把 exact manifest 中 `required` 且明确零成员的结构组件作为已参与节点送入
resolver、历史关系诊断和 graph activity；原始 component/package/entry 聚合、diff、协议及 Tavern
apply/undo 继续使用原值。真实不确定的非空组件仍以 `null` fail closed，apply 的 valid-verdict 门槛没有
放宽。Tavern 空闲状态则复用既有 repair feedback 生命周期显示 `unchanged`/`applied`，没有增加 Toast
或第二份可变状态。

真实 Chrome 复验又定位到独立的运行时根因：Cloudflare/Vite 开发构建中的第二层 resolver Worker
与 wasm-bindgen 默认 WASM 地址仍可能解析为 `file://`，使正确的 v5.3 request 在进入求解前失败。
最终实现将 Worker/WASM 资产创建收归平台 provider：Cloudflare 使用两层 `?worker` 与生成的 `?url`
入口，Vercel 保留 Turbopack 可静态识别的两层 `new URL(..., import.meta.url)`；通用 Worker 只接收
factory/kernel，协议、取消和终止生命周期不变。WASM URL wrapper 由现有 Rust bindgen 工具确定性生成，
不是手工维护的构建补丁。

**Verification** — 定向行为套件、四套 Workshop TypeScript 配置、ESLint、模块边界、Cloudflare 与
Vercel 构建均通过；两条产物都包含独立的 outer Worker、resolver Worker 与 WASM 资源，且没有
`file://` 残留。最终串行 pre-commit 完成 42/42 个受影响任务：Workshop 473 个测试文件 / 3,601
个测试、Workflow 8/8、Workers 15/15，模块边界覆盖 3,399 个生产源码。提交后
`verify:resolver-wasm` 重新生成全部绑定且工作树零差异。全新独立 reviewer 另跑 8 个重点文件 /
76 个测试并检查两条构建产物，批准 `63ed147dd..9e8da20ee`，无可执行 finding。

Chrome 在 `127.0.0.1:8000` 的真实 v5.3/SillyTavern 会话中确认：初始与关闭“桃幽”后都存在一个
“准备应用到 Tavern”按钮；修改后显示“检查完成”，不再出现“调整已记录”兜底，也没有“尝试自动处理”
按钮。验证只切换了 Workshop 本地 proposal；没有点击应用/确认，没有写入 Tavern，没有 push、部署
或其它外部写入。Vercel 保留线只做了构建和产物检查，没有另起实时浏览器会话。

**Journey log**

- 测试先复现 required 零成员被当成未知 participation 的问题，并证明原始聚合仍必须保持 `null`。
- 第一轮评审要求补强非空未知成员与最终 valid verdict；回归随后覆盖真实 v5.3、桃幽 undo 和仅桃幽写入。
- 共享投影集中服务三个结构读取路径，entry/package/Tavern 路径继续读原值，没有复制语义或新增协议字段。
- 真实 Chrome 揭示自动化 stub 未覆盖的第二层 Worker/WASM `file://` 问题，促成平台 provider 资产边界收敛。
- 最终浏览器、两条构建、完整钩子、生成物可重复性与全新独立审查共同关闭交付证据。

## [S1] Problem

Workshop 本地预览把组件的词条聚合状态同时用作结构节点的求解参与状态。对于 exact actual-state 中 `required: true`、manifest 明确没有成员词条的结构组件（当前为 `daoyuan.core`），原始 `enabled` 按成员聚合规则为 `null`；该值进入 resolver 后被当作真实不确定输入拒绝，导致修改其他组件的词条后无法生成完整 verdict，“准备应用到 Tavern”按钮消失，自动处理也无法使状态变为可应用。

另有一个独立的反馈可见性问题：Tavern 空闲状态没有 picker detail 时，Workspace 不渲染反馈栏，因此自动处理返回的 `unchanged` 或 `applied` 反馈虽已记录却不可见。

真实浏览器诊断还暴露了第二个独立根因：Cloudflare/Vite 的外层 Preview Worker 虽已发射为 HTTP
资产，但它内部创建的 resolver Worker 以及 wasm-bindgen glue 的默认 WASM URL 仍从源码入口解析，
在当前开发构建中成为 `file://`。浏览器因跨源安全策略拒绝第二层 Worker，或在初始化 WASM 时失败；
上层把该失败投影为 resolution incomplete，于是界面与 participation 缺陷呈现出相同的兜底状态。

## [S2] Design

### [S2.1] Component participation projection

增加一个共享、无状态的组件 participation 派生函数。它先保留已有的非空 `enabled`；只有当组件同时满足 `enabled === null`、`required === true` 且 `entries.length === 0` 时才派生为 `true`，其余 `null` 原样保留。

该投影只用于需要判断组件结构节点是否参与的读取路径：resolution request、historical relation diagnostics，以及 graph 的组件 activity。package 继续使用原始 `enabled`。组件和词条的展示、diff、Tavern apply plan、undo 以及序列化协议继续使用原始 `enabled` 与 `entries`，不新增持久字段或跨进程字段，也不把零成员组件伪造成某个成员已开启。

### [S2.2] Resolution safety

Resolver 对真实不确定输入继续 fail closed：required 且有成员但成员状态未知的组件 participation 仍为 `null`，adapter 仍拒绝含 `null` 的求解请求。Apply 按钮的 valid-verdict 门槛保持不变；修复只让明确的零成员 required 结构节点以确定状态进入现有求解流程。

### [S2.3] Tavern apply and undo exactness

Tavern apply plan 继续完全由 manifest 成员词条和 proposal entry 差异生成。零成员结构组件不会产生 Tavern 写入；修改“桃花灼灼”中的“桃幽”时，apply 只包含该词条的开关变化，undo 也只撤销这次词条调整。

### [S2.4] Embedded repair feedback

Workspace 的反馈栏由当前 setup 内容或 repair feedback 消息共同决定是否渲染。Tavern 空闲状态即使 setup 为空，也能短暂显示 `unchanged` 或 `applied` 反馈；反馈生命周期结束后恢复为空。沿用现有 feedback 状态与样式，不增加 Toast、并行反馈状态或布局体系。

### [S2.5] Platform-owned Worker and WASM assets

Worker/WASM 的浏览器可达地址属于构建平台 provider，而不是通用求解模块。通用 outer Worker 只接收
resolver Worker factory；通用 resolver host 只接收 solver kernel；direct WASM kernel 可选接收 provider
提供的 module URL，并继续保留初始化重试、单 realm 复用和 memory 统计。

Cloudflare/Vite provider 使用相对入口的两层 `?worker`，resolver provider 再使用由 bindgen 生成的
`?url` wrapper 初始化 WASM。Vercel/Turbopack provider 保留两层可静态分析的
`new Worker(new URL(..., import.meta.url))`，并由已生成的 wasm-bindgen 模块让 Turbopack 发射 WASM。
两条 provider 均复用同一协议、runtime、terminable kernel 与 cancellation 生命周期，不增加 provider
分支到领域代码，也不改变 Worker 消息格式。

### [S2.6] Verification boundary

回归测试覆盖四个核心行为：required 零成员的 participation 为 `true` 但原始聚合仍为 `null`；required 非空且未知成员仍无法求解；真实 v5.3 形状下修改“桃幽”能得到 valid verdict；apply/undo 只包含“桃幽”而不包含 `daoyuan.core` 的虚假写入。另以 Workspace 可观察输出验证 Tavern 空闲反馈可见并按既有生命周期消失。

## [S3] Out of Scope

- 不修改 manifest、actual/proposal schema、session envelope、持久化或跨进程协议。
- 不把一般的 `null` component/package 状态强制转换为启用，也不放宽 resolver 或 apply 按钮的安全门槛。
- 不改变 entry UI、entry diff、package 语义、Tavern 控制器写入格式或既有布局样式。
- 不新增 Toast、通知中心或通用状态管理抽象。
- 不改变 resolver/Preview Worker 协议、取消语义或跨平台公共 API，也不增加运行时 UA/provider 分支。

## Tasks

- [x] T1: 增加共享 component participation 投影并接入 resolution、历史关系与 graph activity — acceptance: required 零成员按结构节点参与，required 非空未知成员仍保持不确定，所有展示与协议中的原始聚合值不变 (covers: S2.1, S2.2)
- [x] T2: 以真实 v5.3 组件形状验证 verdict、Tavern apply plan 与 undo — acceptance: 修改“桃幽”恢复 valid verdict，计划和撤销只包含“桃幽”的开关变化，不包含 `daoyuan.core` 写入 (covers: S2.2, S2.3, S2.6; depends: T1)
- [x] T3: 修复 Tavern 空闲状态的 repair feedback 渲染条件 — acceptance: setup 为空时 `unchanged`/`applied` 反馈仍可见，反馈结束后 Workspace 恢复无反馈栏 (covers: S2.4, S2.6)
- [x] T4: 将两层 Worker 与 WASM 资产发射收归平台 provider — acceptance: Cloudflare/Vite 与 Vercel/Turbopack 构建均发射浏览器可达的 outer Worker、resolver Worker 和 WASM，通用 runtime/协议/cancellation 保持共享 (covers: S2.5; depends: T1)
- [x] T5: 运行窄层测试、相关类型与静态检查，并复验浏览器中的原始交互 — acceptance: 所有新增回归与相关既有检查通过，真实页面修改“桃幽”后出现可应用动作且不再进入自动处理兜底 (covers: S2.2, S2.3, S2.4, S2.5, S2.6; depends: T1, T2, T3, T4)
