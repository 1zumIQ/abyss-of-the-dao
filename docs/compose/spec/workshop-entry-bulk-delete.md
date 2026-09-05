---
feature: workshop-entry-bulk-delete
status: delivered
updated: 2026-09-06
branch: preview-cf
commits: 60700c4b8d44c420146ed854317be5c726595781..8c592fa933ec84607fb3a581e578a58d5fa354c4
---

# Workshop 草稿条目批量删除

## Report

**What was built** — 草稿条目列表新增批量选择、逐项勾选、全选当前筛选结果及确认删除。
切换搜索或类型筛选清空选择，取消确认保留选择；退出后恢复原有排序与编辑。未打开条目
时列表使用完整宽度，打开或加载条目后根据工作区实际宽度切换主从双列或独立详情。
桌面列表保留 badge 与名称两行层次，手机将两者同行；手机多选工具栏也收为一行，
以删除按钮显示选择数量，并暂时收起创建与导入入口。详情标题不再被操作按钮挤成竖排。
操作栏在长列表中保持可达；键盘选择、焦点返回、加载、返回列表和名称保留均已验证。

集合 DELETE 复用既有授权、事务、revision-CAS、slice 与 quota 写入。单删和批删共用
同一 domain 与 server 实现，一次删除只推进一次 revision，存活条目、图片资源、历史
identity ledger 和已发布版本保持。请求失败、冲突及已提交但回读失败均有明确反馈。
共享 coordinator 修正了成功写入后旧 revision 回读的分类，同时保留人类 UI 与 Agent
原有的失败关闭与重新载入契约。没有新增依赖、状态库、数据库、通用批处理框架或重试机制。

**Verification** —

- PASS 最终实现提交 pre-commit `pnpm check:affected`：36/36 tasks，30 cache hits；
  Workshop 四个 tsconfig typecheck 与 lint 通过，unit 527 files / 4,213 tests，Workflow
  8 files / 9 tests、Cloudflare Workflow 7 files / 36 tests 通过。首次实现提交也通过
  36/36 tasks，verification workspace 10 files / 107 tests。
- PASS 同一提交门禁的 `validate:module-boundaries`：3,540 production sources。
- PASS `pnpm --filter @daoyuan/verification exec vitest run --config vitest.config.ts tests/workshop-public-initial-graph.test.ts`：19 tests，集合 entries route 纳入既有 G4 写入闭包。
- PASS `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/modules/authoring/ui/editor/entries/EntryWorkspace.test.tsx src/modules/authoring/ui/state/draft-mutation-coordinator.test.ts src/modules/authoring/ui/webmcp/workshop-draft-tools.test.ts`：3 files / 96 tests。新批量交互和旧 revision 回读均取得预期 RED 后通过。
- PASS domain、HTTP 和 PGlite 回归已纳入完整 gate：HTTP 验证 4,096 个合法身份的单请求
  与无效输入；真实本地数据库验证混合类型原子删除、一次 revision、tombstone、quota、
  共享图片与身份 ledger 保留，以及缺失身份、陈旧 revision、非作者、冻结时状态不变。
- PASS `node /tmp/daoyuan-entry-bulk-qa/browser-qa.mjs`：320/390/768/1440 宽度的键盘
  勾选、筛选清空、取消焦点与实际请求结果，以及只读、空列表、失败重试、回读失败、
  冲突和慢请求场景；无横向溢出、框架错误、console 错误或外部请求。
- PASS `node /tmp/daoyuan-entry-bulk-qa/long-list-qa.mjs`：390/1440 宽度、57 条目的
  列表末尾仍可直接命中删除按钮并打开确认框。
- PASS `QA_SCENARIOS=stale-reload,reload-failure,conflict,failure node /tmp/daoyuan-entry-bulk-qa/browser-qa.mjs`：修正后的四个浏览器场景，旧 revision 回读明确显示删除完成并禁止继续写入。
- PASS 2026-09-06 布局 amendment：`node /tmp/daoyuan-entry-bulk-qa/polish-proof.mjs`
  在 320/390/768/1024/1280/1440 六宽度证明手机 badge/名称和多选操作栏同行、桌面
  两行、未选条目的全宽列表、标题与按钮不重叠、延迟 GET 加载可见、返回焦点和未创建
  名称保留；无横向溢出、console 错误或外部请求。既有 browser-qa 与 long-list-qa
  全部重验通过，EntryWorkspace 36 tests 通过，最终样式提交的完整 gate 仍为
  36/36 tasks、527 files / 4,213 tests。新增范围的 fresh 独立审查四项通过、无 finding。
- PASS reviewed range `git diff --check`。完整独立审查及增量复审确认规格、正确性、
  一致性、复杂度四项均通过，唯一 P2 已关闭；审查时验证及本地服务均已退出。
- 浏览器使用真实组件、样式、coordinator、HTTP client 和 Zod 解码，Next 适配及 API
  backend 为纯本地 fixture；事务正确性由 PGlite 集成测试另行证明。未执行真实登录/
  RSC/远端数据库 HTTP E2E、完整双平台 Production build、push、合并、部署或远端写入。

**Journey log** —

- 从单条删除的真实 owner 扩展集合命令，并让旧单删入口委托共享实现，避免 N 次请求、
  多次 revision 和重复 persistence。
- 默认 HTTP 小请求预算无法覆盖一次合法批量导入后的全选删除；新命令复用既有条目
  请求预算，并以 4,096-ID HTTP 行为测试证明。
- 长列表实测发现手机吸顶栏被导航遮挡，使用既有 mobile shell 顶部偏移；补全本地
  fixture 的真实主容器后验证按钮命中，未引入硬编码尺寸或新的滚动状态。
- 初审发现写入已成功但旧 revision 回读被当作普通冲突。先复现缺失完成提示，再移除
  coordinator 回读 catch 中错误的特殊重抛，复用既有 committed/reloadFailed 语义；
  UI 与 Agent 两个公开行为的回归、完整门禁及独立复审均通过。
- 移动多选反馈要求桌面继续两行、手机同行；结合截图与真实几何确认，空白和标题挤压
  来自过早按视口展开双列。由工作区容器决定主从布局，复用既有状态压缩移动操作栏，
  没有增加 JS 尺寸监听或布局状态。

## [S1] Problem

草稿作者清理多个世界书、角色或 Regex 条目时，需要反复打开条目并逐个确认删除。
条目列表已有搜索、类型筛选和排序，但缺少范围清楚、可键盘操作的批量删除入口。

## [S2] Design

### [S2.1] 选择与确认

- 条目列表提供「批量选择」。进入前保存当前条目并返回列表；批量模式用复选框替换
  排序操作，保留条目名称和类型。使用既有 Checkbox、Button、确认弹窗和语义样式。
- 可逐项勾选、全选/取消全选当前筛选结果，展示已选数量；搜索或类型筛选变化清空
  选择。实际删除集始终与当前可见列表求交，不包含隐藏或已移除的条目。
- 没有选择时禁用删除。确认弹窗展示删除数量，说明仅影响当前草稿且无法撤销；取消
  确认保留选择，退出批量模式清空选择并恢复普通排序/编辑。关闭弹窗恢复合理焦点。
- 执行时禁用选择、筛选、创建、导入和排序，防止删除集变化或未保存排序与回读竞争。
  只读/冻结、冲突阻塞或条目列表不可信时禁止发起批量删除。
- 成功后退出批量模式、更新列表并播报删除数量；请求失败保留选择并提供可见错误。
  已提交但列表刷新失败时明确提示重新载入并阻止继续编辑，不把它报告成删除失败。
- 保留已有单条删除、搜索、排序、导入、深链、焦点和自动保存行为。桌面及窄屏可用，
  控件自然换行，无横向溢出。
- 列表在未打开条目时占满工作区；打开或正在读取条目时，根据工作区实际宽度切换
  主从双列或单独详情。窄桌面与手机均可返回列表，避免空详情占位和双列挤压正文。
- 桌面列表保留 badge 与名称两行层次；移动端普通/多选列表将 badge 与名称放在同一行，
  长名称省略且保留完整可访问名称和 title。排序使用既有图标库，保留拖拽及上下移动。
- 手机多选工具栏把全选、删除与退出保持一行，以删除按钮的数量表达当前选择；冗余
  计数保留为读屏状态，筛选清空规则保持可见。多选期间收起创建与导入入口，退出后
  恢复入口和未创建的名称输入。详情标题与 badge 同行，操作按钮按
  可用空间自然换行，不挤压标题；控件不溢出容器、不重叠。

### [S2.2] 原子写入与兼容性

- 新增 `DELETE /workshop/api/drafts/:draftId/entries`，请求为 Envelope V1
  `data: { expectedRevision, entryIds }`。entryIds 是非空、无重复的有效条目身份数组。
  该方法是新增命令，既有 GET/POST 和单条 DELETE 请求与响应契约保持。请求大小复用
  既有条目命令预算，支持一次导入 4,096 条后的全选删除。
- 前端只发送一次 structural mutation。复用 Draft coordinator 的顺序保存、revision
  采用、权威列表回读和冲突保护，不循环单条 HTTP，不引入额外草稿或持久化选择状态。
- 协调器已接受 mutation 的成功 revision 后，回读的网络错误或旧/无效 revision 均按
  「已提交但需重新载入」处理；原始 mutation 响应的无效 revision 仍失败关闭。人类 UI
  与既有 Agent structural 调用共用该提交边界，不在批量删除界面增加提交状态副本。
- 单条与批量删除复用同一 domain 删除实现。先验证全部条目存在，再一次性删除正文及
  两类 ordering 中的身份；任一身份不存在则整体失败，存活条目的身份和相对顺序不变。
- operation 继续归 authoring section mutations，复用现有授权、事务、revision-CAS、
  slice tombstone、身份差量和 quota 持久化。成功只递增一次 revision；陈旧 revision、
  非作者及冻结草稿沿用既有拒绝行为。
- 不删除共享图片资源、package identity ledger 或历史发布记录，不改数据库/持久化
  格式，不修改旧 reader。新命令由当前 UI 产生、服务器 Zod 从 unknown 解码，无 storage；
  缓存旧页面继续使用原单删接口，新页面遇到旧服务器失败关闭，不降级为部分删除。

### [S2.3] 验证与复杂度

- 先取得选择/确认缺失的失败行为测试，再验证筛选清空、全选混合态、取消、失败保留、
  请求期间锁定、冲突/只读、成功回读失败与键盘焦点。测试真实 coordinator 的可见行为。
- domain/HTTP/真实本地数据库测试分别证明身份校验、单次原子删除、ordering/资源/
  identity 保持、revision-CAS 与失败后数据完整性，避免在每层重复同一断言。
- 运行受影响检查、module boundaries 与 authoring 静态依赖图；本地 fixture 使用真实
  组件、样式、coordinator 和 HTTP client 进行桌面/移动端浏览器验证，远端状态不参与。
- 验证及本地服务全部退出后独立审查规格、正确性、代码库一致性与复杂度。只做必要的
  列表展示拆分，不增加通用批处理框架、状态库、依赖、补偿/重试系统或新的 persistence。

## [S3] Out of Scope

- 不增加批量修改、批量类型转换、跨筛选选择、撤销/回收站或 WebMCP 新命令。
- 不修改资源回收策略、发布/审核流程、数据库历史、共享 UI primitive 和部署配置。
- 不进行真实草稿删除、远端写入、push、合并或部署。

## Tasks

- [x] T1: 在现有写入所有者增加原子删除命令 — acceptance: 单请求单 revision，错误时
  整体拒绝，存活条目、ordering、资源和历史身份保持 (covers: S2.2, S2.3)
- [x] T2: 实现列表批量选择与删除反馈 — acceptance: 选择范围清晰，取消/失败/冻结/
  回读失败安全，复用自动保存与焦点机制 (covers: S2.1, S2.2, S2.3)
- [x] T3: 完成验证与独立复杂度审查 — acceptance: 检查全部有最终结果，桌面/移动端
  有行为和截图证据，审查无阻塞项或不必要复杂度 (covers: S2.3; depends: T1, T2)
- [x] T4: 收敛条目页布局与移动多选密度 — acceptance: 桌面保留两行条目信息，手机
  badge/名称和多选操作栏各自同行；窄桌面详情不被按钮挤压，列表/详情/加载/返回和
  多选行为保持，几何与独立复杂度审查通过 (covers: S2.1, S2.3)
