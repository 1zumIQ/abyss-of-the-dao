import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_ARTIFACT_FIREWALL_PATH,
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
  canonicalizeFirewallRule,
  planWorkshopArtifactFirewallRules,
  type FirewallRule,
} from './artifact-firewall-config';

function remoteRules(): FirewallRule[] {
  return WORKSHOP_ARTIFACT_FIREWALL_RULES.map((rule, index) => ({
    ...canonicalizeFirewallRule(rule),
    id: `managed-${index}`,
    conditionGroup: canonicalizeFirewallRule(rule).conditionGroup.map(
      ({ conditions }) => ({ conditions: [...conditions].reverse() }),
    ),
    action: {
      mitigate: {
        ...canonicalizeFirewallRule(rule).action.mitigate,
        redirect: null,
        actionDuration: null,
      },
    },
    valid: true,
    validationErrors: null,
  }));
}

describe('Workshop artifact Firewall manifest', () => {
  it('owns exactly two active guards and two inactive emergency stops', () => {
    expect(WORKSHOP_ARTIFACT_FIREWALL_RULES).toHaveLength(4);
    expect(new Set(
      WORKSHOP_ARTIFACT_FIREWALL_RULES.map(({ name }) => name),
    ).size).toBe(4);
    expect(WORKSHOP_ARTIFACT_FIREWALL_RULES.filter(({ active }) => active))
      .toHaveLength(2);
    expect(WORKSHOP_ARTIFACT_FIREWALL_RULES.filter(({ active }) => !active))
      .toHaveLength(2);
  });

  it('uses the exact route, GET/HEAD allowlist, and 50/10s IP+JA4 bucket', () => {
    const unsupported = WORKSHOP_ARTIFACT_FIREWALL_RULES[0]!;
    expect(unsupported.conditionGroup[0]!.conditions).toEqual(
      expect.arrayContaining([
        { type: 'path', op: 're', value: WORKSHOP_ARTIFACT_FIREWALL_PATH },
        { type: 'method', op: 'ninc', value: ['GET', 'HEAD'] },
      ]),
    );
    expect(WORKSHOP_ARTIFACT_FIREWALL_RULES[1]!.action.mitigate.rateLimit)
      .toEqual({
        algo: 'fixed_window',
        window: 10,
        limit: 50,
        keys: ['ip', 'ja4'],
        action: 'deny',
      });
    const route = new RegExp(WORKSHOP_ARTIFACT_FIREWALL_PATH, 'u');
    expect(route.test(
      '/workshop/api/registry/packages/mod:test/releases/1.0.0/artifact',
    )).toBe(true);
    expect(route.test(
      '/workshop/api/registry/packages/mod:test/releases/1.0.0/artifact/',
    )).toBe(true);
    expect(route.test(
      '/workshop/api/registry/packages/mod/test/releases/1.0.0/artifact',
    )).toBe(false);
  });

  it('is idempotent across provider normalization', () => {
    const current = remoteRules();
    expect(planWorkshopArtifactFirewallRules(current)).toEqual({
      add: [],
      reuse: current,
      update: [],
    });
  });

  it('preserves emergency active state during structural synchronization', () => {
    const current = remoteRules();
    current[2] = { ...current[2]!, active: true };
    const plan = planWorkshopArtifactFirewallRules(current);

    expect(plan.update).toEqual([]);
    expect(plan.reuse).toContain(current[2]);
  });

  it('updates managed drift by exact existing ID and rejects ambiguity', () => {
    const current = remoteRules();
    current[0] = { ...current[0]!, active: false };
    expect(planWorkshopArtifactFirewallRules(current).update).toEqual([{
      id: 'managed-0',
      current: current[0],
      desired: WORKSHOP_ARTIFACT_FIREWALL_RULES[0],
    }]);
    expect(() => planWorkshopArtifactFirewallRules([
      current[0]!,
      { ...current[0]!, id: 'duplicate' },
    ])).toThrow('Duplicate');
  });
});
