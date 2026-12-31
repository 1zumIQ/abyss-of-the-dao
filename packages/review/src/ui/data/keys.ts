'use client';

import { WORKSHOP_PACKAGE_TYPES } from '@daoyuan/content/workshop-identity';
import type {
  ListReviewDecisionsQueryV1,
  ListReviewQueueQueryV1,
  ReviewDiffChangeQueryV1,
  ReviewSubmissionSectionQueryV2,
} from '@daoyuan/review/domain';
import {
  WORKSHOP_PUBLICATION_OPERATIONS_DEFAULT_PAGE_SIZE,
  type WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';

/**
 * Review SWR keys describe resource identity only. Authentication
 * state is isolated by the Workshop data provider's cache scope and must
 * never be added to these tuples.
 */
export const reviewDataKeys = Object.freeze({
  queue: (query: Pick<ListReviewQueueQueryV1, 'data'>) => (
    [
      'workshop-data',
      'review',
      'queue',
      query.data.packageType,
      query.data.lane,
      query.data.cursor?.submittedAt ?? null,
      query.data.cursor?.submissionId ?? null,
      query.data.limit,
    ] as const
  ),
  decisions: (query: Pick<ListReviewDecisionsQueryV1, 'data'>) => (
    [
      'workshop-data',
      'review',
      'decisions',
      query.data.packageType,
      query.data.cursor?.decidedAt ?? null,
      query.data.cursor?.decisionId ?? null,
      query.data.limit,
    ] as const
  ),
  submission: (submissionId: string) => (
    ['workshop-data', 'review', 'submission', submissionId] as const
  ),
  submissionDiff: (submissionId: string) => (
    ['workshop-data', 'review', 'submission-diff', submissionId] as const
  ),
  submissionDiffChange: (submissionId: string, query: ReviewDiffChangeQueryV1) => (
    ['workshop-data', 'review', 'submission-diff-change', submissionId, ...Object.entries(query).flat()] as const
  ),
  submissionSection: (
    submissionId: string,
    section: ReviewSubmissionSectionQueryV2,
  ) => (
    [
      'workshop-data',
      'review',
      'submission-section',
      submissionId,
      section.kind,
      'offset' in section ? section.offset : null,
      'entryId' in section ? section.entryId : null,
      'path' in section ? section.path : null,
    ] as const
  ),
  submissionEntry: (submissionId: string, entryId: string) => (
    ['workshop-data', 'review', 'submission-entry', submissionId, entryId] as const
  ),
  publication: (releasePublicationId: string) => (
    ['workshop-data', 'review', 'publication', releasePublicationId] as const
  ),
  publicationOperations: (query: WorkshopPublicationOperationsQuery) => (
    [
      'workshop-data',
      'review',
      'publication-operations',
      query.packageType,
      query.cursor?.updatedAt ?? null,
      query.cursor?.releasePublicationId ?? null,
      query.limit,
    ] as const
  ),
});

/** The task-list first pages a publication retry reloads, one per package-type filter. */
const publicationRetryFirstPages = Object.freeze(
  (['all', ...WORKSHOP_PACKAGE_TYPES] as const).map((packageType) => (
    reviewDataKeys.publicationOperations({
      packageType,
      cursor: null,
      limit: WORKSHOP_PUBLICATION_OPERATIONS_DEFAULT_PAGE_SIZE,
    })
  )),
);

/**
 * Successful Review command handlers revalidate only these exact
 * resources, keeping each operation's invalidations beside its keys.
 */
export const reviewDataInvalidations = Object.freeze({
  decisionChanged: (submissionId: string) => (
    [reviewDataKeys.submission(submissionId)] as const
  ),
  publicationRetried: (releasePublicationId: string) => (
    [
      reviewDataKeys.publication(releasePublicationId),
      ...publicationRetryFirstPages,
    ] as const
  ),
  /** Whether `publicationRetried` already reloads this task-list page, by its whole key. */
  publicationRetryReloads: (query: WorkshopPublicationOperationsQuery) => {
    const key = reviewDataKeys.publicationOperations(query);
    return publicationRetryFirstPages.some((firstPage) => (
      firstPage.length === key.length
      && firstPage.every((segment, index) => segment === key[index])
    ));
  },
});
