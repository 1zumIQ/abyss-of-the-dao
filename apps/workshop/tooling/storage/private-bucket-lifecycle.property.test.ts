import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  planScriptReviewArtifactsLifecycle,
  scriptReviewArtifactsLifecycleRule,
  type LifecycleRule,
} from './private-bucket-lifecycle';

const OWNED_ID = scriptReviewArtifactsLifecycleRule().id;

/** Expiry prefixes that could delete reserved objects: everything, or a prefix sharing a path with one reserved. */
const CONFLICTING_PREFIXES = [
  null, '', 'p', 'packages', 'packages/', 'packages/mod/', 'script', 'script-review/', 'script-review/references/',
  'script-review/references/v1/', 'script-review/artifacts/', 'script-review/artifacts/x/', 'wiki/', 'wiki/sdk/', 'wiki/sdk/1/',
] as const;
/** Expiry prefixes disjoint from every reserved prefix. */
const SAFE_PREFIXES = ['tmp/', 'logs/2026/', 'wiki/images/', 'script-review/scratch/', 'packagesx/', 'zzz'] as const;

const extraFieldsArb = fc.dictionary(fc.constantFrom('storageClassTransitions', 'note', 'abortMultipartUploadsTransition'), fc.jsonValue(), { maxKeys: 2 });

/** A foreign rule; it conflicts only when it expires objects under a conflicting prefix. */
const foreignRuleArb = fc.record({
  id: fc.stringMatching(/^[a-z][a-z0-9-]{0,12}$/u).filter((id) => id !== OWNED_ID),
  enabled: fc.boolean(),
  expires: fc.boolean(),
  conflicting: fc.boolean(),
  prefixIndex: fc.nat(),
  extra: extraFieldsArb,
}).map(({ id, enabled, expires, conflicting, prefixIndex, extra }) => {
  const prefixes = conflicting ? CONFLICTING_PREFIXES : SAFE_PREFIXES;
  const prefix = prefixes[prefixIndex % prefixes.length]!;
  const rule: LifecycleRule = {
    ...extra,
    id,
    enabled,
    conditions: { prefix },
    deleteObjectsTransition: expires ? { condition: { type: 'Age', maxAge: 86_400 } } : null,
  };
  return { rule, conflict: expires && conflicting };
});

/** The owned rule as the bucket may hold it: current, or drifted in one inspected field. */
const ownedRuleArb = fc.constantFrom('current', 'disabled', 'max-age', 'prefix', 'abort-multipart').map((state): LifecycleRule => {
  const rule = scriptReviewArtifactsLifecycleRule();
  switch (state) {
    case 'current': return rule;
    case 'disabled': return { ...rule, enabled: false };
    case 'max-age': return { ...rule, deleteObjectsTransition: { condition: { type: 'Age', maxAge: 1 } } };
    case 'prefix': return { ...rule, conditions: { prefix: 'script-review/' } };
    case 'abort-multipart': return { ...rule, abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 1 } } };
  }
});

const bucketArb = fc.tuple(
  fc.uniqueArray(foreignRuleArb, { maxLength: 5, selector: ({ rule }) => rule.id }),
  fc.array(ownedRuleArb, { maxLength: 2 }),
  fc.nat(),
).map(([foreign, owned, at]) => {
  const rules = foreign.map(({ rule }) => rule);
  owned.forEach((rule, index) => rules.splice((at + index) % (rules.length + 1), 0, rule));
  return {
    rules,
    refused: owned.length > 1 || foreign.some(({ conflict }) => conflict),
  };
});

describe('Script Review artifacts lifecycle plan', () => {
  it('refuses exactly the buckets with a duplicate owned rule or an expiry over reserved objects, and otherwise keeps every other rule in order', () => {
    fc.assert(
      fc.property(bucketArb, ({ rules, refused }) => {
        if (refused) {
          expect(() => planScriptReviewArtifactsLifecycle(rules)).toThrow();
          return;
        }
        const plan = planScriptReviewArtifactsLifecycle(rules);

        expect(plan.rules.filter(({ id }) => id === OWNED_ID)).toHaveLength(1);
        expect(plan.rules.filter(({ id }) => id !== OWNED_ID)).toEqual(rules.filter(({ id }) => id !== OWNED_ID));
      }),
      { numRuns: 300, seed: 20261236 },
    );
  });

  it('is idempotent: a bucket holding a plan\'s rules needs no further change', () => {
    fc.assert(
      fc.property(bucketArb.filter(({ refused }) => !refused), ({ rules }) => {
        const first = planScriptReviewArtifactsLifecycle(rules);
        const second = planScriptReviewArtifactsLifecycle(structuredClone(first.rules));

        expect(second.change).toBeUndefined();
        expect(second.rules).toEqual(first.rules);
      }),
      { numRuns: 300, seed: 20261237 },
    );
  });
});
