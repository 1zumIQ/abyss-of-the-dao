import 'server-only';

import { createValidationRulesetRegistry } from './registry';
import {
  archiveClosureRule,
  characterNameRule,
  packageIdentitySemverRule,
  relationsGraphRule,
  resourceReferencesRule,
  submissionSchemaRule,
  tavernInstallabilityRule,
  unusedAssetsRule,
} from './rules';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from './ruleset-version';

/** The only executable ruleset: code review and deployment own activation. */
export const activeWorkshopValidationRuleset = createValidationRulesetRegistry({
  rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
  rules: [
    { definition: submissionSchemaRule, severity: 'error' },
    { definition: characterNameRule, severity: 'error' },
    { definition: tavernInstallabilityRule, severity: 'error' },
    { definition: packageIdentitySemverRule, severity: 'error' },
    { definition: relationsGraphRule, severity: 'error' },
    { definition: resourceReferencesRule, severity: 'error' },
    { definition: archiveClosureRule, severity: 'error' },
    { definition: unusedAssetsRule, severity: 'warning' },
  ],
});
