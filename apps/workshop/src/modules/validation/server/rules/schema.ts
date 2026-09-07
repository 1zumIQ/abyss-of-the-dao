import 'server-only';

import { defineRule } from '@daoyuan/rule-engine/engine';
import {
  locatorForSubmissionPath,
  projectValidationSnapshotToSubmissionContent,
  type ValidationRuleFindingV1,
  type ValidationSnapshotDataV2,
} from '@/modules/validation/domain';

import { ruleFinding } from './helpers';

function ownedBySchemaRule(path: readonly PropertyKey[]): boolean {
  const [area, field] = path;
  if (area === 'dependencies' || area === 'conflicts' || area === 'ordering') return false;
  if (area === 'package' && field === 'version') return false;
  return true;
}

export const submissionSchemaRule = defineRule<ValidationSnapshotDataV2, ValidationRuleFindingV1>({
  ruleId: 'submission.schema',
  ruleVersion: '2',
  target: 'snapshot',
  evaluate(snapshot) {
    const projection = projectValidationSnapshotToSubmissionContent(snapshot);
    if (projection.success) return [];
    return projection.issues
      .filter(({ path }) => ownedBySchemaRule(path))
      .map(({ path, message }) => ruleFinding(
        'submission_schema_invalid',
        message,
        locatorForSubmissionPath(path),
      ));
  },
});
