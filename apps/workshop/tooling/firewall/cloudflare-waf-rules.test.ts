import { describe, expect, it } from 'vitest';

import {
  CLOUDFLARE_WAF_PHASES,
  type CloudflareWafRuleState,
} from '@daoyuan/cloudflare-waf/rules';

import { CLOUDFLARE_WAF_EMERGENCY_RULE_REF } from './cloudflare-waf-rules';
import { artifactRuleset } from './provision';

const { toolkit, phases } = artifactRuleset;
const { planCloudflareWafRules, cloudflareWafPreservationFingerprint } = toolkit;
const refs = {
  methodDeny: 'daoyuan_workshop_artifact_method_deny',
  previewEmergency: CLOUDFLARE_WAF_EMERGENCY_RULE_REF.preview,
  productionEmergency: CLOUDFLARE_WAF_EMERGENCY_RULE_REF.production,
} as const;

const ARTIFACT_PATH = '(http.request.uri.path strict wildcard '
  + '"/workshop/api/registry/packages/*/releases/*/artifact" or '
  + 'http.request.uri.path strict wildcard '
  + '"/workshop/api/registry/packages/*/releases/*/artifact/")';
const HOSTS = '{"daoyuan.mayuworld.com" "preview.daoyuan.mayuworld.com"}';

function desiredByRef(ref: string) {
  const rule = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, []).add.find((item) => item.ref === ref);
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
    ...overrides,
  };
}

describe('Workshop artifact Cloudflare WAF declarations', () => {
  it('preserves the deployed method deny rule', () => {
    expect(desiredByRef(refs.methodDeny)).toEqual({
      ref: 'daoyuan_workshop_artifact_method_deny',
      phase: 'http_request_firewall_custom',
      description: 'Deny unsupported methods on the canonical artifact route',
      expression: `(http.host in ${HOSTS} and ${ARTIFACT_PATH} and `
        + `(not http.request.method in {"GET" "HEAD"}))`,
      action: 'block',
      enabled: true,
    });
  });

  it('leaves the legacy rate rule to release tooling', () => {
    expect(phases).toEqual([CLOUDFLARE_WAF_PHASES.custom]);
    const legacy = [{ id: 'old-rate', ref: 'daoyuan_workshop_artifact_read_rate_limit' }];
    expect(planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.ratelimit, legacy))
      .toEqual({ add: [], reuse: [], update: [] });
    expect(cloudflareWafPreservationFingerprint(legacy))
      .not.toBe(cloudflareWafPreservationFingerprint([]));
  });

  it('maps emergency stops to their environment hostnames, inactive', () => {
    expect(desiredByRef(refs.previewEmergency)).toEqual({
      ref: 'daoyuan_workshop_artifact_preview_emergency_stop',
      phase: 'http_request_firewall_custom',
      description: 'Inactive emergency deny for the Preview artifact route',
      expression: '(http.host eq "preview.daoyuan.mayuworld.com" and '
        + `${ARTIFACT_PATH})`,
      action: 'block',
      enabled: false,
    });
    expect(desiredByRef(refs.productionEmergency))
      .toMatchObject({
        ref: 'daoyuan_workshop_artifact_production_emergency_stop',
        phase: 'http_request_firewall_custom',
        expression: '(http.host eq "daoyuan.mayuworld.com" and '
          + `${ARTIFACT_PATH})`,
        enabled: false,
      });
  });
});

describe('Workshop artifact Cloudflare WAF plan', () => {
  it('adds every desired rule when the phase is empty', () => {
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, []);
    expect(plan.add.map(({ ref }) => ref)).toEqual([
      refs.methodDeny,
      refs.previewEmergency,
      refs.productionEmergency,
    ]);
    expect(plan.reuse).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
  });

  it('reuses converged rules and updates drifted ones by id', () => {
    const drifted = serverRule(refs.methodDeny, {
      enabled: false,
    });
    const converged = serverRule(refs.previewEmergency);
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      drifted,
      converged,
      serverRule(refs.productionEmergency),
    ]);
    expect(plan.reuse.map(({ ref }) => ref)).toEqual([
      refs.previewEmergency,
      refs.productionEmergency,
    ]);
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0]).toMatchObject({
      id: 'cf-daoyuan_workshop_artifact_method_deny',
      desired: { ref: refs.methodDeny, enabled: true },
    });
  });

  it('keeps the server enabled state of emergency stops', () => {
    const activated = serverRule(refs.previewEmergency, {
      enabled: true,
    });
    const plan = planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [
      serverRule(refs.methodDeny),
      activated,
      serverRule(refs.productionEmergency),
    ]);
    expect(plan.add).toHaveLength(0);
    expect(plan.update).toHaveLength(0);
    expect(plan.reuse).toHaveLength(3);
  });

  it('refuses to update a managed rule without an id', () => {
    const state = serverRule(refs.methodDeny, {
      enabled: false,
    });
    delete state.id;
    // Operator-facing refusal with no code; it names the rule it cannot update.
    expect(() => planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [state]))
      .toThrow(`without an ID: ${refs.methodDeny}`);
  });

  it('refuses a managed rule that fails to decode', () => {
    const broken = serverRule(refs.methodDeny, {
      expression: 42,
    });
    expect(() => planCloudflareWafRules(CLOUDFLARE_WAF_PHASES.custom, [broken])).toThrow(expect.objectContaining({
      cause: expect.objectContaining({ name: 'ZodError', issues: [expect.objectContaining({ path: ['expression'] })] }),
    }));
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
    const managed = serverRule(refs.methodDeny);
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
