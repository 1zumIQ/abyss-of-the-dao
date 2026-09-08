---
feature: workshop-package-updates
status: delivered
updated: 2026-09-06
branch: codex/workshop-package-updates
commits: d747cac42968d145254a387412149d2118e0b87b..f61e384403ed58598e9ffeaa523292db6960a8b6
---

# Workshop 安装版本更新

## Report

**What was built** — 已安装版本低于当前已验证 Registry 的最新可用版本时，公开目录提供明确的更新按钮和版本状态，配置图在节点 meta 显示小型更新标记，详情提供相同更新入口。版本判断只有一个纯函数；新图字段采用缺失值归一为 null 的兼容读取。已有固定版本可以通过显式更新替换目标，待卸载、待切换、未知版本和不可用候选不误报。

更新复用既有 exact-version pin、WASM 求解、完整 ReleaseDocument 验证、原子方案提交及 Tavern 应用流程。真实签名 Worker 回归验证了新增两层依赖、与已安装包冲突、第二层依赖文档缺失/篡改、checkpoint 恢复和重试。目录按钮在窄卡片自然换行，详情头部按自身宽度分行，没有新增安装器、请求、持久状态或布局测量脚本。

**Verification** — 下列检查均取得最终退出结果；独立审查与增量复审分别确认规格、正确性、代码库一致性和新增复杂度通过，无未解决 critical。

| 检查 | 结果 |
| --- | --- |
| `pnpm check` | PASS，整体验证 56/56 任务；最终两个实现提交的普通 `pre-commit` 均运行 `pnpm check:affected` 并通过 43/43 任务，Workshop 527 文件、4272 测试通过 |
| `pnpm --filter @daoyuan/workshop typecheck`、`lint` | PASS，四个 TypeScript 配置及 ESLint 通过；后续仅目录 CSS 修正也通过普通提交门禁 |
| `pnpm validate:module-boundaries` | PASS，3543 个 production source；额外图检查证明目录安装模型的非类型静态闭包只进入版本判断 leaf，不进入 Worker、领域执行、Registry 或宽 view-model barrel |
| `pnpm --filter @daoyuan/workshop build:cloudflare` | PASS，最终代码构建，退出码 0 |
| `pnpm --filter @daoyuan/workshop build:vercel` | PASS，最终代码构建，退出码 0 |
| 真实组件浏览器验收 | PASS，真实 `PackageCard`、`registry.css`、全局与 CSS Modules；1440×900、390×844、360×800、320×740 的未固定/已固定卡片共 8 次正常指针点击，命令、pending、版本切换反馈正确，无文字裁切、控件越界、水平溢出或浏览器错误；Pin 保持原有尺寸 |
| 图与详情浏览器验收 | PASS，188×48 节点内更新标记完整；手机及桌面 26rem 详情栏标题和动作正确分行；详情发送相同 pin 意图并显示操作反馈 |
| `git diff --check` 与既有工作区改动比对 | PASS；原有 20 个 Catalog generated JSON 改动与任务开始时的 diff 逐字节一致，没有进入本次提交 |

本地浏览器夹具只替代 session hook，未执行远端 Registry 或真实 Tavern 写入；完整依赖/应用方案链由真实签名 Worker/WASM 测试证明。临时浏览器命令为 `node /tmp/daoyuan-package-update-ui-20260906/build.cjs` 与 `node /tmp/daoyuan-package-update-ui-20260906/check-real-cards.cjs`，最终原始记录为同目录 `check-real-cards-pointer-final.json`。一次普通提交门禁中的未改动 Tavern 懒加载测试出现等待超时及后续异步告警；该文件单独复验 2/2、完整普通门禁重跑及后续提交门禁均通过。

**Journey log**

1. 目录原先只消费安装/固定布尔状态；补齐候选版本比较，并让目录与 graph owner 复用同一纯判断。
2. 精确 pin 已拥有完整求解、文档验证与原子提交；更新入口直接复用它，保留无解诊断和失败 checkpoint 语义。
3. 新动作暴露了详情窄栏标题被挤压的问题；用组件自身宽度的容器查询分行，没有引入额外测量状态。
4. 独立审查发现最初浏览器夹具缺少目录 stylesheet；补齐真实卡片及样式后复现按钮压缩，以既有操作行的 flex 换行修复，并用正常指针点击及文字/控件边界证据关闭缺口。

## [S1] Problem

已安装 1.0.0 的扩展在 Registry 发布 1.0.1 后，公开目录仍只显示禁用的「已安装」和卸载操作，配置依赖图也没有新版本标记。用户无法从当前安装状态发现并发起更新。

## [S2] Design

- 使用当前会话已验证的 Registry Index 中最新 available release。共用一个纯版本判断：只有已安装版本明确、方案仍保留该版本、候选 SemVer 严格更高时，才提供更新。不把版本不同当作升级，不提示撤回 release、withdrawn package、未知安装版本、待卸载或已有版本切换方案。
- 公开目录显示「更新至 vX」主操作和包含当前版本的更新状态，保留卸载和版本固定控件。已固定版本仍可由用户显式更新；这次操作将固定目标替换为用户选择的新版本，原有解除固定操作继续可达。没有后台自动升级或自动解除约束。
- 目录操作按内容分配宽度，在窄卡片内自然换行，文字完整可读，固定版本控件保持既有可点击尺寸；沿用列表已有行高测量，不增加布局状态或脚本测量。
- 配置依赖图在节点 meta 显示小型「可更新」标记，悬停和无障碍文本包含目标版本；节点详情提供相同的更新入口。更新提示不作为冲突、警告或安装方案变更计数。图的拥有层对 unsupported card 不发出更新候选，避免提供 Worker 必然拒绝的操作；只读/检查中沿用既有禁用规则。已安装旧 release 被撤回但新版本仍 available 时，可以更新到新版本。
- 节点详情头部使用自身宽度的容器查询；窄于 32rem 时将标题、操作、消息分行，防止更新按钮挤压移动端或桌面窄侧栏标题。
- 更新统一发送已有 `pin` exact-version intent，经原有 proposal、完整依赖求解、全部选中 ReleaseDocument 验证与原子提交，再由现有预览和 Tavern prepare/apply 流程执行。新增、传递依赖和现有其他包的约束全部参与求解。无新增更新操作、下载路径或安装器。
- UNSAT 保留现有直接意图及诊断，禁止部分 solver 结果进入方案或应用；ReleaseDocument 验证失败遵守既有 checkpoint 恢复。直到用户通过既有应用流程确认，实际 Tavern 安装不变。
- 唯一新增 wire 事实是 graph node 的 nullable `availableUpdateVersion`。这是既有 Worker projection 的同版本可选扩展：reader 对缺失字段归一为 null，旧 reader 按既有 Zod object 策略忽略新字段；writer 发出当前完整字段。现有字段语义、Envelope 版本、Registry、ReleaseDocument、Tavern 与 Scripts 协议不变。节点详情通过已加载 graph 取得此事实，无新增请求或第二份持久状态。
- 回归覆盖版本发现边界、目录按钮/状态、图标的可访问语义和详情入口，以及真实 Worker/WASM 更新的完整传递依赖、UNSAT 与无部分提交。使用既有 fixture 验证 rendered UI，并运行 Workshop 类型、lint 和模块边界检查。

## [S3] Out of Scope

- 不增加轮询、后台升级、批量升级或与当前会话分离的 Registry 刷新机制。
- 不改变依赖求解策略、安装所有权、用户正文/开关处理、宿主 CAS/readback 与现有版本固定语义。
- 不部署、push、发布 Scripts 或写入远端 Registry、数据库、R2 和真实 Tavern 状态。

## Tasks

- [x] T1: 复现更新发现缺口 — acceptance: 原实现下，目录更新入口和图标回归因缺少按钮、状态或标记按预期失败 (covers: S1, S2)
- [x] T2: 共用版本判断并接入界面 — acceptance: 1.0.0 → 1.0.1 的目录和图详情都能发起既有 pin 操作，图 meta 展示提示；相同/更低/撤回/待卸载/待切换状态没有误提示，历史 graph 缺字段仍可读 (covers: S2; depends: T1)
- [x] T3: 验证完整更新安装链 — acceptance: 真实 Worker/WASM 回归证实新版本及传递依赖全部验证后一起进入方案，UNSAT 和验证失败无部分 resolved 安装，实际库存保持原版本 (covers: S2)
- [x] T4: 完成验证和独立复杂度审查 — acceptance: 相关测试、typecheck、lint、边界检查和浏览器验证有最终结果；fresh reviewer 分别评估规格、正确性、一致性和复杂度，无未解决 critical (covers: S2; depends: T2, T3)
