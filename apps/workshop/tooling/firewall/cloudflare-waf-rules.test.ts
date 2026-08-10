import { describe, expect, it } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';

import type { FirewallRule } from './artifact-firewall-config';
import {
  CLOUDFLARE_WAF_RULE_REFS,
  cloudflareWafExpression,
  cloudflareWafPreservationFingerprint,
  createCloudflareWafRules,
  decodeManagedCloudflareWafRule,
  planCloudflareWafRules,
} from './cloudflare-waf-rules';

const ARTIFACT_PATH = '(http.request.uri.path strict wildcard '
  + '"/workshop/api/registry/packages/*/releases/*/artifact" or '
  + 'http.request.uri.path strict wildcard '
  + '"/workshop/api/registry/packages/*/releases/*/artifact/")';
const HOSTS = '{"daoyuan.mayuworld.com" "preview.daoyuan.mayuworld.com"}';

function desiredByRef(ref: string) {
  const rule = createCloudflareWafRules().find((item) => item.ref === ref);
  if (!rule) throw new Error(`Missing desired rule: ${ref}`);
  return rule;
}

function serverRule(
  ref: string,
  overrides: Record<string, unknown> = {},
): CloudflareWafRuleState {
  const desired = desiredByRef(ref);
  return {
    id: `cf-${ref}`,
    ref: desired.ref,
    description: desired.description,
    expression: desired.expression,
    action: desired.action,
    enabled: desired.enabled,
    ...(desired.ratelimit ? { ratelimit: desired.ratelimit } : {}),
    ...overrides,
  };
}

describe('Workshop artifact Cloudflare WAF rule translation', () => {
  it('translates the method deny rule into the custom phase wire format', () => {
    expect(desiredByRef(CLOUDFLARE_WAF_RULE_REFS.methodDeny)).toEqual({
      ref: 'daoyuan_workshop_artifact_method_deny',
      phase: 'http_request_firewall_custom',
      description: 'Deny unsupported methods on the canonical artifact route',
      expression: `(http.host in ${HOSTS} and ${ARTIFACT_PATH} and `
        + `(not http.request.method in {"GET" "HEAD"}))`,
      action: 'block',
      enabled: true,
    });
  });

  it('translates the rate limit rule into the ratelimit phase wire format', () => {
    expect(desiredByRef(CLOUDFLARE_WAF_RULE_REFS.readRateLimit)).toEqual({
      ref: 'daoyuan_workshop_artifact_read_rate_limit',
      phase: 'http_ratelimit',
      description: 'Rate limit artifact entry requests per IP and JA4',
      expression: `(http.host in ${HOSTS} and http.request.method in `
        + `{"GET" "HEAD"} and ${ARTIFACT_PATH})`,
      action: 'block',
      enabled: true,
      ratelimit: {
        characteristics: ['cf.colo.id', 'ip.src'],
        period: 10,
        requests_per_period: 50,
        mitigation_timeout: 10,
      },
    });
  });

  it('maps emergency stops to their environment hostnames, inactive', () => {
    expect(desiredByRef(CLOUDFLARE_WAF_RULE_REFS.previewEmergency)).toEqual({
      ref: 'daoyuan_workshop_artifact_preview_emergency_stop',
      phase: 'http_request_firewall_custom',
      description: 'Inactive emergency deny for the Preview artifact route',
      expression: '(http.host eq "preview.daoyuan.mayuworld.com" and '
        + `${ARTIFACT_PATH})`,
      action: 'block',
      enabled: false,
    });
    expect(desiredByRef(CLOUDFLARE_WAF_RULE_REFS.productionEmergency))
      .toMatchObject({
        ref: 'daoyuan_workshop_artifact_production_emergency_stop',
        phase: 'http_request_firewall_custom',
        expression: '(http.host eq "daoyuan.mayuworld.com" and '
          + `${ARTIFACT_PATH})`,
        enabled: false,
      });
  });

  it('rejects conditions the translator does not support', () => {
    const rule: FirewallRule = {
      name: 'Unsupported',
      active: true,
      conditionGroup: [{
        conditions: [{ type: 'path', op: 'pre', value: '/prefix' }],
      }],
      action: { mitigate: { action: 'deny' } },
    };
    expect(() => cloudflareWafExpression(rule)).toThrow('Unsupported');
  });
});

describe('Workshop artifact Cloudflare WAF plan', () => {
  it('adds every desired rule when the phase is empty', () => {
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, []);
    expect(plan.add.map(({ ref }) => ref)).toEqual([
      CLOUDFLARE_WAF_RULE_REFS.methodDeny,
      CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
      CLOUDFLARE_WAF_RULE_REFS.productionEmergency,
    ]);
    expect(plan.reuse).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
  });

  it('reuses converged rules and updates drifted ones by id', () => {
    const drifted = serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny, {
      enabled: false,
    });
    const converged = serverRule(CLOUDFLARE_WAF_RULE_REFS.previewEmergency);
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      drifted,
      converged,
      serverRule(CLOUDFLARE_WAF_RULE_REFS.productionEmergency),
    ]);
    expect(plan.reuse.map(({ ref }) => ref)).toEqual([
      CLOUDFLARE_WAF_RULE_REFS.previewEmergency,
      CLOUDFLARE_WAF_RULE_REFS.productionEmergency,
    ]);
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0]).toMatchObject({
      id: 'cf-daoyuan_workshop_artifact_method_deny',
      desired: { ref: CLOUDFLARE_WAF_RULE_REFS.methodDeny, enabled: true },
    });
  });

  it('keeps the server enabled state of emergency stops', () => {
    const activated = serverRule(CLOUDFLARE_WAF_RULE_REFS.previewEmergency, {
      enabled: true,
    });
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny),
      activated,
      serverRule(CLOUDFLARE_WAF_RULE_REFS.productionEmergency),
    ]);
    expect(plan.add).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
    expect(plan.reuse).toHaveLength(3);
  });

  it('refuses to update a managed rule without an id', () => {
    const state = serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny, {
      enabled: false,
    });
    delete state.id;
    expect(() => planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [state]))
      .toThrow('without an ID');
  });

  it('refuses a managed rule that fails to decode', () => {
    const broken = serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny, {
      expression: 42,
    });
    expect(() => planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [broken]))
      .toThrow('Invalid managed Cloudflare WAF rule');
  });

  it('decodes a ratelimit rule with the phase schema', () => {
    const decoded = decodeManagedCloudflareWafRule(
      CLOUDFLARE_WAF_PHASES.ratelimit,
      serverRule(CLOUDFLARE_WAF_RULE_REFS.readRateLimit),
      CLOUDFLARE_WAF_RULE_REFS.readRateLimit,
    );
    expect(decoded.ratelimit).toEqual({
      characteristics: ['cf.colo.id', 'ip.src'],
      period: 10,
      requests_per_period: 50,
      mitigation_timeout: 10,
    });
  });

  it('keeps unmanaged rules in the preservation fingerprint, managed out', () => {
    const unmanaged: CloudflareWafRuleState = {
      id: 'other',
      ref: 'third_party_rule',
      expression: 'http.request.uri.path eq "/other"',
      action: 'log',
      enabled: true,
      customExtension: { preserve: true },
    };
    const managed = serverRule(CLOUDFLARE_WAF_RULE_REFS.methodDeny);
    const withUnmanaged = cloudflareWafPreservationFingerprint([
      unmanaged,
      managed,
    ]);
    const managedOnly = cloudflareWafPreservationFingerprint([managed]);
    expect(withUnmanaged).not.toBe(managedOnly);
    expect(cloudflareWafPreservationFingerprint([unmanaged]))
      .toBe(withUnmanaged);
    expect(
      cloudflareWafPreservationFingerprint([
        { ...unmanaged, customExtension: { preserve: false } },
        managed,
      ]),
    ).not.toBe(withUnmanaged);
  });
});
