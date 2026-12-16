import 'server-only';

import { workshopAddedEntries } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryContentVersion, WorkshopEntryKindAt } from '@daoyuan/domain/entry-content';

/** Kinds of every readable entry-content version. */
type WorkshopEntryKind = WorkshopEntryKindAt<WorkshopEntryContentVersion>;
import type { WorkshopEntryPatchJson } from '@daoyuan/domain/entry-patch';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { defineRule } from '@daoyuan/rule-engine/engine';
import type { ValidationRuleFindingV1 } from '@daoyuan/rules/findings';

import { rulesEntryKind } from '../../entry/kinds';
import { packageLocator, ruleFinding } from '../findings';
import { analyzeSubmissionReplacements, type WorkshopValidationRuleInput } from '../replacements';

function participates(kind: WorkshopEntryKind, content: WorkshopEntryPatchJson): boolean {
  const rules = rulesEntryKind(kind);
  return rules.requiresCharacterInjection?.(rules.patchedResultAsAddition(content)) === true;
}

/**
 * The official character-pool DLC rule. A release needs a direct dependency
 * on the DLC when it adds a participating Character, or when a replacement
 * turns participation on for its target: the target did not participate in
 * its original and participates in the patched result. A patch that leaves
 * participation as it was adds no requirement. Core alone, the retired
 * injection component and a transitive path are no substitute, and the DLC
 * itself is exempt.
 */
export const characterPoolDlcDependencyRule = defineRule<
  WorkshopValidationRuleInput,
  ValidationRuleFindingV1
>({
  ruleId: 'character.pool-dlc-dependency',
  ruleVersion: '1',
  target: 'relations',
  evaluate(input) {
    const { dlcPackageId } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
    const { entries, dependencies } = input.draft.data;
    if (input.packageId === dlcPackageId || Object.hasOwn(dependencies, dlcPackageId)) return [];
    const addsParticipant = workshopAddedEntries(entries).some(([, entry]) => (
      rulesEntryKind(entry.type).requiresCharacterInjection?.(entry) === true
    ));
    const analysis = addsParticipant ? null : analyzeSubmissionReplacements(input);
    const enablesParticipant = analysis !== null && [
      ...analysis.replacements.flatMap(({ kind, evaluation }) => evaluation ? [{ kind, ...evaluation }] : []),
      ...analysis.merges,
    ].some(({ kind, original, content }) => !participates(kind, original) && participates(kind, content));
    if (!addsParticipant && !enablesParticipant) return [];
    return [ruleFinding(
      'character_pool_dlc_dependency_required',
      `Characters that take part in beauty rankings or automatic encounters require the official character-pool DLC. Add ${dlcPackageId} as a direct dependency under Dependencies and conflicts, then select an available version or version range.`,
      packageLocator('/dependencies'),
    )];
  },
});
