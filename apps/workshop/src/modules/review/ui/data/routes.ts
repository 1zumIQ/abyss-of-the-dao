import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { Route } from 'next';

import {
  listReviewQueueQuerySchemaV1,
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV1,
  type ListReviewQueueQueryV1,
  type ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';
import {
  releasePublicationIdSchema,
} from '@/modules/publication/domain/release-publication';

function base64UrlUtf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

export function encodeReviewQueueCursor(
  cursor: NonNullable<ListReviewQueueQueryV1['data']['cursor']>,
): string {
  return base64UrlUtf8(requireCanonicalJson(cursor));
}

function queueSearch(rawQuery: ListReviewQueueQueryV1): URLSearchParams {
  const query = listReviewQueueQuerySchemaV1.parse(rawQuery).data;
  const search = new URLSearchParams();
  if (query.packageType !== 'all') {
    search.set('packageType', query.packageType);
  }
  if (query.cursor) {
    search.set('cursor', encodeReviewQueueCursor(query.cursor));
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
  return search;
}

function withSearch(pathname: string, search: URLSearchParams): string {
  const value = search.toString();
  return value ? `${pathname}?${value}` : pathname;
}

export function reviewQueueApiPath(query: ListReviewQueueQueryV1): string {
  return withSearch('/workshop/api/review/submissions', queueSearch(query));
}

export function reviewQueuePagePath(query: ListReviewQueueQueryV1): Route {
  return withSearch('/workshop/review', queueSearch(query)) as Route;
}

export function reviewSubmissionApiPath(submissionId: string): string {
  return `/workshop/api/review/submissions/${
    encodeURIComponent(reviewSubmissionIdSchema.parse(submissionId))
  }`;
}

export function reviewSubmissionDiffApiPath(submissionId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/diff`;
}

export function reviewSubmissionEntryApiPath(
  submissionId: string,
  entryId: string,
): string {
  return `${reviewSubmissionApiPath(submissionId)}/entries/${
    encodeURIComponent(entryId)
  }`;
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

export function reviewPublicationPagePath(
  releasePublicationId: string,
): Route {
  return `/workshop/review/publications/${
    encodeURIComponent(
      releasePublicationIdSchema.parse(releasePublicationId),
    )
  }` as Route;
}

export function reviewSubmissionSectionApiPath(
  submissionId: string,
  rawSection: ReviewSubmissionSectionQueryV1,
): string {
  const section = reviewSubmissionSectionQuerySchemaV1.parse(rawSection);
  const search = new URLSearchParams({ section: section.kind });
  if ('offset' in section && section.offset !== 0) {
    search.set('offset', String(section.offset));
  }
  if (section.kind === 'entry') search.set('entryId', section.entryId);
  if (section.kind === 'style') search.set('path', section.path);
  return withSearch(
    `${reviewSubmissionApiPath(submissionId)}/section`,
    search,
  );
}
