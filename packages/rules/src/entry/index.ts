import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';

import { authoringTavernInstallabilityBinding, entryContentSchemaRule } from './content-rules';
import type { AuthoringEntryFinding } from './kinds';
import { scriptCodeFindings } from './kinds/script-code-findings';

export {
  authoringTavernInstallabilityBinding,
  characterAuthoringRule,
  characterNameRule,
  patchedEntryAsAddition,
} from './content-rules';
export type { AuthoringEntryFinding } from './kinds';
export {
  tavernHelperScriptModule,
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  type ScriptCodeFindingCode,
  type TavernHelperScriptModule,
} from './kinds/script-code';

export const scriptCodeRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  ruleId: 'script.code',
  ruleVersion: '1',
  target: 'entries',
  evaluate: scriptCodeFindings,
});

export const tavernJsonImportEntryRuleset = defineRuleset<
  WorkshopDraftAddedEntry,
  AuthoringEntryFinding
>({
  rulesetVersion: 'tavern-json-import-entry.v2',
  rules: [
    { definition: entryContentSchemaRule, severity: 'warning' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    // Script code diagnostics are advisory in import and submission.
    { definition: scriptCodeRule, severity: 'warning' },
  ],
});
