import { describe, expect, it } from 'vitest';

import {
  cloudflareWafRuleInput,
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';

import { siteCloudflareWafScope } from './sync-site-firewall';

const {
  cloudflareWafPreservationFingerprint,
  planCloudflareWafRules,
} = siteCloudflareWafScope.toolkit;

// Independently pin the hosts and the complete path sets exempted from the geographic redirect.
const redirectPayload = {
  ref: 'daoyuan_wiki_site_geo_redirect',
  description: 'Redirect CN visitors of the Production main domain to the status page',
  expression: '(http.host in {"daoyuan.mayuworld.com" "preview.daoyuan.mayuworld.com"} and ip.geoip.country eq "CN"'
    + ' and not (http.request.uri.path in {"/applause-character-registry.json" "/applause-character-registry.json/" "/embed/applause" "/embed/applause/"'
    + ' "/workshop/embed/opening-presets" "/workshop/embed/opening-presets/" "/en/applause-character-registry.json" "/en/applause-character-registry.json/"'
    + ' "/en/embed/applause" "/en/embed/applause/" "/workshop/en/embed/opening-presets" "/workshop/en/embed/opening-presets/"'
    + ' "/zh/applause-character-registry.json" "/zh/applause-character-registry.json/" "/zh/embed/applause" "/zh/embed/applause/"'
    + ' "/workshop/zh/embed/opening-presets" "/workshop/zh/embed/opening-presets/"})'
    + ' and not (http.request.uri.path in {"/workshop/configurations" "/workshop/configurations/" "/workshop/en/configurations"'
    + ' "/workshop/en/configurations/" "/workshop/zh/configurations" "/workshop/zh/configurations/"} and http.request.uri.args["tavernSurface"][0] eq "1"))',
  action: 'redirect',
  enabled: true,
  action_parameters: {
    from_value: {
      status_code: 302,
      target_url: { value: 'https://status.daoyuan.mayuworld.com' },
      preserve_query_string: false,
    },
  },
} as const;

function serverRule() {
  return { id: 'cf-site-redirect', ...redirectPayload };
}

describe('site Cloudflare WAF rules', () => {
  it('adds the exact redirect payload in the redirect phase', () => {
    const { add } = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.redirect, []);

    expect(add.map(cloudflareWafRuleInput)).toEqual([redirectPayload]);
    expect(planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, []).add).toEqual([]);
  });

  it('reuses the synchronized redirect without a write', () => {
    const current = serverRule();
    expect(planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.redirect, [current]))
      .toEqual({ add: [], reuse: [current], update: [] });
  });

  it('narrows the previously deployed all-path redirect in place', () => {
    const current = serverRule();
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.redirect, [
      {
        ...current,
        expression: '(http.host eq "daoyuan.mayuworld.com" and ip.geoip.country eq "CN") or '
          + '(http.host eq "preview.daoyuan.mayuworld.com" and ip.geoip.country eq "CN")',
      },
    ]);

    expect(plan.reuse).toHaveLength(0);
    expect(plan.update.map(({ id, desired }) => ({ id, ...cloudflareWafRuleInput(desired) })))
      .toEqual([current]);
  });

  it('fingerprints unmanaged rules while excluding owned refs', () => {
    const unmanaged: CloudflareWafRuleState = {
      id: 'unmanaged-id',
      ref: 'daoyuan_wiki_applause_method_deny',
      expression: 'http.request.uri.path eq "/api/v1/characters/applause"',
      action: 'block',
      enabled: true,
      providerExtension: { revision: 1 },
    };
    const managed = serverRule();

    expect(cloudflareWafPreservationFingerprint([unmanaged, managed]))
      .toBe(cloudflareWafPreservationFingerprint([unmanaged]));
    expect(cloudflareWafPreservationFingerprint([
      { ...unmanaged, enabled: false },
      managed,
    ])).not.toBe(cloudflareWafPreservationFingerprint([unmanaged, managed]));
  });
});
