import 'server-only';

import { createValidationRulesetRegistry } from './registry';
import {
  archiveClosureRule,
  packageIdentitySemverRule,
  relationsGraphRule,
  resourceReferencesRule,
  submissionSchemaRule,
  unusedAssetsRule,
} from './rules';

export const ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION = '2026-07-18.v1' as const;

/** The only V1 executable ruleset: code review and deployment own activation. */
export const activeWorkshopValidationRuleset = createValidationRulesetRegistry({
  rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
  rules: [
    { definition: submissionSchemaRule, severity: 'error' },
    { definition: packageIdentitySemverRule, severity: 'error' },
    { definition: relationsGraphRule, severity: 'error' },
    { definition: resourceReferencesRule, severity: 'error' },
    { definition: archiveClosureRule, severity: 'error' },
    { definition: unusedAssetsRule, severity: 'warning' },
  ],
});
