import {
  APPLAUSE_FIREWALL_RULES,
  canonicalizeFirewallRule,
  planApplauseFirewallRules,
  type FirewallRule,
} from './applause-firewall-config';

describe('applause Firewall contract', () => {
  it('defines three active protections and two inactive emergency stops', () => {
    expect(APPLAUSE_FIREWALL_RULES).toHaveLength(5);
    expect(new Set(APPLAUSE_FIREWALL_RULES.map((rule) => rule.name)).size).toBe(5);
    expect(APPLAUSE_FIREWALL_RULES.filter((rule) => rule.active)).toHaveLength(3);
    expect(APPLAUSE_FIREWALL_RULES.filter((rule) => !rule.active)).toHaveLength(2);
  });

  it('keeps every rule scoped to applause paths and deployed environments', () => {
    for (const rule of APPLAUSE_FIREWALL_RULES) {
      for (const group of rule.conditionGroup) {
        expect(group.conditions).toEqual(expect.arrayContaining([
          expect.objectContaining({ type: 'path', op: 're' }),
          expect.objectContaining({ type: 'environment' }),
        ]));
      }
    }
  });

  it('uses fixed-window IP and JA4 limits with deny-on-exceed', () => {
    const rateRules = APPLAUSE_FIREWALL_RULES.filter(
      (rule) => rule.action.mitigate.action === 'rate_limit',
    );
    expect(rateRules.map((rule) => rule.action.mitigate.rateLimit)).toEqual([
      { algo: 'fixed_window', window: 10, limit: 60, keys: ['ip', 'ja4'], action: 'deny' },
      { algo: 'fixed_window', window: 10, limit: 30, keys: ['ip', 'ja4'], action: 'deny' },
    ]);
  });

  it('is idempotent across harmless API normalization fields and ordering', () => {
    const remote = APPLAUSE_FIREWALL_RULES.map((rule, index) => ({
      ...canonicalizeFirewallRule(rule),
      id: `rule-${index}`,
      conditionGroup: canonicalizeFirewallRule(rule).conditionGroup.map(({ conditions }) => ({
        conditions: [...conditions].reverse(),
      })),
      action: {
        mitigate: {
          ...canonicalizeFirewallRule(rule).action.mitigate,
          redirect: null,
          actionDuration: null,
        },
      },
      valid: true,
    })) as FirewallRule[];

    expect(planApplauseFirewallRules(remote)).toEqual({ add: [], reuse: remote });
  });

  it('adds missing rules and stops on same-name drift', () => {
    expect(planApplauseFirewallRules([]).add).toEqual(APPLAUSE_FIREWALL_RULES);
    const drifted = { ...APPLAUSE_FIREWALL_RULES[0], active: false };
    expect(() => planApplauseFirewallRules([drifted])).toThrow(/differs/u);
  });
});
