# Wiki main-site geographic redirect

## Site policy

The `mayuworld.com` zone redirects ordinary CN visits on the exact Production
and Preview hosts, using `daoyuan.mayuworld.com` and the host from `DAOYUAN_PREVIEW_ORIGIN`,
to `https://status.daoyuan.mayuworld.com` with HTTP 302. It drops the original
path and query. Other hosts, including the Scripts CDN, Workshop objects and
check-ip, have separate delivery policies. Non-CN and unknown countries pass
this rule and continue through ordinary application controls.

`apps/wiki/tooling/firewall/sync-site-firewall.ts` owns the Single Redirect
`daoyuan_wiki_site_geo_redirect` in `http_request_dynamic_redirect`. Its
`ip.geoip.country eq "CN"` predicate exempts the following exact normalized paths
so the owning Worker can answer before assets, application routing or auth.

| Path | CN Worker response |
| --- | --- |
| `/applause-character-registry.json` | Credentialless CORS JSON 403 with `region_unavailable` |
| `/embed/applause` | HTML 403 with a pre-ready denial bound to the channel in the fragment |
| `/workshop/embed/opening-presets` | HTML 403 with an opening-presets denial |
| `/workshop/configurations` with first `tavernSurface=1` | HTML 403 with a workshop-configurations denial |

The registry asset uses its exact root path. The three page routes include
their optional trailing slash and their `en` and `zh` aliases. The locale
follows `/workshop` for Workshop paths. The redirect uses the
normalized path field and the first value of the named query argument.
Cloudflare retains raw query encoding. Forms outside the exact rule exception
still redirect. The Workshop Worker independently checks the decoded first
value and returns the same 302 for ordinary configuration visits that reach it.
[Cloudflare URL normalization](https://developers.cloudflare.com/rules/normalization/how-it-works/) · [Query arguments](https://developers.cloudflare.com/ruleset-engine/rules-language/fields/reference/http.request.uri.args/)

Workers use the trusted request country and return `X-Daoyuan-Region-Availability:
restricted`, `Vary: CF-IPCountry` and browser and Cloudflare `no-store` on
denials. HEAD returns the same headers with an empty body. Only the static
denial script's SHA-256 hash is authorized. The iframe remains embeddable by
web and Tauri hosts.

## Advisory Scripts marker

Script publication and promotion upload `policy/region-availability.json` to the
Scripts R2 bucket outside both release and latest prefixes. Its invariant JSON
body contains no visitor information. A dedicated Cache Rule honors the
object's one-hour shared TTL. Two response-header transforms on the exact
CDN host and path set `available` or `restricted` per request, expose the
header to credentialless CORS clients and set browser `Cache-Control: no-store`.
Cloudflare evaluates caching before applying the response-header transforms.
[Response Header Transform Rules](https://developers.cloudflare.com/rules/transform/response-header-modification/)

Hosts accept only a successful response carrying one of those two values.
A missing header, redirect, error or timeout is unknown. The probe is advisory.
The main-site Worker evaluates its own request even when the CDN saw another
network egress.

Passive work, such as Applause prewarm and the Wiki detail warmup, starts only
after `available`. An explicit user attempt (opening Workshop configurations,
the Character Creator preset picker, an applause press or a Wiki detail) still
opens its main-site iframe after `restricted` or `unknown`. Only the main
site's own denial document, accepted from the exact frame, origin and route
(and, for Applause, the channel), ends an attempt with the regional message.
The host remembers that denial per main-site origin until it expires, the
network changes or the user deliberately retries or reloads. The Wiki detail
route has no denial document: on a denying network its iframe follows the
ordinary redirect and stays silent. When such a detail frame fails before it
hears from the main site (its bounded ready deadline or a load error) while
the marker cached for that origin reads `restricted`, the widget shows its
regional explanation with Retry instead of the generic failure. That
explanation records no confirmed denial; a frame that becomes ready opens
normally.

## Deployment order and acceptance

1. Deploy both Wiki and Workshop Workers to Preview and Production while the
   existing Single Redirect still covers all public paths.
2. Verify each active target's Worker ingress from CN through an approved
   Worker test entrypoint where the existing redirect does not intercept the
   request. Check JSON and HTML 403s, HEAD, locale aliases and CSP delivery.
   Confirm ordinary and unknown-country traffic still reaches its usual handler.
   A 302 from the public host at this stage verifies only the earlier redirect.
3. Once both Workers on both targets pass, plan and apply the site rule with
   `daoyuan waf plan --ruleset site` and `daoyuan waf apply --ruleset site`.
   Plan and apply the CDN cache and response rules with `daoyuan scripts
   sync-rules` and `daoyuan scripts sync-rules --apply`. Publish the marker
   through an authorized Scripts release or promotion. Ruleset readback must
   show zero managed drift and preserve unmanaged rules.
4. Verify the public exceptions, ordinary CN 302 and non-CN behavior. Request
   the same warm CDN object from opposite regions in both orders and verify the
   exposed enum, CORS and browser cache policy. Check independent egress,
   unavailable networks and actual Tavern device timings before calibrating
   the 800 ms probe deadline.

Restore the full site redirect before rolling either Worker back to a version
without its regional guard.
