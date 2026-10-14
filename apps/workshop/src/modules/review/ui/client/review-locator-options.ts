import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from '@/modules/review/ui/client/messages';
import type { ReviewLocatorOptions } from './commands';

function getEntryTypeLabels(locale: Locale = DEFAULT_LOCALE) {
  return Object.freeze({
  worldbook: translate(messages, locale, "regexsettings.worldbook"),
  character: translate(messages, locale, "reviewsubmissionmodal.character"),
  regex: translate(messages, locale, "reviewsubmissionmodal.regexScript"),
});
}


export function createReviewLocatorOptions(
  content: Readonly<{
    ordering: Readonly<{
      worldbookOrder: readonly string[];
      regexOrder: readonly string[];
      styleOrder: readonly string[];
    }>;
    entries: Readonly<Record<string, Readonly<{
      type: keyof ReturnType<typeof getEntryTypeLabels>;
    }>>>;
    assets: Readonly<Record<string, Readonly<{ label: string }>>>;
    dependencies: Readonly<Record<string, string>>;
    conflicts: Readonly<Record<string, string>>;
  }>, locale: Locale = DEFAULT_LOCALE,
): ReviewLocatorOptions {
  const orderedEntryIds = [
    ...content.ordering.worldbookOrder,
    ...content.ordering.regexOrder,
  ];

  return Object.freeze({
    entries: orderedEntryIds.flatMap((entryId) => {
      const entry = content.entries[entryId];
      return entry
        ? [{ id: entryId, label: `${getEntryTypeLabels(locale)[entry.type]} · ${entryId}` }]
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
