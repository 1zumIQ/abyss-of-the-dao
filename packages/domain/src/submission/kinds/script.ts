import type { SubmissionEntryKind } from './behavior';

/** Script bodies are submitted as authored. */
export const scriptSubmissionKind: SubmissionEntryKind<'script'> = {
  releasedEntry: (entry) => ({ type: entry.type, content: entry.content }),
};
