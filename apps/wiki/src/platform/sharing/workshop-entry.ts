import 'server-only';

import * as Effect from 'effect/Effect';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { wikiWorkshopDatasets, type WorkshopEntry } from '@/platform/catalog';
import { workshopBrowsingEnabled } from '#wiki/provider/workshop-wiki-browsing';

/**
 * A Workshop entry as its own page shows it now; null once its Dataset no
 * longer lists it, or while Workshop browsing is off, which the Worker checks
 * for `/vws` addresses only.
 */
export function findShownWorkshopEntry(kind: WikiEntryKind, entryId: string): Promise<WorkshopEntry | null> {
  return runPromise(Effect.flatMap(workshopBrowsingEnabled(), (enabled) => (enabled
    ? portStep(() => wikiWorkshopDatasets.findEntry(entryId.slice(entryId.indexOf(':') + 1), kind))
    : Effect.succeed(null))));
}
