import type { Route } from 'next';
import {
  workshopExactReleasePagePath,
  workshopPackagePagePath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';

import {
  packageListQueryCodec,
  type PublicReleaseEntryV1,
} from './contracts';
import {
  workshopPublisherPagePath,
} from './routes';

export type PublicDirectoryQuery = ReturnType<
  typeof packageListQueryCodec.decode
>['data'];

const publishedDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium',
  timeZone: 'Asia/Shanghai',
});

const compactPublishedDateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: '2-digit',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'Asia/Shanghai',
});

const compactNumberFormatter = new Intl.NumberFormat('zh-CN', {
  maximumFractionDigits: 1,
});

const compactCountFormatter = new Intl.NumberFormat('zh-CN', {
  compactDisplay: 'short',
  maximumFractionDigits: 1,
  notation: 'compact',
});

const fullCountFormatter = new Intl.NumberFormat('zh-CN');

export function workshopDirectoryPath(
  query: Pick<PublicDirectoryQuery, 'query' | 'type' | 'tag'> & { cursor?: string | null },
): Route {
  const search = new URLSearchParams();
  if (query.query) search.set('query', query.query);
  if (query.type !== 'all') search.set('type', query.type);
  if (query.tag !== null) search.set('tag', query.tag);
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

/** 卡片元信息等高密度位置的紧凑日期(26/8/27),避免「年月日」宽字形。 */
export function formatPublishedDateCompact(value: string): string {
  return compactPublishedDateFormatter.format(new Date(value));
}

export function formatBytes(value: number): string {
  if (value < 1_024) return `${value} B`;
  if (value < 1_024 ** 2) {
    return `${compactNumberFormatter.format(value / 1_024)} KiB`;
  }
  return `${compactNumberFormatter.format(value / (1_024 ** 2))} MiB`;
}

export function formatCompactCount(value: number): string {
  return compactCountFormatter.format(value);
}

export function formatFullCount(value: number): string {
  return fullCountFormatter.format(value);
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

/** 世界书插入位置(extensions.position 0-7)的展示文案。 */
export const worldbookPositionLabels = [
  '角色定义之前',
  '角色定义之后',
  '作者注释之前',
  '作者注释之后',
  '指定深度',
  '示例消息之前',
  '示例消息之后',
  '指定出口',
] as const;

/** 正则脚本作用位置(placement 1/2/3/5/6)的展示文案。 */
export const regexPlacementLabels: Readonly<Record<number, string>> = {
  1: '用户输入',
  2: 'AI 输出',
  3: '快捷指令',
  5: '世界书',
  6: '推理内容',
};
