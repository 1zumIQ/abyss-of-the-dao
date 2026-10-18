import type { Route } from 'next';

import {
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV1,
  type ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';

export function reviewQueueFilterPath(
  packageType: 'all' | 'dlc' | 'mod',
): Route {
  return packageType === 'all'
    ? '/workshop/review'
    : `/workshop/review?packageType=${packageType}` as Route;
}

export function reviewSubmissionPagePath(
  rawSubmissionId: string,
  rawSection: ReviewSubmissionSectionQueryV1 | null,
): Route {
  const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
  const pathname = `/workshop/review/submissions/${
    encodeURIComponent(submissionId)
  }`;
  if (rawSection === null) return pathname as Route;

  const section = reviewSubmissionSectionQuerySchemaV1.parse(rawSection);
  const search = new URLSearchParams({ section: section.kind });
  if ('offset' in section && section.offset !== 0) {
    search.set('offset', String(section.offset));
  }
  if (section.kind === 'entry') search.set('entryId', section.entryId);
  if (section.kind === 'style') search.set('path', section.path);
  return `${pathname}?${search.toString()}` as Route;
}
