import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { SubmissionEntryKind } from './behavior';
import { entitySubmissionKind } from './entity';
import { regexSubmissionKind } from './regex';
import { scriptSubmissionKind } from './script';

type SubmissionEntryKinds = { readonly [Kind in WorkshopEntryKind]: SubmissionEntryKind<Kind> };

const SUBMISSION_ENTRY_KINDS = {
  worldbook: entitySubmissionKind,
  character: entitySubmissionKind,
  regex: regexSubmissionKind,
  script: scriptSubmissionKind,
} satisfies SubmissionEntryKinds;

function submissionEntryKind<Kind extends WorkshopEntryKind>(kind: Kind): SubmissionEntryKind<Kind> {
  const kinds: SubmissionEntryKinds = SUBMISSION_ENTRY_KINDS;
  return kinds[kind];
}

/** The submitted form of one Draft entry. */
export function submissionReleasedEntry(entry: WorkshopDraftEntry): Readonly<{ type: WorkshopDraftEntry['type']; content: unknown }> {
  return submissionEntryKind(entry.type).releasedEntry(entry);
}
