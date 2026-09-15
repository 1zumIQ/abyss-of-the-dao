结论（2026-07-28 整改收口）：原审查清单中的 P0、P1、P2 已全部
`Closed`，Workshop 已完成本地全门禁、Preview/Production 验收阶段各单次部署、
两环境 PostgreSQL 17 fresh rebuild、Registry history adoption、catalog parity
和 Production readiness 验收。GitHub 自动 Quality 按用户决定保持停用，
由 Husky `pre-push` 的 `pnpm verify:local` 替代；三 zone Git 自动部署仍只允许
`dev`，`main` 保持关闭，避免无意重复产生 Vercel 构建成本。

原始结论（2026-07-27）：以当时发布门禁口径看，Workshop 不应进入生产。
当时存在 1 个确定性迁移阻断，且性能、数据库热路径、发布流水线和关键审核体验
中有多项 P1。

审查基于当前提交 `95e73f91`；全程只读，工作区保持干净。

> 历史快照说明（2026-09-15）：文中绝对源码路径指向 2026-08-13 数据库 rebaseline
> 之前的 checkout，部分被引用的文件与 migration 已在后续迁移中删除或移动；整改
> 结论以本节收口映射表与
> [`../architecture/workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
> 为准。

## 2026-07-28 整改结果

本节是下方历史审查发现的状态映射；实现契约、精确命令与完整证据由
[`workshop-quality-hardening.md`](../architecture/workshop-quality-hardening.md)
继续拥有。`Closed` 表示问题已经修复，或被具有更强 invariant 与可复验证据的
方案取代；没有剩余 P0/P1/P2。

| 原审查项 | 状态 | 实现与证据 |
| --- | --- | --- |
| P0-1 非空旧库迁移失败 | Closed | 当前关系 baseline + integrity pair 取代故障 lineage；official PostgreSQL 17.10 fresh/current/combined、真实双连接竞争与两套远端 fresh rebuild 均通过（REL-001，E-DB-001～003，E-REMOTE-001～002） |
| P1-1 Production 部署门禁冲突 | Closed | 三 zone 使用 `"**": false`、`dev: true`、`main: false`；真实 minimatch owning test 覆盖含 `/` 分支。门禁修复后的 PR push 与 main merge 均未自动构建；验收阶段 Preview/Production 各仅执行一次获准的实际 Workshop build（REL-002，E-REL-001，E-REMOTE-001～002） |
| P1-2 公开首屏 JS 超重 | Closed | server/client leaf boundary 与 route CSS ownership；root gzip 784,480 → 154,482（-80.31%），public high-water gzip 885,273 → 466,771（-47.27%），自动预算通过（WEB-001，E-WEB-001） |
| P1-3 普通目录 eager Preview Worker | Closed | 公开页只建立轻量 RegistrySession；PreviewSession、nested resolver Worker、WASM、Tavern 与 closure 首次真实预览动作才创建（WEB-002，E-WEB-001、E-PRE-001） |
| P1-4 server barrel 污染 Functions | Closed | focused leaf/runtime entry 与 trace owner gate；`healthz` 24.39 → 1.77 MiB，超过 20 MiB 的 trace 从 76/95 降至 2/124（DATA-001、ARC-005，E-TRACE-001） |
| P1-5 Registry 重复完整读取验真 | Closed | verified immutable LRU、descriptor/hash singleflight、失败 identity eviction、readiness uncached bypass 与 body deadline（DATA-002、PUB-004，E-REG-001、E-REMOTE-001～002） |
| P1-6 身份读取锁行写库 | Closed | actor GET 改为无锁纯读；profile mutation 与节流 `lastSeen` CAS 分离，真实并发和查询形状测试阻止写放大（DATA-003，E-DATA-001） |
| P1-7 review/relation/autosave 热路径 | Closed | 有界 review projection、目标 package 查询、Draft immutable base + owning slices；8 MiB split write WAL 仅 1,872 bytes，约减少 9,088×（DATA-004～006，E-DATA-001、E-DATA-006） |
| P1-8 publication 重放、lease、cleanup、drift | Closed | per-object durable step、bounded chunk、lease/heartbeat/fenced takeover、remaining-time claim 与显式 CardManifest drift 阻断；100 资产尾部重放约 1,600 → 16 MiB（PUB-001～003，E-PUB-001） |
| P1-9 过时 WASM solve 不可取消 | Closed | nested resolver Worker 可按 epoch 终止、合并未开始 intent 并重建，最新结果不再等待过时同步 solve（PRE-001，E-PRE-001） |
| P1-10 Tavern 巨型 clone/OOM | Closed | V4 发送方先做 16 MiB canonical ingress 总预算，transferable 单次传输与接收方一次 bounded decode（PRE-002，E-PRE-001） |
| P1-11 审核表单、完整 diff、确认缺口 | Closed | submission 常驻表单、有界 before/after/deleted diff 与目标化高风险确认覆盖 approve/reject/retry/self-action（UX-001～002、UX-009，E-UX-001） |
| P1-12 mutation 成功被 refresh 失败误报 | Closed | command outcome 与 projection refresh 分态；成功后 refresh 失败不复用幂等 ID，也不诱导重复 mutation（UX-003，E-UX-001） |
| P1-13 session refresh remount 私有工作区 | Closed | 同 principal refresh 只轮换 cache scope；principal/scope 变化才隔离用户树（UX-004，E-UX-001） |
| P1-14 soft-404/redirect/loading HTTP 语义 | Closed | 移除 root streamed loading；fresh `next start` 验证真实 404 与 307 + `Location`，无 meta refresh（UX-008，E-HTTP-001） |
| P1-15 移动端、焦点、按钮与错误反馈 | Closed | 可访问名称、overlay focus restore、共享 button、原位失败状态、320/360 无溢出与 44px 触控预算均通过（UX-005～007、UX-011～015，E-A11Y-001、E-UX-001） |
| P2-1 validation 配额/retention/并发 | Closed | DB-backed account/global admission、snapshot/run 字节/数量/时间 retention 与 durable validation Workflow（DATA-008、DATA-010，E-DATA-001、E-DB-003） |
| P2-2 40MP 图片并发与内存 | Closed | global=2/account=1 permit、共享 45s deadline、顺序 main/LQIP；peak RSS 796 → 613 MiB（-23%），预算 704 MiB/15s（DATA-009，E-DATA-001） |
| P2-3 Registry 响应体无 deadline | Closed | headers + body 统一 30s deadline，并在 timeout/failure/finally 取消 reader（PUB-004，E-REG-001） |
| P2-4 SWR/error schema evolution | Closed | strict current codec、显式历史迁移、未知未来版本 fail closed（ARC-001，E-ARC-001） |
| P2-5 SCC 与重复策略事实源 | Closed | module Tarjan SCC 输出 `[]`；authorization、last-admin、Markdown policy 各归 owning module（ARC-002～003，E-ARC-001） |
| P2-6 超大文件拆分 | Closed | 保留 facade，拆 pure state/records/requests/snapshots/lifecycle coordinator，并以结构 baseline 防回归（ARC-006，E-ARC-001） |
| P2-7 nested main/no-JS/reduced-motion/forced-colors/对比/触控 | Closed | 单一 main + skip link、SSR filter、APG 键盘、forced-colors/reduced-motion、320/360 与 44px 行为门禁（UX-011～012，E-A11Y-001） |
| P2-8 API owning/readiness tests | Closed | route inventory 要求每个 adapter 有 contract test；三个 readiness composition 有成功/失败/无 I/O gate owning tests，并在两套远端环境完成 runtime 验收（TEST-003～005，E-ARC-001、E-REMOTE-001～002） |
| Navigation Playwright 漂移 | Closed | fixture 改为真实应用内 ConfirmDialog，5/5 覆盖 cancel/reload/state/focus（REL-004，E-NAV-001） |
| WASM/CI/build/budget 门禁缺失 | Closed | deterministic WASM rebuild/diff、DB/PG17、Navigation、fresh build、bundle/trace、HTTP 和浏览器均进入 `verify:local` + Husky pre-push；GitHub CI 按用户决定停用（TEST-001～002、TEST-006，E-CI-001、E-ALL-001） |
| Production operator env 被本地 Preview `.env.local` 覆盖 | Closed | 专用 isolated runner 只复制 `.vercel/project.json` 到临时目录，父环境 allowlist 拒绝应用/Provider 变量与 token/key，远端 env 注入完成后才从 Workshop root 执行 pnpm script，并始终清理；真实 Production preflight 命中正确 provider（E-ENV-001） |

## P0：确定性发布阻断

1. **非空旧库迁移必然失败。**

   [20260725214403_broken_sister_grimm.sql](/Users/anq/Documents/other/daoyuan/apps/workshop/drizzle/20260725214403_broken_sister_grimm.sql:6) 直接给两个既有表增加无默认值的 `text NOT NULL` 列。只要 `workshop_private_image_objects` 或 `workshop_package_release_assets` 有历史记录，PostgreSQL 就会拒绝迁移并回滚整批。

   现有升级测试在迁移后才插入对象，未覆盖真实旧库：[migration-upgrade.integration.test.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/platform/database/schema/migration-upgrade.integration.test.ts:1192)。

   必须改成 nullable → 回填 → 验证 → `SET NOT NULL`，并补两张旧表均非空的升级测试。

## P1：发布前必须处理

1. **生产部署门禁与仓库事实源冲突。**

   [vercel.json](/Users/anq/Documents/other/daoyuan/apps/workshop/vercel.json:21) 已启用 `main: true`，但架构仍要求批准前禁用 Production 自动部署：[project-structure.md](/Users/anq/Documents/other/daoyuan/docs/architecture/project-structure.md:510)。除非存在仓库外且可核验的上线批准，否则这是第二个发布阻断。

2. **公开首屏 JS 严重超重。**

   `/workshop` 生产首载约 **3.47 MB raw / 1.02 MB gzip**；根 Workshop layout 自身约 **784 KB gzip**。根因是 [layout.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/app/workshop/layout.tsx:4) 经 `'use client'` 聚合 barrel 拉入完整编辑器、CodeMirror、本地预览和图组件：[authoring/ui/index.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/authoring/ui/index.ts:1)。

   应改为 leaf imports，拆分 server-safe/client 入口，并设置 route bundle budget。

3. **普通目录访问也立即启动完整 Preview Worker。**

   Consumer layout 全局挂载 Provider：[layout.tsx](</Users/anq/Documents/other/daoyuan/apps/workshop/src/app/workshop/(consumer)/layout.tsx:3>)；启动时立即加载并验证 Registry、创建约 **289 KB gzip** 的 Worker：[workshop-preview-session.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/local-preview/client/workshop-preview-session.ts:1234)。首次求解还需约 **119 KB gzip** WASM。

   Registry 查询与求解 runtime 应解耦，Worker/WASM 延迟到用户首次使用本地预览。

4. **Server barrel 使大部分 Functions 携带无关重依赖。**

   95 个 route function 中，76 个 trace 超过 20 MiB；`healthz` 达 **24.39 MiB**，并包含 Sharp/libvips 和 Workflow。链路从 [healthz/route.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/app/workshop/api/healthz/route.ts:3) 经 readiness 和 [registry/server/index.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/server/index.ts:3) 扩散。

   应拆 config、public-read、image、workflow 等 leaf runtime；healthz 不应包含 Sharp/Workflow。

5. **匿名 Registry 流量被放大为完整私有快照读取与验真。**

   每次请求都会读取 `current.json`、验签 descriptor、拉取并哈希、Zod 解析最多 16 MiB Index：[materialized-runtime.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/server/materialized-runtime.ts:193)、[materialized-registry-reader.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/server/materialized-registry-reader.ts:141)。12 条公开 GET 又全部 dynamic/no-store。

   应按 descriptor/index SHA 建立已验证快照的跨请求 singleflight/LRU 或 Runtime Cache；只缓存完成验签的不可变对象。

6. **身份读取路径实际锁行并写数据库。**

   常用 `readActor` 会对 profile `FOR UPDATE`，无条件更新 `last_seen_at/updated_at`，并把锁持有到业务 callback 完成：[drizzle-profile-persistence.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/identity/server/drizzle-profile-persistence.ts:196)。

   结果是认证 GET≈profile UPDATE，同账号并行 SWR/多标签被串行化，并持续制造 WAL。纯读应走只读事务，`lastSeenAt` 做时间窗节流。

7. **多个数据热路径随全站规模或整份 JSONB 增长。**

   - 审核队列一页最坏读取、哈希并解析约 **800 MiB JSON**，只为得到展示名称：[drizzle-persistence.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/server/drizzle-persistence.ts:679)。
   - 保存几个依赖却扫描全站 release；超过 10,000 条后所有非空关系确定性失败：[registry-relation-catalog.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/authoring/server/registry-relation-catalog.ts:18)。
   - 900ms 自动保存会读取、哈希并重写整份、最高约 8 MiB 的 JSONB：[use-autosave.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/authoring/ui/state/use-autosave.ts:7)、[drizzle-draft-write.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/authoring/server/drizzle-draft-write.ts:275)。

8. **发布流水线存在重复成本和超时设计冲突。**

   - 最多 100 个资产集中在一个可重试 step；第 100 个失败会从第一个重新读取，极端约重放 800 MiB：[steps.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/server/publication/workflow/steps.ts:229)。
   - Cleanup 一批最坏耗时 `ceil(102/2) × 45s = 2295s`，远超路由 300s；5 分钟 lease 又没有 heartbeat：[cleanup-service.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/server/publication/server/cleanup-service.ts:51)。
   - Registry 非空后 CardManifest drift 被设计性阻断，同时继续续签旧目录：[maintenance.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/server/publication/maintenance.ts:255)。

9. **过时求解不能真正取消。**

   新操作只拒绝旧 Promise，没有取消同步 WASM；Worker 执行期间也无法处理新 revision：[workshop-preview-session.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/local-preview/client/workshop-preview-session.ts:1313)、[runtime.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/local-preview/worker/runtime.ts:2434)。连续 N 次操作可能让最新结果等待接近 `N×5s`。

10. **合法 Tavern 输入可在限额检查前制造多份巨型克隆。**

    协议仅限制单字段和条目数，没有 snapshot 总字节上限：[workshop-tavern.ts](/Users/anq/Documents/other/daoyuan/packages/catalog/src/embed/protocol/workshop-tavern.ts:14)。Bridge、Provider、Worker 协议多次克隆后才检查 16 MiB；33 条 512 KiB worldbook 已可触发显著内存尖峰，移动端存在 OOM 风险。

11. **审核流程存在决策正确性缺口。**

    - 切换首次加载的正文区段会卸载表单，清空未提交的驳回原因和反馈：[decision-form.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/ui/client/decision-form.tsx:43)、[ReviewSubmissionData.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/ui/data/ReviewSubmissionData.tsx:92)。
    - 审核人只看到五个差异计数，无法看到具体 before/after/deleted，尽管已有完整 diff 组件：[ReviewDiffSummary.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/ui/display/ReviewDiffSummary.tsx:22)。
    - 批准、驳回、发布重试是不可逆操作，却无目标摘要和二次确认：[decision-form.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/ui/client/decision-form.tsx:146)。

12. **成功 mutation 会被随后刷新失败误报成操作失败。**

    POST 与 SWR `mutate()` 放在同一个 `try/catch`：[decision-form.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/ui/client/decision-form.tsx:73)、[publication-retry.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/review/ui/client/publication-retry.tsx:46)。写入已成功但 GET 失败时，用户会被诱导重试；发布重试还可能产生第二个 attempt。

13. **认证刷新会卸载整个私有工作区。**

    [WorkshopDataScopeBridge.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/shell/ui/WorkshopDataScopeBridge.tsx:25) 用每次递增的 session revision 作为整个私有子树的 React `key`。同账号刷新也会清空输入、弹窗、焦点和滚动状态。

14. **公开路由存在真实 HTTP 语义错误。**

    全局 [loading.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/app/workshop/loading.tsx:1) 在 `notFound()` 前提交流式响应。实测不存在的 package、release、publisher 和非法筛选均返回 **HTTP 200 soft-404**。兼容重定向也退化为 `200 + meta refresh`，没有 `Location`。

15. **移动端和公开详情存在直接可用性/无障碍故障。**

    - 320/360px 底栏五个链接全部没有可访问名称：[mobile-shell.css](/Users/anq/Documents/other/daoyuan/packages/ui/src/styles/mobile-shell.css:347)、[mobile-shell.tsx](/Users/anq/Documents/other/daoyuan/packages/ui/src/components/mobile-shell.tsx:695)。
    - 搜索、筛选和账户弹窗关闭后焦点落到 `BODY`。
    - 公开详情八处使用不存在的 `.c-btn*`，真实原语是 `.c-button`：[ConsumerReleaseDocument.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/ui/client/ConsumerReleaseDocument.tsx:47)、[primitives.css](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/shell/ui/primitives.css:513)。
    - 包加入/锁定/移除忽略 `Promise<boolean>` 的失败结果，错误可能藏在折叠面板中：[PackageIntentActions.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/registry/ui/client/PackageIntentActions.tsx:58)。

## P2：重要结构债务

- Validation 可通过反复微调近 8 MiB 草稿无限生成完整快照和同步计算，缺少累计配额、retention、rate/concurrency gate。
- 40MP 图片标准化同时运行主图与 LQIP Sharp pipeline，只有字节配额，没有用户级和全局并发控制。
- Registry Blob fetch 缺少响应体 deadline；只限制拿到响应头的时间。
- 通用 SWR 错误 envelope 不要求 `schemaVersion`，未来版本会 fail-open：[http.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/client-data/ui/http.ts:5)。
- 业务模块聚合后形成横跨 12 个模块的 SCC；权限、最后管理员、Markdown 外链策略均有重复事实源。
- `runtime.ts` 2442 行、publication persistence 2827/3089 行；建议保留 facade，按纯 reducer、I/O coordinator、生命周期三个边界做小范围拆分。
- 嵌套 `<main>`、无 skip link、移动无 JS 筛选不可用、reduced-motion 不完整、关键小字对比不足、触控目标偏小。
- 91 个 API route 中 20 个没有直接接线测试；readiness 生产组合完全无 owning tests。

## 验证结果

通过：

- TypeScript、ESLint
- 368 个 Vitest 文件、2886 个测试
- 7 个 Workflow 测试
- Next.js 生产构建
- 模块边界检查
- Resolver Rust 测试
- `db:check`
- 公开桌面/390px 移动浏览器检查；无控制台错误

失败：

- Navigation Playwright：4/5 通过，409 conflict 用例超时；单独复跑仍稳定失败。测试仍等待原生 `page.dialog`：[navigation.spec.ts](/Users/anq/Documents/other/daoyuan/apps/workshop/tooling/browser-fixtures/navigation/navigation.spec.ts:213)，实现已经改为应用内 `ConfirmDialog`：[draft-editor-provider.tsx](/Users/anq/Documents/other/daoyuan/apps/workshop/src/modules/authoring/ui/state/draft-editor-provider.tsx:451)。这是确定性的测试/实现漂移，当前门禁不能全绿。
- 根 `pnpm check` 不包含 build、Playwright、`db:check` 或 WASM 产物重建漂移验证；仓库也没有远程阻塞 CI。

安全方面，逐路由检查未发现高置信 P0/P1 越权、IDOR、CSRF、SSRF 或生产 gate bypass。模块边界、跨 app 导入和文件级循环检查也保持良好。

整改顺序建议：先修迁移并关闭未经批准的 Production 自动部署；随后拆 client/server barrels、建立已验证 Registry 缓存并修数据库热路径；再处理发布流水线和审核正确性；最后补真实 Next 冒烟、WASM 漂移门禁和性能预算。
