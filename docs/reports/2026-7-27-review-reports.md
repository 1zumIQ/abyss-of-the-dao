结论：以发布门禁口径看，Workshop 当前不应进入生产。存在 1 个确定性迁移阻断，且性能、数据库热路径、发布流水线和关键审核体验中有多项 P1。

审查基于当前提交 `95e73f91`；全程只读，工作区保持干净。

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

整改顺序建议：先修迁移并关闭未经批准的 Production 自动部署；随后拆 client/server barrels、建立已验证 Registry 缓存并修数据库热路径；再处理发布流水线和审核正确性；最后补真实 Next 冒烟、WASM 漂移门禁和性能预算。s