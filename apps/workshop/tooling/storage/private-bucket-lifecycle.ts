import * as z from 'zod';

import {
  SCRIPT_REVIEW_ARTIFACTS_PREFIX,
  SCRIPT_REVIEW_REFERENCES_PREFIX,
  WIKI_SDK_PREFIX,
} from '@daoyuan/blob/workshop';

/** The private bucket lifecycle rule that expires Script Review's optional artifacts. */
const SCRIPT_REVIEW_ARTIFACTS_LIFECYCLE_RULE_ID = 'script-review-artifacts-expire-90d';
const SCRIPT_REVIEW_ARTIFACTS_MAX_AGE_SECONDS = 90 * 86_400;

/**
 * Prefixes no other rule may expire: package storage, which holds formal
 * Script Review reports, the review and Wiki SDK publications, and the
 * artifacts prefix this rule owns.
 */
const RESERVED_PREFIXES = Object.freeze([
  'packages/',
  SCRIPT_REVIEW_REFERENCES_PREFIX,
  WIKI_SDK_PREFIX,
  SCRIPT_REVIEW_ARTIFACTS_PREFIX,
]);

// Loose objects keep every field this planner does not inspect, such as
// storage-class and multipart transitions, so unrelated rules round-trip verbatim.
const lifecycleRuleSchema = z.looseObject({
  id: z.string().min(1),
  enabled: z.boolean(),
  conditions: z.looseObject({ prefix: z.string().nullish() }),
  deleteObjectsTransition: z.looseObject({}).nullish(),
});
const lifecycleRulesSchema = z.array(lifecycleRuleSchema);
export type LifecycleRule = z.infer<typeof lifecycleRuleSchema>;

type LifecyclePlan = Readonly<{
  /** The complete rule list to write, unrelated rules in their original order. */
  rules: readonly LifecycleRule[];
  /** How the plan differs from the bucket; absent when the bucket is current. */
  change?: Readonly<{ kind: 'append' } | { kind: 'replace'; previous: LifecycleRule }>;
}>;

export function scriptReviewArtifactsLifecycleRule(): LifecycleRule {
  return {
    id: SCRIPT_REVIEW_ARTIFACTS_LIFECYCLE_RULE_ID,
    enabled: true,
    conditions: { prefix: SCRIPT_REVIEW_ARTIFACTS_PREFIX },
    deleteObjectsTransition: {
      condition: { type: 'Age', maxAge: SCRIPT_REVIEW_ARTIFACTS_MAX_AGE_SECONDS },
    },
  };
}

// The rule this tool owns: the artifacts expiry and no other action. Fields
// the R2 API may add empty or normalize do not count as drift.
const artifactsRuleSchema = z.looseObject({
  enabled: z.literal(true),
  conditions: z.looseObject({ prefix: z.literal(SCRIPT_REVIEW_ARTIFACTS_PREFIX) }),
  deleteObjectsTransition: z.looseObject({
    condition: z.looseObject({
      type: z.literal('Age'),
      maxAge: z.literal(SCRIPT_REVIEW_ARTIFACTS_MAX_AGE_SECONDS),
    }),
  }),
  abortMultipartUploadsTransition: z.null().optional(),
  storageClassTransitions: z.tuple([]).nullish(),
});

function overlaps(left: string, right: string): boolean {
  return left.startsWith(right) || right.startsWith(left);
}

function expiryConflict(prefix: string): string | undefined {
  if (prefix === '') return 'covers every object';
  const reserved = RESERVED_PREFIXES.find((candidate) => overlaps(prefix, candidate));
  return reserved && `overlaps ${reserved}`;
}

/**
 * Plans exactly one 90-day expiry rule on Script Review's artifacts prefix:
 * appended when absent, replaced in place when it drifted. Refuses buckets
 * where another expiry rule, enabled or not, could delete formal reports or
 * review SDK publications or competes for the artifacts prefix.
 */
export function planScriptReviewArtifactsLifecycle(current: unknown): LifecyclePlan {
  const rules = lifecycleRulesSchema.parse(current);
  const desired = scriptReviewArtifactsLifecycleRule();
  if (rules.filter(({ id }) => id === desired.id).length > 1) {
    throw new Error(`Lifecycle rule ${desired.id} appears more than once`);
  }
  for (const rule of rules) {
    if (rule.id === desired.id || rule.deleteObjectsTransition == null) continue;
    const prefix = rule.conditions.prefix ?? '';
    const conflict = expiryConflict(prefix);
    if (conflict) {
      throw new Error(
        `Lifecycle rule ${rule.id} expires prefix '${prefix}', which ${conflict}; resolve it before syncing`,
      );
    }
  }

  const index = rules.findIndex(({ id }) => id === desired.id);
  if (index === -1) return { rules: [...rules, desired], change: { kind: 'append' } };
  const previous = rules[index]!;
  if (artifactsRuleSchema.safeParse(previous).success) return { rules };
  return {
    rules: rules.map((rule, position) => (position === index ? desired : rule)),
    change: { kind: 'replace', previous },
  };
}
