import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_ARTIFACT_FIREWALL_PATH,
  WORKSHOP_ARTIFACT_FIREWALL_RULES,
} from './artifact-firewall-config';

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
});
