import type { ReviewLocatorOptions } from './commands';

const entryTypeLabels = Object.freeze({
  worldbook: '世界书',
  character: '角色',
  regex: '正则脚本',
});

export function createReviewLocatorOptions(
  content: Readonly<{
    ordering: Readonly<{
      worldbookOrder: readonly string[];
      regexOrder: readonly string[];
      styleOrder: readonly string[];
    }>;
    entries: Readonly<Record<string, Readonly<{
      type: keyof typeof entryTypeLabels;
    }>>>;
    assets: Readonly<Record<string, Readonly<{ label: string }>>>;
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
  }>,
): ReviewLocatorOptions {
  const orderedEntryIds = [
    ...content.ordering.worldbookOrder,
    ...content.ordering.regexOrder,
  ];

  return Object.freeze({
    entries: orderedEntryIds.flatMap((entryId) => {
      const entry = content.entries[entryId];
      return entry
        ? [{ id: entryId, label: `${entryTypeLabels[entry.type]} · ${entryId}` }]
        : [];
    }),
    assets: Object.entries(content.assets)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([assetId, asset]) => ({ id: assetId, label: asset.label })),
    styles: [...content.ordering.styleOrder],
    relations: Object.freeze({
      dependency: Object.entries(content.dependencies)
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([targetId, range]) => ({ id: targetId, label: `${targetId} · ${range}` })),
      conflict: Object.entries(content.conflicts)
        .sort(([left], [right]) => left.localeCompare(right, 'en'))
        .map(([targetId, range]) => ({ id: targetId, label: `${targetId} · ${range}` })),
    }),
  });
}
