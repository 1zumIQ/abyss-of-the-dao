import {
  wikiPackageEntriesFilterSchema,
  type WikiPackageEntriesFilter,
} from '@daoyuan/workshop-governance/administration/domain';

type SearchParams = Readonly<Record<string, string | string[] | undefined>>;

function single(params: SearchParams, key: string): string | undefined | null {
  const value = params[key];
  return Array.isArray(value) ? null : value;
}

/** The Wiki entries tab's search and filters, or null for a query the tab does not take. */
export function parsePackageWikiPageQuery(params: SearchParams): WikiPackageEntriesFilter | null {
  const allowed = new Set(['q', 'kind', 'show']);
  if (Object.keys(params).some((key) => !allowed.has(key))) return null;
  const search = single(params, 'q');
  const kind = single(params, 'kind');
  const show = single(params, 'show');
  if (search === null || kind === null || show === null) return null;
  const parsed = wikiPackageEntriesFilterSchema.safeParse({ search, kind, show });
  return parsed.success ? parsed.data : null;
}
