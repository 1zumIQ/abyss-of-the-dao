import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafPlanner,
  wireStringSet,
  type CloudflareWafDesiredRule,
} from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncOptions } from '@daoyuan/cloudflare-waf/sync';

// Cloudflare normalizes the request path before the redirect phase. A final
// slash survives normalization, so include it explicitly for each exact alias.
function pathSet(paths: string[]) {
  return wireStringSet(paths.flatMap((path) => [path, path + '/']));
}
const locales = ['', '/en', '/zh'];
const machinePaths = pathSet(locales.flatMap((locale) => [
  `${locale}/applause-character-registry.json`, `${locale}/embed/applause`, `/workshop${locale}/embed/opening-presets`,
]));
const configurations = pathSet(locales.map((locale) => `/workshop${locale}/configurations`));

const geoRedirect: CloudflareWafDesiredRule = {
  ref: 'daoyuan_wiki_site_geo_redirect',
  description: 'Redirect CN visitors of the Production main domain to the status page',
  expression: '(http.host in {"daoyuan.mayuworld.com" "preview.daoyuan.mayuworld.com"} and ip.geoip.country eq "CN"'
    + ` and not (http.request.uri.path in ${machinePaths})`
    + ` and not (http.request.uri.path in ${configurations} and http.request.uri.args["tavernSurface"][0] eq "1"))`,
  action: 'redirect',
  enabled: true,
  phase: CLOUDFLARE_WAF_PHASES.redirect,
  action_parameters: {
    from_value: {
      status_code: 302,
      target_url: { value: 'https://status.daoyuan.mayuworld.com' },
      preserve_query_string: false,
    },
  },
};

export const siteCloudflareWafScope: CloudflareWafSyncOptions = {
  label: 'Site Cloudflare WAF',
  phases: [CLOUDFLARE_WAF_PHASES.redirect],
  toolkit: createCloudflareWafPlanner([geoRedirect], new Set()),
};
