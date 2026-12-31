import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import { encodeCanonicalCursor } from '@daoyuan/schema/canonical-cursor';
import type { Route } from 'next';

import {
  DEFAULT_REVIEW_DESK_PAGE_SIZE,
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV2,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
  type ReviewDiffChangeQueryV1,
  type ReviewSubmissionSectionQueryV2,
} from '@daoyuan/review/domain';
import {
  releasePublicationIdSchema,
} from '@daoyuan/publication/domain/release-publication';
import {
  WORKSHOP_PUBLICATION_OPERATIONS_DEFAULT_PAGE_SIZE,
  workshopPublicationOperationsQuerySchema,
  type WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';

function withSearch(pathname: string, search: URLSearchParams): string {
  const value = search.toString();
  return value ? `${pathname}?${value}` : pathname;
}

/* Review queue */

function queueSearch(rawQuery: ListReviewQueueQueryV1): URLSearchParams {
  const query = listReviewQueueQuerySchemaV1.parse(rawQuery).data;
  const search = new URLSearchParams();
  if (query.packageType !== 'all') {
    search.set('packageType', query.packageType);
  }
  if (query.lane !== 'all') search.set('lane', query.lane);
  if (query.cursor) {
    search.set('cursor', encodeCanonicalCursor(query.cursor));
  }
  if (query.limit !== DEFAULT_REVIEW_DESK_PAGE_SIZE) search.set('limit', String(query.limit));
  return search;
}

/** The desk's tabs: waiting submissions (the default), publication tasks and recent decisions. */
export type ReviewDeskView = 'waiting' | 'publishing' | 'decided';

/** A desk tab under a type filter, from its first page. */
export function reviewDeskViewPath(
  view: ReviewDeskView,
  packageType: 'all' | WorkshopPackageType,
): Route {
  const search = new URLSearchParams();
  if (view !== 'waiting') search.set('view', view);
  if (packageType !== 'all') search.set('packageType', packageType);
  return withSearch('/workshop/review', search) as Route;
}

export function reviewQueuePagePath(query: ListReviewQueueQueryV1): Route {
  return withSearch('/workshop/review', queueSearch(query)) as Route;
}

export function reviewQueueApiPath(query: ListReviewQueueQueryV1): string {
  return withSearch('/workshop/api/review/submissions', queueSearch(query));
}

/* Recent decisions */

function decisionsSearch(rawQuery: ListReviewDecisionsQueryV1): URLSearchParams {
  const query = listReviewDecisionsQuerySchemaV1.parse(rawQuery).data;
  const search = new URLSearchParams();
  if (query.packageType !== 'all') search.set('packageType', query.packageType);
  if (query.cursor) search.set('cursor', encodeCanonicalCursor(query.cursor));
  if (query.limit !== DEFAULT_REVIEW_DESK_PAGE_SIZE) search.set('limit', String(query.limit));
  return search;
}

/** A page of the Decided tab; its view parameter leads. */
export function reviewDecisionsPagePath(query: ListReviewDecisionsQueryV1): Route {
  return withSearch('/workshop/review', new URLSearchParams([
    ['view', 'decided'],
    ...decisionsSearch(query).entries(),
  ])) as Route;
}

export function reviewDecisionsApiPath(query: ListReviewDecisionsQueryV1): string {
  return withSearch('/workshop/api/review/decisions', decisionsSearch(query));
}

/* Submission details */

function reviewSubmissionPathname(rawSubmissionId: string): string {
  const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
  return `/workshop/review/submissions/${encodeURIComponent(submissionId)}`;
}

function submissionSectionSearch(
  rawSection: ReviewSubmissionSectionQueryV2,
): URLSearchParams {
  const section = reviewSubmissionSectionQuerySchemaV2.parse(rawSection);
  const search = new URLSearchParams({ section: section.kind });
  if ('offset' in section && section.offset !== 0) {
    search.set('offset', String(section.offset));
  }
  if (section.kind === 'entry' || section.kind === 'opening-preset') search.set('entryId', section.entryId);
  if (section.kind === 'style') search.set('path', section.path);
  return search;
}

export function reviewSubmissionPagePath(
  rawSubmissionId: string,
  rawSection: ReviewSubmissionSectionQueryV2 | null,
): Route {
  const pathname = reviewSubmissionPathname(rawSubmissionId);
  if (rawSection === null) return pathname as Route;
  return withSearch(pathname, submissionSectionSearch(rawSection)) as Route;
}

export function reviewSubmissionApiPath(submissionId: string): string {
  return `/workshop/api/review/submissions/${
    encodeURIComponent(reviewSubmissionIdSchema.parse(submissionId))
  }`;
}

export function reviewSubmissionDiffApiPath(submissionId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/diff`;
}

export function reviewSubmissionDiffChangeApiPath(submissionId: string, query: ReviewDiffChangeQueryV1): string {
  return withSearch(`${reviewSubmissionDiffApiPath(submissionId)}/change`, new URLSearchParams(query));
}

/** The viewer's presence on a submission page: PUT renews it, DELETE leaves. */
export function reviewSubmissionPresenceApiPath(submissionId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/presence`;
}

export function reviewSubmissionEntryApiPath(
  submissionId: string,
  entryId: string,
): string {
  return `${reviewSubmissionApiPath(submissionId)}/entries/${
    encodeURIComponent(entryId)
  }`;
}

/** One submitted image, served only to its reviewers. */
export function reviewSubmissionAssetPreviewApiPath(submissionId: string, assetId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/assets/${encodeURIComponent(assetId)}/preview`;
}

export function reviewSubmissionReadmeApiPath(submissionId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/readme`;
}

/** A submitted stylesheet; the route reads the archive path from its own segments. */
export function reviewSubmissionStyleApiPath(submissionId: string, path: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/styles/${path}`;
}

export function reviewSubmissionDecisionsApiPath(submissionId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/decisions`;
}

export function reviewSubmissionSectionApiPath(
  submissionId: string,
  rawSection: ReviewSubmissionSectionQueryV2,
): string {
  return withSearch(
    `${reviewSubmissionApiPath(submissionId)}/section`,
    submissionSectionSearch(rawSection),
  );
}

/* Publication records */

export function reviewPublicationPagePath(
  releasePublicationId: string,
): Route {
  return `/workshop/review/publications/${
    encodeURIComponent(
      releasePublicationIdSchema.parse(releasePublicationId),
    )
  }` as Route;
}

export function reviewPublicationApiPath(
  releasePublicationId: string,
): string {
  return `/workshop/api/review/publications/${
    encodeURIComponent(
      releasePublicationIdSchema.parse(releasePublicationId),
    )
  }`;
}

/** Where a retry or a terminal recovery registers a new publication attempt. */
export function reviewPublicationAttemptsApiPath(releasePublicationId: string): string {
  return `${reviewPublicationApiPath(releasePublicationId)}/attempts`;
}

export function reviewPublicationOperationsApiPath(
  rawQuery: WorkshopPublicationOperationsQuery,
): string {
  const query = workshopPublicationOperationsQuerySchema.parse(rawQuery);
  const search = new URLSearchParams();
  if (query.packageType !== 'all') search.set('packageType', query.packageType);
  if (query.cursor) {
    search.set('cursor', encodeCanonicalCursor(query.cursor));
  }
  if (query.limit !== WORKSHOP_PUBLICATION_OPERATIONS_DEFAULT_PAGE_SIZE) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/review/publications', search);
}
