import {
  CLOUDFLARE_WAF_PHASES,
  createCloudflareWafPlanner,
  type CloudflareWafDesiredRule,
} from '@daoyuan/cloudflare-waf/rules';
import type { CloudflareWafSyncOptions } from '@daoyuan/cloudflare-waf/sync';

const geoRedirect: CloudflareWafDesiredRule = {
  ref: 'daoyuan_wiki_site_geo_redirect',
  // Keep the deployed description so the native definition plans no update.
  description: 'Redirect CN visitors of the Production main domain to the status page',
  expression: '(http.host eq "daoyuan.mayuworld.com" '
    + 'and ip.geoip.country eq "CN") or '
    + '(http.host eq "preview.daoyuan.mayuworld.com" '
    + 'and ip.geoip.country eq "CN")',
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
