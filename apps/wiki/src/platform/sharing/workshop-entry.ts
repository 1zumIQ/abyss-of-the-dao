import 'server-only';

import * as Effect from 'effect/Effect';

import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { wikiWorkshopDatasets } from '@/platform/catalog';
import { WORKSHOP_BROWSING_FLAG_KEY, requestWikiFlag } from '#wiki/provider/wiki-flags';

/**
 * A Workshop entry as its own page shows it now; null once its Dataset no
 * longer lists it, or while Workshop browsing is off, which the Worker checks
 * for `/vws` addresses only.
 */
function whenShown<Value>(read: (segment: string, kind: WikiEntryKind) => Promise<Value | null>) {
  return (kind: WikiEntryKind, entryId: string) => runPromise(Effect.flatMap(requestWikiFlag(WORKSHOP_BROWSING_FLAG_KEY), (enabled) => (enabled
    ? portStep(() => read(entryId.slice(entryId.indexOf(':') + 1), kind))
    : Effect.succeed(null))));
}

export const findShownWorkshopEntry = whenShown(wikiWorkshopDatasets.findEntry);
export const findShownWorkshopSubject = whenShown(wikiWorkshopDatasets.findSubject);
