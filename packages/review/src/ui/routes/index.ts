import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';

import { encodeBase64Url } from '@daoyuan/schema/base64';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { Route } from 'next';

import {
  listReviewDecisionsQuerySchemaV1,
  listReviewQueueQuerySchemaV1,
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV2,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
  type ReviewSubmissionSectionQueryV2,
} from '@daoyuan/review/domain';
import {
  releasePublicationIdSchema,
} from '@daoyuan/publication/domain/release-publication';
import {
  workshopPublicationOperationsQuerySchema,
  type WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';

function base64UrlUtf8(value: string): string {
  return encodeBase64Url(new TextEncoder().encode(value));
}

function withSearch(pathname: string, search: URLSearchParams): string {
  const value = search.toString();
  return value ? `${pathname}?${value}` : pathname;
}

/* Review queue */

function encodeReviewQueueCursor(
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
  if (query.lane !== 'all') search.set('lane', query.lane);
  if (query.cursor) {
    search.set('cursor', encodeReviewQueueCursor(query.cursor));
  }
  if (query.limit !== 30) search.set('limit', String(query.limit));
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

export function reviewQueueFilterPath(
  packageType: 'all' | WorkshopPackageType,
): Route {
  return publicPageRoute(packageType === 'all'
    ? '/workshop/review'
    : `/workshop/review?packageType=${packageType}`);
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
  if (query.cursor) search.set('cursor', base64UrlUtf8(requireCanonicalJson(query.cursor)));
  if (query.limit !== 30) search.set('limit', String(query.limit));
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

type SubmissionSearch = Readonly<
  Record<string, string | string[] | undefined>
>;

const SECTION_QUERY_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  package: new Set(['section']),
  relations: new Set(['section', 'offset']),
  entries: new Set(['section', 'offset']),
  'opening-presets': new Set(['section', 'offset']),
  'opening-preset': new Set(['section', 'entryId']),
  entry: new Set(['section', 'entryId']),
  readme: new Set(['section']),
  styles: new Set(['section', 'offset']),
  style: new Set(['section', 'path']),
  assets: new Set(['section', 'offset']),
  validation: new Set(['section', 'offset']),
  feedback: new Set(['section', 'offset']),
};

export function parseReviewSubmissionSectionSearch(
  search: SubmissionSearch,
): ReviewSubmissionSectionQueryV2 | null | undefined {
  const present = Object.entries(search).filter(([, value]) => value !== undefined);
  if (present.some(([, value]) => Array.isArray(value))) return undefined;
  const values = new Map<string, string>();
  for (const [key, value] of present) {
    if (typeof value !== 'string') return undefined;
    values.set(key, value);
  }
  const kind = values.get('section');
  if (kind === undefined) return values.size === 0 ? null : undefined;
  const allowed = SECTION_QUERY_KEYS[kind];
  if (!allowed || [...values.keys()].some((key) => !allowed.has(key))) {
    return undefined;
  }
  const offset = values.get('offset');
  if (
    offset !== undefined
    && !/^(?:0|[1-9]\d*)$/u.test(offset)
  ) {
    return undefined;
  }
  const parsed = reviewSubmissionSectionQuerySchemaV2.safeParse({
    kind,
    ...(offset === undefined ? {} : { offset: Number(offset) }),
    ...((kind === 'entry' || kind === 'opening-preset') ? { entryId: values.get('entryId') } : {}),
    ...(kind === 'style' ? { path: values.get('path') } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

export function reviewSubmissionApiPath(submissionId: string): string {
  return `/workshop/api/review/submissions/${
    encodeURIComponent(reviewSubmissionIdSchema.parse(submissionId))
  }`;
}

export function reviewSubmissionDiffApiPath(submissionId: string): string {
  return `${reviewSubmissionApiPath(submissionId)}/diff`;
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

export function reviewPublicationOperationsApiPath(
  rawQuery: WorkshopPublicationOperationsQuery,
): string {
  const query = workshopPublicationOperationsQuerySchema.parse(rawQuery);
  const search = new URLSearchParams();
  if (query.packageType !== 'all') search.set('packageType', query.packageType);
  if (query.cursor) {
    search.set('cursor', base64UrlUtf8(requireCanonicalJson(query.cursor)));
  }
  if (query.limit !== 20) search.set('limit', String(query.limit));
  return withSearch('/workshop/api/review/publications', search);
}
