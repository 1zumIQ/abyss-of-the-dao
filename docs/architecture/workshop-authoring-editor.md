# Workshop DLC/MOD 创作器与编辑器设计

> 状态：V1 架构已确认
>
> 日期：2026-07-20
>
> 最近更新：2026-09-05
>
> 上位架构：[`workshop-content-platform.md`](./workshop-content-platform.md)
>
> 认证与嵌入鉴权：[`discord-auth-spec.md`](./discord-auth-spec.md)
>
> 发布格式：[`workshop-dymod-format.md`](./workshop-dymod-format.md)

本文专门定义 Workshop 网页端创建 MOD、由 admin 创建官方 DLC、编辑草稿、管理条目与资源、查看版本差异以及提交审核的体验。本文只记录已经确认的决定；未写入的交互细节不视为默认授权，也不能在实现时静默扩展产品范围。

V1 仍不负责 SillyTavern 插件、安装、卸载、应用配置或 lockfile。编辑器生成的是服务端草稿与 submission，正式 `.dymod` 继续由 Workshop 发布构建器生成。

## 1. 创建 MOD

### 1.1 创建入口只收集最小信息

普通作者进入“创建 MOD”后，第一张表单只填写：

- MOD 显示名称。
- package `slug`，例如 `snowpack`。

类型固定为 `mod`，不向普通作者显示 DLC/MOD 类型选择。首版 SemVer 默认 `1.0.0`，作者进入编辑器后仍可在“版本与提交”中修改。

当前有效 admin 通过单独的“创建官方 DLC”入口使用同一套最小创建流程和编辑器；该入口固定生成 `type: "dlc"` 与官方命名空间，不把类型选择开放给普通作者，也不维护第二套 DLC 表单或校验逻辑。

服务端负责生成并保存：

- owner profile 关系。
- `publisherId`。
- 完整公开 package ID 与不可复用的内部 `packageRecordId` UUIDv7。
- 第一份 draft 身份及其初始版本。

作者不填写也不需要理解 HMAC publisher alias、完整 `mod:pub_v...` ID、内部 UUID、Blob pathname、哈希或签名。`slug` 在 package 创建后不可修改；显示名称属于具体 release，可以在后续版本中改变。

### 1.2 先创建草稿，再进入编辑器

作者确认最小表单后，服务端立即原子创建 `WorkshopPackage + 第一份 Draft`，然后进入该草稿的编辑器。不能要求作者填完整个 MOD 后才建立服务端对象。

编辑器自动保存，作者可以随时退出并继续编辑。草稿可以处于内容尚未填写完整的状态；提交审核时才要求转换并通过严格的 submission/PackageRelease Schema。

### 1.3 首次发布前可以删除整个 MOD

只要 package 从未产生正式 release，作者就可以永久删除自己创建的整个 MOD。即使 draft 已经冻结为 submission、进入待审或已经留下人工审核结果，仍以 package 根记录为边界在一个事务中硬删除：

- 删除 package、当前 draft/submission、人工审核记录及其它仅属于该未发布 package 的数据库记录。
- 由数据库外键级联保证关系记录不残留；不能在业务代码中逐表尽力清理。
- 移除 private Blob 引用，二进制对象继续沿用既有零引用延迟回收流程，不在请求中直接级联删除 Blob。
- 若首发 Workflow 曾规划或写入正式 public/private 对象，删除事务先把完整 Store/pathname 清单转入不随 package 级联删除的 Blob cleanup 记录，再删除 package 领域记录。
- 删除完成后立即释放该发布者名下的 `slug`；以后重新使用相同 `slug` 会创建一份具有全新 `packageRecordId` 的 package。

这是删除整个未发布创作，不是撤回 submission，也不会保留一个空 package shell。删除事务会使尚未完成的首发 ReleasePublication 失效；其后续 Workflow 步骤必须停止，清理任务等待关联运行终止后删除该内部存储命名空间中的已写对象。删除与最终 PackageRelease 事务通过同一数据库互斥条件竞争：若正式 release 已先创建则硬删除失败，若删除先提交则发布不能再完成。

package 产生过任何正式 release 后，V1 不再允许作者硬删除 package 或释放 `slug`。管理员可以对整个 package 执行可恢复 withdrawal，也可以对单个坏 PackageRelease 执行可恢复 yank；作者工作台不获得这两项管理权限。两种操作都保留历史 release、artifact、审核记录和 Blob，精确候选与公开发现语义以 `.dymod` 格式规范为准。

### 1.4 下一版本只继承最新正式 release

已发布 package 的“创建下一版本”不是创建空草稿。服务端必须在同一事务中确认该 package 没有其它未完成工作流，读取当前最高 SemVer 的最新正式 PackageRelease，并以它的不可变内容快照创建新 Draft。Draft 保存内部 `baseReleaseId`，用于版本差异、稳定身份继承和审核基线；该字段只存在于 PostgreSQL，不进入公开 `.dymod`。

新草稿完整继承最新 release 的可编辑内容，包括展示信息、简介、dependencies、conflicts、全部 Worldbook/Character/Regex 条目、README、CSS、顺序和资源映射，并保留原 `entryId` 与 `assetId`。版本号仍由作者通过既有 SemVer UI 选择高于当前最高版本的值，不能把旧版本号直接作为新 release 提交。

继承资源时不把最新 release 的图片复制回 private Store。新 Draft 以服务端生成的只读 source binding 指向 `baseReleaseId` 中相同 `assetId`、`blobId` 的正式 public 对象；这些继承引用不占作者 private Blob 配额。只有作者新增或替换图片时才生成 private draft 对象并计入配额。路径改名不改变图片来源，也不会为了改名复制二进制。

续版内容从 PackageRelease 在 Neon 中冻结的 authoring snapshot 克隆，不从 `.dymod` 或已经替换成 public URL 的 README/CSS 反向解析。authoring snapshot 保留作者使用的相对虚拟路径、结构化条目、顺序和资源映射；编译后的 README/CSS、manifest 与 artifact 是另一份发布输出。版本差异也比较 authoring snapshot，避免仅因每个 release 的 Blob URL 不同而产生伪变化。

V1 不允许选择历史 release 作为新草稿基线，也不提供空白续版、版本分支、rebase 或把旧 release 恢复成可编辑草稿。历史 release 保持只读。被驳回的 submission 继续从自身不可变快照创建修订草稿并沿用原 `baseReleaseId`，不能重新克隆最新 release 后丢失待修改内容。

## 2. 作者 Dashboard

作者登录后的首页参考 [Vercel Projects Dashboard](https://vercel.com/docs/projects) 的卡片式信息层级，但不复制部署、团队或计费概念。页面使用一个用量总览卡加若干 package 卡；它是作者的私有工作台，不复用公开目录卡片。

第一个固定卡片汇总当前账户的 Workshop 创作用量：

- private Blob 已用字节数与 128 MiB 配额，包括短期 upload reservation，以及仍物理存在、由 ready intent/draft/submission/GC settlement 拥有的不同 private canonical 图片；从 `baseReleaseId` 继承的正式 public 图片不计入该配额。
- Neon 中作者可变草稿的规范 UTF-8 payload 字节数与 8 MiB 配额；该值不伪装成 Neon 账单级物理存储量。
- 自有 MOD、当前 admin 有权管理的全部官方 DLC、可变草稿、待审版本和已发布 package 的基本数量。

用量数字全部由服务端从 Neon 中的所有权、引用关系、逻辑 payload 大小、Blob `byteLength` 和状态聚合得出，不能由浏览器累加，也不能用 Blob `list()` 猜测配额。用量卡分别显示 PostgreSQL 8 MiB 和 private Blob 128 MiB 两条进度，不能把二者合并成一个模糊百分比。V1 不增加趋势图、费用预测或分析报表。

其余卡片一项对应一个当前用户拥有的 MOD，或当前 admin 有权管理的官方 DLC，包括尚未发布的 package。DLC 不属于创建它的个人：`createdByProfileId` 只作为审计信息显示，当前管理权每次按数据库中的有效 admin 角色判断；失去 admin 角色后不再拥有 DLC 编辑入口。卡片至少展示类型、显示名、当前工作流状态、正在处理或最新正式版本、最后保存/状态变更时间，以及一个随状态变化的主要操作：

- draft：继续编辑。
- 当前 revision 正在校验：查看校验进度；它仍是可变 draft，继续编辑会使该次运行过期。
- awaiting_review：查看 immutable submission 的审核状态。
- rejected：处理驳回并继续修改。
- approved/派生 publishing：查看已经批准、正在生成正式版本的状态，内容继续只读。
- 派生 publish_failed：查看人话故障状态并等待有权限的审核员重试；不能把技术失败当成驳回后继续编辑。`publishing`/`publish_failed` 来自 publication aggregate、attempt、lease 与 failure，不是 WorkItem 持久化状态。
- published：查看正式版本或创建下一版本。
- 已被管理员软删除：只读显示已移除状态，不能伪装成普通可编辑 package。

Dashboard 使用响应式卡片网格，手机端退化为单列。V1 不增加文件夹、批量操作、团队协作或数据分析。

## 3. 编辑器信息架构

编辑器是可以自由跳转的工作台，不是必须依次完成的分步向导。固定包含六个区域：

1. 基本信息。
2. 内容条目。
3. 图片与 CSS。
4. 依赖与冲突。
5. README。
6. 版本与提交。

作者可以任意切换区域。缺失内容和错误持续显示，但只有提交审核时执行完整的提交门禁；编辑过程中的问题不能阻止作者切换区域、退出或继续保存草稿。

### 3.1 自动保存使用服务器 revision

系统不判断哪个标签页或设备“更新”，也不使用客户端时间戳决定覆盖顺序。每份可变 draft 保存单调递增的服务器 `revision`：

- 读取草稿时返回当前 `revision`；每次自动保存和其它草稿 mutation 都必须携带自己读取时的 `expectedRevision`。
- 服务端只在 `expectedRevision` 等于数据库当前 revision 时原子写入，并把 revision 加一。一次成功的新保存会完整取代此前的旧保存。
- revision 不匹配表示该页面基于已经过时的内容，服务端拒绝整次写入，不能只保存其中一部分，也不能让最后到达的请求静默覆盖较新的 revision。
- 冲突后编辑器保留当前页面尚未写入的内容并停止继续自动保存，明确提示作者重新载入最新草稿；重新载入前不得伪装成“已保存”。

mutation URL 中的 package、draft、entry、asset、style 或 submission locator 是该资源身份的
唯一 HTTP owner，body 不重复携带同一个 path ID。Route Handler 分别从 `unknown` 解码 params
与 body，再组装一次 typed command；同进程 request/domain service 不把它降回 `unknown` 重复解析。
`expectedRevision`、mutation token、snapshot hash、client request ID 与新目标路径等内容/CAS/幂等
字段继续属于 body。

V1 不做标签页身份判断、客户端时钟排序、字段级自动合并、实时协作或 CRDT。这里的“新保存覆盖旧保存”只指基于服务器最新 revision 的保存成功后生成更高 revision；没有读过最新 revision 的页面没有覆盖权。

脏草稿的同文档、可取消且可拦截的历史 traverse 必须先完成保存或取得作者明确决定，再准确到达原始目标。支持 Navigation API 时，真实 Provider/HistoryTracker 以 `destination.key` 识别目标，并通过 `info` 携带一次性绕过标记重放 `navigation.traverseTo()`；不支持时只使用页面生命周期内写入 history state 的同会话位置标记计算回退距离，不能猜测跨会话历史。跨文档导航只由 `beforeunload` 兜底。真实 Chromium E2E 使用测试自有的 `127.0.0.1:0` 临时端口，固定覆盖五个场景：Forward 保存后回放精确目标、`history.go(-2)` 保存后回放精确目标、保存中的连续 Back 合并到首个目标、`409` 冲突下取消/接受都保留确定行为，以及 popstate fallback 的 `go(-2)` 保存与回放。

### 3.2 分区传输仍共享全局 CAS

完整 Draft 读取和写入只供服务端内部的校验、submission、差异与发布用例使用，不能通过 Route Handler、Server Component props 或其它浏览器边界暴露。服务端内部通过唯一 current-draft source 和 materializer 读取完整 Draft；不保留无浏览器消费者的 Whole-Draft `getDraft/listPackages` command façade。浏览器按编辑区域惰性读取和保存以下分区：

- shell / 基本信息；
- dependencies 与 conflicts；
- 条目列表、单个条目和条目顺序；
- 单个 README，正文上限为 2 MiB，另加版本化 envelope；
- CSS 列表、单个 CSS 和样式顺序，单个 CSS 正文上限为 512 KiB，另加版本化 envelope；
- 图片资源列表、单个资源操作与安全预览。

普通命令请求上限为 64 KiB；单个条目请求上限为 1 MiB，另加版本化 envelope。列表只返回编辑所需的摘要，单项正文按需加载；客户端不能为了简化状态管理而先下载完整 Draft，也不能通过 RSC 把完整 Draft 序列化进页面。这样既保持六个区域独立演进，也避免 8 MiB 草稿穿越服务端非流式 request/response 的 body 预算（历史 Vercel Functions 限制为 4.5 MiB）。

所有普通浏览器 JSON 与跨 client boundary 的 RSC 最终投影共用 `3,500,000` UTF-8 bytes 的安全上限；JSON 上限计算必须包含 `schemaVersion + data` 完整 envelope，RSC 必须计算同一 client component 收到的组合 props，不能只分别检查内部对象。Route Handler 固定执行“当前 Zod transport 解析并剥离 additive 字段 -> 序列化一次 -> 对这一次序列化做 UTF-8 byte check -> 发送同一字符串”，不能在 `Response.json()` 之后估算另一份字符串。密码学 JCS 文档保留 canonical serializer，但仍对其 exact canonical bytes 使用同一上限。

分区不是并发控制或配额边界。每个 mutation 仍必须携带整份 draft 的 `expectedRevision`，并统一进入 `applyDraftUpdate`；该用例在同一事务中检查全局 revision、应用一次完整 mutation、重新计算规范 payload 字节数并强制执行每位作者 8 MiB 总配额，然后才递增 revision。任何分区冲突或超额都拒绝整次写入，不允许字段级部分成功。编辑器只惰性保留当前区域数据，但用同一个 revision 协调全部区域。

### 3.3 草稿保存与提交校验分离

性能边界（2026-10-12）：持久化 slices 由同一 bulk owner 顺序应用，每批只复制需要
修改的 entries/styles 一次，避免条目数量的平方级复制；完整 aggregate 身份仍保留。
Dashboard 与普通编辑器读取由 content owner 直接投影所需 base 字段与 owning slices，
条目列表只取身份／名称／顺序，CSS 列表只取路径／UTF-8 长度。请求字段从 unknown 经
现有领域 Schema 解码，完整目标 slice 仍核对版本、revision、hash 和 bytes；摘要不读取
正文，不声称验证其完整 hash。完整物化与 aggregate 校验由保存、验证、提交、diff 和
执行等完整内容消费者承担。不能让无关分区的正文迫使每个小读取都重建整份 Draft。
持久 layout 读取窄 shell，leaf 在自己的只读事务内加载本页内容和所需 assets；普通 leaf
不读取 validation report/catalog。不同快照下旧 section 不得绑定较新的 shell revision
保存，沿用 coordinator 的 conflict/blocked 恢复路径，不增加自动重试或同步框架。
Shell／版本页的报告状态只投影既有 V1 identity、summary 或 failure，依赖已验证 writer
与终态 ValidationRun 不可变约束，继续核对 run/snapshot/Submission 血缘、计数与 gate。
该路径不读取 findings，不重算完整 reportHash；hash 只作为关系身份，canSubmit 只是
界面状态。Findings、提交／重放、审核、发布和执行继续验证完整报告原始 hash 与 Schema。
纯 mutation 的计算先于 authoring package/quota/workflow/draft 锁，锁定后复核全部
revision/身份再原子提交；需要数据库 context 的 mutation 仍锁内运行。identity 入口
已有 actor profile 锁，不能把该阶段前移当成解除整个事务或同账号串行。
输入、排序摘要与辅助预览采用已有组件/订阅边界，隐藏 JSON 不计算正文，Markdown
预览退出紧急输入 render。具体验证与残余读取范围见
[`workshop-hot-path-performance`](../compose/spec/workshop-hot-path-performance.md)。

可恢复的自动保存不能被正式发布 Schema 阻断。版本化 Draft Schema 必须有明确方式表示缺失或尚未填完的作者字段，并保留作者当前输入；它仍是严格、可验证的编辑结构，不使用允许任意未知字段的 JSON 容器。只有提交用例才把草稿规范化并转换为严格 submission/PackageRelease 结构。

编辑器校验遵守以下交互：

- “校验”或“提交”命令携带当前 `expectedRevision`，服务端冻结同一份草稿 revision 并执行 active ruleset；服务端结果是最终事实。
- 普通编辑只在字段被操作后显示即时 Schema 提示，并继续提供依赖图预览；这些结果使用相同 locator 和人话文案，但只是当前页面反馈，不创建 ValidationRun，也不能解锁提交。
- 自动保存只持久化 draft，不运行完整 ruleset。完整 run 只能由作者明确点击“完整校验”或“提交审核”触发。
- Schema、标识、SemVer、依赖、冲突和资源引用等问题在一次响应中完整返回，不能遇到第一项错误就提前结束。
- “一次响应中完整返回”约束的是持久化 ValidationRun 的规则执行结果，不授权把全部 findings 塞进 mutation 响应。校验/提交 mutation 只返回 run 身份、状态和 summary；问题清单从同一不可变报告按每页最多 100 条读取，继续翻页能够取得全部 findings。
- 页面顶部显示统一问题清单，字段旁同时显示对应的人话说明。点击问题必须跳到准确区域、选中对应 `entryId` 或 `assetId`、展开被折叠的高级设置并聚焦具体字段。
- 所有问题使用与人工审核反馈兼容的稳定 locator；界面不能只展示无法定位的 toast、原始 Zod path、异常堆栈或数据库错误。
- `error`、`warning` 与 `info` 在问题清单中明确分组并使用文字标签，不能只靠颜色区分；三种级别都对作者和审核员可见。
- 校验只说明问题，不自动修改字段、依赖、顺序或资源。未满足提交门禁时不创建 submission、不改变草稿内容，编辑中的不完整草稿仍可继续保存。

V1 必须实现可扩展的完整校验系统框架，而不是把上述检查散落在提交路由中。第一版允许规则覆盖不完善，但规则注册、运行输入、版本、结果结构、定位、持久化和提交门禁必须使用统一模型，后续增加规则不需要改写编辑器与审核流程。

### 3.4 校验运行绑定不可变草稿快照

每次完整校验都固定绑定 `draftId + revision + snapshotHash + rulesetVersion`：

- 服务端从 `expectedRevision` 冻结 ValidationSnapshot；浏览器不生成也不决定可信 hash。
- V1 可以在请求内同步运行首批规则，但 ValidationRun、快照和报告仍写入 Neon，状态模型支持未来异步执行。
- 草稿继续保存或 active ruleset 更新后，旧报告保留并明确标记“已过期”；页面不能把旧问题混入当前字段状态，也不能用旧结果提交。
- 作者点击提交时，可以复用当前 revision 与 active ruleset 对应的已完成 run；不存在可复用结果时先运行校验。
- 只有当前快照满足提交门禁时，服务端才把完全相同的快照提升为不可变 submission。提升前 revision 已变化就终止提交，不能静默改用最新草稿。
- 管理员审核读取这次 submission 对应的同一份快照和校验报告，不另外生成一套内容不同的报告。
- submission 永久绑定提交时的 ValidationRun、`rulesetVersion` 和报告。之后启用新 ruleset 不自动重跑、不替换报告，也不让已经待审的 submission 失效。

校验框架区分内容 finding 与系统运行失败。规则抛错、超时或基础设施故障必须显示为“校验未完成”，不能伪造为作者内容错误，也不能放行提交。

提交门禁固定为：完成的当前 ValidationRun 中只要存在一个 `error` 就禁止创建 submission；作者、moderator 和 admin 都不能针对单次提交忽略或强制放行。`warning` 与 `info` 不阻止提交，但必须完整进入 submission 对应报告并展示给审核员。规则级别只能通过发布新的 `rulesetVersion` 调整，不能在 UI 中临时关闭。

新 ruleset 只影响仍在编辑的草稿及以后创建的 submission。审核员认为待审内容不符合新要求时，可以用人工驳回原因要求作者基于原内容创建新草稿并重新校验，但不能在原 submission 上换报告。批准和发布仍重新检查账户权限、版本唯一性、依赖目标当前可用性等会变化的硬性领域约束。

规则和 ruleset 由 Workshop 仓库中的受版本控制代码维护，通过显式 registry 注册并随代码审查、测试和部署启用。Neon 只保存规则身份/版本、ruleset 版本、运行快照和报告，不保存可执行规则源码。V1 不提供管理员在线编写规则、修改单条严重级别、上传表达式或切换任意规则组合的界面，也禁止使用 `eval`、`Function`、动态模块 URL 或其它方式执行数据库内容。

官方 DLC 与社区 MOD 使用完全相同的 ValidationSnapshot、ValidationRun、submission、审批记录和发布构建器。admin 可以审批自己创建的 DLC，不要求第二人复核，但不能直接创建 PackageRelease、跳过完整校验或省略审批审计。

## 4. 内容条目编辑

### 4.1 统一列表，按类型使用专用表单

Worldbook、Regex 与 Character 放在同一个“内容条目”工作区：

- 条目列表展示全部条目，并允许按类型筛选和搜索。
- 一次只编辑一个选中条目，不把整个 package 展开成超长表单。
- 右侧表单根据 Worldbook、Regex 或 Character 类型变化。
- Character 在产品层是参与随机角色池的独立分类，但与普通 Worldbook 共用展示名、完整 Worldbook 和图片编辑结构。
- Worldbook 与 Character 共同参与 `worldbookOrder`；Regex 单独参与 `regexOrder`。

桌面端可以同时展示条目列表与当前表单；窄屏使用列表到详情的单层导航，不维护另一套业务状态。

条目排序使用 `@dnd-kit` 的 pointer、touch 与 keyboard 输入，并始终以稳定 `entryId` 为拖拽身份。Worldbook 与 Character 只在共同的 `worldbookOrder` 域内排序，Regex 只在 `regexOrder` 域内排序；一次 reorder mutation 仍携带整份 draft 的全局 `expectedRevision` 并服从同一 CAS。每项同时保留明确的上移/下移控件，拖拽不能成为唯一可达操作。

### 4.2 表单是唯一可写事实源

V1 不提供可写的原始 JSON 模式：

- Worldbook 正文、Regex 匹配与替换文本使用适合长文本的编辑器。
- README 和 CSS 使用代码编辑器。
- 可以提供只读 JSON 预览与复制，用于检查最终结构。
- 只读预览不得成为绕过字段表单的第二个写入口。

这条边界保证未知字段不能绕过表单、Zod Schema、审核或签名语义，也避免表单与原始 JSON 的双向同步冲突。

### 4.3 完整字段，分层展示

V1 必须覆盖当前 `.dymod` Schema 中全部具有作者语义的 Worldbook、Regex 与 Character 字段，不能为了简化界面悄悄丢弃高级设置。

- 常用字段直接展示。
- 递归、扫描深度、匹配来源、冷却、角色、触发器等低频字段放入默认折叠的“高级设置”。
- 主要标签使用中文人话说明；技术字段名可以作为辅助信息展示。
- 每个高级设置提供含义、默认值和有效范围说明。
- 条件字段根据控制项启用或折叠，但保存结果仍映射到同一份严格 Schema。

以下字段由平台生成、派生或维护，只读或完全隐藏：

- Workshop `entryId`。
- Worldbook release-local 数字 ID。
- Regex UUID。
- `defaultEnabled` 等重复投影。
- package/release 身份、资源哈希、Blob URL、文件清单和签名。

### 4.4 V1 不恢复历史条目

V1 的条目工作区只管理当前可变草稿中的条目，不提供历史条目浏览、从旧 release 恢复条目或复用已删除 `entryId` 的高级功能。

作者删除当前草稿中的条目后，再通过“新建条目”创建同名或相同内容，服务端仍生成新的 UUIDv7 `entryId`，不能根据名称或内容自动认作旧条目。已经发布的历史 release 保持不可变，也不会因为当前草稿删除条目而被改写。

## 5. 依赖与冲突编辑

### 5.1 从 Registry 选择目标

作者不能手写 dependency/conflict target ID。选择器从 Workshop registry 中搜索并选择：

- 当前支持角色卡中的 CardComponent。
- 至少已有一个正式 release 的 DLC/MOD。

草稿、待审 submission、尚无正式 release 的 package 不进入选择器，也不能成为依赖或冲突目标。需要发布两个有先后关系的 package 时，必须先发布前置 package。

选择结果展示目标类型、当前发布者、已有正式版本，以及已知的 `daoyuan.core` 根依赖链，避免作者处理 `mod:pub_v...` 形式的完整 ID。

依赖区提供「道渊核心」「Workshop 角色池注入」快捷按钮，从同一公开目录读取目标的
最新版本并写入精确版本；冲突区的「自带 MVU 状态栏」默认声明该组件全部版本（`*`）。
快捷按钮不会覆盖已有范围，也不会把另一组已有的声明自动移动过来；作者仍可使用手动
搜索及版本范围输入。目录不可用时不猜测版本，页面提供明确状态与重试入口。

### 5.2 SemVer 输入与图预览

版本范围提供三种输入方式：

- 固定版本。
- 兼容当前大版本。
- 自定义 SemVer 范围。

预设最终仍生成普通 SemVer range；自定义值由 `semver` 解析，不能手写范围解析器。页面实时展示当前声明形成的依赖图、到 `daoyuan.core` 的路径、缺失前置、冲突和循环。图预览只解释问题，不自动替作者增加、删除或修改依赖。

自作者 ruleset `2026-09-05.v2` 起，任何启用的角色条目都要求直接声明 Workshop 角色池
注入组件依赖。角色编辑处提供说明和依赖分区入口，完整校验在缺失时生成一条中文错误
并定位依赖列表。局部分区不额外加载完整草稿，依赖范围与版本可用性继续由已有解析器
验证；这项作者门禁不改变历史报告和已发布包的安装契约。

## 6. 图片资源模型

### 6.1 逻辑资源与文件内容分离

图片不能直接以 URL 或内容哈希作为作者编辑时的身份。V1 使用两层身份：

| 身份 | 生命周期 | 用途 |
| --- | --- | --- |
| `assetId` | 在同一 package 的后续 PackageRelease 中保持稳定 | 表示“晓光立绘”等逻辑资源，也是跨版本匹配、差异和沿用关系的唯一身份 |
| `blobId` | 对应一次规范化后的不可变图片字节 | 表示 SHA-256 内容身份，负责完整性、去重和正式 Blob 元数据 |

每个 package 资源拥有平台生成的 UUIDv7 `assetId`、作者可读的显示名称，以及在当前 package 虚拟目录内唯一的规范路径，例如 `assets/snow.webp`。`assetId` 才是资源身份；虚拟路径只是 README/CSS 使用的可改名别名，`blobId` 只是当前内容身份。资源不维护独立 SemVer，也不根据路径或内容哈希判断是否为同一资源。

同一 `assetId` 在新 package 版本中可以继续使用原路径并替换为新的 `blobId`，也可以改名后继续沿用原内容或同时替换内容。当前草稿只保存该 `assetId` 最新一次成功 mutation 后的路径和 `blobId`，不建立资源内部版本历史；版本历史来自各个不可变 PackageRelease 的资源快照。

草稿资源来源使用服务端受控的严格判别联合：`inherited_release` 只能指向本 package 的 `baseReleaseId` 及其中完全匹配的 `assetId + blobId`，`draft_private` 只能指向当前环境、当前作者有权使用的规范 private 对象。浏览器不能提交任意 Store、pathname 或 URL。该来源只负责定位待审核字节，不属于资源公开身份，也不进入 `.dymod`。

重命名 mutation 必须携带当前 `expectedRevision`，在同一次原子保存中更新该 `assetId` 的虚拟路径，并使用 Markdown/CSS AST 把当前草稿中所有命中旧路径的引用改写成相对于各自文件的新路径。Worldbook/Character Image 继续引用相同 `assetId`，无需改变；新路径冲突、非法或越出 package 根时整次 mutation 失败。重命名继承图片不会复制二进制。替换图片内容则把该 asset 的来源切换为 `draft_private` 并更新当前 `blobId`，不改变路径与引用。

submission 同时冻结内容、规范虚拟路径和资源映射。每个正式 PackageRelease 保存自己的不可变 `virtualPath -> assetId -> blobId + public URL + 媒体元数据` 投影；新版本的改名或内容覆盖不能改写历史 release 的映射、公开 Blob 或 `.dymod`。资源删除后即结束该 `assetId` 在后续版本中的沿用；以后即使重新使用相同虚拟路径，也必须创建新的 `assetId`。

普通 Worldbook 与 Character 的有序 Image 都直接引用 `assetId`，并共同编辑 `theme`、`tags` 与可选 `comment`；实体 `displayName` 使用全链唯一的 Image entity name schema，即上游 key 的 100 字、非空、无首尾空白约束与 `.dymod` 的 NFC/LF canonical text 约束的交集。theme 和每个 tag 直接共用上游 Image name 约束，comment 共用 500 字约束，tags 必须唯一。Draft 只额外允许尚未完成的空名称/theme/tag/comment 与空 `assetId`，不能保存另一套宽松元数据。资源选择器显示虚拟路径，作者界面不显示 private URL、public URL 或 SHA-256。未被任一实体、README 或 CSS 使用的资源不进入 release，并在提交页面提示。发布编译器是唯一 source Image 到上游 exact Image URL 的解析边界。

### 6.2 README 与 CSS 使用 package 虚拟路径

图片虚拟路径统一存成不带开头 `./` 的 package-root POSIX 路径，例如 `assets/snow.webp`。作者内容使用标准相对路径语义：

```markdown
<!-- README.md 位于 package 根目录 -->
![](./assets/snow.webp)
```

```css
/* assets/theme.css 与 snow.webp 位于同一虚拟目录 */
background-image: url("./snow.webp");
```

两处引用都解析到规范路径 `assets/snow.webp`，再命中同一 `assetId`。路径解析固定遵守引用文件所在目录，禁止绝对路径、反斜杠、空段、`.`/`..` 逃出 package 根、URL scheme、query、fragment 和跨 package 引用。资源选择器负责插入正确相对路径并提供补全；作者不粘贴 private/public Blob URL，也不直接填写 `assetId`。

发布构建顺序固定为：

1. 冻结 README、全部 CSS、`virtualPath -> assetId -> blobId` 映射，以及每项资源经过服务端验证的 `inherited_release | draft_private` 来源。
2. 从当前环境的基线 release public 对象或 private draft 对象读取并重新验证规范字节，把全部实际使用图片写入新 release 自己的确定 pathname，并冻结返回的 public URL。
3. 使用 `remark` 与 `remark-gfm` 解析 README Markdown AST，只处理 link/image 节点中的 package 相对资源路径，再序列化确定性的最终 Markdown。
4. 使用 `postcss` 解析完整 CSS，使用 `postcss-value-parser` 遍历 declaration value 与 `url(...)` 节点。
5. 根据引用文件路径解析规范虚拟路径，只把命中冻结映射的本 package 图片引用替换为对应 public URL。
6. README 普通外部超链接继续按安全 Markdown 规则处理；README 外部图片、CSS 第三方 URL、`data:`、`javascript:`、悬空相对引用和 `@import` 全部拒绝。
7. 确认 README/CSS 中没有未解析的图片虚拟路径，再执行 NFC/LF 规范化、哈希、归档和签名。

禁止用正则表达式或字符串替换实现 Markdown/CSS URL 识别和重写。重试同一次发布时必须复用已冻结的 release asset mapping 与 URL，并使用锁定版本和固定配置的 AST serializer，保证生成结果稳定。

### 6.3 V1 不提供图片裁剪

图片区域只负责上传、查看规范化结果、替换文件、删除资源以及把资源选择到 Worldbook/Character、README 或 CSS；实体条目中的共享编辑器另外维护 Image 的 theme/tags/comment 与顺序。新上传/替换资源的预览必须展示服务端规范化的最终 private WebP（Cloudflare provider 经 Images binding，历史 Vercel provider 使用 sharp）；继承资源展示 `baseReleaseId` 已冻结的同一规范 public WebP。两者都显示服务端记录的尺寸和字节数，不能用浏览器读取的原始文件预览冒充实际保存结果。

V1 不提供裁剪、手动旋转、滤镜、调色或其它图片编辑，也不保存 crop rectangle、变换矩阵或派生编辑参数。服务端固定执行自动方向校正、限制尺寸、静态 WebP 编码和元数据移除；作者需要其它构图时先在外部处理后重新上传。source bytes 只在当前 3 分钟 upload invocation 内存中存在，不能作为可恢复编辑源。

删除资源不因存在引用而被阻止。删除 mutation 使用当前 draft `expectedRevision`，在同一次原子保存中删除资源映射并清空全部当前引用：所有 Worldbook/Character Image 行保留 theme/tags/comment 但把 `assetId` 设为 `null`，README link/image destination 和 CSS `url(...)` 通过同一 AST 解析器改为空引用。清空后草稿仍可保存，但即时提示和完整校验必须精确标出这些待修复位置；存在空引用时不能提交。禁止用字符串搜索清引用，也不能顺带删除整段 Markdown、CSS declaration 或其它作者文本。

## 7. 版本差异

“版本与提交”页面必须展示当前草稿相对该 package 上一正式 release 的差异。管理员审核页面使用完全相同的服务端差异结果。

差异至少覆盖：

- 展示名称、简介等 package release 信息。
- dependencies 与 conflicts。
- 新增、删除和重新排序的条目。
- Worldbook、Regex 与 Character 的字段变化。
- 图片资源按 `assetId` 匹配后的新增、删除、路径改名和内容替换；同一次版本变化可以同时包含改名与替换。
- README 与 CSS 文本。

首次发布没有旧 release，界面明确标记“首次发布”并展示完整内容。差异必须在服务端基于不可变基线生成，作者端与管理员端不能分别实现两套算法。

服务端内部差异仍可以包含计算所需的完整 before/after 值，但浏览器 transport 只能返回有界 summary、变化类型、稳定实体 ID、JSON Pointer、移动状态和文本增删行数等元数据；不能返回完整条目正文、README/CSS diff body、Blob 身份或内部 hash。作者或审核员需要核对正文时，必须进入与同一 draft/submission 绑定的单项分区读取。

实现固定使用成熟依赖：

- [`jsondiffpatch`](https://github.com/benjamine/jsondiffpatch) 负责结构化对象和数组差异，并通过稳定 `entryId`、`assetId` 配置 `objectHash` 和移动检测。
- [`diff`](https://github.com/kpdecker/jsdiff) 负责 README、CSS 和其它长文本的行级或词级差异。

业务代码只负责建立适合阅读的领域投影、调用依赖并把结果映射回稳定实体；禁止手写 LCS、Myers、JSON tree diff 或文本 diff 算法。

## 8. 人工审核反馈

管理员驳回一个 submission 时必须填写整版驳回原因，并可以附加多条精确问题。每条问题可以定位到：

- 基本信息或依赖/冲突区域。
- 一个稳定 `entryId` 及其具体字段路径。
- 一个 `assetId`。
- README。
- CSS 文件及行位置。

驳回后，作者基于该 submission 创建新草稿时，编辑器在对应区域或字段旁显示这些问题。定位结构与完整校验系统共用 package、文件、`entryId`、`assetId`、JSON Pointer/文本位置等表达，但来源明确标记为人工审核。

V1 不增加评论回复、讨论串、@提醒或单条问题“已解决”工作流。精确反馈只是审核决定的一部分，不演变成协作评论系统。

审核首屏只传 submission summary、内容计数、校验/diff/resolution summary、当前决定和有界 locator 选项；冻结正文、完整 findings 和完整人工反馈按区段分页读取。README、条目 JSON 与 CSS 页面只渲染 UTF-8 安全、明确标记“已截断”的有界预览；完整 README 通过 reviewer-only `text/markdown` 原文响应读取，完整条目通过 reviewer-only JSON 响应读取，完整 CSS 通过 reviewer-only inert text 响应读取。三个原文入口都必须重新绑定 exact submission 和当前审核权限，使用 `no-store`、`nosniff`、安全 `Content-Disposition`、正确 UTF-8 `Content-Length` 和等价 HEAD，全文不能先进入 React tree 或 client props 再截断。

审核图片入口先由服务端解析 submission 中冻结的来源，在不超过 8 MiB 的单一有界 buffer 中完整检查 source identity、长度、媒体类型和 SHA-256；只有验证完成后才从同一 buffer 构造分块 `ReadableStream`。禁止一边向审核者发送一边在 EOF 才比较 hash，也禁止 service/handler 再复制一份完整图片。

### 8.1 审批结果与发布任务分离

审核批准是针对不可变 submission 的持久化决定，发布构建是其后的独立技术任务。Neon 分别保存不可变 ApprovalDecision 和绑定同一 `submissionId + snapshotHash + packageId + version` 的 ReleasePublication；后者使用 `pending | running | failed | succeeded` 状态并保存每次尝试的审计结果。Redis、请求进程内状态或某次 HTTP 响应都不能成为发布任务的事实源。

V1 使用 [Cloudflare Workflows](https://developers.cloudflare.com/workflows/)（历史 Vercel build 经 Workflow SDK 对等实现）执行审核通过后的 ReleasePublication，不把整段 Blob 复制、归档与签名工作绑在审核 HTTP 请求里，也不自建 worker、任务队列或重试器。审核请求必须先在 Neon 事务中保存 ApprovalDecision 和 `pending` ReleasePublication，提交成功后再以唯一的 `releasePublicationId` 调用 Workflow `start()` 并立即返回；返回的 `workflowRunId` 回写到对应发布尝试。若 Workflow 启动本身失败，ReleasePublication 保持 `pending`，由同一幂等重试入口再次启动，不撤销审批。

Workflow 只负责执行，不取代领域记录：ApprovalDecision、ReleasePublication、尝试历史、PackageRelease 和审计继续以 Neon 为事实源，Workflow 运行记录只是运维诊断来源。首个持久化步骤必须使用 Neon 条件更新取得该 ReleasePublication 的执行权；重复启动、步骤自动重试或人工重试都不得创建第二个 PackageRelease、覆盖不同字节的对象或重复推进领域状态。

任何正式 public/private Blob 写入前，Workflow 必须先在 Neon 持久化该 ReleasePublication 的完整目标对象清单，至少包含不可复用的 `packageRecordId` 存储前缀、环境/Store、pathname、对象类型及已知的预期哈希和字节数。每个对象再从 `planned` 推进为 `written`、`verified`；进程在写入前后崩溃时，重试仍能根据同一清单验证并接续。正式 release 最终事务成功后这些对象成为 PackageRelease 的永久对象；此前都属于可清理的发布中间结果。

Workflow 的步骤输入和输出只允许携带 `releasePublicationId`、数据库主键、哈希及其它小型元数据。README、CSS、归档和图片字节必须由步骤按冻结来源直接读取 Neon/Blob，不能经过 Workflow 事件载荷传递；这同时避免图片大小超过 Workflow 单步 payload 限制。人工审批已经在 Workflow 启动前完成，V1 不使用 Workflow hook 表达人审。

Workflow 所有持久化步骤输入、步骤输出、失败记录与最终结果都使用带 `schemaVersion` 的当前 Zod envelope。writer 与 reader 只接受当前版本；同版本 envelope/data 或 step-outcome 根的 additive 字段在读取时由当前 Schema 剥离，步骤身份和值绑定、failure 等嵌套结构仍严格校验；历史、损坏和未知未来版本都失败关闭。

Blob 读取/写入、README/CSS 编译、归档、签名或数据库最终确认发生技术失败时：

- ApprovalDecision 保持 approved，不回退到待审，也不伪装成 rejection。
- submission 继续不可变，作者不能为修复平台故障重新编辑或重新提交。
- 新 PackageRelease 不对外可见，公开目录继续使用此前的最新正式 release；首次发布失败时 package 仍不进入公开目录。
- 有当前审核权限的操作者可以对同一 ReleasePublication 发起幂等重试；MOD 适用 moderator/admin，DLC 只适用 admin。

每次重试必须复用已冻结版本号、source binding、asset mapping、目标 Store/pathname、serializer 配置和签名输入。前次尝试留下的正式 public/private 对象如果哈希、长度和预期身份完全一致则直接复用；不一致时失败并停止，禁止覆盖。只有全部正式图片与 artifact 已验证后，服务端才在最终数据库事务中创建可见 PackageRelease、把 ReleasePublication 标记为 `succeeded` 并结束该 package 的未完成工作流。数据库最终事务失败但 Blob 已写入时，下一次重试按同样规则接续，不要求重新审核。

Blob pathname 的 package 段使用内部 `packageRecordId`，不使用删除后可能重新出现的公开 `mod:${publisherId}.${slug}`。该 UUID 会出现在正式图片 URL、当前 V1 public artifact URL 和 Patch 1 的短期 private artifact capability 中，但不是作者身份、package 对外 ID 或鉴权凭证。首发失败后硬删除时，独立 cleanup 记录保留关联 `workflowRunId` 与规划对象；清理执行必须等待发布运行终止，再按清单删除并确认对象不存在。已经进入正式 PackageRelease 的 public/private 对象永不走这条清理路径。

## 9. 手机创作

V1 不把创作功能限制为桌面端。手机端与桌面端拥有相同领域能力，但使用单层布局：

- 区域导航、条目列表和单条编辑分别占据当前页面层级。
- 所有拖拽排序同时提供明确的上移/下移操作，拖拽不是唯一输入方式。
- README、CSS、Regex 等长文本支持移动端全屏编辑。
- 审核反馈、版本差异和提交检查在移动端完整可用。

桌面与手机共享同一表单 Schema、mutation、草稿状态和提交规则，不能维护两套业务流程。

## 10. 依赖实现边界

以下能力必须使用 owning workspace 的显式直接依赖，不允许手写替代：

- `semver`：版本与范围解析。
- `@dagrejs/graphlib`：依赖图、循环检测和拓扑排序。
- `jsondiffpatch`：结构化版本差异。
- `diff`：文本差异。
- `@dnd-kit`：条目排序的 pointer、touch 与 keyboard 输入。
- `postcss` 与 `postcss-value-parser`：CSS AST、URL 识别和资源替换。
- [`remark`](https://github.com/remarkjs/remark) 与 [`remark-gfm`](https://github.com/remarkjs/remark-gfm)：README Markdown/GFM AST、相对资源识别和确定性序列化。
- `sharp`（历史 Vercel provider）：图片解码、规范化和元数据移除；Cloudflare 线经 Images binding 对等实现。
- `workflow`（历史 Vercel build）：审核后 ReleasePublication 的持久化步骤执行、自动重试和运行追踪；领域状态仍由 Neon 维护。Cloudflare 线经 Cloudflare Workflows binding 对等实现。
- Zod：草稿、submission 与 release 的版本化结构验证。

这些库只承担通用算法。package ownership、目标可见性、审核权限、`daoyuan.core` 根可达性、release 不可变性和资源归属仍由 Workshop 领域层解释和约束。

## 11. 确认状态

本文记录的创建流程、只从最新正式 release 派生下一版本的草稿血缘、正式图片的零复制继承与 private 配额边界、作者 Dashboard、未发布 package 删除边界、自动保存并发规则、草稿与提交校验体验、不可变校验快照与完整校验框架、工作台结构、条目编辑方式、字段分层、V1 历史条目边界、依赖选择、`assetId` 跨版本身份、可改名 package 虚拟路径、资源内容覆盖、README/CSS AST 编译、资源删除后的引用清空、图片编辑边界、版本差异、审核反馈、审批后发布失败的幂等重试、Cloudflare Workflows 发布执行边界、不可复用 Blob package 命名空间、首发残留清理和移动端能力已经确认。

创作器专项设计访谈已经结束，本文与上位架构、`.dymod` 格式及 CardComponent 文档共同作为 V1 实现事实源。实现可以继续细化不改变既有契约的控件布局、文案和组件拆分；若出现新的产品、领域、数据、安全或发布边界，必须先补充设计决策，不能在代码中静默扩张范围。本文状态只表示架构已经确认，不表示功能已经实现。
