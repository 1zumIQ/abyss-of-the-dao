import 'server-only';

import { scopeRule } from '@daoyuan/rule-engine/engine';

import { workshopAddedEntries } from '@daoyuan/domain/entry-content/facts';
import {
  authoringTavernInstallabilityBinding,
  patchedEntryAsAddition,
  characterNameRule as authoringCharacterNameRule,
  characterAuthoringRule as authoringCharacterRule,
  scriptCodeRule as authoringScriptCodeRule,
  type AuthoringEntryFinding,
} from '@daoyuan/rules/entry';
import {
  jsonPointerFromPath,
} from '@daoyuan/rules/findings/locators';
import { entryLocator, ruleFinding } from '../findings';
import { analyzeSubmissionReplacements, type WorkshopValidationRuleInput } from '../replacements';

const addedEntries = (input: WorkshopValidationRuleInput) => (
  workshopAddedEntries(input.draft.data.entries).map(([entryId, entry]) => ({ input: entry, scope: entryId }))
);

/**
 * A replacement is held to the content rules of the entry it produces: its
 * patched result at the highest owner version it was checked against. A
 * replacement the replacement rule rejects has no result to judge. Findings
 * keep the content pointer, which the editor shows on the patched result.
 */
const patchedEntries = (input: WorkshopValidationRuleInput) => (
  analyzeSubmissionReplacements(input).replacements.flatMap(({ entryId, kind, evaluation }) => {
    return !evaluation
      ? []
      : [{ input: patchedEntryAsAddition(kind, evaluation.content), scope: entryId }];
  })
);

const entryFindingScope = {
  mapFinding: (finding: AuthoringEntryFinding, entryId: string) => ruleFinding(
    finding.code,
    finding.message,
    entryLocator(entryId, jsonPointerFromPath(finding.path)),
    finding.textRange === undefined ? {} : { textRange: finding.textRange },
  ),
};

const snapshotEntryScope = {
  ...entryFindingScope,
  select: (input: WorkshopValidationRuleInput) => [...addedEntries(input), ...patchedEntries(input)],
};

/** Names are identity: a replacement keeps its target's name, so only additions are judged. */
export const characterNameRule = scopeRule(
  authoringCharacterNameRule,
  { ...entryFindingScope, select: addedEntries },
);

export const characterAuthoringRule = scopeRule(
  authoringCharacterRule,
  snapshotEntryScope,
);

// A patched body already passed its own content schema. Re-parsing it as an
// addition would also impose the wrong vocabulary on inherited images.
export const tavernInstallabilityRule = scopeRule(authoringTavernInstallabilityBinding, {
  ...entryFindingScope,
  select: (input: WorkshopValidationRuleInput) => [
    ...addedEntries(input),
    ...analyzeSubmissionReplacements(input).replacements.flatMap(({ entryId, kind, evaluation }) =>
      evaluation ? [{ input: { operation: 'replace' as const, type: kind, content: evaluation.content }, scope: entryId }] : []),
  ],
});

export const scriptCodeRule = scopeRule(
  authoringScriptCodeRule,
  snapshotEntryScope,
);
