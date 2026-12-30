import 'server-only';

import {
  isWorkshopEntryResourceReference,
  type EntryContentResolver,
} from '@daoyuan/domain/entry-content/resource';
import { materializeSubmittedEntries } from '@daoyuan/domain/submission/materialize';
import { verifyLegacyEntryContentRecord } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

import type { ReviewQueueItemV1 } from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { ReviewSubmissionRead } from './persistence';
import { reviewFailure } from './review-access';

function onlyInline<Entry extends { type: string }>(
  entries: Record<string, Entry>,
): entries is Record<string, Exclude<Entry, { source: unknown }>> {
  return !Object.values(entries).some(isWorkshopEntryResourceReference);
}

/** Reads a package's verified entry-content resources for one operation. */
export type ReviewEntryContentResolverFactory = (packageRecordId: string) => EntryContentResolver | Promise<EntryContentResolver>;

/**
 * The native bodies of the named entries of a submission, or of the release it
 * is compared with, in the form publication compiles from. Inline entries are returned as stored. A Regex/script entry
 * is a resource reference: its resource is read from the submission's own
 * package and verified, and a frozen record whose bodies moved to resources is
 * first checked against its recorded identity. Any failure is a data integrity failure, never a partial
 * body. Callers name only entries they must inspect; nothing else is fetched.
 */
export const readNativeSubmissionEntries = Effect.fn('review.read-native-submission-entries')(function* (
  submission: Readonly<{
    queueItem: Readonly<Pick<ReviewQueueItemV1, 'packageRecordId'>>;
    content: ReviewSubmissionRead['content'];
    storedContent: Readonly<{ envelope: unknown }> & Parameters<typeof verifyLegacyEntryContentRecord>[1];
  }>,
  entryIds: readonly string[],
  entryContent: ReviewEntryContentResolverFactory,
) {
  const { entries } = submission.content;
  const selected = Object.fromEntries(entryIds.flatMap((entryId) => (
    Object.hasOwn(entries, entryId) ? [[entryId, entries[entryId]!] as const] : []
  )));
  if (onlyInline(selected)) return selected;
  return yield* Effect.gen(function* () {
    const resolver = yield* portStep(() => entryContent(submission.queueItem.packageRecordId));
    const { storedContent } = submission;
    const verified = yield* portStep(() => verifyLegacyEntryContentRecord(storedContent.envelope, storedContent, resolver, canonicalJsonIdentity));
    if (!verified) {
      return yield* Effect.fail(new Error('Frozen submission content does not match its recorded identity'));
    }
    return yield* materializeSubmittedEntries(selected, submission.content.contentVersion, verified);
  }).pipe(
    Effect.mapError((cause) => reviewFailure('REVIEW_DATA_INTEGRITY_FAILED', undefined, { cause })),
  );
});
