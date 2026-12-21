import { wikiPackageEntriesFilterSchema } from '@daoyuan/workshop-administration/domain';
import { readWorkshopQuery, type WorkshopSearchParams } from '@/app/workshop/_lib/query';

/** The Wiki entries tab's search and filters, or null for a query the tab does not take. */
export function parsePackageWikiPageQuery(params: WorkshopSearchParams) {
  const values = readWorkshopQuery(params, ['q', 'kind', 'show']);
  if (!values) return null;
  const parsed = wikiPackageEntriesFilterSchema.safeParse({
    search: values.get('q'), kind: values.get('kind'), show: values.get('show'),
  });
  return parsed.success ? parsed.data : null;
}
