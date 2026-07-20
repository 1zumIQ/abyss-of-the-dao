import { describe, expect, it } from 'vitest';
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

  it('scopes write and read methods to the four applause API resources only', () => {
    const unsupported = APPLAUSE_FIREWALL_RULES[0];
    const writeGroup = unsupported.conditionGroup[0].conditions;
    const readGroup = unsupported.conditionGroup[1].conditions;
    expect(writeGroup).toEqual(expect.arrayContaining([
      { type: 'path', op: 're', value: '^/api/v1/characters/applause/?$' },
      { type: 'method', op: 'ninc', value: ['POST'] },
    ]));
    expect(readGroup).toEqual(expect.arrayContaining([
      {
        type: 'path',
        op: 're',
        value: '^/api/v1/characters/applause/(?:quota|rankings(?:/weekly)?)/?$',
      },
      { type: 'method', op: 'ninc', value: ['GET', 'HEAD'] },
    ]));

    const readPath = APPLAUSE_FIREWALL_RULES[1].conditionGroup[0].conditions
      .find((condition) => condition.type === 'path')?.value;
    const emergencyPath = APPLAUSE_FIREWALL_RULES[3].conditionGroup[0].conditions
      .find((condition) => condition.type === 'path')?.value;
    expect(readPath).toBe('^/api/v1/characters/applause/(?:quota|rankings(?:/weekly)?)/?$');
    expect(emergencyPath)
      .toBe('^/api/v1/characters/applause(?:/(?:quota|rankings(?:/weekly)?))?/?$');

    const allApplause = new RegExp(String(emergencyPath), 'u');
    expect(allApplause.test('/api/v1/characters/applause')).toBe(true);
    expect(allApplause.test('/api/v1/characters/applause/quota')).toBe(true);
    expect(allApplause.test('/api/v1/characters/applause/rankings')).toBe(true);
    expect(allApplause.test('/api/v1/characters/applause/rankings/weekly/')).toBe(true);
    expect(allApplause.test('/api/v1/characters/角色/applause')).toBe(false);
    expect(allApplause.test('/api/v1/characters/applause/rankings/daily')).toBe(false);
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
      validationErrors: null,
    })) as FirewallRule[];

    expect(planApplauseFirewallRules(remote)).toEqual({ add: [], reuse: remote, update: [] });
  });

  it('adds missing rules and plans same-ID updates for same-name drift', () => {
    expect(planApplauseFirewallRules([]).add).toEqual(APPLAUSE_FIREWALL_RULES);
    const drifted = { ...APPLAUSE_FIREWALL_RULES[0], id: 'managed-rule', active: false };
    expect(planApplauseFirewallRules([drifted]).update).toEqual([{
      id: 'managed-rule',
      current: drifted,
      desired: APPLAUSE_FIREWALL_RULES[0],
    }]);
  });

  it('refuses ambiguous or identity-less managed rule migrations', () => {
    const drifted = { ...APPLAUSE_FIREWALL_RULES[0], active: false };
    expect(() => planApplauseFirewallRules([drifted])).toThrow(/without an ID/u);
    expect(() => planApplauseFirewallRules([
      { ...APPLAUSE_FIREWALL_RULES[0], id: 'one' },
      { ...APPLAUSE_FIREWALL_RULES[0], id: 'two' },
    ])).toThrow(/Duplicate/u);
  });
});
