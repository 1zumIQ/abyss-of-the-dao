---
feature: workshop-registry-api-cache
status: delivered
updated: 2026-09-08
branch: codex/verification-failure-diagnostics
commits: 6154b67dca8b7ee090674db5fc797fe596d6a47a..3676bcf67094fe47a999b3a4cd39b15b614fe314
---

# Workshop Registry API 缓存分类与事件失效

> 2026-10-05 修订：Production 的精确 entry preview 与 opening-directory GET/HEAD
> 只读取当前 available 的已发布公共内容，加入同一长期 CDN 策略与环境隔离标签。
> Preview/Development 继续鉴权且 no-store，artifact 下载授权不变。精确 embed 只缓存
> 无内容与凭据的 ISR 外壳。实现、成本证据和交付状态见
> [运行成本审计](../../reports/2026-10-05-runtime-cost-audit.md)。下面 Report 保留此前交付证据。

## Report

**What was built** — 列明的已发布元数据 GET/HEAD 现按匿名公开读取分类，最终响应使用一年 CDN 缓存与环境隔离的公共标签；浏览器每次重验证。下载排行、批量和单包下载量保留 authority 时间预算，CDN 最多缓存 11 秒。非法、未找到、关闭及失败响应继续 `no-store`，私有接口保留原权限。

已有 consumer cache 操作同时清理页面与公共 Registry API 标签，复用 Queue／Publication Workflow、鉴权维护入口、provider adapter 和失败重试。内容变化清缓存，无变化或纯 descriptor 续期保留缓存。公开客户端显式省略凭据并采用默认缓存策略，共享 helper 保留私有默认。没有新增存储、事件协议、依赖或框架补丁。

**Verification** — 以下命令均已等待最终退出并检查结果：

- `pnpm install --offline --frozen-lockfile --ignore-scripts`：PASS，无依赖变更。
- 修复前回归：公开准入／响应策略 16 failed、100 passed；失效覆盖与失败传播 2 failed、1 passed；公开客户端 3 failed、12 passed。失败对应本次修复目标。
- `pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/proxy.test.ts src/app/workshop/api/registry/_lib src/app/workshop-static/registry/v1/current.json/_lib src/modules/registry/server/consumer-cache.test.ts src/modules/registry/server/consumer-cache.cloudflare.test.ts src/modules/registry/server/download-rankings.test.ts src/platform/providers/cloudflare/registry-metadata-consumer.test.ts src/modules/authoring/ui/api/relations.test.ts src/modules/authoring/ui/api/client.test.ts src/modules/client-data/ui/http.test.ts src/modules/registry/ui/client/use-package-download-counts.test.tsx`：PASS，20 文件、287 测试。
- 独立审查补测后，`pnpm --filter @daoyuan/workshop exec vitest run --config vitest.config.ts src/app/workshop/api/registry/_lib src/modules/registry/server/consumer-cache.test.ts src/modules/registry/server/consumer-cache.cloudflare.test.ts src/platform/providers/cloudflare/registry-metadata-consumer.test.ts`：PASS，13 文件、120 测试；包含真实 materialized reader → request service → HTTP／vinext → 现有 Queue／维护入口 → CDN tag purge 的生命周期回归。
- `pnpm --filter @daoyuan/workshop typecheck`：PASS，四套 TypeScript 配置；补测后再次通过。`pnpm --filter @daoyuan/workshop lint`：PASS；补测文件单独 eslint 通过。
- `pnpm validate:module-boundaries`：PASS，3,622 个生产源码；`pnpm check`：PASS，56/56 任务，Workshop 单元测试 546 文件、4,527 测试。
- `pnpm build:cloudflare`、`pnpm build:vercel`：均 PASS，各 5/5 任务；`pnpm --filter @daoyuan/workshop verify:next-build-budgets --assume-fresh`：PASS。之后只补测试，生产构建输入未变。
- 两次实现提交的 `pnpm check:affected` hook 均 PASS，39/39 任务；最终补测提交覆盖 Workshop 547 文件、4,528 测试。`git diff --check`：PASS。
- Fresh reviewer 初审发现 S5 集成证据缺口，补测并顺序验证后复审通过：规格符合性、正确性、代码库一致性、复杂度均 PASS；审查范围见 frontmatter。本文交付报告提交在该范围之外。

本次仅完成本地实现、验证和提交；未 push、部署、远端 purge 或 replay。真实 CDN 的 HIT 与事件失效仍须部署后通过既有 smoke 验证，不能由本地 adapter 测试代替。

**Journey log**

1. 区分公开数据与历史匿名访问契约；经用户确认，将全部列明元数据统一纳入公开读取和事件缓存。
2. vinext 会否决 middleware-eligible 响应的共享缓存；静态 matcher 必须同时通过 Next 和 vinext 的实际引擎验证，避免复杂正则触发安全降级。
3. HEAD 在真实框架中收到跟踪代理 Request，原生复制构造触发 brand check；通过公开 URL、headers 和 signal 重建 GET 请求，保留同一处理路径。
4. API HTTP 缓存失效使用现有 CDN adapter／Functions SDK，并等待失败传播；不能把仅调度或仅作用于 Data Cache 的调用视为已完成 CDN purge。
5. 独立审查要求把真实投影与事件失效连成一条测试链；局部补测覆盖发布、撤回、恢复、改名和续期，未增加生产抽象。

## [S1] Problem

下载排行、批量下载量和单包下载量的原合同要求匿名公开读取并允许短期 CDN 缓存，
但现有 access Proxy 拦截了匿名请求，也会否决获准响应的共享缓存。已发布内容的
Registry HTTP 查询则统一继承私有 API 的 `no-store`，没有按数据用途区分。
页面的 consumer layout 已有长期 CDN 缓存和发布事件失效；这条失效链目前不覆盖
Registry API。直接给 API 增加一年 TTL 会使发布、撤回、恢复和资料变化长期不可见。

## [S2] 公开读取与缓存分类

本次明确将下列仅包含已发布 Registry 数据的 GET/HEAD 设为匿名公开读取；这是 HTTP
访问分类的调整，不以“数据公开”暗示历史上所有接口都已允许匿名访问。

| 类别 | 路径（相对 `/workshop/api/registry`） | 成功响应缓存 |
| --- | --- | --- |
| 下载统计 | `/downloads/rankings`、`/downloads/counts`、`/packages/:id/downloads` | 沿用按 authority `asOf` 计算的剩余 TTL，最多 11 秒；保留 15 秒传播预算与 4 秒 headroom |
| 当前公开元数据 | `/packages`、`/packages/:id`、`/packages/:id/releases`、`/packages/:id/releases/:version` | CDN 31,536,000 秒，事件 purge |
| 已发布内容分区 | `/packages/:id/releases/:version/readme`、`readme/raw`、`entries`、`assets`、`relations` | 与元数据共用长期 CDN 策略和失效标签 |
| 发布者与候选 | `/publishers/:id`、`/publishers/:id/packages`、`/targets` | 与元数据共用长期 CDN 策略和失效标签；targets 仅返回已发布候选 |
| Production 已发布预览 | `/packages/:id/releases/:version/entries/:entryId/preview`、`/opening-directory`，无 query | 同一长期 CDN 策略和失效标签；其它环境鉴权且 no-store |

- 公开读取精确限定到这些路由形状和环境。未知路径、额外后缀、私有 artifact、非 Production 预览、
  dymod-keys 的 GET/HEAD、草稿、审核与管理 API 保持原访问规则。
- 公开路由不进入会否决 CDN 准入的 Proxy matcher；每个业务 handler 继续自行检查
  `DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'`。这些只读路由不增加写方法，框架继续拒绝
  不支持的方法。保留当前 URL、GET/HEAD 状态与正文语义、输入验证、Envelope 和历史 reader。
- 成功响应使用浏览器 `public, max-age=0, must-revalidate`。长期缓存仅存在于共享 CDN，
  不给浏览器一年本地新鲜期，也不添加 stale-while-revalidate 窗口。
- 元数据/正文 API 的精确版本地址仍受当前 Registry availability 约束，不能视为永久可见的
  不可变对象；全部共用一个环境隔离的公共元数据标签。所有合法 query、cursor、分页和路径
  变体均携带该标签，缓存 key 保留 host、路径及完整 query，不混用不同请求结果。
- 只有成功读取使用公共缓存头。关闭、非法输入、未找到、限流、校验失败、服务失败和权限拒绝
  使用 `no-store`，不缓存负结果，不把内部错误转换为可缓存的成功响应。
- 所有查询继续从已验证的当前 Index 和其绑定的 ReleaseDocument 投影，不增加数据库回查、
  新的缓存存储、重复查询实现或更改持久化协议。README raw 的内容类型、CSP、长度与下载语义保留。

## [S3] 事件 purge 与失败恢复

- 使用单个环境隔离的标签 `workshop-registry-public:v1:<preview|production>` 标记本次长期缓存
  的全部 API 响应。标签与 TTL 定义只有一个 owner；不按包、版本、筛选条件维护依赖图。
- 扩展现有 consumer cache 失效操作：保留 `revalidatePath('/workshop/(consumer)', 'layout')`，
  同时失效公共 Registry API 标签。重用现有已鉴权的 `/workshop/api/internal/maintenance/consumer-cache`
  入口和现有 Queue／Publication Workflow 调用链，不新增 endpoint、消息、secret 或重试状态。
- 发布、版本撤回/恢复、包撤回/恢复、发布者资料和已发布组件候选变化等现有内容变更事件，
  同时清理页面和 API 缓存。纯 descriptor 续期或无内容变化检查继续保留两类缓存。
- 任一所需失效失败，原调用不能报告完成：沿用已有非 204 失败传播、Queue retry/ack 和
  Workflow 失效步骤重试。重投即使业务变更已提交、队列暂时为空，仍须完成失效。
- Cloudflare 通过现有 vinext CDN adapter 和默认 Worker entrypoint 的请求上下文 purge；
  保留补丁对 `success: true` 的明确检查。不能从具名 Workflow 的独立 entrypoint 清理另一个
  entrypoint 的缓存，也不使用 zone 全量 purge。Vercel 历史 provider 使用现有 Functions SDK
  的 CDN tag 删除能力，不能用仅清 Data Cache 的调用冒充 HTTP CDN 失效。
- 下载统计仍按短期 authority 预算更新；不因每次下载触发全量元数据 purge。元数据内容变更后，
  统计 runtime 缓存继续按 Registry identity 自然换代，边缘统计响应遵守既有短 TTL。
- 一年 TTL 是事件失效机制失效时的时间兜底，不承诺分布式即时一致性。新请求在平台接受 purge
  后按平台语义重新读取；已有页面/客户端仍使用既有刷新与快照规则。

## [S4] 浏览器调用与模块边界

- 下载量和 targets 的现有调用方使用公开请求策略：省略凭据，允许浏览器遵守响应缓存头，
  避免私有读取 helper 强制 `cache: 'no-store'` 抵消公共缓存设计。
- 复用现有 JSON/Envelope 解码、错误类型、重试与 SWR owner。共享读取 helper 的默认行为仍
  为私有 `no-store` + same-origin 凭据；只有明确公开的调用方选择公共模式。
- 限定静态路由配置和访问分类的改动，并通过实际 Next matcher 与 vinext 最终准入测试防止漂移。
  不新增框架补丁。Provider 的响应头与失效执行保持窄依赖，读取路由不得引入维护、发布或 purge 执行。

## [S5] 验证与交付边界

- 先证明旧代码的公开请求/最终缓存头或 purge 覆盖失败，再验证修复；不得只断言 handler 中间响应。
- 覆盖所有路由家族的匿名读取与 GET/HEAD 一致性、统计 TTL 衰减/过期、合法 query 隔离、
  malformed/disabled/missing/error 不缓存、私有下载和用户 API 仍受保护。
- 使用真实已安装的 vinext middleware、Route Handler 和 Cloudflare CDN adapter，验证最终
  长期 TTL/标签保留。跨越生产只读投影与失效边界，证明发布/撤回/恢复/资料变化覆盖同一 API 标签，
  拒绝 purge 可进入已有重试边界，无变化和纯续期不多余清缓存。
- 检查公开调用方的原生 fetch 选项及私有默认策略，保留既有 schema 验证/错误处理回归。
- 执行聚焦测试、类型/lint、模块边界及相关闭包检查、全仓 `pnpm check`、Cloudflare/Vercel 构建。
  所有验证进程退出后，由 fresh reviewer 分别审查规格符合性、正确性、代码库一致性和复杂度。
- 本地验证不伪装为现网 CDN HIT/purge 证明。Push、部署、真实 purge、Queue replay 和远端数据
  写入不在本轮授权内。部署后使用现有 smoke 核对 `HIT → MISS/EXPIRED → HIT`，另行授权执行。

## [S6] Out of Scope

- 已生效的 consumer 页面 ISR、current.json 的 60 秒策略，以及 public R2 不可变对象缓存。
- 增加 Redis/KV/DO、缓存 ledger、事件总线、后台扫描器、按实体维护 tag 图或另一套发布机制。
- 改变草稿、审核、管理、安装/下载授权、非 Production 预览和密钥接口的安全边界。
- 删除已发布 API、改写历史 Envelope、数据库迁移或重新发布不可变 Registry 对象。

## Tasks

- [x] T1: 收敛公开路由与响应策略 — acceptance: 全部列明元数据/统计 GET/HEAD 可匿名执行，最终 CDN 策略按类别保留；非法、未知和私有路径不获公共数据响应 (covers: S2, S4)
- [x] T2: 接入既有内容事件失效 — acceptance: 元数据响应标签被同一内容变更入口清理；失败继续重试，无变化保留缓存，两种 provider 边界有对应验证 (covers: S3; depends: T1)
- [x] T3: 调整公开客户端读取 — acceptance: 下载量与 targets 允许公共缓存且不带凭据，私有 helper 默认/解码/错误行为保持 (covers: S4)
- [x] T4: 完成综合验证与独立审查 — acceptance: S5 各项证据齐全；所有 critical 解决后记录交付范围，既有边界与复杂度通过审查 (covers: S2, S3, S4, S5, S6; depends: T1, T2, T3)
