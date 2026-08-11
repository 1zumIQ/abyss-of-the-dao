import {
  type FirewallRule,
} from '@daoyuan/cloudflare-waf/fingerprint';

export const WIKI_SITE_GEO_REDIRECT_RULE_NAME = 'Main site CN geo redirect';

export const WIKI_SITE_GEO_REDIRECT_TARGET_URL =
  'https://status.daoyuan.mayuworld.com';

export const WIKI_SITE_FIREWALL_RULES: FirewallRule[] = [
  {
    name: WIKI_SITE_GEO_REDIRECT_RULE_NAME,
    description:
      'Redirect CN visitors of the Production main domain to the status page',
    active: true,
    conditionGroup: [{
      conditions: [
        // Exact production host match keeps cdn.*, workshop-objects.*,
        // preview.* and check-ip.mayuworld.com out of scope by construction.
        { type: 'environment', op: 'eq', value: 'production' },
        // CN sources are redirected; non-CN (and unidentifiable) sources
        // pass through.
        { type: 'country', op: 'eq', value: 'CN' },
      ],
    }],
    action: {
      mitigate: {
        action: 'redirect',
        redirect: {
          location: WIKI_SITE_GEO_REDIRECT_TARGET_URL,
          permanent: false,
          // A static target redirects to the exact URL: the original path
          // suffix is not appended and the query string is dropped.
          preserveQueryString: false,
        },
      },
    },
  },
];
