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

import type { DraftEntryV1 } from '@daoyuan/domain/mod-content/draft';
import { regexEntrySchemaV1, worldbookEntitySchemaV1 } from '@daoyuan/domain/mod-content/entries';
import { isValidCharacterName } from '@daoyuan/domain/mod-content/character-name';

export type AuthoringEntryFinding = Readonly<{
  code: string;
  message: string;
  path: readonly (string | number)[];
  schemaIssue?: z.core.$ZodIssue;
}>;

function parseEntryContent(entry: DraftEntryV1) {
  return entry.type === 'regex'
    ? regexEntrySchemaV1.safeParse(entry.content)
    : worldbookEntitySchemaV1.safeParse(entry.content);
}

/** Authoring policy only; shipped schemas continue accepting historical names. */
export const characterNameRule = defineRule<DraftEntryV1, AuthoringEntryFinding>({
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

const entryContentSchemaRule = defineRule<DraftEntryV1, AuthoringEntryFinding>({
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
  DraftEntryV1,
  AuthoringEntryFinding
> = scopeRule(tavernInstallabilityRule, {
  select(entry: DraftEntryV1) {
    // Incomplete authoring fields, including source images, keep the same strict
    // entry gate as publishing. Field diagnostics own these failures.
    const parsed = parseEntryContent(entry);
    if (!parsed.success) return [];
    if ('worldbook' in parsed.data) {
      return [{
        input: prepareWorkshopDymodTavernProjection({
          kind: entry.type === 'character' ? 'character' : 'worldbook',
          content: parsed.data.worldbook,
        }),
        scope: ['content', 'worldbook'],
      }];
    }
    return [{
      input: prepareWorkshopDymodTavernProjection({ kind: 'regex', content: parsed.data }),
      scope: ['content'],
    }];
  },
  mapFinding: (finding, scope): AuthoringEntryFinding => ({
    ...finding,
    path: [...scope, ...finding.path],
  }),
});

export const ENTRY_RECURSION_ACTIVATION_FINDING_CODE = 'entry_recursion_activation_enabled';

const entryRecursionActivationRule = defineRule<DraftEntryV1, AuthoringEntryFinding>({
  ruleId: 'entry.recursion_activation',
  ruleVersion: '1',
  target: 'entries',
  evaluate(entry) {
    if (entry.type === 'regex') return [];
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

export const editorEntryRuleset = defineRuleset<DraftEntryV1, AuthoringEntryFinding>({
  rulesetVersion: 'editor-entry.v1',
  rules: [
    { definition: characterNameRule, severity: 'error' },
    { definition: entryContentSchemaRule, severity: 'error' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
    { definition: entryRecursionActivationRule, severity: 'warning' },
  ],
});

export const tavernJsonImportEntryRuleset = defineRuleset<
  DraftEntryV1,
  AuthoringEntryFinding
>({
  rulesetVersion: 'tavern-json-import-entry.v1',
  rules: [
    { definition: entryContentSchemaRule, severity: 'warning' },
    { definition: authoringTavernInstallabilityBinding, severity: 'error' },
  ],
});
