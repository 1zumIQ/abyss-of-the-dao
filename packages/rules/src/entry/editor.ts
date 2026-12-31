import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';

import {
  authoringTavernInstallabilityBinding,
  characterAuthoringRule,
  characterNameRule,
  entryContentSchemaRule,
} from './content-rules';
import { rulesEntryKind, type AuthoringEntryFinding } from './kinds';

export { ENTRY_RECURSION_ACTIVATION_FINDING_CODE } from './kinds/entity';

const entryRecursionActivationRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  ruleId: 'entry.recursion_activation',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).recursionFindings?.(entry) ?? [],
});

/**
 * What the editor checks while an entry is typed. Script code is checked where
 * a script arrives, on import and submission: draft pages edit no script body,
 * and must not load the JavaScript parser that `./index` reaches.
 */
export const editorEntryRuleset = defineRuleset<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  rulesetVersion: 'editor-entry.v2',
  rules: [
    { definition: characterNameRule, severity: 'error' },
    { definition: characterAuthoringRule, severity: 'error' },
    { definition: entryContentSchemaRule, severity: 'error' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    { definition: entryRecursionActivationRule, severity: 'warning' },
  ],
});
