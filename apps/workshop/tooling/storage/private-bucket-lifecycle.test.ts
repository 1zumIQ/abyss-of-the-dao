import { describe, expect, it } from 'vitest';

import { planScriptReviewArtifactsLifecycle } from './private-bucket-lifecycle';

/** Cloudflare's default rule as the R2 API returns it, plus a field this tool does not know. */
const defaultMultipartRule = {
  id: 'Default Multipart Abort Rule',
  enabled: true,
  conditions: {},
  abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 604_800 } },
  futureField: { kept: ['verbatim'] },
};
const artifactsRule = {
  id: 'script-review-artifacts-expire-90d',
  enabled: true,
  conditions: { prefix: 'script-review/artifacts/' },
  deleteObjectsTransition: { condition: { type: 'Age', maxAge: 7_776_000 } },
};
const archiveRule = {
  id: 'archive-packages',
  enabled: true,
  conditions: { prefix: 'packages/' },
  storageClassTransitions: [{ condition: { type: 'Age', maxAge: 2_592_000 }, storageClass: 'InfrequentAccess' }],
};

function expiryRule(id: string, conditions: Record<string, unknown>, enabled = true) {
  return { id, enabled, conditions, deleteObjectsTransition: { condition: { type: 'Age', maxAge: 86_400 } } };
}

describe('Script Review artifacts lifecycle plan', () => {
  it('leaves a bucket that already has the rule unchanged, regardless of key order', () => {
    const current = [defaultMultipartRule, {
      deleteObjectsTransition: { condition: { maxAge: 7_776_000, type: 'Age' } },
      conditions: { prefix: 'script-review/artifacts/' },
      enabled: true,
      id: 'script-review-artifacts-expire-90d',
    }];

    const plan = planScriptReviewArtifactsLifecycle(current);

    expect(plan.change).toBeUndefined();
    expect(plan.rules).toEqual(current);
  });

  it('leaves a rule the API returned with empty or normalized fields unchanged', () => {
    const current = [defaultMultipartRule, {
      ...artifactsRule,
      conditions: { prefix: 'script-review/artifacts/', suffix: null },
      abortMultipartUploadsTransition: null,
      storageClassTransitions: [],
    }];

    expect(planScriptReviewArtifactsLifecycle(current)).toEqual({ rules: current });
  });

  it('appends the rule after existing rules, keeping their unknown fields', () => {
    const plan = planScriptReviewArtifactsLifecycle([defaultMultipartRule]);

    expect(plan.change).toEqual({ kind: 'append' });
    expect(plan.rules).toEqual([defaultMultipartRule, artifactsRule]);
  });

  it.each([
    ['a shorter age', { ...artifactsRule, deleteObjectsTransition: { condition: { type: 'Age', maxAge: 2_592_000 } } }],
    ['a disabled rule', { ...artifactsRule, enabled: false }],
    ['another prefix', { ...artifactsRule, conditions: { prefix: 'script-review/artifact/' } }],
    ['an extra action', { ...artifactsRule, abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 1 } } }],
  ])('replaces a drifted rule with %s in place', (_case, drifted) => {
    const plan = planScriptReviewArtifactsLifecycle([defaultMultipartRule, drifted, archiveRule]);

    expect(plan.change).toEqual({ kind: 'replace', previous: drifted });
    expect(plan.rules).toEqual([defaultMultipartRule, artifactsRule, archiveRule]);
  });

  it.each([
    ['an absent prefix', expiryRule('expire-everything', {})],
    ['an empty prefix', expiryRule('expire-everything', { prefix: '' })],
    ['package storage', expiryRule('expire-packages', { prefix: 'packages/' })],
    ['one package', expiryRule('expire-package', { prefix: 'packages/x' })],
    ['all of Script Review', expiryRule('expire-script-review', { prefix: 'script-review/' })],
    ['a review SDK publication', expiryRule('expire-reference', { prefix: 'script-review/references/abc' })],
    ['package storage while disabled', expiryRule('expire-packages', { prefix: 'packages/' }, false)],
    ['the artifacts prefix under another id', expiryRule('artifacts-30d', { prefix: 'script-review/artifacts/' })],
    ['part of the artifacts prefix', expiryRule('evaluations-7d', { prefix: 'script-review/artifacts/evaluations/' })],
  ])('refuses another expiry rule covering %s', (_case, conflicting) => {
    // Refusals are plain operator errors; the rule they name is the part that matters.
    expect(() => planScriptReviewArtifactsLifecycle([defaultMultipartRule, conflicting]))
      .toThrow(conflicting.id);
  });

  it('preserves non-expiry rules on durable prefixes', () => {
    const abortUploads = {
      id: 'abort-script-review-uploads',
      enabled: true,
      conditions: { prefix: 'script-review/' },
      abortMultipartUploadsTransition: { condition: { type: 'Age', maxAge: 86_400 } },
    };

    const plan = planScriptReviewArtifactsLifecycle([archiveRule, abortUploads]);

    expect(plan.rules).toEqual([archiveRule, abortUploads, artifactsRule]);
  });

  it('refuses a duplicated rule id', () => {
    expect(() => planScriptReviewArtifactsLifecycle([artifactsRule, artifactsRule])).toThrow(artifactsRule.id);
  });

  it('refuses a rule list it cannot decode', () => {
    expect(() => planScriptReviewArtifactsLifecycle([{ enabled: true, conditions: {} }])).toThrow(expect.objectContaining({
      name: 'ZodError', issues: [expect.objectContaining({ path: [0, 'id'] })],
    }));
  });
});
