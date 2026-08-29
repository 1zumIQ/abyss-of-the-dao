---
feature: workshop-database-single-baseline
status: in-progress
updated: 2026-08-29
branch: dev-cf
commits: 7e45ba6984db7df205a5478771c1f9d643c98759..HEAD
---

# Workshop Database Single Baseline

## [S1] Problem and current-only decision

Workshop 尚未发布，但当前本地数据库 lineage 又在 consolidated baseline/integrity 之后追加了两份
`rebaseline` SQL。第三份先把旧图片上传、private object、引用计数和 quota 数据改造成 event-driven
终态；第四份再把已成功发布 Submission 的 private owner 释放、GC handoff 和发布闭包 guard 追加到
历史末尾。这个四步形态把一次尚未公开的设计演进伪装成需要长期保留的部署历史，也让 snapshot、catalog
hash、Worker compatibility tag、迁移测试和远端 operator 都继续承担旧列、旧状态及原地 backfill 语义。

本次把完整 Workshop 首发数据库定义重新收敛为唯一两步 current-only lineage。所有生产者、Drizzle
schema、SQL、snapshot、catalog reference、迁移 runner、部署兼容标识和本地验证同时切换；不保留旧
SQL、旧 snapshot、历史 hash、兼容 reader、alias、双写或能继续旧 journal 的原地升级路径。

## [S2] One final baseline/integrity pair

- journal 只保留固定的 `20260813170247_workshop_database_baseline` 与
  `20260813170249_workshop_database_integrity` 两项；migration 目录只保留对应两份 SQL 和两份连续
  snapshot。第三、第四份 SQL、snapshot 与 tag 全部删除。
- baseline 由当前 Drizzle schema 重新生成，直接创建最终 enum、table、column、key、check、index、FK
  和 view。只有表级 check 在建表时真实依赖的两个 immutable helper function 留在 baseline，且按依赖
  顺序先于表创建；不把普通业务 trigger/function 混入结构 owner。
- integrity 只创建最终版本的 hardened invoker function、trigger 与 deferred cross-row invariant。第三、
  第四份 migration 中最终仍存活的 function/trigger 定义替换旧定义；已被最终设计删除的 reconciliation、
  package-delete quota function/trigger 不再出现。
- baseline 不先创建旧列或旧 enum value 再 `ALTER`/`DROP`，integrity 不执行 legacy data rewrite、临时表、
  staging proof、锁住旧 writer 或迁移期 preflight。新数据库第一次 apply 就得到最终结构和 guard。

## [S3] Final data state and provisioned databases

- fresh apply 的业务数据终态是空的当前 schema：图片 intent 只支持最终状态集和 deadline 字段，private
  object 只支持最终四态，成功 Publication 从第一天起就必须满足零 Submission private reference、唯一精确
  PackageRelease/public object/Registry/ReleaseDocument 闭包。无需也不得保存把旧行改造成该终态的 SQL。
- 已经 provisioned 且记录过旧 baseline hash、第三步或第四步 journal 的 Workshop 数据库，不能通过普通
  `db:migrate` 或最后一步重放进入新 lineage。migration reconciliation 必须失败关闭，并要求固定目标的
  destructive rebaseline：持久写 fence、精确 R2 purge、数据库 reset、fresh apply 两步、journal/catalog
  与 second-apply 验证、兼容 Worker checkpoint、空 Registry rebuild/smoke 后才释放 fence。
- 删除仅服务第三步旧 Raw/GC staging 的 `asset-in-place` operator 分支、control payload 字段、Cloudflare
  retained-inventory helper 与测试。唯一 operator operation 是显式 `--destructive-reset`；`--apply` 仍需
  单独授权且不得因本规格自动执行。purge 前的 upload-grant drain 从持久 fence checkpoint 起按所有旧
  lineage 允许的十分钟最大期限加安全余量等待，不读取任一历史或当前业务表 expiry 列；恢复执行复用同一
  checkpoint，不重新引入 schema compatibility reader。
- 本轮只修改并验证本地代码和生成物，不连接或写入 Preview/Production Neon，不删除 R2，不写 Registry、
  Queue 或 Workflow，不部署、不发布、不 push。远端重建是否执行及其环境顺序是后续独立授权事项。

## [S4] Regenerated contracts and deployment identity

- 两份 snapshot 必须由 Drizzle 从当前 schema 重新生成，`id -> prevId` 连续，第二份完整表达 43 张最终表
  和当前 enum；禁止手改 snapshot 内容或复用四步 lineage 的最后 snapshot。
- consolidation reference 继续固定原 15-entry source provenance，但 target 更新为新两步 SQL hash、journal、
  完整 column/trigger manifest、catalog summary 与逐对象 reviewed source-to-target diff。验证器不得靠旧对象
  计数或旧 hash 误判成功。
- current-lineage、PGlite、PostgreSQL 17 与 rebaseline operator 必须共同证明：首次记录恰好两项、第二次
  apply 为零、所有 function 均 invoker 且固定 search path、constraint/index/trigger 全部有效启用、PGlite
  与 PostgreSQL 17 catalog parity 成立。
- `workshopDatabaseCatalogManifestSha256` 与 runtime-normalized catalog hash 从新两步实际 catalog 重新计算，
  Workshop deployment compatibility tag 只从新 hash 派生。旧 Worker/tag 与新数据库互不兼容，远端 gate
  必须明确阻断。
- migration/catalog tests 断言唯一两步计划和两份 snapshot 的完整闭包；历史 migration backfill 测试随其
  owner 删除，仍存活的 asset/publication guard、GC、quota、creation-intent 行为继续由当前数据库与业务
  integration tests 覆盖，不以删除测试掩盖行为缺陷。

## [S5] Simplicity and ownership boundaries

- 不新增通用 migration squash framework、SQL AST、第二份 catalog generator、兼容 facade 或 runtime flag。
  本次一次性使用既有 Drizzle generator、catalog reader、lineage freezer 与 rebaseline operator。
- 不改变 Authoring、Validation、Review、Publication、Registry、Asset GC 或 quota 的业务 owner；只把其已经
  交付的最终数据库不变量放回唯一 baseline/integrity owner，并删除迁移期专用路径。
- 对历史规格只追加精确的 supersession 说明，不重写其当时的验证证据；稳定数据库架构文档更新为当前两步
  与 destructive-reset-only 事实。
- 独立审查必须分别确认 spec compliance、correctness/security/data integrity、codebase consistency/test
  gaps，以及删除历史分支后剩余复杂度是否必要；不得以测试通过代替审查，不得保留未解决 critical finding。

## [S6] Verification and operational boundary

- 聚焦验证至少覆盖 migration contract/catalog、fresh PGlite database、creation intent hard-delete、成功发布
  private owner release、deferred success invariant、Asset 最终 state/guard、rebaseline control/argument/gate。
- 运行 `db:check`、`db:verify-rebaseline`、`db:verify-current-lineage` 与 `db:verify:pg17`，再运行 Workshop
  typecheck/lint、module boundaries、根级 `pnpm check`、Cloudflare build 和 `git diff --check`。
- 所有重型验证结束后才冻结实现 commit range 并交给 fresh reviewer；审查后的修复必须重新运行受影响门禁并
  再次审查最终范围。

## Tasks

- [x] T1: 冻结第三/第四份 SQL 的最终结构、guard、数据语义与所有消费契约 — acceptance: 每个持久对象明确归属
  baseline 或 integrity，每段 backfill 明确因 destructive reset 删除，所有 4-entry/tag/hash/operator 假设列全
  （covers: S1-S5）
- [x] T2: 生成唯一 final baseline/integrity 与两份 snapshot — acceptance: migration 目录只有两份 SQL、两份
  snapshot 和两项 journal；fresh apply 直接得到最终 43-table catalog 与最终 function/trigger 集合（covers: S2-S4;
  depends: T1）
- [x] T3: 删除原地历史路径并更新迁移、catalog 与部署契约 — acceptance: 无第三/第四 tag、legacy staging、
  `asset-in-place` control/CLI/operator/Cloudflare helper；新 hash/tag 与实际两步 catalog 精确相等（covers: S3-S5;
  depends: T2）
- [x] T4: 迁移或删除历史 owner 测试并保留最终行为回归 — acceptance: 测试只断言当前两步和当前业务不变量，
  不执行已删除 migration；数据库、rebaseline control/gate 与发布/资产聚焦套件通过（covers: S3-S6; depends: T3）
- [x] T5: 完成 PG17、全库与构建验证 — acceptance: S6 列出的全部本地门禁有新鲜成功证据，未把远端状态描述为
  已验证（covers: S4-S6; depends: T4）
- [ ] T6: 冻结实现范围并完成独立正确性与复杂度审查 — acceptance: fresh reviewer 五类结论齐全，无未解决
  critical finding，任何修复均已复验与复审（covers: S5-S6; depends: T5）
- [ ] T7: 完成交付记录 — acceptance: 本规格状态、Report、Journey log、commit range 和历史规格 supersession
  说明准确；只提交 docs-only finalization，不 push 或执行远端 rebaseline（covers: S3-S6; depends: T6）
