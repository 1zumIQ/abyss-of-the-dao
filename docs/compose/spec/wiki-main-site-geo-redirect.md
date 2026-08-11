---
feature: wiki-main-site-geo-redirect
status: delivered
updated: 2026-08-11
branch: compose/wiki-main-site-geo-redirect
commits: 19a0232d6..74de63f77
---

> 修订（2026-08-11，fix/cloudflare-waf-redirect-action-params）：首次 `--apply`
> 被 Cloudflare API 拒绝（`invalid JSON: unknown field "url"`）。Rulesets API 的
> redirect `from_value` 静态 URL 字段是 `target_url.value`（不是 `url`），且不
> 接受 `preserve_path_suffix`（静态 `target_url.value` 精确跳转，不拼接
> 原 path）。本修订按
> 真实 API 契约修正 S2.1/S2.2/S2.3：配置字段 `preservePath` 改为
> `preserveQueryString`（只表达平台可控的 query 保留），翻译输出
> `target_url.value` + `preserve_query_string`。
>
> 修订（2026-08-11，同分支）：第二次 `--apply` 被拒（error 20016）——`redirect`
> 动作不能用于 `http_request_firewall_custom` phase（kind zone）。重定向规则
> 属于专属 phase。本修订将 `CLOUDFLARE_WAF_PHASES` 增加 `redirect`，翻译与
> 站点 sync 指向该 phase，decode schema 按 phase 精确化（block 只进 custom、
> redirect 只进 redirect）。
>
> 修订（2026-08-11，main-cf 直接修复）：第三次 `--apply` 的 readPhase 被拒
> （`phase "http_request_redirect" not allowed at zone level`）——phase 名不能
> 凭直觉，zone 级重定向 phase 的文档名是 `http_request_dynamic_redirect`
> （Single Redirects 官方 API 文档："entry point ruleset of the
> `http_request_dynamic_redirect` phase at the zone level"）。常量改为该值；
> 测试全部符号引用常量，无需改断言。
>
> 修订（2026-08-10）：`refactor/cloudflare-waf-sync-unification` 将 Cloudflare
> phase 同步编排抽入 `packages/cloudflare-waf` 的 `./sync`；本 spec 的 S2.2
> 相应更新为站点 sync 调用共享编排 `syncCloudflareWafPhases`，行为契约不变。

# Wiki 主域 CN 地理重定向

## Report

**What was built** — `mayuworld.com` zone 新增一条 Cloudflare WAF 托管规则
（ref `daoyuan_wiki_site_geo_redirect`，`apps/wiki/tooling/firewall/` 新站点防火墙
模块持有）：`daoyuan.mayuworld.com` 主域全部路径（含 `/workshop*` 与
`/workshop-static*` 路由，用户已确认纳入范围）来源 IP 国家为 CN 时，302 重定向到
`https://status.daoyuan.mayuworld.com`，丢弃 path 与 query（静态 value 精确
跳转到状态页根路径，2026-08-11 实测确认）；非 CN 来源正常放行。条件为精确 host
`http.host eq "daoyuan.mayuworld.com"` 与 `ip.geoip.country eq "CN"`，精确 host
匹配天然排除 `cdn.*`、`workshop-objects.*`、`preview.*`、`check-ip.mayuworld.com`
等子域名；无法判定国家视为非 CN，正常放行（fail-open）。仅同步 Cloudflare WAF，
Vercel Project Firewall 与 applause 五条托管规则（`daoyuan_wiki_applause_*`）
保持不变。

> 2026-08-11 语义翻转：首版实现为"非 CN 重定向"，用户确认写反——正确语义为
> "CN 重定向、非 CN 放行"（`ne` → `eq`），规则名与描述同步更新，ref 不变。

共享核心 `packages/cloudflare-waf` 为此扩展两个能力并保持向后兼容：
`redirect` 动作（`mitigate.redirect {location, permanent, preserveQueryString}` →
`action_parameters.from_value`：301/302、`target_url.value`、`preserve_query_string`）
与 `country` 条件（→ `ip.geoip.country eq/ne/inc/ninc`）。新脚本 `sync:site:waf`（根与 wiki
`package.json`）以 dry-run / `--apply` 双模式同步，apply 后回读校验零 drift 且
unmanaged 规则 preservation fingerprint 不变；`--apply` 属外部写入，需单独授权
后执行（本次未执行）。

**Verification** — 全部在本地执行：

- `pnpm --filter @daoyuan/wiki exec vitest run tooling/firewall` — PASS，10/10
- `pnpm --filter @daoyuan/wiki test` — PASS，226 files / 1534 tests
- `pnpm --filter @daoyuan/workshop test` — PASS，exit 0，439+8+4 files /
  3382+8+9 tests（共享核心回归）
- typecheck（wiki、workshop、packages/cloudflare-waf）— PASS
- lint（wiki、workshop、packages/cloudflare-waf）— PASS
- `pnpm validate:module-boundaries` — PASS，3300 sources
- 两个提交的 pre-commit turbo gate — PASS，41 tasks（含完整 test/typecheck/lint）
- review 子代理定向复跑 applause WAF 18/18、workshop firewall 60/60 — PASS
- 未执行：远端 dry-run 与 `--apply`（需要凭据与显式授权）

**Journey log**

1. 现有 WAF 工具链只支持 `block`/`rate_limit`；`FirewallRule` 的 fingerprint
   已预留 `mitigate.redirect`（Vercel shape），本次将其映射到 Cloudflare
   `action_parameters.from_value`（status_code / `target_url.value` /
   `preserve_query_string`）。
2. 精确 host `http.host eq` 使子域名豁免成为结构性保证（无需路径排除），
   `daoyuan.mayuworld.com/**` 的全路径范围由用户确认。
3. **首次 `--apply` 失败教训**：初版按直觉写了 `target_url.url` 并带了
   `preserve_path_suffix`，被 Rulesets API 以 `unknown field "url"` 拒绝。
   官方 schema 的静态 URL 字段是 `target_url.value`（动态用 `expression`），
   `from_value` 只接受 `target_url` / `status_code` / `preserve_query_string`；
   静态 `target_url.value` 精确跳转，不拼接原 path。因此配置字段改为
   `preserveQueryString`
   （只表达可控语义），避免把不可控行为写进配置。API schema 是唯一权威，
   测试不应只复述实现。
4. **第二次 `--apply` 失败教训**：修正字段后 API 报 error 20016——`redirect`
   动作不能用于 `http_request_firewall_custom` phase（kind zone）。重定向规则
   属于专属 phase（zone 级为 `http_request_dynamic_redirect`）。每个动作
   有且只有一个合法 phase；`CLOUDFLARE_WAF_PHASES` 增加 `redirect` 后，翻译
   直接产出正确 phase，decode schema 也按 phase 精确化（block↔custom、
   redirect↔redirect、rate_limit↔ratelimit），`redirect` 动作错误地落入 custom
   phase 的情况由 API 拒绝兜底。
5. ~~残留风险~~（2026-08-11 首次成功 `--apply` 解除）：期望规则显式携带
   `preserve_query_string: false`；apply 后回读指纹与期望一致（`Applied and
   verified`），Cloudflare 对显式 false 字段的回显与发送内容匹配，无需
   归一化。
6. vitest 不经类型检查（oxc 只做转译），重复导入等类型级问题要等 tsc 才暴露；
   先跑 `pnpm typecheck` 再跑测试可减少往返。
7. 与 applause sync 的共存通过双向 preservation fingerprint 验证：双方都把
   对方 refs 视为 unmanaged 并保留，任一方向 apply 后 readback 均零 drift。
8. **静态 `target_url.value` 行为实测**（2026-08-11 黑盒验证）：精确跳转到
   目标 URL，不拼接原 path、不保留 query——与初版设计"丢弃 path 与 query"
   一致；此前"path 后缀恒保留"的推断（基于 API schema 无该字段）被实测
   推翻，文档以实测为准。
9. **语义翻转**（2026-08-11）：黑盒验证后用户确认方向写反——正确语义是
   "CN 重定向、非 CN 放行"，条件 `ne "CN"` → `eq "CN"`。规则名与描述同步
   更新；ref 与目标 URL 不变，再次 `--apply` 时同一 ref 走 update 而非 add。

## [S1] Problem

`mayuworld.com` 是单一 Cloudflare zone，WAF 规则按 `http.host` 表达式作用于同一
zone 下的所有域名。当前 zone 内只有 applause API 的五条托管规则
（`daoyuan_wiki_applause_*`），主域 `daoyuan.mayuworld.com`（含其上承载的
Workshop `/workshop*`、`/workshop-static*` 路由）没有任何地理访问边界：CN
来源 IP 的访客可以直接访问主站与 Workshop。

需要增加一条规则：`daoyuan.mayuworld.com` 主域的所有路径，若来源 IP 的国家是
CN，一律 302 重定向到状态页 `https://status.daoyuan.mayuworld.com`（非 CN
来源正常放行）；同时不得影响同 zone 下的子域名（`cdn.daoyuan.mayuworld.com`、
`workshop-objects.daoyuan.mayuworld.com`、
`preview.daoyuan.mayuworld.com`、`check-ip.mayuworld.com`）。

## [S2] Design

### S2.1 共享核心扩展（`packages/cloudflare-waf`）

现有 `cloudflareCondition` 与 `translateManagedRule` 只支持 `environment` /
`path` / `method` 条件与 `deny` / `rate_limit` 动作。本次扩展两个能力，且保持
向后兼容（applause 与 workshop 规则翻译结果不变）：

- **`redirect` 动作**：`FirewallRule.action.mitigate` 取
  `{ action: 'redirect', redirect: { location, permanent?, preserveQueryString? } }`，
  翻译为 Cloudflare `action: 'redirect'`（phase `http_request_dynamic_redirect`——
  `redirect` 动作不能用于 `http_request_firewall_custom`，error 20016）与
  `action_parameters.from_value`：
  - `status_code`：`permanent ? 301 : 302`；
  - `target_url.value`：`location`（静态 URL 精确跳转，不拼接原 path；
    动态 URL 用 `expression`）；
  - `preserve_query_string`：`preserveQueryString === true`。
  - 类型 `CloudflareWafManagedRule.action` 扩展为 `'block' | 'redirect'`，新增
    可选 `action_parameters`；`wafBlockRuleSchema` 泛化为同时接受两种动作；
    `cloudflareWafRuleInput` 原样携带 `action_parameters`，fingerprint 因此包含
    重定向参数（确定性排序由 `stableSerialize` 保证）。
- **`country` 条件**：`{ type: 'country', op: 'eq' | 'ne', value: string }`
  翻译为 `ip.geoip.country eq|ne "<value>"`；`op: 'inc' | 'ninc'` 且 value 为
  数组时翻译为 `ip.geoip.country in {…}` / `(not …)`，与 `method` 条件同构。

条件语义：`ip.geoip.country` 无法判定时返回空串，`eq "CN"` 不成立 → 未知国家的
请求正常放行（对"CN 重定向"的边界是 fail-open，非 CN 与未知国家均不误伤）。

### S2.2 Wiki 站点防火墙模块（`apps/wiki/tooling/firewall/`）

新增 Cloudflare-only 的站点防火墙，与 applause 五条托管规则并存，互不挤占：

- `site-firewall-config.ts`：托管规则清单，当前一条：
  - name `Main site CN geo redirect`；active `true`；
  - conditionGroup：`{ type: 'environment', op: 'eq', value: 'production' }`
    （翻译为精确 host `http.host eq "daoyuan.mayuworld.com"`，天然排除全部
    子域名）与 `{ type: 'country', op: 'eq', value: 'CN' }`；
  - action：`{ mitigate: { action: 'redirect', redirect: { location:
    'https://status.daoyuan.mayuworld.com', permanent: false,
    preserveQueryString: false } } }`。
- `cloudflare-waf-rules.ts`：`createCloudflareWafRuleToolkit` 薄封装，ref
  `daoyuan_wiki_site_geo_redirect`（`CLOUDFLARE_WAF_RULE_REFS.geoRedirect`），
  managed refs 集合仅含该 ref；无 emergency refs；`translatePathCondition`
  恒返回 `null`。
- `sync-site-firewall.ts`：Cloudflare-only 的 CLI 与 `runSiteFirewallSync`
  （dry-run / `--apply`），调用共享编排 `syncCloudflareWafPhases`（`./sync`）
  并传入 `http_request_dynamic_redirect` 单 phase 与本站 toolkit；CLI 复用
  `--zone-id` / `CLOUDFLARE_ZONE_ID`。
- 脚本：wiki `package.json` 增 `sync:site:waf`，根 `package.json` 增同名转发。
- 与既有 sync 的共存：双方都以"非本 app managed refs 的规则"进入
  `cloudflareWafPreservationFingerprint`，因此 applause sync 把站点规则视为
  unmanaged 并保留，站点 sync 同样保留 applause 规则；任何一方 apply 后
  readback 都必须零 drift 且 preservation fingerprint 不变。

### S2.3 行为契约

| 输入 | 结果 |
| --- | --- |
| `daoyuan.mayuworld.com/**` CN 来源 | `302` → `https://status.daoyuan.mayuworld.com`（根路径，丢弃 path 与 query；2026-08-11 实测） |
| `daoyuan.mayuworld.com/**` 非 CN 来源 | 正常放行 |
| `cdn.*` / `workshop-objects.*` / `preview.*` / `check-ip.mayuworld.com` | 不受影响（host 精确匹配） |
| 无法判定国家 | 视为非 CN，正常放行（fail-open） |
| `preview.daoyuan.mayuworld.com` | 不重定向（仅生产主域） |

## [S3] Out of Scope

- Vercel 线（`DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel` 的 Project Firewall）不新增
  此规则；本规则仅同步 Cloudflare WAF。
- 不修改 applause 五条托管规则及其 sync 行为；`sync:applause:waf` 保持原样。
- 不启用 301 永久重定向；不保留 path/query（静态 `target_url.value` 精确
  跳转）；不新增 emergency stop 规则。
- 远端 `--apply` 属于外部写入，须单独授权后执行；本地交付只包含代码、测试与
  dry-run 能力。

## Tasks

- [x] T1: 扩展 `packages/cloudflare-waf` 支持 `redirect` 动作与 `country` 条件 —
  acceptance: 新规则翻译、`cloudflareWafRuleInput`、decode schema 与 fingerprint
  测试通过；applause/workshop 既有规则翻译与 fingerprint 测试保持绿
  （covers: S2.1）
- [x] T2: 新增 `apps/wiki/tooling/firewall/` 站点防火墙模块与 `sync:site:waf`
  脚本 — acceptance: dry-run 计划只读；apply 流程按 ref 添加并 readback 零
  drift；unmanaged（applause）规则 preservation 不变；根与 wiki package.json
  脚本可用（covers: S2.2; depends: T1）
- [x] T3: 行为契约测试（表达式、preservation、共存）— acceptance: 表达式含
  `http.host eq "daoyuan.mayuworld.com"` 与 `ip.geoip.country eq "CN"`；
  重定向参数为 302 / `target_url.value` / 不保留 query；子域名与未知国家语义按
  S2.3（covers: S2.2, S2.3; depends: T2）
- [x] T4: 文档交付 — acceptance: 本 spec 在交付时填写 Report 与 commits；
  运维命令（dry-run / apply）与共存规则记录在案（covers: S2.2, S2.3;
  depends: T2, T3）

### 运维

```bash
# 只读计划（需本地 wrangler 登录态）
DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare CLOUDFLARE_ZONE_ID=<zone-id> \
  pnpm sync:site:waf
# 写入远端（外部写入，须显式授权）
DAOYUAN_WIKI_PLATFORM_PROVIDER=cloudflare CLOUDFLARE_ZONE_ID=<zone-id> \
  pnpm sync:site:waf --apply
```

`--zone-id <id>` 可替代 `CLOUDFLARE_ZONE_ID`。apply 后必须确认回读零 drift 且
applause 规则与其它 unmanaged 规则未变化；回读回显行为已实测确认（见
Journey log 5）。
