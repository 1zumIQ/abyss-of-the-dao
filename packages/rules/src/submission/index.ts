import 'server-only';

import { defineRuleset } from '@daoyuan/rule-engine/engine';

import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import {
  archiveClosureRule,
  archivePayloadRule,
  characterInjectionDependencyRule,
  characterNameRule,
  characterAuthoringRule,
  packageIdentitySemverRule,
  relationsGraphRule,
  resourceReferencesRule,
  scriptCodeRule,
  submissionSchemaRule,
  tavernInstallabilityRule,
  unusedAssetsRule,
} from './rules';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from './ruleset-version';

/** Code review and deployment own activation of the author validation ruleset. */
export const activeWorkshopValidationRuleset = defineRuleset<
  ValidationSnapshotDataV3,
  ValidationRuleFindingV1
>({
  rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
  rules: [
    { definition: submissionSchemaRule, severity: 'error' },
    { definition: characterNameRule, severity: 'error' },
    { definition: characterAuthoringRule, severity: 'error' },
    { definition: characterInjectionDependencyRule, severity: 'error' },
    { definition: tavernInstallabilityRule, severity: 'error' },
    { definition: scriptCodeRule, severity: 'warning' },
    { definition: packageIdentitySemverRule, severity: 'error' },
    { definition: relationsGraphRule, severity: 'error' },
    { definition: resourceReferencesRule, severity: 'error' },
    { definition: archiveClosureRule, severity: 'error' },
    { definition: archivePayloadRule, severity: 'error' },
    { definition: unusedAssetsRule, severity: 'warning' },
  ],
});
