import 'server-only';

import {
  isWorkshopEntryResourceReference,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { materializeSubmittedEntries } from '@daoyuan/domain/submission/materialize';
import { verifyLegacyEntryContentRecord } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

import type { ReviewQueueItemV1 } from '@daoyuan/review/domain';

import type { ReviewSubmissionRead } from './persistence';
import { reviewFailure } from './review-access';

/** Reads a package's verified entry-content resources for one operation. */
export type ReviewEntryContentResolverFactory = (packageRecordId: string) => EntryContentResolver | Promise<EntryContentResolver>;

type SubmittedEntries = ReviewSubmissionRead['content']['entries'];
type NativeSubmittedEntry = Readonly<{ type: SubmittedEntries[string]['type']; content: unknown }>;

/**
 * The native bodies of the named submitted entries, in the form publication
 * compiles from. Inline entries are returned as stored. A Regex/script entry
 * is a resource reference: its resource is read from the submission's own
 * package and verified, and a frozen record whose bodies moved to resources is
 * first checked against its recorded identity. Any failure is a data integrity failure, never a partial
 * body. Callers name only entries they must inspect; nothing else is fetched.
 */
export async function readNativeSubmissionEntries(
  submission: Readonly<{
    queueItem: Readonly<Pick<ReviewQueueItemV1, 'packageRecordId'>>;
    content: ReviewSubmissionRead['content'];
    storedContent: ReviewSubmissionRead['storedContent'];
  }>,
  entryIds: readonly string[],
  entryContent: ReviewEntryContentResolverFactory,
): Promise<Readonly<Record<string, NativeSubmittedEntry>>> {
  const { entries } = submission.content;
  const selected = Object.fromEntries(entryIds.flatMap((entryId) => (
    Object.hasOwn(entries, entryId) ? [[entryId, entries[entryId]!]] : []
  )));
  if (!Object.values(selected).some(isWorkshopEntryResourceReference)) {
    return selected as Readonly<Record<string, NativeSubmittedEntry>>;
  }
  try {
    const resolver = await entryContent(submission.queueItem.packageRecordId);
    const { storedContent } = submission;
    if (!await verifyLegacyEntryContentRecord(storedContent.envelope, storedContent, resolver, canonicalJsonIdentity)) {
      throw new Error('Frozen submission content does not match its recorded identity');
    }
    return await materializeSubmittedEntries(selected, submission.content.contentVersion, resolver) as Readonly<
      Record<string, NativeSubmittedEntry>
    >;
  } catch (cause) {
    throw reviewFailure('REVIEW_DATA_INTEGRITY_FAILED', undefined, { cause });
  }
}
