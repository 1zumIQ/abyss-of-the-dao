import type { SubmissionEntryKind } from './behavior';
import { normalizeInteger, normalizeNullableInteger } from './numbers';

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
