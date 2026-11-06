import { tavernInstallabilityRule } from '@daoyuan/rules/tavern-projection';
import {
  defineRule,
  defineRuleset,
  scopeRule,
  type RuleBinding,
} from '@daoyuan/rule-engine/engine';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';

import { rulesEntryKind, type AuthoringEntryFinding } from './kinds';

export {
  ENTRY_RECURSION_ACTIVATION_FINDING_CODE,
  tavernHelperScriptModule,
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  type AuthoringEntryFinding,
  type ScriptCodeFindingCode,
  type TavernHelperScriptModule,
} from './kinds';

/** Authoring policy only; shipped schemas continue accepting historical names. */
export const characterNameRule = defineRule<WorkshopDraftEntry, AuthoringEntryFinding>({
  ruleId: 'character.name',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).nameFindings?.(entry) ?? [],
});

export const characterAuthoringRule = defineRule<WorkshopDraftEntry, AuthoringEntryFinding>({
  ruleId: 'character.authoring',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).authoringFindings?.(entry) ?? [],
});

const entryContentSchemaRule = defineRule<WorkshopDraftEntry, AuthoringEntryFinding>({
  ruleId: 'entry.content_schema',
  ruleVersion: '1',
  target: 'entries',
  evaluate(entry) {
    const parsed = rulesEntryKind(entry.type).parseContent(entry.content);
    return parsed.success ? [] : parsed.error.issues.map((schemaIssue) => ({
      code: 'entry_content_schema_invalid',
      message: schemaIssue.message,
      path: [
        'content',
        ...schemaIssue.path.map((segment) => (
          typeof segment === 'symbol' ? String(segment) : segment
        )),
      ],
      schemaIssue,
    }));
  },
});

export const authoringTavernInstallabilityBinding: RuleBinding<
  WorkshopDraftEntry,
  AuthoringEntryFinding
> = scopeRule(tavernInstallabilityRule, {
  // Incomplete authoring fields, including source images, keep the same strict
  // entry gate as publishing. Field diagnostics own these failures.
  select: (entry: WorkshopDraftEntry) => rulesEntryKind(entry.type).tavernProjections(entry),
  mapFinding: (finding, scope): AuthoringEntryFinding => ({
    ...finding,
    path: [...scope, ...finding.path],
  }),
});

export const scriptCodeRule = defineRule<WorkshopDraftEntry, AuthoringEntryFinding>({
  ruleId: 'script.code',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).codeFindings?.(entry) ?? [],
});

const entryRecursionActivationRule = defineRule<WorkshopDraftEntry, AuthoringEntryFinding>({
  ruleId: 'entry.recursion_activation',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).recursionFindings?.(entry) ?? [],
});

export const editorEntryRuleset = defineRuleset<WorkshopDraftEntry, AuthoringEntryFinding>({
  rulesetVersion: 'editor-entry.v2',
  rules: [
    { definition: characterNameRule, severity: 'error' },
    { definition: characterAuthoringRule, severity: 'error' },
    { definition: entryContentSchemaRule, severity: 'error' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    { definition: scriptCodeRule, severity: 'warning' },
    { definition: entryRecursionActivationRule, severity: 'warning' },
  ],
});

export const tavernJsonImportEntryRuleset = defineRuleset<
  WorkshopDraftEntry,
  AuthoringEntryFinding
>({
  rulesetVersion: 'tavern-json-import-entry.v2',
  rules: [
    { definition: entryContentSchemaRule, severity: 'warning' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    // Script code diagnostics are advisory in import, editor and submission.
    { definition: scriptCodeRule, severity: 'warning' },
  ],
});
