import { describe, expect, it } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';

import {
  CLOUDFLARE_WAF_RULE_REFS,
  cloudflareWafPreservationFingerprint,
  createCloudflareWafRules,
  planCloudflareWafRules,
} from './cloudflare-waf-rules';

function desiredByRef(ref: string) {
  const rule = createCloudflareWafRules().find((item) => item.ref === ref);
  if (!rule) throw new Error(`Missing desired Cloudflare WAF rule: ${ref}`);
  return rule;
}

function serverRule(ref: string): CloudflareWafRuleState {
  const desired = desiredByRef(ref);
  return {
    id: `cf-${ref}`,
    ref,
    description: desired.description,
    expression: desired.expression,
    action: desired.action,
    enabled: desired.enabled,
    ...(desired.ratelimit ? { ratelimit: desired.ratelimit } : {}),
  };
}

describe('applause Cloudflare WAF rules', () => {
  it('maps rate limits to the Rulesets API characteristics and thresholds', () => {
    const readRule = desiredByRef(CLOUDFLARE_WAF_RULE_REFS.readRateLimit);
    expect(readRule).toMatchObject({
      phase: CLOUDFLARE_WAF_PHASES.ratelimit,
      expression: expect.stringContaining(
        'http.host in {"daoyuan.mayuworld.com" '
          + '"preview.daoyuan.mayuworld.com"}',
      ),
      ratelimit: {
        characteristics: ['cf.colo.id', 'ip.src'],
        period: 10,
        requests_per_period: 60,
        mitigation_timeout: 10,
      },
    });
    expect(readRule.expression).not.toContain(' matches ');
    expect(readRule.expression).toContain(
      'http.request.uri.path in {"/api/v1/characters/applause/quota"',
    );
    expect(desiredByRef(CLOUDFLARE_WAF_RULE_REFS.writeRateLimit))
      .toMatchObject({
        ratelimit: {
          characteristics: ['cf.colo.id', 'ip.src'],
          requests_per_period: 30,
        },
      });
  });

  it('preserves the live emergency-stop state during structural sync', () => {
    const activated = {
      ...serverRule(CLOUDFLARE_WAF_RULE_REFS.previewEmergency),
      enabled: true,
    };
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny),
      activated,
      serverRule(CLOUDFLARE_WAF_RULE_REFS.productionEmergency),
    ]);

    expect(plan.add).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
    expect(plan.reuse).toHaveLength(3);
  });

  it('fingerprints unmanaged rules while excluding owned refs', () => {
    const unmanaged: CloudflareWafRuleState = {
      id: 'unmanaged-id',
      ref: 'third_party_rule',
      expression: 'true',
      action: 'log',
      enabled: true,
      providerExtension: { revision: 1 },
    };
    const managed = serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny);

    expect(cloudflareWafPreservationFingerprint([unmanaged, managed]))
      .toBe(cloudflareWafPreservationFingerprint([unmanaged]));
    expect(cloudflareWafPreservationFingerprint([
      { ...unmanaged, providerExtension: { revision: 2 } },
      managed,
    ])).not.toBe(cloudflareWafPreservationFingerprint([unmanaged, managed]));
  });
});
