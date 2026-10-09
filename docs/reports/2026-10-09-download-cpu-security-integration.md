# 下载 CPU 与依赖安全修复组合范围

本候选基于 `dev-cf` 的 `3235e52da7d427172e6ca4b446571b60c6acfc5c`，
在原 CPU 云工作区的 `codex/download-cpu-security-integration` 分支组合修复。
本文件记录实现范围与证据归属；同一最终 HEAD 的真实完整门禁、hooks、独立审查
及草稿 PR 才构成组合验收，不把两个分支各自通过的结果拼成组合通过。

## 提交与修改范围

| 范围 | 原提交 / 行为 | 组合处理 |
| --- | --- | --- |
| 监控测试同步 | `b60ec03ea696f74bfa8646247da1a4d03f6c56bf`；等待真实 client 就绪 | 保留 opt-out、事件发送断言及原时限，与 CPU 改动分开 |
| 下载 CPU | `a5714477a491d339779ee016407ea963d8866a37` | 原分支 `codex/download-cpu-20261008` 及提交保留 |
| 依赖第一笔 | `24e948460a1b091415f08a6953feb455d0b1b3b1`；source-map-js 1.2.2、proxy-addr 2.0.8、sharp 0.35.5 | 正常 cherry-pick 到 `772b093a1c6185198f75cccd9858d95ec6cf0aca` |
| 依赖第二笔 | `cc3be9bae8e143774b89c3f2d6ede237e9c8ea28`；next、@next/env、eslint-config-next 16.3.8 | 正常 cherry-pick 到 `a79d2dcd94f5f8edd6bc87e60cc877ab3c6d6a3d` |
| README 组件测试同步 | 首次真实动态导入尚未完成导致查询和 strict console 失败 | 仅本测试文件使用 React `act` 等真实动态导入；保留原断言与时限 |
| OAuth 浏览器测试同步 | 真实返回按钮同步关闭 popup，与原生输入确认竞争 | 本文件两处复用严格关闭结算，保留真实点击与全部鉴权 / 恢复断言 |
| 图解析微项 | 使用 TypeScript 公开 `JSDocParsingMode.ParseNone` | 不消费注释 AST；仍保留父节点与原两遍事实遍历，无新缓存 |
| 静态图测试初始化 | 三处局部 `beforeAll` setup 上限 15 秒 → 30 秒 | 用户明确要求统一这类初始化预算；不改产品延迟契约 |

两笔依赖按真实先后组合、无冲突，依赖文件与 canonical tip 字节一致。
依赖改动仅 `pnpm-workspace.yaml` / `pnpm-lock.yaml`，未新增 audit ignore。
没有数据库 migration、Redis 协议、签名算法、授权策略、部署配置或 Scripts CDN 发布改动。
没有复制其他任务工作区或重复实现 CPU / 依赖修复。

## CPU 行为与历史性能证据

复用现有 Registry schema、verified LRU、singleflight 与 Cache API：
一次 lossless canonical 边界内选择历史版本，已验证 descriptor 的精确字节匹配时复用快照，
下载量缓存由所属 envelope 单遍校验，签发服务删除已校验 data 的重复 codec 回环。
每次仍读取 current，保留鉴权 / DPoP、签名作用域与期限、撤回、私有隔离、完整性
以及产品 authority 的 `15_000` ms 一致性预算。

CPU 报告与四组成对尾部复核属于原 `a5714477` 的历史结果。
冷读与签发服务 P50 在四组均改善；signer pooled P50 上升约 5%，配对方向混合，
小幅间接退化仍不能排除。旧 699.135 / 6.228 ms 异常的具体原因仍未知。
固定平衡顺序、四个进程聚类、批均值及旧九批次分布不能证明稳定 HTTP P95 或账单节省。
本轮不重跑该调查，也不把历史性能数值标为新组合 HEAD 的线上表现。

## 图测试初始化根因与最小修复

四次正常 pre-commit 均在完整 Workshop 生产图的局部 `beforeAll` 超过原 15 秒上限，
分别为 19.463、18.167、17.322、23.680 秒，最终均 exit 1；因此该文件 19 项架构
断言未执行，不能计为通过或条件 skip。图扫描最初仅一个源目录；2026-08-26 已扩大
为 16 个，当前共享生产闭包为 18 个。测试仍然保留完整闭包。

源码与独立审查均确认：这三处是静态图 setup 失败机制，没有产品性能预算断言。
用户明确答复“你全都改成 30 秒，不要增加没有意义的复杂度”后，仅修改以下三处常量：

- `workshop-public-initial-graph.test.ts`：完整 Workshop 生产图初始化。
- `wiki-route-server-boundaries.test.ts`：Wiki 服务端路由图初始化。
- `wiki-route-client-boundaries.test.ts`：Wiki 客户端路由图初始化。

全部图输入、测试选择、断言、依赖边、环境访问输出均保留；30 秒仍是有界上限。
不改变全局测试时限或产品 authority 15 秒一致性检查，不以这项 setup 调整宣称性能目标通过。
不再无依据继续上调。

曾尝试 TypeScript AST 单次遍历去重；完整图 4,084 nodes / 11,722 edges 逐字节一致，
相关正确性检查通过，有限暖态成对中位 wall / CPU 下降约 17% / 9%。
但该实验没有解除正常 hook 阻塞，也不是本次 setup 修复所需。为保持简单，已撤回
自己的全部 AST 变更，原单次遍历 / 父节点重构不进入当前候选；实验 patch 和失败记录独立保留，
不进入最终候选或下载 CPU 收益。

仅三处 setup 调整后的第五次正常 pre-commit 仍 exit 1：原图实现初始化 35.132 秒，
超过 30 秒，因此完整图的 19 项未执行。未继续上调时限或不变重跑。
已有采样中 TypeScript 解析约占图样本 68%，于是复用 TypeScript 公开解析选项，
仅关闭图不消费的 JSDoc 注释 AST；保留 `Latest`、script kind、父节点、原两遍遍历、
Vue parser、行偏移和全部 resolver 调用，没有新框架、缓存或自制解析器。

有限四组冷进程成对诊断（平衡顺序、暖文件系统、每进程首次构图，非 Turbo 并行）
八次全图字节均相同；四对 wall / CPU 均改善，中位 wall 4118.120→3585.583 ms、
CPU 6276.286→5525.493 ms。首对 original 6811.834 / 8728.056 ms 异常保留，
其它对收益较小，不能把 pooled median 外推为稳定 P95 或保证解除并行超时。
原相关 59 项测试、10 类环境访问双实现对照，以及 TS / JS / Vue 含注释的 imports、
directives、环境事实和无效 Vue 异常传播检查均 exit 0。正常最终 hook 仍需真实结果。

## README 测试同步修复

组合完整 Workshop 单元测试第一次真实运行 exit 1：615 / 616 文件通过，
5,394 / 5,396 项通过，唯一失败文件为 `ConsumerReleaseReadmeSection.test.tsx`。
聚焦复现同样两项失败：第一次 Markdown 查询在真实 code-split 模块尚未就绪时
耗尽原默认 1 秒，第二项由 strict console 检查捕获延迟 Loadable 更新未在 `act` 内。
第三项已暖态则通过。组件及测试源码与 base 一致；这不是运行时基线复现证明。
本地两版 Next 的 dynamic / Loadable 实现字节相同，不能归因于 Next patch 实现改变。

最小修复仅在该测试文件等待 `act(() => vi.dynamicImportSettled())`，让首次真实
模块加载及 React 更新完成后执行原有 heading / click / pending / 分页断言。
不 mock、预加载或静态替换产品模块，不改生产组件、console guard、findBy 的 1 秒
或单元测试 30 秒时限。相同四核环境下聚焦三项全部通过，exit 0；仍需最终完整门禁。
这是测试同步修正，与下载 CPU 收益分别记录。

## OAuth 浏览器测试关闭同步

已提交 `aeaa8bd475fbcf2a82814db2a63ebae640f6652d` 的正常 pre-commit exit 0：
57 / 57 任务成功（25 缓存），Workshop 616 文件 / 5,396 项全部通过。
随后真实完整 `verify:local` exit 1：audit 与 check 成功，cookie Chromium 5 项通过、
无 opener 的成功登录用例在真实返回按钮点击时 TargetClosed；WebKit 6 项条件跳过。
该顺序链后 14 项未执行，不能归为通过。修正成功路径后的首次聚焦验证同样 exit 1：
两项成功登录已通过，但原无效 OAuth state 的返回按钮出现同一错误，5 项通过 / 1 项失败。

原产品 return handler 在真实 click 事件内同步 `window.close()`；主页面也可能在
真实会话验证完成后关闭成功登录 popup。安装的 Playwright 原生输入仍等待浏览器协议
确认，`noWaitAfter` 不保证关闭先于输入 ACK 时不会产生 TargetClosed。脱敏动作时间
证明两次关闭在 click 开始之后、错误之前；不能据此证明原成功路径是哪一个关闭来源，
或把协议 ACK 竞争假设称为唯一实测根因。

最小修复仅本测试文件一个 helper 与两调用：先注册该 popup 的原 8 秒关闭等待，再执行
原真实 locator 点击，同时结算两者。关闭等待失败或任何非精确的 TargetClosed 点击错误
仍抛出；还要求原浏览器连接、主页面存活，并继续原 popup 已闭断言。
全部成功 / 错误页面可见性、无效 state 未提前闭、PKCE / OAuth 绑定 / fresh session /
重放拒绝、取消后重新同意、两次 POST 303 与错误数组断言保留。
不修改产品 handler、输入方式、fixture、时限、skip、测试选择或认证行为。
两处修复后原 Chromium 六项聚焦验证全部通过，exit 0；这项测试同步独立记录，
不算下载 CPU 优化收益，新完整门禁仍须真实执行。

## 验收环境与覆盖边界

用户授权仅将本轮验收子进程 CPU 亲和性对齐至现有 CPU 0–3，符合 cgroup 四核配额；
标准命令与 hooks 继承这项环境设置。Node `availableParallelism()` 调整前已经是 4，
可见 CPU 列表五项不证明运行器超额规划或唯一根因；亲和性试验本身没有解除阻塞。
没有修改 workers / 并发配置、测试选择或 gates；实际 CPU 亲和性环境按上述授权变化。

用户要求沿用仓库现有云端 WebKit 不可用条件跳过机制：
`DAOYUAN_CLOUD_SKIP_WEBKIT=true`，与原 `verify:local:cloud` 一致。
WebKit 条件 skip 必须标为未执行，不能算实际浏览器通过；不新增 skip，
不绕过宿主依赖验证，不提权重装系统库。
先前预检 Chromium 6 项实际通过、WebKit 6 项因 `libGLESv2.so.2` 验证失败而未启动，
套件 exit 1；该历史失败保留。授权条件下 cookie suite exit 0、Chromium 6 项通过、
WebKit 6 项跳过，不表示 WebKit 宿主问题已经修复。

组合后的同一最终 HEAD 仍须 frozen 安装、正常完整 `pnpm verify:local`、实际 Chromium、
平台构建、数据库 / 边界 / 预算检查及新的独立安全、正确性、复杂度审查。
正常 commit / pre-commit / pre-push / push 等待最终退出，不绕过 hooks。
候选仅可正常推送独立分支并创建面向 `dev-cf` 的草稿 PR；不得 merge、切共享环境
或 Production、手动重复部署或发布 Scripts CDN。
原 Library HTTP 401 不重试，旧报告、脱敏 evidence 与 ZIP 原字节保留，等待正式附件通道。
