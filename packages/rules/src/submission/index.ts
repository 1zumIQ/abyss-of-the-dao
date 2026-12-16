import 'server-only';

import { defineRuleset } from '@daoyuan/rule-engine/engine';

import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';

import {
  archiveClosureRule,
  archivePayloadRule,
  characterAuthoringRule,
  characterNameRule,
  characterPoolDlcDependencyRule,
  entryReplacementRule,
  packageIdentitySemverRule,
  relationsGraphRule,
  resourceReferencesRule,
  scriptCodeRule,
  submissionSchemaRule,
  tavernInstallabilityRule,
  unusedAssetsRule,
} from './rules';
import type { WorkshopValidationRuleInput } from './replacements';
import { ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION } from './ruleset-version';

export {
  analyzeSubmissionReplacements,
  createWorkshopReplacementOriginals,
  WorkshopReplacementSourceUnavailableError,
  workshopReplacementOriginalRequests,
  workshopSubmissionScriptEntrySources,
  type WorkshopReplacementAnalysis,
  type WorkshopReplacementEvaluation,
  type WorkshopReplacementMerge,
  type WorkshopReplacementOriginal,
  type WorkshopReplacementOriginalRequest,
  type WorkshopReplacementOriginals,
  type WorkshopSubmissionReplacementAnalysis,
  type WorkshopValidationRuleInput,
} from './replacements';

/** Code review and deployment own activation of the author validation ruleset. */
export const activeWorkshopValidationRuleset = defineRuleset<
  WorkshopValidationRuleInput,
  ValidationRuleFindingV1
>({
  rulesetVersion: ACTIVE_WORKSHOP_VALIDATION_RULESET_VERSION,
  rules: [
    { definition: submissionSchemaRule, severity: 'error' },
    { definition: entryReplacementRule, severity: 'error' },
    { definition: characterNameRule, severity: 'error' },
    { definition: characterAuthoringRule, severity: 'error' },
    { definition: characterPoolDlcDependencyRule, severity: 'error' },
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
