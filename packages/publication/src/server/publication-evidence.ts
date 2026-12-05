import 'server-only';

import {
  workshopPublicationAttempts,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { inArray, sql, type SQLWrapper } from 'drizzle-orm';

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

export type PublicationEvidenceRow = Readonly<{
  releasePublicationId: string | null;
  publicationVersion: string | null;
  publicationStatus: 'pending' | 'running' | 'failed' | 'succeeded' | null;
  publicationActiveAttemptId: string | null;
  publicationCreatedAt: Date | null;
  publicationActivityUpdatedAt: Date | null;
  attemptId: string | null;
  attemptStatus: 'pending' | 'running' | 'failed' | 'succeeded' | null;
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
