// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  createScriptCdnCacheRules,
  planScriptCdnCacheRules,
  scriptCdnCacheRuleInput,
} from './script-cdn-cache-rules';

type CloudflareCacheRule = Parameters<typeof planScriptCdnCacheRules>[0][number];

const desired = createScriptCdnCacheRules('https://cdn.example.com');

/** What the zone may already hold for one managed ref. */
const managedStateArb = fc.constantFrom('absent', 'current', 'drifted', 'drifted-without-id', 'invalid', 'duplicated');
/** Rules owned by someone else: other refs, or none at all. */
const foreignRuleArb: fc.Arbitrary<CloudflareCacheRule> = fc.oneof(
  fc.record({ id: fc.uuid(), ref: fc.constantFrom('vendor_rule', 'other_team') }, { requiredKeys: ['id'] }),
  fc.record({ id: fc.uuid(), expression: fc.string({ maxLength: 8 }) }),
);

function providerRules(states: readonly string[], foreign: readonly CloudflareCacheRule[]): CloudflareCacheRule[] {
  const managed = desired.flatMap((rule, index): CloudflareCacheRule[] => {
    const id = `managed-${index}`;
    switch (states[index]) {
      case 'current': return [{ ...rule, id }];
      case 'drifted': return [{ ...rule, id, enabled: !rule.enabled }];
      case 'drifted-without-id': return [{ ...rule, description: 'edited' }];
      case 'invalid': return [{ id, ref: rule.ref, action: 'block' }];
      case 'duplicated': return [{ ...rule, id }, { ...rule, id: `${id}-copy` }];
      default: return [];
    }
  });
  return [...managed, ...foreign];
}

/** Cloudflare's result of applying a plan: adds get IDs, updates replace their rule. */
function applyPlan(current: readonly CloudflareCacheRule[], plan: ReturnType<typeof planScriptCdnCacheRules>) {
  const next = current.map((rule) => {
    const update = plan.update.find(({ id }) => id === rule.id);
    return update ? { ...scriptCdnCacheRuleInput(update.desired), id: update.id } : rule;
  });
  return [...next, ...plan.add.map((rule, index) => ({ ...scriptCdnCacheRuleInput(rule), id: `added-${index}` }))];
}

describe('Scripts CDN Cache Rule planning', () => {
  it('for every combination of managed rule states, plans each ref once, refuses unsafe states, and converges after one apply', () => {
    const states = ['absent', 'current', 'drifted', 'drifted-without-id', 'invalid', 'duplicated'] as const;
    const combinations = desired.reduce<string[][]>(
      (prefixes) => prefixes.flatMap((prefix) => states.map((state) => [...prefix, state])),
      [[]],
    );
    for (const combination of combinations) {
      const current = providerRules(combination, []);
      const unsafe = combination.some((state) => state === 'invalid' || state === 'duplicated' || state === 'drifted-without-id');
      if (unsafe) {
        expect(() => planScriptCdnCacheRules(current, desired), combination.join(',')).toThrow();
        continue;
      }
      const plan = planScriptCdnCacheRules(current, desired);
      const planned = [...plan.add, ...plan.reuse, ...plan.update.map(({ desired: rule }) => rule)].map(({ ref }) => ref);
      expect(planned.sort(), combination.join(',')).toEqual(desired.map(({ ref }) => ref).sort());
      expect(plan.add).toHaveLength(combination.filter((state) => state === 'absent').length);
      expect(plan.update).toHaveLength(combination.filter((state) => state === 'drifted').length);
      const settled = planScriptCdnCacheRules(applyPlan(current, plan), desired);
      expect(settled.add).toEqual([]);
      expect(settled.update).toEqual([]);
      expect(settled.reuse).toHaveLength(desired.length);
    }
  });

  it('leaves rules it does not manage out of every plan, whatever they hold', () => {
    fc.assert(
      fc.property(
        fc.array(managedStateArb.filter((state) => state === 'absent' || state === 'current' || state === 'drifted'), {
          minLength: desired.length, maxLength: desired.length,
        }),
        fc.array(foreignRuleArb, { maxLength: 5 }),
        (states, foreign) => {
          const withForeign = planScriptCdnCacheRules(providerRules(states, foreign), desired);
          expect(withForeign).toEqual(planScriptCdnCacheRules(providerRules(states, []), desired));
        },
      ),
      { numRuns: 200, seed: 20261245 },
    );
  });
});
