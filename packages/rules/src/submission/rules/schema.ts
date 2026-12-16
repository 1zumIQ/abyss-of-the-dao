import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { openingPresetDataSchema } from '@daoyuan/domain/opening/contracts';
import {
  locatorForSubmissionPath,
} from '@daoyuan/rules/findings/locators';
import {
  projectValidationSnapshotToSubmissionContent,
} from '@daoyuan/domain/submission/content';
import {
  type ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';

import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { workshopEntryPatchTargetSchema } from '@daoyuan/domain/entry-patch';

import { ruleFinding } from '../findings';
import type { WorkshopValidationRuleInput } from '../replacements';

function ownedBySchemaRule(path: readonly PropertyKey[]): boolean {
  const [area, field] = path;
  if (area === 'dependencies' || area === 'conflicts' || area === 'ordering') return false;
  if (area === 'package' && field === 'version') return false;
  return true;
}

/**
 * A well-formed replacement target whose owner is the package itself or no
 * direct dependency is the replacement rule's author-facing finding; the
 * submission schema only backstops it.
 */
function ownedByReplacementRule(snapshot: WorkshopValidationRuleInput, path: readonly PropertyKey[]): boolean {
  const [area, entryId, field, member] = path;
  if (area !== 'entries' || typeof entryId !== 'string' || field !== 'target' || member !== 'packageId') return false;
  const entry = snapshot.draft.data.entries[entryId];
  return entry !== undefined
    && isWorkshopReplacementEntry(entry)
    && workshopEntryPatchTargetSchema.safeParse(entry.target).success;
}

/** Version 4 leaves replacement owner issues to the replacement rule. */
export const submissionSchemaRule = defineRule<WorkshopValidationRuleInput, ValidationRuleFindingV1>({
  ruleId: 'submission.schema',
  ruleVersion: '4',
  target: 'snapshot',
  evaluate(snapshot) {
    const projection = projectValidationSnapshotToSubmissionContent(snapshot);
    if (projection.success) {
      // Older inline drafts may fit storage but exceed the directory/export budget.
      return Object.entries(projection.data.openingPresets).flatMap(([entryId, preset]) => {
        const result = openingPresetDataSchema.safeParse({ ...preset, entryId });
        return result.success ? [] : result.error.issues.map(({ path, message }) => ruleFinding(
          'submission_schema_invalid', message,
          locatorForSubmissionPath(['openingPresets', entryId, ...path]),
        ));
      });
    }
    return projection.issues
      .filter(({ path }) => ownedBySchemaRule(path) && !ownedByReplacementRule(snapshot, path))
      .map(({ path, message }) => ruleFinding(
        'submission_schema_invalid',
        message,
        locatorForSubmissionPath(path),
      ));
  },
});
