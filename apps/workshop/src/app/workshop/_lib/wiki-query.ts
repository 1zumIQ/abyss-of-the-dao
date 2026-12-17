import {
  wikiQueueQuerySchema,
  wikiRunsQuerySchema,
  type WikiQueueQuery,
} from '@daoyuan/workshop-administration/domain';
import { readWorkshopQuery, type WorkshopQuerySource } from './query';

/** The queue page's query, or null for one it does not take. */
export function parseWikiQueueQuery(source: WorkshopQuerySource): WikiQueueQuery | null {
  const values = readWorkshopQuery(source, ['queue', 'q', 'work', 'kind', 'model', 'cursorSortAt', 'cursorEntryId']);
  if (values === null) return null;
  const sortAt = values.get('cursorSortAt');
  const entryId = values.get('cursorEntryId');
  if ((sortAt === undefined) !== (entryId === undefined)) return null;
  const parsed = wikiQueueQuerySchema.safeParse({
    queue: values.get('queue'),
    search: values.get('q'),
    packageRecordId: values.get('work'),
    kind: values.get('kind'),
    model: values.get('model'),
    cursor: sortAt === undefined || entryId === undefined ? undefined : { sortAt, entryId },
  });
  return parsed.success ? parsed.data : null;
}

export function parseWikiRunsQuery(source: WorkshopQuerySource) {
  const values = readWorkshopQuery(source, ['q', 'status', 'by', 'cursorStartedAt', 'cursorRunId']);
  if (values === null) return null;
  const startedAt = values.get('cursorStartedAt');
  const runId = values.get('cursorRunId');
  if ((startedAt === undefined) !== (runId === undefined)) return null;
  const parsed = wikiRunsQuerySchema.safeParse({
    search: values.get('q'),
    status: values.get('status'),
    startedBy: values.get('by'),
    cursor: startedAt === undefined || runId === undefined ? undefined : { startedAt, runId },
  });
  return parsed.success ? parsed.data : null;
}
