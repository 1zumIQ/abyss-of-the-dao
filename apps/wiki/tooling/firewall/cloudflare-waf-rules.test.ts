import { describe, expect, it } from 'vitest';

import {
  createCloudflareWafRuleToolkit,
  cloudflareWafRuleInput,
  type CloudflareWafManagedRule,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';

import {
  CLOUDFLARE_WAF_PHASES,
  CLOUDFLARE_WAF_RULE_REFS,
  cloudflareWafPreservationFingerprint,
  createCloudflareWafRules,
  planCloudflareWafRules,
} from './cloudflare-waf-rules';

function desiredGeoRedirect() {
  const rule = createCloudflareWafRules().find(
    (item) => item.ref === CLOUDFLARE_WAF_RULE_REFS.geoRedirect,
  );
  if (!rule) throw new Error('Missing desired Cloudflare WAF rule');
  return rule;
}

function serverRule(): CloudflareWafRuleState & Omit<CloudflareWafManagedRule, 'id'> {
  const desired = desiredGeoRedirect();
  return {
    id: `cf-${desired.ref}`,
    ...cloudflareWafRuleInput(desired),
  };
}

describe('site Cloudflare WAF rules', () => {
  it('translates the geo redirect to an exact production host match', () => {
    expect(desiredGeoRedirect()).toMatchObject({
      phase: CLOUDFLARE_WAF_PHASES.custom,
      action: 'redirect',
      expression: '(http.host eq "daoyuan.mayuworld.com" '
        + 'and ip.geoip.country ne "CN")',
      enabled: true,
      action_parameters: {
        from_value: {
          status_code: 302,
          target_url: { url: 'https://status.daoyuan.mayuworld.com' },
          preserve_path_suffix: false,
          preserve_query_string: false,
        },
      },
    });
  });

  it('carries redirect parameters through the wire payload and readback', () => {
    const desired = desiredGeoRedirect();
    const payload = cloudflareWafRuleInput(desired);
    expect(payload.action).toBe('redirect');
    expect(payload.action_parameters).toEqual(desired.action_parameters);
    expect(payload).not.toHaveProperty('phase');
    // A readback in the same shape must plan as reusable, not as an update.
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      serverRule(),
    ]);
    expect(plan.add).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
    expect(plan.reuse).toHaveLength(1);
  });

  it('maps permanent and preservePath to the Cloudflare redirect parameters', () => {
    const fixtureRule = {
      name: 'Redirect fixture',
      active: true,
      conditionGroup: [{
        conditions: [{ type: 'country', op: 'eq', value: 'CN' }],
      }],
      action: {
        mitigate: {
          action: 'redirect',
          redirect: {
            location: 'https://example.com',
            permanent: true,
            preservePath: true,
          },
        },
      },
    };
    const toolkit = createCloudflareWafRuleToolkit({
      ruleRefByName: new Map([['Redirect fixture', 'test_redirect']]),
      managedRefs: new Set(['test_redirect']),
      emergencyRefs: new Set(),
      translatePathCondition: () => null,
      desiredRules: [fixtureRule],
    });
    const translated = toolkit.translateManagedRule(fixtureRule);
    expect(translated.action_parameters?.from_value).toEqual({
      status_code: 301,
      target_url: { url: 'https://example.com' },
      preserve_path_suffix: true,
      preserve_query_string: true,
    });
  });

  it('plans an update when a managed redirect rule drifts', () => {
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      {
        ...serverRule(),
        action_parameters: {
          from_value: {
            ...serverRule().action_parameters!.from_value,
            status_code: 301,
          },
        },
      },
    ]);
    expect(plan.reuse).toHaveLength(0);
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0]?.desired.ref).toBe(CLOUDFLARE_WAF_RULE_REFS.geoRedirect);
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
