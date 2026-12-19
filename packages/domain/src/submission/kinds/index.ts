import type {
  WorkshopEntryAddition,
  WorkshopDraftReplacementEntry,
} from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { SubmissionEntryKind } from './behavior';
import { entitySubmissionKind } from './entity';
import { regexSubmissionKind } from './regex';
import { scriptSubmissionKind } from './script';

type SubmissionEntryKinds = { readonly [Kind in WorkshopEntryKind]: SubmissionEntryKind<Kind> };

const SUBMISSION_ENTRY_KINDS: SubmissionEntryKinds = {
  worldbook: entitySubmissionKind,
  character: entitySubmissionKind,
  regex: regexSubmissionKind,
  script: scriptSubmissionKind,
};

/**
 * The submitted form of one Draft entry. A replacement is submitted as
 * authored: its patch is evaluated as written, and the released schema then
 * requires a nonempty JSON Patch or a text patch.
 */
export function submissionEntry<Kind extends WorkshopEntryKind>(
  entry: WorkshopEntryAddition<Kind, 'draft'> | WorkshopDraftReplacementEntry,
) {
  if (isWorkshopReplacementEntry(entry)) return entry;
  const content = SUBMISSION_ENTRY_KINDS[entry.type](entry.content);
  return entry.operation === undefined
    ? { type: entry.type, content }
    : { type: entry.type, operation: entry.operation, content };
}
