---
feature: wiki-main-site-geo-redirect
status: in-progress
updated: 2026-08-10
branch: compose/wiki-main-site-geo-redirect
commits: 19a0232d6..<head-sha> # filled at delivery
---

# Wiki 主域非 CN 地理重定向

## Report

## [S1] Problem

`mayuworld.com` 是单一 Cloudflare zone，WAF 规则按 `http.host` 表达式作用于同一
zone 下的所有域名。当前 zone 内只有 applause API 的五条托管规则
（`daoyuan_wiki_applause_*`），主域 `daoyuan.mayuworld.com`（含其上承载的
Workshop `/workshop*`、`/workshop-static*` 路由）没有任何地理访问边界：非 CN
来源 IP 的访客可以直接访问主站与 Workshop。

需要增加一条规则：`daoyuan.mayuworld.com` 主域的所有路径，若来源 IP 的国家不是
CN，一律 302 重定向到状态页 `https://status.daoyuan.mayuworld.com`；同时不得
影响同 zone 下的子域名（`cdn.daoyuan.mayuworld.com`、`workshop-objects.daoyuan.mayuworld.com`、
`preview.daoyuan.mayuworld.com`、`check-ip.mayuworld.com`）。

## [S2] Design

### S2.1 共享核心扩展（`packages/cloudflare-waf`）

现有 `cloudflareCondition` 与 `translateManagedRule` 只支持 `environment` /
`path` / `method` 条件与 `deny` / `rate_limit` 动作。本次扩展两个能力，且保持
向后兼容（applause 与 workshop 规则翻译结果不变）：

- **`redirect` 动作**：`FirewallRule.action.mitigate` 取
  `{ action: 'redirect', redirect: { location, permanent?, preservePath? } }`，
  翻译为 Cloudflare `action: 'redirect'` 与
  `action_parameters.from_value`：
  - `status_code`：`permanent ? 301 : 302`；
  - `target_url.url`：`location`；
  - `preserve_path_suffix` / `preserve_query_string`：均为 `preservePath === true`。
  - 类型 `CloudflareWafManagedRule.action` 扩展为 `'block' | 'redirect'`，新增
    可选 `action_parameters`；`wafBlockRuleSchema` 泛化为同时接受两种动作；
    `cloudflareWafRuleInput` 原样携带 `action_parameters`，fingerprint 因此包含
    重定向参数（确定性排序由 `stableSerialize` 保证）。
- **`country` 条件**：`{ type: 'country', op: 'eq' | 'ne', value: string }`
  翻译为 `ip.geoip.country eq|ne "<value>"`；`op: 'inc' | 'ninc'` 且 value 为
  数组时翻译为 `ip.geoip.country in {…}` / `(not …)`，与 `method` 条件同构。

条件语义：`ip.geoip.country` 无法判定时返回空串，`ne "CN"` 成立 → 未知国家的
请求同样被重定向（对"仅 CN 可达"的边界是 fail-open，与站点意图一致）。

### S2.2 Wiki 站点防火墙模块（`apps/wiki/tooling/firewall/`）

新增 Cloudflare-only 的站点防火墙，与 applause 五条托管规则并存，互不挤占：

- `site-firewall-config.ts`：托管规则清单，当前一条：
  - name `Main site non-CN geo redirect`；active `true`；
  - conditionGroup：`{ type: 'environment', op: 'eq', value: 'production' }`
    （翻译为精确 host `http.host eq "daoyuan.mayuworld.com"`，天然排除全部
    子域名）与 `{ type: 'country', op: 'ne', value: 'CN' }`；
  - action：`{ mitigate: { action: 'redirect', redirect: { location:
    'https://status.daoyuan.mayuworld.com', permanent: false, preservePath:
    false } } }`。
- `cloudflare-waf-rules.ts`：`createCloudflareWafRuleToolkit` 薄封装，ref
  `daoyuan_wiki_site_geo_redirect`（`CLOUDFLARE_WAF_RULE_REFS.geoRedirect`），
  managed refs 集合仅含该 ref；无 emergency refs；`translatePathCondition`
  恒返回 `null`。
- `sync-site-firewall.ts`：仅 `http_request_firewall_custom` phase 的
  plan/apply/readback 同步（镜像 `syncApplauseCloudflareWaf` 的 Cloudflare
  流程），CLI 复用 `--apply` 与 `--zone-id` / `CLOUDFLARE_ZONE_ID`；复用
  `../applause/cloudflare-waf-client`（同 app 内的 wiki 专属 client）。
- 脚本：wiki `package.json` 增 `sync:site:waf`，根 `package.json` 增同名转发。
- 与既有 sync 的共存：双方都以"非本 app managed refs 的规则"进入
  `cloudflareWafPreservationFingerprint`，因此 applause sync 把站点规则视为
  unmanaged 并保留，站点 sync 同样保留 applause 规则；任何一方 apply 后
  readback 都必须零 drift 且 preservation fingerprint 不变。

### S2.3 行为契约

| 输入 | 结果 |
| --- | --- |
| `daoyuan.mayuworld.com/**` 非 CN 来源 | `302` → `https://status.daoyuan.mayuworld.com`，丢弃 path 与 query |
| `daoyuan.mayuworld.com/**` CN 来源 | 正常放行 |
| `cdn.*` / `workshop-objects.*` / `preview.*` / `check-ip.mayuworld.com` | 不受影响（host 精确匹配） |
| 无法判定国家 | 视为非 CN，重定向（fail-open） |
| `preview.daoyuan.mayuworld.com` | 不重定向（仅生产主域） |

## [S3] Out of Scope

- Vercel 线（`DAOYUAN_WIKI_PLATFORM_PROVIDER=vercel` 的 Project Firewall）不新增
  此规则；本规则仅同步 Cloudflare WAF。
- 不修改 applause 五条托管规则及其 sync 行为；`sync:applause:waf` 保持原样。
- 不启用 301 永久重定向；不保留 path/query；不新增 emergency stop 规则。
- 远端 `--apply` 属于外部写入，须单独授权后执行；本地交付只包含代码、测试与
  dry-run 能力。

## Tasks

- [ ] T1: 扩展 `packages/cloudflare-waf` 支持 `redirect` 动作与 `country` 条件 —
  acceptance: 新规则翻译、`cloudflareWafRuleInput`、decode schema 与 fingerprint
  测试通过；applause/workshop 既有规则翻译与 fingerprint 测试保持绿
  （covers: S2.1）
- [ ] T2: 新增 `apps/wiki/tooling/firewall/` 站点防火墙模块与 `sync:site:waf`
  脚本 — acceptance: dry-run 计划只读；apply 流程按 ref 添加并 readback 零
  drift；unmanaged（applause）规则 preservation 不变；根与 wiki package.json
  脚本可用（covers: S2.2; depends: T1）
- [ ] T3: 行为契约测试（表达式、preservation、共存）— acceptance: 表达式含
  `http.host eq "daoyuan.mayuworld.com"` 与 `ip.geoip.country ne "CN"`；
  重定向参数为 302 / 目标 URL / 不保留 path-query；子域名与未知国家语义按
  S2.3（covers: S2.2, S2.3; depends: T2）
- [ ] T4: 文档交付 — acceptance: 本 spec 在交付时填写 Report 与 commits；
  运维命令（dry-run / apply）与共存规则记录在案（covers: S2.2, S2.3;
  depends: T2, T3）
