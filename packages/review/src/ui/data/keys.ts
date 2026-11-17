'use client';

import { WORKSHOP_PACKAGE_TYPES, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';

type ReviewQueueIdentity = Readonly<{
  data: Readonly<{
    packageType: 'all' | WorkshopPackageType;
    lane: string;
    cursor: Readonly<{
      submittedAt: string;
      submissionId: string;
    }> | null;
    limit: number;
  }>;
}>;

type ReviewDecisionsIdentity = Readonly<{
  data: Readonly<{
    packageType: 'all' | WorkshopPackageType;
    cursor: Readonly<{ decidedAt: string; decisionId: string }> | null;
    limit: number;
  }>;
}>;

type ReviewPublicationOperationsIdentity = Readonly<{
  packageType: 'all' | WorkshopPackageType;
  cursor: Readonly<{ updatedAt: string; releasePublicationId: string }> | null;
  limit: number;
}>;

type ReviewSectionIdentity =
  | Readonly<{
      kind: 'relations' | 'entries' | 'styles' | 'assets' | 'validation' | 'feedback' | 'opening-presets';
      offset: number;
    }>
  | Readonly<{ kind: 'package' }>
  | Readonly<{ kind: 'entry'; entryId: string }>
  | Readonly<{ kind: 'opening-preset'; entryId: string }>
  | Readonly<{ kind: 'readme' }>
  | Readonly<{ kind: 'style'; path: string }>;

/**
 * Review SWR keys describe resource identity only. Authentication
 * state is isolated by the Workshop data provider's cache scope and must
 * never be added to these tuples.
 */
export const reviewDataKeys = Object.freeze({
  queue: (query: ReviewQueueIdentity) => (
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
  decisions: (query: ReviewDecisionsIdentity) => (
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
  submissionSection: (
    submissionId: string,
    section: ReviewSectionIdentity,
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
  publicationOperations: (query: ReviewPublicationOperationsIdentity) => (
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
      ...(['all', ...WORKSHOP_PACKAGE_TYPES] as const).map((packageType) => (
        reviewDataKeys.publicationOperations({
          packageType,
          cursor: null,
          limit: 20,
        })
      )),
    ] as const
  ),
});
