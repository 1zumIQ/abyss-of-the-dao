import 'server-only';

import type { Metadata } from 'next';
import { parseLocale } from '@daoyuan/i18n/core';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { workshopEntryMetadata } from '@/features/workshop-dataset/metadata';
import { workshopEntryView } from '@/features/workshop-dataset/projection';
import { wikiWorkshopDatasets } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** Route params of `/vws/characters/<entryId>` and `/vws/lore/<entryId>`. */
export type WorkshopEntryRouteParams = { locale: string; entryId: string };

export function workshopEntryRouteMetadata(
  params: Promise<WorkshopEntryRouteParams>,
  kind: WikiEntryKind,
): Promise<Metadata> {
  return runPromise(Effect.gen(function* () {
    const { locale: rawLocale, entryId } = yield* portStep(() => params);
    const locale = parseLocale(rawLocale);
    if (!locale) return {};
    const entry = yield* portStep(() => wikiWorkshopDatasets.findEntry(entryId, kind));
    return entry ? workshopEntryMetadata(workshopEntryView(entry), locale) : {};
  }));
}
