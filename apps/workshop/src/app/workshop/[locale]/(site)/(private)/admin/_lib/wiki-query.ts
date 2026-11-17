import {
  wikiQueueQuerySchema,
  wikiRunsQuerySchema,
  type WikiQueueQuery,
  type WikiRunsQuery,
} from '@daoyuan/workshop-governance/administration/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

/** The values of the allowed keys, or null for an unknown key or a repeated one. */
function singles(params: SearchParams, allowed: readonly string[]): Readonly<Record<string, string>> | null {
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    if (!allowed.includes(key) || Array.isArray(value)) return null;
    if (value !== undefined) values[key] = value;
  }
  return values;
}

/** The Wiki queue page's queue, search, filters and page, or null for a query it does not take. */
export function parseWikiQueuePageQuery(params: SearchParams): WikiQueueQuery | null {
  const values = singles(params, ['queue', 'q', 'work', 'kind', 'model', 'cursorSortAt', 'cursorEntryId']);
  if (values === null) return null;
  const { cursorSortAt, cursorEntryId } = values;
  if ((cursorSortAt === undefined) !== (cursorEntryId === undefined)) return null;
  const parsed = wikiQueueQuerySchema.safeParse({
    queue: values.queue,
    search: values.q,
    packageRecordId: values.work,
    kind: values.kind,
    model: values.model,
    cursor: cursorSortAt === undefined ? undefined : { sortAt: cursorSortAt, entryId: cursorEntryId },
  });
  return parsed.success ? parsed.data : null;
}

/** The generation runs page's search, status filter and page, or null for a query it does not take. */
export function parseWikiRunsPageQuery(params: SearchParams): WikiRunsQuery | null {
  const values = singles(params, ['q', 'status', 'by', 'cursorStartedAt', 'cursorRunId']);
  if (values === null) return null;
  const { cursorStartedAt, cursorRunId } = values;
  if ((cursorStartedAt === undefined) !== (cursorRunId === undefined)) return null;
  const parsed = wikiRunsQuerySchema.safeParse({
    search: values.q,
    status: values.status,
    startedBy: values.by,
    cursor: cursorStartedAt === undefined ? undefined : { startedAt: cursorStartedAt, runId: cursorRunId },
  });
  return parsed.success ? parsed.data : null;
}
