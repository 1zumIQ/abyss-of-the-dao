import 'server-only';

import {
  locatorForSubmissionPath,
  projectValidationSnapshotToSubmissionContent,
} from '@/modules/validation/domain';

import { defineHashedValidationRule } from '../types';
import { ruleFinding } from './helpers';

function ownedBySchemaRule(path: readonly PropertyKey[]): boolean {
  const [area, field] = path;
  if (area === 'dependencies' || area === 'conflicts' || area === 'ordering') return false;
  if (area === 'package' && field === 'version') return false;
  return true;
}

export const submissionSchemaRule = defineHashedValidationRule({
  ruleId: 'submission.schema',
  ruleVersion: '1',
  semanticFingerprint: 'strict-submission-normalization-and-complete-zod-issues-v1',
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
