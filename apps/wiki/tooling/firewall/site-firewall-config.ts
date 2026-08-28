import {
  type FirewallRule,
} from '@daoyuan/cloudflare-waf/fingerprint';

export const WIKI_SITE_GEO_REDIRECT_RULE_NAME = 'Main site CN geo redirect';

export const WIKI_SITE_GEO_REDIRECT_TARGET_URL =
  'https://status.daoyuan.mayuworld.com';

export const WIKI_SITE_FIREWALL_RULES: FirewallRule[] = [
  {
    name: WIKI_SITE_GEO_REDIRECT_RULE_NAME,
    // The second condition group extends the same managed rule to Preview;
    // retain the deployed description so a source-only rebaseline is no-op.
    description:
      'Redirect CN visitors of the Production main domain to the status page',
    active: true,
    conditionGroup: [
      {
        conditions: [
          { type: 'environment', op: 'eq', value: 'production' },
          { type: 'country', op: 'eq', value: 'CN' },
        ],
      },
      {
        conditions: [
          { type: 'environment', op: 'eq', value: 'preview' },
          { type: 'country', op: 'eq', value: 'CN' },
        ],
      },
    ],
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
