import type { SubmissionEntryKind } from './behavior';
import { normalizeInteger, normalizeNullableInteger } from '@daoyuan/domain/entry-content/draft-content';

export const regexSubmissionKind: SubmissionEntryKind<'regex'> = (content) => ({
  ...content,
  substituteRegex: normalizeInteger(content.substituteRegex),
  minDepth: normalizeNullableInteger(content.minDepth),
  maxDepth: normalizeNullableInteger(content.maxDepth),
});
