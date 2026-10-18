import 'server-only';

import { createHash } from 'node:crypto';

import { z } from 'zod';
import { sha256Schema } from '@/modules/content/domain';
import {
  validationRuleFindingSchemaV1,
  validationRuleIdSchema,
  validationRuleTargetSchema,
  validationRuleVersionSchema,
  type ValidationRuleFindingV1,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';

const validationRuleIdentitySchemaV1 = z.strictObject({
  ruleId: validationRuleIdSchema,
  ruleVersion: validationRuleVersionSchema,
  definitionHash: sha256Schema,
  target: validationRuleTargetSchema,
});

export type ValidationRuleDefinition = Readonly<{
  ruleId: string;
  ruleVersion: string;
  definitionHash: string;
  target: z.infer<typeof validationRuleTargetSchema>;
  evaluate: (
    snapshot: ValidationSnapshotDataV1,
  ) => readonly ValidationRuleFindingV1[] | Promise<readonly ValidationRuleFindingV1[]>;
}>;

export function defineValidationRule(
  definition: ValidationRuleDefinition,
): ValidationRuleDefinition {
  const identity = validationRuleIdentitySchemaV1.parse({
    ruleId: definition.ruleId,
    ruleVersion: definition.ruleVersion,
    definitionHash: definition.definitionHash,
    target: definition.target,
  });
  if (typeof definition.evaluate !== 'function') {
    throw new TypeError('A validation rule requires a code-owned evaluate function');
  }
  return Object.freeze({ ...identity, evaluate: definition.evaluate });
}

/** Hashes an explicit, reviewable semantics fingerprint; never Function.toString(). */
export function defineHashedValidationRule(
  definition: Omit<ValidationRuleDefinition, 'definitionHash'> & Readonly<{
    /**
     * Review token for the complete rule semantics and relevant parser policy.
     * It must change whenever behavior changes. It is deliberately explicit:
     * runtime source serialization is unstable and Function.toString() is not
     * an integrity boundary.
     */
    semanticFingerprint: string;
  }>,
): ValidationRuleDefinition {
  const { semanticFingerprint: rawSemanticFingerprint, ...rule } = definition;
  const semanticFingerprint = z.string()
    .min(1)
    .max(512)
    .regex(/^[a-z0-9][a-z0-9._:-]*$/u)
    .parse(rawSemanticFingerprint);
  const definitionHash = createHash('sha256')
    .update('workshop-validation-rule\0', 'utf8')
    .update(definition.ruleId, 'utf8')
    .update('\0', 'utf8')
    .update(definition.ruleVersion, 'utf8')
    .update('\0', 'utf8')
    .update(definition.target, 'utf8')
    .update('\0', 'utf8')
    .update(semanticFingerprint, 'utf8')
    .digest('hex');
  return defineValidationRule({ ...rule, definitionHash });
}

export function parseRuleFindings(
  findings: readonly ValidationRuleFindingV1[],
): readonly ValidationRuleFindingV1[] {
  return Object.freeze(findings.map((finding) => (
    validationRuleFindingSchemaV1.parse(finding)
  )));
}
