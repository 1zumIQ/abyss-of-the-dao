import 'server-only';

import {
  listReviewQueueQuerySchemaV1,
  releasePublicationIdSchema,
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV1,
  type ListReviewQueueQueryV1,
  type ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';

import { encodeWorkshopReviewQueueCursor } from '@/app/workshop/api/review/_lib/query';

function withSearch(pathname: string, search: URLSearchParams): string {
  const encoded = search.toString();
  return encoded.length === 0 ? pathname : `${pathname}?${encoded}`;
}

export function reviewQueueRoute(rawQuery: ListReviewQueueQueryV1): string {
  const query = listReviewQueueQuerySchemaV1.parse(rawQuery).data;
  const search = new URLSearchParams();
  if (query.packageType !== 'all') search.set('packageType', query.packageType);
  if (query.cursor !== null) {
    search.set('cursor', encodeWorkshopReviewQueueCursor(query.cursor));
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
  return withSearch('/workshop/review', search);
}

export function reviewSubmissionRoute(
  rawSubmissionId: string,
  rawSection: ReviewSubmissionSectionQueryV1 | null,
): string {
  const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
  const pathname = `/workshop/review/submissions/${encodeURIComponent(submissionId)}`;
  if (rawSection === null) return pathname;

  const section = reviewSubmissionSectionQuerySchemaV1.parse(rawSection);
  const search = new URLSearchParams({ section: section.kind });
  if ('offset' in section) search.set('offset', String(section.offset));
  if (section.kind === 'entry') search.set('entryId', section.entryId);
  if (section.kind === 'style') search.set('path', section.path);
  return withSearch(pathname, search);
}

export function reviewPublicationRoute(rawReleasePublicationId: string): string {
  const releasePublicationId = releasePublicationIdSchema.parse(
    rawReleasePublicationId,
  );
  return `/workshop/review/publications/${encodeURIComponent(releasePublicationId)}`;
}
