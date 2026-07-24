import {
  reviewSubmissionIdSchema,
  reviewSubmissionSectionQuerySchemaV1,
  type ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';

type SubmissionSearch = Readonly<
  Record<string, string | string[] | undefined>
>;

const SECTION_QUERY_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  package: new Set(['section']),
  relations: new Set(['section', 'offset']),
  entries: new Set(['section', 'offset']),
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
): ReviewSubmissionSectionQueryV1 | null | undefined {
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
  const parsed = reviewSubmissionSectionQuerySchemaV1.safeParse({
    kind,
    ...(offset === undefined ? {} : { offset: Number(offset) }),
    ...(kind === 'entry' ? { entryId: values.get('entryId') } : {}),
    ...(kind === 'style' ? { path: values.get('path') } : {}),
  });
  return parsed.success ? parsed.data : undefined;
}

export function reviewSubmissionPagePath(
  rawSubmissionId: string,
  rawSection: ReviewSubmissionSectionQueryV1 | null,
): string {
  const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
  const pathname = `/workshop/review/submissions/${
    encodeURIComponent(submissionId)
  }`;
  if (rawSection === null) return pathname;
  const section = reviewSubmissionSectionQuerySchemaV1.parse(rawSection);
  const search = new URLSearchParams({ section: section.kind });
  if ('offset' in section) search.set('offset', String(section.offset));
  if (section.kind === 'entry') search.set('entryId', section.entryId);
  if (section.kind === 'style') search.set('path', section.path);
  return `${pathname}?${search.toString()}`;
}
