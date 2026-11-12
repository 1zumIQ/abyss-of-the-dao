# Wiki main-site geographic redirect

## Scope and behavior

Within the `mayuworld.com` Cloudflare zone, exact Production and Preview Wiki hosts (`daoyuan.mayuworld.com` and `preview.daoyuan.mayuworld.com`) redirect requests from country CN to `https://status.daoyuan.mayuworld.com` with HTTP 302. Cover every path, including Workshop paths on those entrypoints. Drop original path/query. Other hosts, including CDN, Workshop objects and check-ip, are unaffected. Non-CN and unknown countries pass this rule; an unknown country is not evidence of regional approval.

## Rule definition and ownership

`apps/wiki/tooling/firewall/sync-site-firewall.ts` defines the native Cloudflare
rule with ref `daoyuan_wiki_site_geo_redirect`. It matches each exact host with
`ip.geoip.country eq "CN"` in zone phase `http_request_dynamic_redirect`. The
static target uses `action_parameters.from_value.target_url.value`,
`status_code: 302` and `preserve_query_string: false`.

`daoyuan waf plan|apply --ruleset site` uses the shared
`@daoyuan/cloudflare-waf` planner and phase synchronization, with
`--zone-id` or `CLOUDFLARE_ZONE_ID`. The site scope
manages only its ref and preserves unrelated rules, including Applause rules.
Applause synchronization likewise preserves the site rule. After apply, readback
must show zero managed drift and an unchanged preservation fingerprint.

This rule is Cloudflare-only. Vercel's historical firewall, existing applause rules, emergency controls and public commands retain their contracts. Remote apply requires separate authorization. Test exact-host isolation, CN/non-CN/unknown behavior, phase/parameter encoding and preserved unrelated rules.
