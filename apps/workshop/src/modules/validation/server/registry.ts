import 'server-only';

import {
  validationSeveritySchema,
  validationRulesetVersionSchema,
} from '@/modules/validation/domain';

import {
  defineValidationRule,
  type ValidationRuleDefinition,
} from './types';

export type RegisteredValidationRule = Readonly<{
  definition: ValidationRuleDefinition;
  severity: 'error' | 'warning' | 'info';
}>;

export type ValidationRulesetRegistry = Readonly<{
  rulesetVersion: string;
  rules: readonly RegisteredValidationRule[];
}>;

export function createValidationRulesetRegistry(input: Readonly<{
  rulesetVersion: string;
  rules: readonly Readonly<{
    definition: ValidationRuleDefinition;
    severity: 'error' | 'warning' | 'info';
  }>[];
}>): ValidationRulesetRegistry {
  const rulesetVersion = validationRulesetVersionSchema.parse(input.rulesetVersion);
  if (input.rules.length === 0) {
    throw new TypeError('A validation ruleset must contain at least one rule');
  }

  const ruleIds = new Set<string>();
  const rules = input.rules.map(({ definition, severity }) => {
    const parsedDefinition = defineValidationRule(definition);
    if (ruleIds.has(parsedDefinition.ruleId)) {
      throw new TypeError('A validation ruleset cannot register a ruleId more than once');
    }
    ruleIds.add(parsedDefinition.ruleId);
    return Object.freeze({
      definition: parsedDefinition,
      severity: validationSeveritySchema.parse(severity),
    });
  });
  return Object.freeze({ rulesetVersion, rules: Object.freeze(rules) });
}
