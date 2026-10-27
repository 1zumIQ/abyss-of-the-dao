import {
  prepareWorkshopDymodTavernProjection,
  tavernInstallabilityRule,
} from '@daoyuan/rules/tavern-projection';
import {
  defineRule,
  defineRuleset,
  scopeRule,
  type RuleBinding,
} from '@daoyuan/rule-engine/engine';
import type { z } from 'zod';

import type { DraftEntryV3 } from '@daoyuan/domain/mod-content/draft';
import {
  regexEntrySchemaV1,
  scriptEntrySchemaV1,
  worldbookEntitySchemaV1,
} from '@daoyuan/domain/mod-content/entries';
import { isValidCharacterName } from '@daoyuan/domain/mod-content/character-name';

import {
  analyzeTavernHelperScriptCode,
  type ScriptCodeTextRange,
} from './script-code';

export {
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  type ScriptCodeFindingCode,
} from './script-code';

export type AuthoringEntryFinding = Readonly<{
  code: string;
  message: string;
  path: readonly (string | number)[];
  schemaIssue?: z.core.$ZodIssue;
  /** Position inside the text field at `path`, for code findings. */
  textRange?: ScriptCodeTextRange;
}>;

function parseEntryContent(entry: DraftEntryV3) {
  if (entry.type === 'script') return scriptEntrySchemaV1.safeParse(entry.content);
  return entry.type === 'regex'
    ? regexEntrySchemaV1.safeParse(entry.content)
    : worldbookEntitySchemaV1.safeParse(entry.content);
}

/** Authoring policy only; shipped schemas continue accepting historical names. */
export const characterNameRule = defineRule<DraftEntryV3, AuthoringEntryFinding>({
  ruleId: 'character.name',
  ruleVersion: '1',
  target: 'entries',
  evaluate(entry) {
    return entry.type === 'character' && !isValidCharacterName(entry.content.displayName)
      ? [{
        code: 'character_name_contains_forbidden_character',
        message: 'Character names cannot contain colons or underscores. Enter the name directly; a middle dot is allowed.',
        path: ['content', 'displayName'],
      }]
      : [];
  },
});

const entryContentSchemaRule = defineRule<DraftEntryV3, AuthoringEntryFinding>({
  ruleId: 'entry.content_schema',
  ruleVersion: '1',
  target: 'entries',
  evaluate(entry) {
    const parsed = parseEntryContent(entry);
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
  DraftEntryV3,
  AuthoringEntryFinding
> = scopeRule(tavernInstallabilityRule, {
  select(entry: DraftEntryV3) {
    // Incomplete authoring fields, including source images, keep the same strict
    // entry gate as publishing. Field diagnostics own these failures.
    // Native Tavern Helper scripts store every released field unchanged, so
    // the lossy Worldbook and Regex Tavern projections have no script analogue.
    if (entry.type === 'script') return [];
    if (entry.type === 'regex') {
      const parsed = regexEntrySchemaV1.safeParse(entry.content);
      return parsed.success ? [{
        input: prepareWorkshopDymodTavernProjection({ kind: 'regex', content: parsed.data }),
        scope: ['content'],
      }] : [];
    }
    const parsed = worldbookEntitySchemaV1.safeParse(entry.content);
    return parsed.success ? [{
      input: prepareWorkshopDymodTavernProjection({
        kind: entry.type,
        content: parsed.data.worldbook,
      }),
      scope: ['content', 'worldbook'],
    }] : [];
  },
  mapFinding: (finding, scope): AuthoringEntryFinding => ({
    ...finding,
    path: [...scope, ...finding.path],
  }),
});

/**
 * Tavern Helper script code must be a self-contained inline module: valid
 * syntax as the host embeds it, without loading other modules.
 */
export const scriptCodeRule = defineRule<DraftEntryV3, AuthoringEntryFinding>({
  ruleId: 'script.code',
  ruleVersion: '1',
  target: 'entries',
  evaluate(entry) {
    if (entry.type !== 'script') return [];
    return analyzeTavernHelperScriptCode(entry.content.content).map((finding) => ({
      code: finding.code,
      message: finding.message,
      path: ['content', 'content'],
      textRange: finding.textRange,
    }));
  },
});

export const ENTRY_RECURSION_ACTIVATION_FINDING_CODE = 'entry_recursion_activation_enabled';

const entryRecursionActivationRule = defineRule<DraftEntryV3, AuthoringEntryFinding>({
  ruleId: 'entry.recursion_activation',
  ruleVersion: '1',
  target: 'entries',
  evaluate(entry) {
    if (entry.type === 'regex' || entry.type === 'script') return [];
    const { exclude_recursion, prevent_recursion } = entry.content.worldbook.extensions;
    if (exclude_recursion !== true || prevent_recursion !== true) {
      return [{
        code: ENTRY_RECURSION_ACTIVATION_FINDING_CODE,
        message: 'Recursive activation is enabled for this entry. Review and confirm it.',
        path: [
          'content',
          'worldbook',
          'extensions',
          prevent_recursion !== true ? 'prevent_recursion' : 'exclude_recursion',
        ],
      }];
    }
    return [];
  },
});

export const editorEntryRuleset = defineRuleset<DraftEntryV3, AuthoringEntryFinding>({
  rulesetVersion: 'editor-entry.v2',
  rules: [
    { definition: characterNameRule, severity: 'error' },
    { definition: entryContentSchemaRule, severity: 'error' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    { definition: scriptCodeRule, severity: 'error' },
    { definition: entryRecursionActivationRule, severity: 'warning' },
  ],
});

export const tavernJsonImportEntryRuleset = defineRuleset<
  DraftEntryV3,
  AuthoringEntryFinding
>({
  rulesetVersion: 'tavern-json-import-entry.v2',
  rules: [
    { definition: entryContentSchemaRule, severity: 'warning' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    // Imported code may be fixed in the Draft; Validation blocks publication.
    { definition: scriptCodeRule, severity: 'warning' },
  ],
});
