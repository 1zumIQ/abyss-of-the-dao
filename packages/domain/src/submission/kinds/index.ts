import type {
  WorkshopDraftAddedEntry,
  WorkshopDraftEntry,
  WorkshopDraftReplacementEntry,
} from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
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

/**
 * The submitted form of one added Draft entry: its body with Tavern's
 * string-typed integers normalized. An entry of a version without operations
 * states none, and neither does its submitted form.
 */
export function submissionReleasedEntry(
  entry: Omit<WorkshopDraftAddedEntry, 'operation'> & Readonly<{ operation?: 'add' }>,
): Readonly<{ type: WorkshopDraftEntry['type']; operation?: 'add'; content: unknown }> {
  const kind = submissionEntryKind(entry.type) as SubmissionEntryKind<WorkshopEntryKind>;
  const { content } = kind.releasedEntry(entry as WorkshopDraftAddedEntry);
  return entry.operation === undefined
    ? { type: entry.type, content }
    : { type: entry.type, operation: entry.operation, content };
}

/**
 * The submitted form of one Draft entry. A replacement is submitted as
 * authored: its patch is evaluated as written, and the released schema then
 * requires at least one operation.
 */
export function submissionEntry(
  entry: WorkshopDraftEntry,
): ReturnType<typeof submissionReleasedEntry> | WorkshopDraftReplacementEntry {
  return isWorkshopReplacementEntry(entry) ? entry : submissionReleasedEntry(entry);
}
