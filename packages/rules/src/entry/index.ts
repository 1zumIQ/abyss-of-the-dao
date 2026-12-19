import { tavernInstallabilityRule } from '@daoyuan/rules/tavern-projection';
import {
  defineRule,
  defineRuleset,
  scopeRule,
  type RuleBinding,
} from '@daoyuan/rule-engine/engine';
import type { WorkshopDraftAddedEntry, WorkshopEntryKind } from '@daoyuan/domain/entry-content';

import { entryTavernProjections } from './kinds/effective';
import { rulesEntryKind, type AuthoringEntryFinding } from './kinds';

export {
  ENTRY_RECURSION_ACTIVATION_FINDING_CODE,
  tavernHelperScriptModule,
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  type AuthoringEntryFinding,
  type ScriptCodeFindingCode,
  type TavernHelperScriptModule,
} from './kinds';

/**
 * The addition the entry rules judge for a replacement's patched result, so
 * that a patch is held to the content rules of the entry it produces. Pass
 * only content that already passed the kind's patched-content schema
 * (`workshopPatchedEntryContentSchema`); identity fields, including the
 * name, are the target's and cannot be changed by the patch.
 */
export function patchedEntryAsAddition(kind: WorkshopEntryKind, content: unknown): WorkshopDraftAddedEntry {
  return rulesEntryKind(kind).patchedResultAsAddition(content);
}

/** Authoring policy only; shipped schemas continue accepting historical names. */
export const characterNameRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  ruleId: 'character.name',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).nameFindings?.(entry) ?? [],
});

export const characterAuthoringRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  ruleId: 'character.authoring',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).authoringFindings?.(entry) ?? [],
});

const entryContentSchemaRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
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

type InstallabilityEntry = WorkshopDraftAddedEntry | Readonly<{
  operation: 'replace';
  type: WorkshopEntryKind;
  /** Already evaluated against the original and checked by the patched body schema. */
  content: unknown;
}>;

export const authoringTavernInstallabilityBinding: RuleBinding<
  InstallabilityEntry,
  AuthoringEntryFinding
> = scopeRule(tavernInstallabilityRule, {
  // Incomplete authoring fields, including source images, keep the same strict
  // entry gate as publishing. Field diagnostics own these failures.
  select: (entry: InstallabilityEntry) => entry.operation === 'replace'
    ? entryTavernProjections(entry.type, entry.content)
    : rulesEntryKind(entry.type).tavernProjections(entry),
  mapFinding: (finding, scope): AuthoringEntryFinding => ({
    ...finding,
    path: [...scope, ...finding.path],
  }),
});

export const scriptCodeRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  ruleId: 'script.code',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).codeFindings?.(entry) ?? [],
});

const entryRecursionActivationRule = defineRule<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
  ruleId: 'entry.recursion_activation',
  ruleVersion: '1',
  target: 'entries',
  evaluate: (entry) => rulesEntryKind(entry.type).recursionFindings?.(entry) ?? [],
});

export const editorEntryRuleset = defineRuleset<WorkshopDraftAddedEntry, AuthoringEntryFinding>({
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
  WorkshopDraftAddedEntry,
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
