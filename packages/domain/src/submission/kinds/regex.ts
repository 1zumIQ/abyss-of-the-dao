import type { SubmissionEntryKind } from './behavior';
import { normalizeInteger, normalizeNullableInteger } from '@daoyuan/domain/entry-content/draft-content';

export const regexSubmissionKind: SubmissionEntryKind<'regex'> = {
  releasedEntry: (entry) => ({
    type: entry.type,
    content: {
      ...entry.content,
      substituteRegex: normalizeInteger(entry.content.substituteRegex),
      minDepth: normalizeNullableInteger(entry.content.minDepth),
      maxDepth: normalizeNullableInteger(entry.content.maxDepth),
    },
  }),
};
