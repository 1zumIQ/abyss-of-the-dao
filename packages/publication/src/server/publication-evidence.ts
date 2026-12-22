import 'server-only';

import {
  workshopPackageVersionWorkflows,
  workshopPublicationAttempts,
  workshopReleasePublications,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  and,
  eq,
  inArray,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import {
  projectVisiblePublicationState,
  type VisiblePublicationStateFacts,
} from '@daoyuan/publication/domain/visible-state';

import { decodeOptionalPersistedPublicationFailure } from './canonical';

/**
 * Read-only relations other capabilities join to show a release publication
 * beside their own rows. Each runs inside the caller's query and transaction,
 * so a page that composes them stays one statement.
 */

/** Release publications, joined to a submission by `submissionId`. */
export function releasePublicationEvidenceSubquery(
  transaction: WorkshopDatabaseTransaction,
) {
  return transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
    submissionId: workshopReleasePublications.submissionId,
    version: workshopReleasePublications.version,
    status: workshopReleasePublications.status,
    activeAttemptId: workshopReleasePublications.activeAttemptId,
    plannedReleaseId: workshopReleasePublications.plannedReleaseId,
    createdAt: workshopReleasePublications.createdAt,
    updatedAt: workshopReleasePublications.updatedAt,
  }).from(workshopReleasePublications).as('release_publication_evidence');
}

/**
 * Attempts ranked newest first per publication; join on `selectionRank = 1`.
 * `packageRecordIds` scopes the ranking to those packages' publications.
 */
export function latestPublicationAttemptSubquery(
  transaction: WorkshopDatabaseTransaction,
  packageRecordIds?: SQLWrapper,
) {
  return transaction.select({
    releasePublicationId: workshopPublicationAttempts.releasePublicationId,
    attemptId: workshopPublicationAttempts.attemptId,
    status: workshopPublicationAttempts.status,
    updatedAt: workshopPublicationAttempts.updatedAt,
    failureEnvelope: workshopPublicationAttempts.failureEnvelope,
    failureHash: workshopPublicationAttempts.failureHash,
    selectionRank: sql<number>`row_number() over (
      partition by ${workshopPublicationAttempts.releasePublicationId}
      order by ${workshopPublicationAttempts.createdAt} desc,
        ${workshopPublicationAttempts.attemptId} desc
    )`.as('attempt_selection_rank'),
  }).from(workshopPublicationAttempts).where(packageRecordIds === undefined
    ? undefined
    : inArray(
        workshopPublicationAttempts.releasePublicationId,
        transaction.select({
          releasePublicationId: workshopReleasePublications.releasePublicationId,
        }).from(workshopReleasePublications).where(inArray(
          workshopReleasePublications.packageRecordId,
          packageRecordIds,
        )),
      )).as('latest_publication_attempts');
}

/** The state a reader sees from the aggregate and its latest attempt, with that attempt's failure. */
export function projectLatestAttemptOutcome(
  facts: Omit<VisiblePublicationStateFacts, 'latestAttemptFailureRetryable'>,
  persisted: Readonly<{ failureEnvelope: unknown; failureHash: string | null }>,
) {
  const failure = decodeOptionalPersistedPublicationFailure(
    persisted.failureEnvelope,
    persisted.failureHash,
  )?.data ?? null;
  // The projection refuses a failure on an attempt that has not failed.
  return Object.freeze({
    ...projectVisiblePublicationState({
      ...facts,
      latestAttemptFailureRetryable: failure?.retryable ?? null,
    }),
    failure,
  });
}

export type PublicationEvidenceRow = Readonly<{
  releasePublicationId: string | null;
  publicationVersion: string | null;
  publicationStatus: typeof workshopReleasePublications.$inferSelect.status | null;
  publicationActiveAttemptId: string | null;
  publicationCreatedAt: Date | null;
  publicationActivityUpdatedAt: Date | null;
  attemptId: string | null;
  attemptStatus: typeof workshopPublicationAttempts.$inferSelect.status | null;
  attemptFailureEnvelope: unknown;
  attemptFailureHash: string | null;
}>;

/** The columns of a {@link PublicationEvidenceRow}, over the two joined relations. */
export function publicationEvidenceSelection(
  publications: ReturnType<typeof releasePublicationEvidenceSubquery>,
  latestAttempt: ReturnType<typeof latestPublicationAttemptSubquery>,
) {
  return {
    releasePublicationId: publications.releasePublicationId,
    publicationVersion: publications.version,
    publicationStatus: publications.status,
    publicationActiveAttemptId: publications.activeAttemptId,
    publicationCreatedAt: publications.createdAt,
    publicationActivityUpdatedAt: sql<Date | null>`greatest(
      ${publications.updatedAt},
      ${latestAttempt.updatedAt}
    )`.mapWith(workshopReleasePublications.updatedAt),
    attemptId: latestAttempt.attemptId,
    attemptStatus: latestAttempt.status,
    attemptFailureEnvelope: latestAttempt.failureEnvelope,
    attemptFailureHash: latestAttempt.failureHash,
  };
}

/**
 * The release that published a revision of a rejected Submission, directly or
 * through later revisions, or null while none has. Each rejected Submission
 * has at most one revision. Its images whose private copies that release
 * replaced resolve against it, verified against their frozen identity.
 */
export const readRevisionReleaseId = Effect.fn('publication.read-revision-release-id')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{ packageRecordId: string; submissionId: string }>,
): Effect.fn.Return<string | null, unknown> {
  const visited = new Set([input.submissionId]);
  let submissionId = input.submissionId;
  for (;;) {
    const [revision] = yield* awaitPort(transaction.select({
      submissionId: workshopSubmissions.submissionId,
      publicationStatus: workshopReleasePublications.status,
      plannedReleaseId: workshopReleasePublications.plannedReleaseId,
    }).from(workshopPackageVersionWorkflows).innerJoin(
      workshopSubmissions,
      and(
        eq(workshopSubmissions.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
        eq(workshopSubmissions.workItemId, workshopPackageVersionWorkflows.workItemId),
      ),
    ).leftJoin(
      workshopReleasePublications,
      eq(workshopReleasePublications.submissionId, workshopSubmissions.submissionId),
    ).where(and(
      eq(workshopPackageVersionWorkflows.packageRecordId, input.packageRecordId),
      eq(workshopPackageVersionWorkflows.revisedFromSubmissionId, submissionId),
    )).limit(1));
    if (!revision || visited.has(revision.submissionId)) return null;
    if (revision.publicationStatus === 'succeeded') return revision.plannedReleaseId;
    visited.add(revision.submissionId);
    submissionId = revision.submissionId;
  }
});
