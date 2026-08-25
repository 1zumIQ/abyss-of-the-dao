import 'server-only';

import { z } from 'zod';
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
  target: validationRuleTargetSchema,
});

export type ValidationRuleDefinition = Readonly<{
  ruleId: string;
  ruleVersion: string;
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
    target: definition.target,
  });
  if (typeof definition.evaluate !== 'function') {
    throw new TypeError('A validation rule requires a code-owned evaluate function');
  }
  return Object.freeze({ ...identity, evaluate: definition.evaluate });
}

export function parseRuleFindings(
  findings: readonly ValidationRuleFindingV1[],
): readonly ValidationRuleFindingV1[] {
  return Object.freeze(findings.map((finding) => (
    validationRuleFindingSchemaV1.parse(finding)
  )));
}
