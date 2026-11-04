# Wiki main-site geographic redirect

## Scope and behavior

Within the `mayuworld.com` Cloudflare zone, exact Production and Preview Wiki hosts (`daoyuan.mayuworld.com` and `preview.daoyuan.mayuworld.com`) redirect requests from country CN to `https://status.daoyuan.mayuworld.com` with HTTP 302. Cover every path, including Workshop paths on those entrypoints. Drop original path/query. Other hosts, including CDN, Workshop objects and check-ip, are unaffected. Non-CN and unknown countries pass this rule; an unknown country is not evidence of regional approval.

## Translation and ownership

`@daoyuan/cloudflare-waf` owns country conditions and redirect translation. Country eq/ne/in/not-in translates against `ip.geoip.country`. A redirect belongs to zone phase `http_request_dynamic_redirect`, not the custom firewall phase. Static targets use `action_parameters.from_value.target_url.value`, `status_code` and `preserve_query_string`; never use `url` or `preserve_path_suffix`. Fingerprints include redirect parameters with deterministic serialization.

`apps/wiki/tooling/firewall` owns site rule data; `daoyuan waf plan|apply --ruleset site` synchronizes it. The active `Main site CN geo redirect` uses exact Production/Preview environment-and-CN branches and ref `daoyuan_wiki_site_geo_redirect`. Shared `syncCloudflareWafPhases` orchestrates read-only plans and explicit `--apply`, with `--zone-id`/`CLOUDFLARE_ZONE_ID`. It manages only its ref and preserves unrelated rules, including applause. Applause synchronization likewise preserves the site rule. After apply, readback must show zero managed drift and an unchanged preservation fingerprint.

This rule is Cloudflare-only. Vercel's historical firewall, existing applause rules, emergency controls and public commands retain their contracts. Remote apply requires separate authorization. Test exact-host isolation, CN/non-CN/unknown behavior, phase/parameter encoding and preserved unrelated rules.
