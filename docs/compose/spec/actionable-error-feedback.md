---
feature: actionable-error-feedback
status: delivered
updated: 2026-09-10
branch: ui
commits: 79412b35296579b787af85296ce8eb088189b707..ed214d8144859052bcfb7359ad42ea620ab0fd28
---

# 可定位、可处理的错误反馈

## Report

**What was built** — 已审计的 13 类问题完成统一修复。酒馆保留 ownership 候选与实际拒绝原因，
确定未提交的失败不再报告部分应用；输入错误保留编码、语法及资源限制事实。作者保存、校验、
提交审核、审核决定与下载反馈区分实际原因和操作结果，不再把明确拒绝变成结果未知，也不让
用户刷新无法更新的历史检查结果。登录、点赞、readiness 和出口诊断分别保留真实阶段或未知状态。

Workshop 沿既有 HTTP、客户端、会话、coordinator 与反馈组件传递同一个诊断编号，覆盖运行时
初始化、公开目录、创建作品、保存失败、操作成功后的刷新失败及过期数据提示。公开目录只采纳
Workshop current 响应的编号；已由服务端报告的失败不重复远端上报，本地异常保留原有报告途径。
共享诊断组件支持复制和手动复制回退，未加入原始正文、凭据或签名 URL。作者请求解析与错误映射
收敛到现有 owner；没有新增依赖、遥测服务、通知框架或恢复状态机。

Tavern host/snapshot 当前写 Envelope v4，保留规定的历史 reader；Local Preview Worker 写 v2、
读 v1/v2，其余 apply/detail/resolver lineage 保持 v1。Installation Ledger、数据库迁移、签名、
鉴权、配额、CAS 和持久化确认规则不变。后续发布先交付 Workshop，再发布 Scripts；旧页面需刷新，
回滚必须保留已经写出的版本读取能力。本次未执行真实酒馆写入、远程数据操作、push、部署或发布。

**Verification** — 最终技术与文案复审均针对上列提交范围；全部验证命令完成后才开始复审。

- `pnpm check`：PASS，56/56 tasks；最终执行复用了同一源码的已验证缓存。实现与修复提交的
  `pnpm check:affected` pre-commit 均完成，最终 48/48 tasks（43 cached）；其中 fresh Workshop
  为 558 files / 4,718 tests，Workflow 为 8 files / 9 tests，Cloudflare Workflow 为 7 files / 41 tests。
  根 gate 包含主源码和测试 typecheck、lint、resolver WASM、module boundaries（3,988 production sources）。
- 同轮完整检查验证了 Scripts 63 files / 749 tests、Wiki 247 files / 1,737 tests（既有 5 files /
  34 tests skipped）、Catalog 48 files / 335 tests、Auth 22 files / 261 tests；Catalog Data 为
  36 files / 379 tests（既有 1 file / 1 test skipped）。
- `pnpm build:cloudflare`：PASS，5/5 tasks（3 cached），存在非阻断的 chunk-size 与路由分类提示。
  `pnpm build:vercel`：PASS，5/5 tasks（3 cached）。两者均在最终实现提交后重新验证，无额外
  受版本控制的生成物漂移。
- 聚焦回归先确认旧行为失败，再验证修复。覆盖真实 HTTP handler 返回编号、Registry
  client → session → UI → clipboard、明确 422 拒绝、结构操作成功后的刷新失败、创建请求重放、
  输入保留、旧协议、主动取消静默和实际超时诊断。最终 Workshop 测试类型检查、完整 lint 与
  `git diff --check` 均通过。
- `node /tmp/actionable-error-feedback-visual.mjs`：PASS。使用实际生产组件和样式的临时本地场景，
  验证 1280×1000 与 390×844 的共享反馈、ownership 详情、复制/手动复制回退、过期表单禁用、
  额度弹窗及已完成操作的刷新失败弹窗。6 张截图均经过查看；无横向溢出、console error/warning
  或 page error。这是组件与本地交互验收，不等同于真实酒馆或线上端到端验收。
- 独立技术复审：规格、正确性、代码库一致性、复杂度/复用四项 PASS，首轮 3 项 Critical 已关闭。
  额外独立产品文案复审：PASS，首轮 2 项 P2 已关闭，没有剩余必须修改的发现。

**Journey log**

1. 错误码比具体原因更宽：来源绑定错误也覆盖草稿分片，审核依赖拒绝也覆盖目录完整性。
   文案必须按实际 producer 能证明的事实表述，不能从名称推断用户应检查的对象。
2. 同时追踪 producer、HTTP、客户端、状态与 UI。仅修共享 helper 会漏掉初始化异常，
   仅增加响应头仍会被目录客户端或字符串状态丢掉；实际 handler 与完整消费链回归补齐了证据。
3. 以实际提交开始为界保留操作事实。写前读取失败、主动取消、已完成后的刷新失败和结果未知
   分别处理；刷新异常复用读取错误映射，阻断状态不再一概宣称版本冲突或仍可继续编辑。
4. 只呈现适用于当前目标的失败原因。已绑定世界书的可读名称无需等于生成名称，不能因显示
   正常差异制造排障干扰；有界原始定位事实与历史 reader 仍保留。
5. 完整检查发现并修正了新增测试类型、异步报告时序及新增 method 的旧断言。未改动的 Wiki
   收藏迁移测试曾单次失败，定向 6 项及后续完整套件通过，没有为此修改生产或测试代码。
   两路独立审查之后再次验证并复审，所有必须修复项闭环。

## [S1] Problem

错误经过领域、传输、状态与界面时，已有原因被压成通用失败；恢复动作不匹配实际故障，
确定未提交的操作被误报为部分应用或结果未知。部分阻断缺少具体对象，结构化日志中的编号
没有到达反馈入口，已知内部错误又被投影成 UnknownFailure，用户和开发者都无法有效处理。

本次覆盖已审计的 13 项：酒馆 ownership 证据、写前失败状态、角色卡输入诊断、自动保存额度
错误、审核提交 422 误判、制品下载状态、审核决定反馈、失败编号贯通、作者读模型日志分类，
以及 Wiki 登录归因、未知地区出口徽章、点赞存储故障阶段、readiness 失败日志。

## [S2] Design

### [S2.1] 错误事实与恢复动作

- 保留原错误的稳定分类及已知操作结果。确定未提交、提交成功、提交后状态未知不能互换。
  酒馆最后一次写前读取失败保留未提交事实；真正提交后的失败仍保守标记部分应用或结果未知。
  审核提交先识别合法业务结果，再解析标准错误，不按全部 422/503 一概跳过错误 envelope。
- 自动保存和审核决定复用所属模块已有错误码与呈现职责。额度耗尽说明需要释放额度，依赖变化
  与反馈目标无效分别给出可执行建议；未保存输入保持原有保护。禁止把业务拒绝都变成重试。
- 本地输入保留编码、语法、结构、资源限制原因及安全的 limit/actual；文件预检与 Worker 使用
  一致分类。读取失败与检查引擎异常分开，资源限制说明实际限制及处理方式。
- 下载区分认证、权限、版本不再可安装、限流、暂时不可用与内容校验失败；保留安全 HTTP 状态、
  阶段与可用的重试时间，不暴露签名 URL。目录变化引导重新加载目录和选择可安装版本。
- Wiki 登录反馈不得把站内凭据接力故障归因于 Discord 连接。保留安全的失败阶段用于本地日志；
  历史协议只提供通用 failed 时使用准确的中性登录失败提示，不伪造已知原因。
- 出口地区未知是未确认，不能显示地区已通过的绿色信号。点赞日志区分配置、认证防重放存储
  与限流存储等实际阶段；readiness 接入已有 onProbeFailure，保持原有鉴权和 HTTP 语义。

### [S2.2] 有界诊断与关联

- ownership 的拒绝规则不变。在产生诊断处保留原因、候选世界书名称、绑定状态、控制记录数量
  与必要匹配事实，复用现有 subject/detail 展示。截短与省略需显式告知。仅展示本地定位事实，
  不包含正文、完整账本、凭据，也不增加接管或自动删除功能。
- Workshop 复用现有 observability reporter、sanitizer、provider 与错误 UI。一条被报告的 HTTP
  失败使用同一 failureId，通过可选响应头传到客户端；旧客户端忽略新头，新客户端接受无编号
  的旧响应。不改变原 status/body、缓存、HEAD、鉴权与 retry 行为。
- 客户端安全失败模型保留关联编号和稳定 code；共享诊断展示允许用户复制安全摘要。摘要只含
  已知的编号、错误码、操作或阶段等字段，不包含未审计的原始 message、正文、URL、请求参数、
  Cookie 或用户身份。编号未被日志确认时不能声称已经上报，复制失败仍可手动选择信息。
  编号贯通覆盖初始化失败、公开目录读取、创建作品、操作成功后的刷新失败及保留旧数据的提示；
  目录客户端只采纳 Workshop current 响应的编号，不信任外部存储响应中的同名头。
- 本地浏览器/Worker 错误保留安全原因；原始异常仅在已有本地 Console 边界保留，不传入远端
  或跨 realm 消息。预期输入拒绝可以只提供本地诊断，不为每次拒绝产生 Sentry 告警。
  用户主动取消、页面关闭和被后续操作替代的请求保持静默；实际超时仍保留诊断。
- 已知作者读模型错误由 owning module 提供安全 projector，保留稳定完整性/大小分类。
  UnknownFailure 只用于确实未分类的错误，不用通用 logger 反射任意异常属性。

### [S2.3] 架构、兼容与产品表达

- 以 owning module 为边界进行有限重构，移除重复/绕过已有映射的路径；不建立通用错误注册中心、
  新遥测服务、另一套通知系统或泛化恢复状态机，不增加依赖。
- 跨 realm 严格协议按 shipped lineage 演进。历史字节仍可来自旧 Workshop 页面、Scripts CDN
  和缓存；保留历史解码与 current-only writer，必要时新增版本并记录 reader-first 顺序。
  不修改 Installation Ledger、用户世界书正文、数据库迁移或已发布制品历史。
- 本次 Tavern host/snapshot 写 Envelope v4，snapshot 当前 data v3 扩展有界 ownership 证据；
  host 保留 v1/v2/v3 reader，snapshot 保留 raw v1 与 Envelope v2/v3 reader。Local Preview
  Worker 写 v2、读 v1/v2，另三条 apply/detail/resolver Worker lineage 保持 v1。先部署支持
  新旧版本的 Workshop，再发布 Scripts；旧页面需刷新。回滚不得移除已发新版本的读取能力。
  HTTP 仅追加 X-Workshop-Failure-Id 响应头，历史响应无需迁移。
- 面向用户的主提示说明发生了什么、当前操作是否生效、下一步能做什么。内部术语放到诊断详情；
  不使用无证据的更新浏览器/插件建议，不要求用户执行必然无效的重试，不保证无法验证的结果。
  无用户可解决动作时明确可稍后尝试或携带诊断反馈，不把排查责任推给用户。

### [S2.4] 验证与独立审查

- 在现有最窄 owner 编写行为回归，先证明缺陷再实现。覆盖原因到恢复动作、写入结果事实、
  旧/新协议读取、编号在响应与报告中一致，以及安全摘要不泄露私有数据。
- 完成 focused tests、typecheck/lint、module boundaries、pnpm check、Cloudflare/Vercel builds。
  UI 变更做桌面和移动宽度的渲染/交互检查；本地模拟不得称为真实 Tavern 或线上验收。
- 所有验证结束后，独立技术审查分别评估规格、正确性、代码库一致性、复杂度与复用；另开独立
  文案审查检查行文、准确性、可执行性和用户亲和度。修复有效发现后重新验证与审查。

## [S3] Out of Scope

不削弱签名、所有权、目标唯一性、CAS、鉴权、配额和持久化确认；不做自动数据修复或清理。
不部署、不发布 Scripts、不 push、不修改远端配置或用户数据。未完成调用链证明的审查假设
不作为必须实现的行为变更；若实现时发现同一 owner 的同根缺陷，在本规格中记录后一起处理。

## Tasks

- [x] T1: 修复酒馆 ownership 证据与写前失败分类 — acceptance: 用户能定位候选与原因；确定未提交不报部分应用；旧快照可读且写安全不变 (covers: S2.1, S2.2, S2.3)
- [x] T2: 修复作者保存/提交/审核和读模型错误投影 — acceptance: 额度与审核拒绝给出对应动作，422 不变结果未知，日志保留已知内部分类 (covers: S2.1, S2.2, S2.3)
- [x] T3: 保留本地输入和制品下载诊断 — acceptance: 限制/语法/编码原因可辨，版本不可用与校验失败分开，旧协议兼容 (covers: S2.1, S2.2, S2.3)
- [x] T4: 修复 Wiki 登录/点赞/readiness 与出口提示 — acceptance: 登录归因诚实、存储失败阶段可查、探针异常有日志、未知地区不显示通过 (covers: S2.1, S2.2, S2.3)
- [x] T5: 贯通 Workshop 错误编号和共享诊断反馈 — acceptance: 同一次失败的日志编号可从 UI 复制，历史无编号响应仍工作，信息脱敏与错误恢复不受影响 (covers: S2.2, S2.3; depends: T2, T3)
- [x] T6: 集成验证和独立技术/文案审查 — acceptance: 规定检查有最终结果，两个独立审查通过，复杂度无不合理增长 (covers: S2.4; depends: T1, T2, T3, T4, T5)

## 后续集成

[可编辑草稿校验快照额度](./workshop-validation-draft-quota.md)的 S4 记录后续分支合并：
容量、频率和活动任务三类拒绝沿本规格的错误模型、报告编号和反馈组件传递；新增前向迁移
属于该额度修复，本报告的原始交付范围与验证记录不变。
