import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import { openingPresetDataSchema } from '@daoyuan/catalog/opening/contracts';
import {
  locatorForSubmissionPath,
  projectValidationSnapshotToSubmissionContent,
  type ValidationRuleFindingV1,
  type ValidationSnapshotDataV2,
} from '@/modules/validation/domain';

import { ruleFinding } from '../rule-findings';

function ownedBySchemaRule(path: readonly PropertyKey[]): boolean {
  const [area, field] = path;
  if (area === 'dependencies' || area === 'conflicts' || area === 'ordering') return false;
  if (area === 'package' && field === 'version') return false;
  return true;
}

export const submissionSchemaRule = defineRule<ValidationSnapshotDataV2, ValidationRuleFindingV1>({
  ruleId: 'submission.schema',
  ruleVersion: '3',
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
      .filter(({ path }) => ownedBySchemaRule(path))
      .map(({ path, message }) => ruleFinding(
        'submission_schema_invalid',
        message,
        locatorForSubmissionPath(path),
      ));
  },
});
