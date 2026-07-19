import type { Route } from 'next';

import {
  packageListQueryCodec,
  packageListTypeFilterSchemaV1,
  type PublicReleaseEntryV1,
} from './contracts';
import {
  workshopExactReleasePagePath,
  workshopPackagePagePath,
  workshopPublisherPagePath,
} from './routes';

export type DirectorySearchParams = Readonly<{
  query?: string | string[];
  type?: string | string[];
  cursor?: string | string[];
}>;

export type PublicDirectoryQuery = ReturnType<
  typeof packageListQueryCodec.decode
>['data'];

const publishedDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeZone: 'Asia/Shanghai',
});

const compactNumberFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 1,
});

function singleSearchParam(value: string | string[] | undefined): string | null {
  return typeof value === 'string' ? value : null;
}

export function parseDirectorySearchParams(
  searchParams: DirectorySearchParams,
): PublicDirectoryQuery {
  const rawType = singleSearchParam(searchParams.type);
  const type = packageListTypeFilterSchemaV1.safeParse(rawType).success
    ? rawType
    : 'all';

  return packageListQueryCodec.decode({
    schemaVersion: 1,
    data: {
      query: singleSearchParam(searchParams.query),
      type,
      cursor: singleSearchParam(searchParams.cursor),
    },
  }).data;
}

export function workshopDirectoryPath(
  query: Pick<PublicDirectoryQuery, 'query' | 'type'> & { cursor?: string | null },
): Route {
  const search = new URLSearchParams();
  if (query.query) search.set('query', query.query);
  if (query.type !== 'all') search.set('type', query.type);
  if (query.cursor) search.set('cursor', query.cursor);
  const encoded = search.toString();
  return (encoded.length > 0 ? `/workshop?${encoded}` : '/workshop') as Route;
}

export function packagePageRoute(packageId: string): Route {
  return workshopPackagePagePath(packageId) as Route;
}

export function exactReleasePageRoute(packageId: string, version: string): Route {
  return workshopExactReleasePagePath(packageId, version) as Route;
}

export function publisherPageRoute(publisherId: string): Route {
  return workshopPublisherPagePath(publisherId) as Route;
}

export function publisherDirectoryPath(
  publisherId: string,
  cursor: string,
): Route {
  const search = new URLSearchParams({ cursor });
  return `${workshopPublisherPagePath(publisherId)}?${search}` as Route;
}

export function formatPublishedDate(value: string): string {
  return publishedDateFormatter.format(new Date(value));
}

export function formatBytes(value: number): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_024 ** 2) {
    return `${compactNumberFormatter.format(value / 1_024)} KiB`;
  }
  return `${compactNumberFormatter.format(value / (1_024 ** 2))} MiB`;
}

export function publisherInitial(displayName: string): string {
  return Array.from(displayName.trim())[0]?.toLocaleUpperCase('zh-CN') ?? '作';
}

export function summarizeReleaseEntries(
  entries: readonly PublicReleaseEntryV1[],
): ReadonlyArray<{ kind: PublicReleaseEntryV1['kind']; count: number }> {
  const counts: Record<PublicReleaseEntryV1['kind'], number> = {
    worldbook: 0,
    character: 0,
    regex: 0,
  };
  for (const entry of entries) counts[entry.kind] += 1;
  return (['worldbook', 'character', 'regex'] as const)
    .map((kind) => ({ kind, count: counts[kind] }))
    .filter(({ count }) => count > 0);
}

export function sortedReleaseRelations(
  relations: Readonly<Record<string, string>>,
): ReadonlyArray<{ targetId: string; range: string }> {
  return Object.entries(relations)
    .sort(([left], [right]) => left.localeCompare(right, 'en'))
    .map(([targetId, range]) => ({ targetId, range }));
}

export const entryKindLabels = {
  worldbook: '世界书',
  character: '角色',
  regex: '正则',
} as const satisfies Record<PublicReleaseEntryV1['kind'], string>;
